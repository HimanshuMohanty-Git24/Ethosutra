"""Ethosutra Live (read-only views and the loopback service) and the comparative observatory.

The views must reconstruct exactly the state the engine recorded, at any tick and in any order of
queries; the service must refuse anything that is not a same-origin loopback request; evaluation must
produce gates, comparisons and evidence packs that carry neutral society ids only.
"""

from __future__ import annotations

import http.client
import json
import threading
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

from ethosutra.analytics.observatory import evaluate_run
from ethosutra.experiments.config import ExperimentConfig
from ethosutra.experiments.factory import run_experiment
from ethosutra.inference.scripted import ScriptedProvider
from ethosutra.live.data import QUIET_EVENTS, RunView, _newest_usage, list_runs
from ethosutra.live.server import make_server
from tests.conftest import SMALL_WORLD
from tests.integration.test_llm_cognition import scripted

ROOT = Path(__file__).resolve().parents[2]
TREATMENTS = ("stoic", "control")


@pytest.fixture(scope="module")
def run(tmp_path_factory: pytest.TempPathFactory) -> tuple[Path, dict[str, Any]]:
    cfg = ExperimentConfig.model_validate(
        {
            "id": "live-view",
            "seed": 4242,
            "universe": "T",
            "societies": [{"treatment": t} for t in TREATMENTS],
            "founders_per_society": 3,
            "horizon_days": 1,
            "world": SMALL_WORLD.model_dump(mode="json"),
            "cognition": {
                "policy": "llm",
                "model": {"provider": "scripted", "model_id": "scripted"},
                "education": {"enabled": True, "passages_per_founder": 1},
            },
            "engineering_test_data": True,
        }
    )
    root = tmp_path_factory.mktemp("runs")
    run_dir = root / "live-view"
    _, runner = run_experiment(cfg, run_dir, provider=ScriptedProvider(scripted), root=ROOT, echo=False)
    finals = {sid: sim.state.state_hash() for sid, sim in runner.sims.items()}
    return run_dir, finals


# -- views ------------------------------------------------------------------------------------------------
def test_latest_state_is_the_recorded_final_state(run: tuple[Path, dict[str, Any]]) -> None:
    run_dir, finals = run
    v = RunView(run_dir)
    assert sorted(v.societies()) == sorted(finals)
    for sid, h in finals.items():
        assert v.state_at(sid).state_hash() == h
        assert v.state_at(sid).state_hash() == h  # served from the cached latest state


def test_state_at_tick_is_independent_of_query_order(run: tuple[Path, dict[str, Any]]) -> None:
    run_dir, _ = run
    sid = RunView(run_dir).societies()[0]
    fresh = {t: RunView(run_dir).state_at(sid, t).state_hash() for t in (0, 5, 13, 22)}
    warm = RunView(run_dir)
    warm.state_at(sid)  # builds keyframes up to the end first
    for t in (22, 5, 13, 0, 5):
        assert warm.state_at(sid, t).state_hash() == fresh[t]
    assert warm.state_at(sid, 13).tick == 14  # the state after every event of hour 13


def test_overview_hides_treatments_unless_researcher(run: tuple[Path, dict[str, Any]]) -> None:
    run_dir, _ = run
    v = RunView(run_dir)
    ov = v.overview(researcher=True)
    assert ov["status"] == "completed" and ov["active"] is False
    assert sorted(s["treatment"] for s in ov["societies"]) == sorted(TREATMENTS)
    blind = v.overview(researcher=False)
    assert all(set(s) == {"society_id"} for s in blind["societies"])


def test_session_usage_comes_from_the_file_written_last() -> None:
    old = {"updated_unix": 100.0, "provider_usage": {"requests": 213}}  # previous session's last tick
    act = {"updated_unix": 200.0, "state": {"usage": {"requests": 19}}}  # resumed session, counters from zero
    assert _newest_usage(old, act) == {"requests": 19}
    prog = {"updated_unix": 300.0, "provider_usage": {"requests": 20}}
    assert _newest_usage(prog, act) == {"requests": 20}
    assert _newest_usage({}, act) == {"requests": 19} and _newest_usage({}, {}) is None


def test_society_agent_and_world_views(run: tuple[Path, dict[str, Any]]) -> None:
    run_dir, _ = run
    v = RunView(run_dir)
    w = v.world()
    assert len(w["terrain"]) == w["width"] * w["height"]
    sid = v.societies()[0]
    sv = v.society_view(sid, resources=True)
    assert len(sv["agents"]) == 3 and len(sv["food"]) == w["width"] * w["height"]
    aid = sv["agents"][0]["id"]
    a = v.agent_view(sid, aid)
    assert a["id"] == aid and "places" not in a and "seen" not in a
    assert v.agent_view(sid, "nobody") == {}


def test_events_filters(run: tuple[Path, dict[str, Any]]) -> None:
    run_dir, _ = run
    v = RunView(run_dir)
    sid = v.societies()[0]
    newest = v.events(sid, 0, 50)
    assert [e["seq"] for e in newest] == sorted(e["seq"] for e in newest)
    assert all(e["type"] not in QUIET_EVENTS for e in newest)
    assert newest[-1]["seq"] == max(e["seq"] for e in v.events(sid, 0, 1000))
    upto = v.events(None, 0, 1000, upto_tick=3)
    assert upto and all(e["tick"] <= 3 for e in upto)
    after = v.events(None, newest[0]["seq"], 5)
    assert all(e["seq"] > newest[0]["seq"] for e in after)
    aid = v.society_view(sid)["agents"][0]["id"]
    assert all(aid in (e["actor"], e["target"]) for e in v.events(sid, 0, 200, agent=aid))
    assert all(e["text"] for e in newest)


def test_stats_inference_and_run_listing(run: tuple[Path, dict[str, Any]]) -> None:
    run_dir, _ = run
    v = RunView(run_dir)
    assert {r["society"] for r in v.stats()} == set(v.societies())
    rows = v.inference(None, None, 10, upto_tick=5)
    assert rows and all(r["tick"] <= 5 for r in rows)
    listed = list_runs(run_dir.parent)
    assert [r["dir"] for r in listed] == ["live-view"] and listed[0]["active"] is False


# -- service ---------------------------------------------------------------------------------------------
@pytest.fixture
def server(run: tuple[Path, dict[str, Any]], request: pytest.FixtureRequest) -> Iterator[int]:
    run_dir, _ = run
    srv = make_server(run_dir.parent, 0, replay_only=getattr(request, "param", False))
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    try:
        yield int(srv.server_address[1])
    finally:
        srv.shutdown()
        srv.server_close()


def _req(
    port: int, method: str, path: str, *, body: dict[str, Any] | None = None, headers: dict[str, str] | None = None
) -> tuple[int, Any]:
    c = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    try:
        data = json.dumps(body).encode() if body is not None else None
        c.request(method, path, body=data, headers={"Content-Type": "application/json", **(headers or {})})
        r = c.getresponse()
        raw = r.read()
        try:
            return r.status, json.loads(raw)
        except json.JSONDecodeError:
            return r.status, raw.decode("utf-8", "replace")
    finally:
        c.close()


def test_service_read_routes(server: int) -> None:
    code, runs = _req(server, "GET", "/api/runs")
    assert code == 200 and runs["runs"][0]["dir"] == "live-view"
    code, ov = _req(server, "GET", "/api/run/live-view/overview")
    assert code == 200 and ov["max_tick"] >= 23 and ov["replay_only"] is False
    sid = ov["societies"][0]["society_id"]
    code, sv = _req(server, "GET", f"/api/run/live-view/society/{sid}?tick=4")
    assert code == 200 and sv["tick"] == 5
    code, evs = _req(server, "GET", "/api/run/live-view/events?upto=2&limit=20")
    assert code == 200 and all(e["tick"] <= 2 for e in evs)
    assert _req(server, "GET", "/api/run/../overview")[0] == 404
    assert _req(server, "GET", "/api/run/nope/overview")[0] == 404
    assert _req(server, "GET", "/api/run/live-view/society/x?tick=abc")[0] == 400
    code, page = _req(server, "GET", "/")
    assert code == 200 and "Ethosutra Live" in page


def test_service_refuses_foreign_hosts_and_cross_site_control(server: int, run: tuple[Path, Any]) -> None:
    run_dir, _ = run
    assert _req(server, "GET", "/api/runs", headers={"Host": "evil.example:80"})[0] == 403
    pause = {"command": "pause"}
    assert _req(server, "POST", "/api/run/live-view/control", body=pause)[0] == 403  # no control header
    hdr = {"X-Ethosutra-Control": "1"}
    assert (
        _req(
            server, "POST", "/api/run/live-view/control", body=pause, headers={**hdr, "Origin": "https://evil.example"}
        )[0]
        == 403
    )
    assert not (run_dir / "control.json").exists()
    code, res = _req(
        server,
        "POST",
        "/api/run/live-view/control",
        body=pause,
        headers={**hdr, "Origin": f"http://127.0.0.1:{server}"},
    )
    assert code == 200 and res["ok"] is True
    assert json.loads((run_dir / "control.json").read_text())["command"] == "pause"
    (run_dir / "control.json").unlink()
    code, res = _req(server, "POST", "/api/run/live-view/control", body={"command": "resume"}, headers=hdr)
    assert code == 200 and res["ok"] is False and "not resumable" in res["error"]  # completed: nothing spawned
    assert _req(server, "POST", "/api/run/live-view/control", body={"command": "rm"}, headers=hdr)[0] == 400


def test_closed_browser_connections_are_not_reported(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    srv = make_server(tmp_path, 0)
    try:
        for exc in (ConnectionResetError(10054, "closed by the remote host"), BrokenPipeError()):
            try:
                raise exc
            except OSError:
                srv.handle_error(None, ("127.0.0.1", 1))
        assert capsys.readouterr().err == ""
        try:
            raise ValueError("a real fault")
        except ValueError:
            srv.handle_error(None, ("127.0.0.1", 1))
        assert "a real fault" in capsys.readouterr().err  # real errors are still reported
    finally:
        srv.server_close()


@pytest.mark.parametrize("server", [True], indirect=True)
def test_replay_service_refuses_every_control(server: int, run: tuple[Path, Any]) -> None:
    run_dir, _ = run
    code, _ = _req(
        server, "POST", "/api/run/live-view/control", body={"command": "pause"}, headers={"X-Ethosutra-Control": "1"}
    )
    assert code == 403 and not (run_dir / "control.json").exists()
    assert _req(server, "GET", "/api/run/live-view/overview")[1]["replay_only"] is True


def test_stream_sends_overview_and_events(server: int) -> None:
    c = http.client.HTTPConnection("127.0.0.1", server, timeout=10)
    try:
        c.request("GET", "/api/run/live-view/stream?after=1")
        r = c.getresponse()
        assert r.status == 200 and r.getheader("Content-Type") == "text/event-stream"
        line = r.fp.readline().decode()
        assert line.startswith("data: ")
        msg = json.loads(line[6:])
        assert msg["overview"]["status"] == "completed" and msg["events"] and msg["events"][0]["seq"] > 1
    finally:
        c.close()


# -- observatory ----------------------------------------------------------------------------------------------
def _keys(obj: Any) -> Iterator[str]:
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield str(k)
            yield from _keys(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from _keys(v)


def test_evaluate_writes_gates_comparison_and_blinded_evidence(run: tuple[Path, Any], tmp_path: Path) -> None:
    run_dir, finals = run
    out = evaluate_run(run_dir, tmp_path / "eval")
    for f in ("gates.json", "comparison.json", "report.md"):
        assert (tmp_path / "eval" / f).exists()
    assert sorted(out["societies"]) == sorted(finals)
    gates = json.loads((tmp_path / "eval" / "gates.json").read_text())
    assert gates["schema"] == "ethosutra.gates/2" and set(gates["societies"]) == set(finals)
    assert isinstance(gates["all_pass"], bool) and gates["all_pass"] == out["all_pass"]
    for sid in finals:
        pack = json.loads((tmp_path / "eval" / "evidence" / f"{sid}.json").read_text())
        assert pack["society"] == sid
        assert "treatment" not in set(_keys(pack))
        md = (tmp_path / "eval" / "evidence" / f"{sid}.md").read_text(encoding="utf-8")
        assert not any(f"treatment: {t}" in md.lower() for t in TREATMENTS)
