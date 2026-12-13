"""push_bundle must never publish a dataset version that drops a bundle a queued job still needs."""

from __future__ import annotations

from pathlib import Path

import pytest

from ethosutra.remote import kaggle as K


def _fake(monkeypatch: pytest.MonkeyPatch, tmp: Path, remote_names: list[str]) -> list[list[str]]:
    calls: list[list[str]] = []

    def run(args: list[str], **_: object) -> str:
        calls.append(args)
        if args[:3] == ["kaggle", "datasets", "files"]:
            return "name,size,creationDate\n" + "".join(f"{n},1,2026-12-07 00:00:00\n" for n in remote_names)
        if args[:3] == ["kaggle", "datasets", "status"]:
            return "ready"
        return "ok"

    monkeypatch.setattr(K, "_run", run)
    monkeypatch.setattr(K, "username", lambda: "someone")
    monkeypatch.setattr(K, "remote_dir", lambda root=None: tmp)
    return calls


def _bundle(tmp: Path, sha: str) -> K.Bundle:
    p = tmp / "build" / f"{K.BUNDLE_PREFIX}-{sha[:12]}.ezip"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(sha.encode())
    return K.Bundle(p, sha, 1, None)


def test_refuses_to_drop_a_live_bundle(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    calls = _fake(monkeypatch, tmp_path, [K.BUNDLE_LEGACY, f"{K.BUNDLE_PREFIX}-aaaaaaaaaaaa.ezip"])
    with pytest.raises(K.RemoteError, match="missing from"):
        K.push_bundle(_bundle(tmp_path, "b" * 64), wait=False)
    assert not any(c[:3] == ["kaggle", "datasets", "version"] for c in calls)


def test_versions_when_every_live_bundle_is_present(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    ds = tmp_path / "bundle-dataset"
    ds.mkdir()
    (ds / K.BUNDLE_LEGACY).write_bytes(b"legacy")
    (ds / f"{K.BUNDLE_PREFIX}-aaaaaaaaaaaa.ezip").write_bytes(b"a")
    calls = _fake(monkeypatch, tmp_path, [K.BUNDLE_LEGACY, f"{K.BUNDLE_PREFIX}-aaaaaaaaaaaa.ezip"])
    K.push_bundle(_bundle(tmp_path, "b" * 64), wait=False)
    assert any(c[:3] == ["kaggle", "datasets", "version"] for c in calls)
    names = {p.name for p in ds.glob("*.ezip")}
    assert names == {K.BUNDLE_LEGACY, f"{K.BUNDLE_PREFIX}-aaaaaaaaaaaa.ezip", f"{K.BUNDLE_PREFIX}-bbbbbbbbbbbb.ezip"}
