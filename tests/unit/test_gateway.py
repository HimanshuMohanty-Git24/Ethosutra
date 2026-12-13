"""Intelligence gateway: event-stream classification, guards, pause semantics, isolation, schemas.

No real client is started: invocations are faked at the ``_invoke`` boundary or fed recorded output.
"""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any

import pytest

from ethosutra.gateway import registry
from ethosutra.gateway.base import ActivityLog, CLIOutcome, CLIProvider, ProviderSettings, clean_env, render_transcript
from ethosutra.gateway.codex import CodexProvider, guard_verdict, parse_exec_jsonl
from ethosutra.gateway.eligibility import eligibility
from ethosutra.gateway.opencode import is_free_model, parse_run_jsonl
from ethosutra.gateway.schemas import schema_for
from ethosutra.inference.base import GenerationRequest, GenerationResult, ProviderPaused
from ethosutra.inference.cache import ResponseCache


def _lines(*events: dict[str, Any]) -> str:
    return "\n".join(json.dumps(e) for e in events) + "\n"


# ---------------------------------------------------------------------------------------- codex stream
def test_codex_reply_is_parsed_with_usage() -> None:
    out = _lines(
        {"type": "thread.started", "thread_id": "t1"},
        {"type": "item.completed", "item": {"type": "error", "message": "Code Mode is unavailable"}},
        {"type": "item.completed", "item": {"type": "agent_message", "text": '{"ok": true}'}},
        {"type": "turn.completed", "usage": {"input_tokens": 100, "cached_input_tokens": 10, "output_tokens": 5}},
    )
    o = parse_exec_jsonl(out)
    assert o.ok and o.text == '{"ok": true}'
    assert (o.tokens_in, o.tokens_cached, o.tokens_out) == (100, 10, 5)
    assert o.extra["client_warnings"] == ["Code Mode is unavailable"]


@pytest.mark.parametrize("item_type", ["command_execution", "file_change", "mcp_tool_call", "web_search"])
def test_codex_tool_items_are_isolation_violations(item_type: str) -> None:
    out = _lines(
        {"type": "item.started", "item": {"type": item_type}},
        {"type": "item.completed", "item": {"type": "agent_message", "text": "{}"}},
        {"type": "turn.completed", "usage": {}},
    )
    o = parse_exec_jsonl(out)
    assert not o.ok and o.error_kind == "isolation" and o.extra["isolation_violation"] == [item_type]


@pytest.mark.parametrize(
    ("message", "kind"),
    [
        ("exceeded retry limit, last status: 429 Too Many Requests", "quota"),
        ("You've hit your usage limit", "quota"),
        ("401 Unauthorized: please login again", "auth"),
        ("stream disconnected before completion", "transient"),
    ],
)
def test_codex_failures_are_classified(message: str, kind: str) -> None:
    o = parse_exec_jsonl(_lines({"type": "turn.failed", "error": {"message": message}}))
    assert not o.ok and o.error_kind == kind


def test_codex_guard_ceilings_and_credits() -> None:
    g = {"max_primary_used_percent": 80, "max_secondary_used_percent": 60, "pause_if_credits_present": True}
    ok = {"primary": {"usedPercent": 79}, "secondary": {"usedPercent": 59}, "credits": {"hasCredits": False}}
    assert guard_verdict(ok, g) is None
    hot = {**ok, "primary": {"usedPercent": 80, "resetsAt": 123}}
    assert guard_verdict(hot, g) == ("quota_exhausted", "5-hour window at 80% (ceiling 80%)", 123)
    weekly = {**ok, "secondary": {"usedPercent": 61, "resetsAt": 456}}
    assert guard_verdict(weekly, g)[0] == "quota_exhausted"  # type: ignore[index]
    credits = {**ok, "credits": {"hasCredits": True}}
    assert guard_verdict(credits, g)[0] == "budget_guard"  # type: ignore[index]
    reached = {**ok, "rate_limit_reached": "primary"}
    assert guard_verdict(reached, g)[0] == "quota_exhausted"  # type: ignore[index]


def test_codex_command_is_isolated_and_never_bypasses_approvals(tmp_path: Path) -> None:
    st = ProviderSettings("codex", "m", "low", binary=str(tmp_path / "codex.exe"), sandbox_root=tmp_path)
    (tmp_path / "codex.exe").write_text("")
    p = CodexProvider(st, routines=True)
    req = GenerationRequest("r", ({"role": "user", "content": "x"},), metadata={"purpose": "decision"})
    argv = p.command(req)
    joined = " ".join(argv)
    for flag in ("--ignore-user-config", "--ignore-rules", "--ephemeral", "--strict-config", "--output-schema"):
        assert flag in argv
    assert argv[argv.index("-s") + 1] == "read-only"
    for feat in ("shell_tool", "unified_exec", "fast_mode", "plugins", "apps", "multi_agent", "browser_use"):
        assert feat in argv
    assert 'web_search="disabled"' in argv and "model_instructions_file=" in joined
    for bad in ("dangerously", "danger-full-access", "full-auto", "bypass", "workspace-write"):
        assert bad not in joined
    assert Path(argv[argv.index("-C") + 1]).resolve().is_relative_to(tmp_path.resolve())


def test_paid_keys_never_reach_a_client(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.setenv("CODEX_API_KEY", "x")
    monkeypatch.setenv("ETHOSUTRA_SOMETHING", "kept")
    env = clean_env()
    assert "OPENAI_API_KEY" not in env and "CODEX_API_KEY" not in env and env["ETHOSUTRA_SOMETHING"] == "kept"


# ---------------------------------------------------------------------------------------- opencode stream
def test_opencode_free_limit_pauses_with_retry_after() -> None:
    out = _lines(
        {"type": "step_start", "part": {"type": "step-start"}},
        {
            "type": "error",
            "error": {
                "type": "provider.free-limit",
                "message": "Free usage limit reached.",
                "status": 429,
                "retryAfterMs": 60_000,
            },
        },
    )
    t0 = time.time()
    o = parse_run_jsonl(out)
    assert o.error_kind == "quota" and o.resume_after_unix is not None
    assert 55 <= o.resume_after_unix - t0 <= 65


def test_opencode_text_tools_and_cost() -> None:
    ok = parse_run_jsonl(
        _lines(
            {"type": "text", "part": {"type": "text", "text": '{"a": 1}'}},
            {"type": "step_finish", "part": {"type": "step-finish", "tokens": {"input": 9, "output": 3}, "cost": 0}},
        )
    )
    assert ok.ok and ok.text == '{"a": 1}' and ok.tokens_in == 9
    tool = parse_run_jsonl(_lines({"type": "tool_use", "part": {"type": "tool"}}))
    assert tool.error_kind == "isolation"
    paid = parse_run_jsonl(
        _lines(
            {"type": "text", "part": {"type": "text", "text": "{}"}},
            {"type": "step_finish", "part": {"type": "step-finish", "tokens": {}, "cost": 0.002}},
        )
    )
    assert paid.error_kind == "paid"
    assert is_free_model("opencode/x-free") and not is_free_model("opencode/x") and not is_free_model("openai/x-free")


# ---------------------------------------------------------------------------------------- eligibility
def test_eligibility_gates_construction(tmp_path: Path) -> None:
    assert eligibility("antigravity").status == "prohibited"
    assert eligibility("unknown").status == "unverified"
    with pytest.raises(ProviderPaused) as exc:
        registry.build("antigravity", "gemini-4-hydrogen-low", sandbox_root=tmp_path)
    assert exc.value.kind == "prohibited"
    with pytest.raises(ProviderPaused) as exc2:
        registry.build("opencode", "opencode/some-paid-model", sandbox_root=tmp_path)
    assert exc2.value.kind == "budget_guard"


# ---------------------------------------------------------------------------------------- pause semantics
class FakeProvider(CLIProvider):
    name = "fake"

    def __init__(self, script: list[CLIOutcome], **kw: Any) -> None:
        super().__init__(
            ProviderSettings(
                "fake",
                "m",
                timeout_s=5,
                concurrency=1,
                transient_retries=1,
                min_interval_s=0.0,
                throttle_retries=kw.pop("throttle_retries", 0),
                throttle_cooldown_s=0.05,
            )
        )
        self.script = list(script)
        self.throttle = kw.pop("throttle", False)
        self.calls = 0

    def _invoke(self, req: GenerationRequest) -> CLIOutcome:
        self.calls += 1
        return self.script.pop(0)

    def quota_is_throttle(self, outcome: CLIOutcome) -> bool:
        return bool(self.throttle)


def _req(i: int) -> GenerationRequest:
    return GenerationRequest(f"r{i}", ({"role": "user", "content": f"q{i}"},))


def test_quota_pauses_and_hands_back_partial_results() -> None:
    p = FakeProvider([CLIOutcome(ok=True, text="a"), CLIOutcome(error_kind="quota", error="usage limit")])
    with pytest.raises(ProviderPaused) as exc:
        p.generate([_req(0), _req(1)])
    assert exc.value.kind == "quota_exhausted"
    assert [(r.request_id, res.text) for r, res in exc.value.partial] == [("r0", "a")]
    assert p.usage()["pauses"][0]["kind"] == "quota_exhausted"


def test_transient_failures_retry_then_pause_as_unavailable(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(time, "sleep", lambda s: None)
    p = FakeProvider([CLIOutcome(error_kind="timeout", error="t"), CLIOutcome(error_kind="transient", error="x")])
    with pytest.raises(ProviderPaused) as exc:
        p.generate([_req(0)])
    assert exc.value.kind == "provider_unavailable" and p.calls == 2
    p2 = FakeProvider([CLIOutcome(error_kind="transient", error="x"), CLIOutcome(ok=True, text="fine")])
    assert p2.generate([_req(0)])[0].text == "fine" and p2.usage()["retried_transient"] == 1


def test_throttling_waits_and_slows_down_then_pauses() -> None:
    q = CLIOutcome(error_kind="quota", error="429 Too Many Requests")
    p = FakeProvider([q, CLIOutcome(ok=True, text="after cool-down")], throttle=True, throttle_retries=2)
    t0 = time.time()
    assert p.generate([_req(0)])[0].text == "after cool-down"
    assert time.time() - t0 >= 0.05 and p.usage()["throttled"] == 1 and p._interval >= 2.0
    p2 = FakeProvider([q, q, q], throttle=True, throttle_retries=2)
    p2.settings = ProviderSettings("fake", "m", min_interval_s=0.0, throttle_retries=2, throttle_cooldown_s=0.01)
    p2._interval = 0.0
    with pytest.raises(ProviderPaused) as exc:
        p2.generate([_req(0)])
    assert exc.value.kind == "quota_exhausted" and "still throttled" in exc.value.message


def test_activity_log_shows_pacing_and_usage_from_the_first_request() -> None:
    p = FakeProvider([CLIOutcome(ok=True, text="a")])
    p.activity = ActivityLog()
    p._interval = 24.0
    seen: list[Any] = []
    p.on_result = lambda req, res: seen.append(dict(p.activity._inflight[req.request_id]))
    p.generate([_req(0)])
    assert p.activity.state["request_interval_s"] == 24.0
    assert p.activity.state["usage"]["requests"] == 1 and not p.activity._inflight
    assert seen[0]["sent_unix"] >= seen[0]["started_unix"]  # left the pacer before its reply arrived
    queued = ActivityLog()
    queued.started(_req(1), "fake", "m")
    assert queued.snapshot()["inflight"][0]["sent_unix"] is None  # waiting for a pacing slot


def test_isolation_violation_reaches_no_agent() -> None:
    p = FakeProvider([CLIOutcome(error_kind="isolation", error="tool items")])
    res = p.generate([_req(0)])[0]
    assert res.finish_reason == "error" and res.text == "" and p.usage()["isolation_violations"] == 1


def test_session_request_cap_is_a_budget_guard() -> None:
    p = FakeProvider([CLIOutcome(ok=True, text="a")])
    p.settings = ProviderSettings("fake", "m", max_requests=0, min_interval_s=0.0)
    with pytest.raises(ProviderPaused) as exc:
        p.generate([_req(0)])
    assert exc.value.kind == "budget_guard"


# ---------------------------------------------------------------------------------------- schemas & cache
def _walk_objects(node: Any) -> list[dict[str, Any]]:
    found: list[dict[str, Any]] = []
    if isinstance(node, dict):
        if node.get("type") == "object":
            found.append(node)
        for v in node.values():
            found.extend(_walk_objects(v))
    elif isinstance(node, list):
        for v in node:
            found.extend(_walk_objects(v))
    return found


@pytest.mark.parametrize("purpose", ["decision", "education", "synthesis", "reflection"])
@pytest.mark.parametrize("routines", [False, True])
def test_schemas_follow_strict_mode(purpose: str, routines: bool) -> None:
    schema = schema_for(purpose, routines=routines)
    assert schema is not None and schema["type"] == "object"
    for obj in _walk_objects(schema):
        assert obj["additionalProperties"] is False
        assert sorted(obj["required"]) == sorted(obj["properties"])
    if purpose == "decision":
        assert ("routine" in schema["properties"]) is routines


def test_transcript_is_identical_for_identical_messages() -> None:
    msgs = ({"role": "system", "content": "S"}, {"role": "user", "content": "U"})
    assert render_transcript(msgs) == render_transcript(list(msgs)) == "S\n\n---\n\nU\n"


def test_response_cache_round_trip(tmp_path: Path) -> None:
    c = ResponseCache(tmp_path / "r.jsonl")
    req = _req(1)
    ok = GenerationResult("r1", "text", 3, 4, 10.0, "stop", "m", extra={"tokens_cached": 1})
    bad = GenerationResult("r2", "", 0, 0, 1.0, "error", "m", error="x")
    c.put_many([(req, ok), (_req(2), bad)])
    again = ResponseCache(tmp_path / "r.jsonl")
    hit = again.get(req)
    assert hit is not None and hit.text == "text" and hit.extra["served_from_cache"] is True
    assert again.get(_req(2)) is None and len(again) == 1
    changed = GenerationRequest("r1", ({"role": "user", "content": "different prompt"},))
    assert again.get(changed) is None  # keyed by the exact prompt, not just the id


def test_written_schema_keeps_reasoning_before_action(tmp_path: Path) -> None:
    """Constrained decoding follows schema order: the thought must be generated before the plan."""
    from ethosutra.gateway.schemas import write_schema

    for purpose, first, later in (("decision", "thought", "plan"), ("education", "interpretation", "belief")):
        body = write_schema(tmp_path, schema_for(purpose, routines=True) or {}).read_text(encoding="utf-8")
        keys = list(json.loads(body)["properties"])
        assert keys.index(first) < keys.index(later), (purpose, keys)
