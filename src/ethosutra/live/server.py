"""Ethosutra Live: a loopback-only HTTP service (stdlib) with Server-Sent Events.

Routes (all JSON unless noted):

    GET  /                                   the dashboard (built frontend in ``live/static``)
    GET  /api/runs                           runs under the runs root
    GET  /api/run/<dir>/overview             status, progress, supervisor, provider activity and allowance
    GET  /api/run/<dir>/world                terrain of the shared world
    GET  /api/run/<dir>/society/<sid>?tick=N&resources=1
    GET  /api/run/<dir>/agent/<sid>/<aid>?tick=N
    GET  /api/run/<dir>/events?society=&agent=&after=&before=&upto=&limit=&quiet=1
    GET  /api/run/<dir>/stats                daily statistics of every society
    GET  /api/run/<dir>/inference?society=&agent=&upto=&limit=
    GET  /api/run/<dir>/stream               SSE: overview and new events every 2 s
    POST /api/run/<dir>/control              {"command": "pause" | "stop" | "resume"}

V3 (DRISHTI, runs under ``<runs root>/v3``; see ``live/v3api.py``):

    GET  /api/v3/runs
    GET  /api/v3/run/<id>/{overview, atlas, frame?t=, events?t0=&t1=&types=&region=&actor=, demography?t=,
         person/<pid>?t=, family/<pid>?t=, beliefs?t=&region=, techs?t=, institutions?t=, trade?t=,
         diplomacy?t=, cognition?t=}
    GET  /api/v3/run/<id>/stream             SSE: status and new recorded events every 2 s
    POST /api/v3/run/<id>/control            {"command": "pause" | "stop" | "resume"}

Safety: the server binds 127.0.0.1 only, rejects requests whose Host header is not loopback (DNS
rebinding) and accepts control requests only with the ``X-Ethosutra-Control: 1`` header and a loopback
Origin (no cross-site requests). It never contacts a provider; ``resume`` starts the same supervisor as
``ethosutra experiment resume``. In replay mode every control is refused.
"""

from __future__ import annotations

import json
import mimetypes
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, quote, urlparse

from ethosutra.live.data import RunView, list_runs
from ethosutra.live.v3api import NoCheckpoint, V3App, V3RunView

STATIC = Path(__file__).resolve().parent / "static"
LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "[::1]"}


class LiveApp:
    def __init__(self, runs_root: Path, *, replay_only: bool = False, researcher: bool = True) -> None:
        self.runs_root = Path(runs_root)
        self.replay_only = replay_only
        self.researcher = researcher
        self._views: dict[str, RunView] = {}
        self._lock = threading.Lock()
        self.v3 = V3App(self.runs_root / "v3", replay_only=replay_only)

    def view(self, name: str) -> RunView:
        d = (self.runs_root / name).resolve()
        if d.parent != self.runs_root.resolve() or not (d / "events.sqlite").exists():
            raise KeyError(name)
        with self._lock:
            if name not in self._views:
                self._views[name] = RunView(d)
            return self._views[name]

    def control(self, name: str, command: str) -> dict[str, Any]:
        if self.replay_only:
            raise PermissionError("replay mode: controls are disabled")
        v = self.view(name)
        if command in ("pause", "stop"):
            from ethosutra.experiments.runner import write_control  # noqa: PLC0415

            write_control(v.run_dir, command, "from Ethosutra Live")
            return {"ok": True, "command": command}
        if command == "resume":
            from ethosutra.cli.v2 import _spawn_supervisor  # noqa: PLC0415
            from ethosutra.experiments.runner import RunLock  # noqa: PLC0415
            from ethosutra.experiments.supervisor import active_supervisor  # noqa: PLC0415

            if RunLock(v.run_dir).holder():
                return {"ok": False, "error": "run is active"}
            if (sup := active_supervisor(v.run_dir)) is not None:
                return {"ok": False, "error": f"a supervisor (pid {sup}) is already running or waiting"}
            status = v.manifest().get("status")
            if status in ("completed", "failed", "invalidated"):
                return {"ok": False, "error": f"status {status} is not resumable"}
            ctl = v.run_dir / "control.json"
            if ctl.exists():
                ctl.replace(v.run_dir / "control.honoured.json")
            return {"ok": True, "command": "resume", "supervisor_pid": _spawn_supervisor(v.run_dir, None)}
        raise ValueError(f"unknown command {command!r}")


def make_handler(app: LiveApp) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        server_version = "EthosutraLive/2"

        def log_message(self, format: str, *args: Any) -> None:  # quiet console
            return

        # -- helpers -------------------------------------------------------------------------------
        def _host_ok(self) -> bool:
            host = (self.headers.get("Host") or "").rsplit(":", 1)[0]
            return host in LOOPBACK_HOSTS

        def _send(self, code: int, body: bytes, ctype: str = "application/json") -> None:
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(body)

        def _json(self, obj: Any, code: int = 200) -> None:
            self._send(code, json.dumps(obj, default=str).encode("utf-8"))

        def _static(self, path: str) -> None:
            rel = path.lstrip("/") or "index.html"
            f = (STATIC / rel).resolve()
            if not str(f).startswith(str(STATIC.resolve())) or not f.is_file():
                f = STATIC / "index.html"
            if not f.is_file():
                self._send(200, _FALLBACK_PAGE.encode("utf-8"), "text/html; charset=utf-8")
                return
            ctype = mimetypes.guess_type(f.name)[0] or "application/octet-stream"
            if ctype.startswith("text/") or ctype in ("application/javascript",):
                ctype += "; charset=utf-8"
            self._send(200, f.read_bytes(), ctype)

        # -- GET -----------------------------------------------------------------------------------
        def do_GET(self) -> None:
            if not self._host_ok():
                self._send(403, b'{"error": "non-loopback host"}')
                return
            url = urlparse(self.path)
            q = {k: v[-1] for k, v in parse_qs(url.query).items()}
            parts = [p for p in url.path.split("/") if p]
            try:
                if not parts or parts[0] != "api":
                    self._static(url.path)
                    return
                if parts == ["api", "runs"]:
                    self._json({"runs": list_runs(app.runs_root), "replay_only": app.replay_only})
                    return
                if len(parts) >= 2 and parts[1] == "v3":
                    if len(parts) == 5 and parts[2] == "run" and parts[4] == "stream":
                        self._stream_v3(app.v3.view(parts[3]), int(q.get("after", 0)))
                    else:
                        self._json(app.v3.get(parts[2:], q))
                    return
                if len(parts) >= 4 and parts[1] == "run":
                    v = app.view(parts[2])
                    what = parts[3]
                    tick = int(q["tick"]) if q.get("tick") not in (None, "") else None
                    if what == "overview":
                        self._json(
                            {
                                **v.overview(researcher=app.researcher),
                                "max_tick": v.max_tick(),
                                "replay_only": app.replay_only,
                            }
                        )
                    elif what == "world":
                        self._json(v.world())
                    elif what == "society" and len(parts) == 5:
                        self._json(v.society_view(parts[4], tick, resources=q.get("resources") == "1"))
                    elif what == "agent" and len(parts) == 6:
                        self._json(v.agent_view(parts[4], parts[5], tick))
                    elif what == "events":
                        self._json(
                            v.events(
                                q.get("society") or None,
                                int(q.get("after", 0)),
                                min(1000, int(q.get("limit", 200))),
                                include_quiet=q.get("quiet") == "1",
                                agent=q.get("agent") or None,
                                before_seq=int(q["before"]) if q.get("before") else None,
                                upto_tick=int(q["upto"]) if q.get("upto") not in (None, "") else None,
                            )
                        )
                    elif what == "stats":
                        self._json(v.stats())
                    elif what == "inference":
                        self._json(
                            v.inference(
                                q.get("society") or None,
                                q.get("agent") or None,
                                min(200, int(q.get("limit", 50))),
                                upto_tick=int(q["upto"]) if q.get("upto") not in (None, "") else None,
                            )
                        )
                    elif what == "stream":
                        self._stream(v, int(q.get("after", 0)))
                    else:
                        self._json({"error": "not found"}, 404)
                    return
                self._json({"error": "not found"}, 404)
            except NoCheckpoint as exc:
                self._json({"error": str(exc)}, 409)
            except KeyError:
                self._json({"error": "unknown run"}, 404)
            except (ValueError, TypeError) as exc:
                self._json({"error": str(exc)[:200]}, 400)
            except (BrokenPipeError, ConnectionResetError):
                return

        def _stream(self, v: RunView, after: int) -> None:
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "keep-alive")
            self.end_headers()
            last = after or v.last_seq()
            try:
                while True:
                    ov = v.overview(researcher=app.researcher)
                    evs = v.events(None, last, 300)
                    if evs:
                        last = evs[-1]["seq"]
                    payload = json.dumps({"overview": ov, "events": evs, "max_tick": v.max_tick()}, default=str)
                    self.wfile.write(f"data: {payload}\n\n".encode())
                    self.wfile.flush()
                    time.sleep(2.0)
            except (BrokenPipeError, ConnectionResetError, OSError):
                return

        def _stream_v3(self, v: V3RunView, after: int) -> None:
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "keep-alive")
            self.end_headers()
            last = after or v.last_seq()
            try:
                while True:
                    evs = v.after(last, 300)
                    if evs:
                        last = evs[-1]["seq"]
                    payload = json.dumps({"status": v.status(), "events": evs}, default=str)
                    self.wfile.write(f"data: {payload}\n\n".encode())
                    self.wfile.flush()
                    time.sleep(2.0)
            except (BrokenPipeError, ConnectionResetError, OSError):
                return

        # -- POST ----------------------------------------------------------------------------------
        def do_POST(self) -> None:
            origin = self.headers.get("Origin")
            origin_host = urlparse(origin).hostname if origin else None
            if (
                not self._host_ok()
                or self.headers.get("X-Ethosutra-Control") != "1"
                or (origin is not None and origin_host not in ("127.0.0.1", "localhost", "::1"))
            ):
                self._json({"error": "refused"}, 403)
                return
            parts = [p for p in urlparse(self.path).path.split("/") if p]
            is_v3 = len(parts) == 5 and parts[:3] == ["api", "v3", "run"] and parts[4] == "control"
            if not is_v3 and (len(parts) != 4 or parts[:2] != ["api", "run"] or parts[3] != "control"):
                self._json({"error": "not found"}, 404)
                return
            try:
                n = min(4096, int(self.headers.get("Content-Length") or 0))
                body = json.loads(self.rfile.read(n) or b"{}")
                if is_v3:
                    self._json(app.v3.control(parts[3], str(body.get("command"))))
                else:
                    self._json(app.control(parts[2], str(body.get("command"))))
            except PermissionError as exc:
                self._json({"error": str(exc)}, 403)
            except KeyError:
                self._json({"error": "unknown run"}, 404)
            except (ValueError, json.JSONDecodeError) as exc:
                self._json({"error": str(exc)[:200]}, 400)

    return Handler


class _LiveServer(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request: Any, client_address: Any) -> None:
        if isinstance(sys.exc_info()[1], (ConnectionResetError, ConnectionAbortedError, BrokenPipeError)):
            return  # the browser closed the connection (tab closed, stream reconnecting): not a server error
        super().handle_error(request, client_address)


def make_server(runs_root: Path, port: int, *, replay_only: bool = False) -> ThreadingHTTPServer:
    app = LiveApp(runs_root, replay_only=replay_only)
    return _LiveServer(("127.0.0.1", port), make_handler(app))


def initial_route(runs_root: Path, run: str | None) -> str:
    """The dashboard route of a run: ``#/run/<dir>`` for a V2 universe, ``#/v3/<id>`` for a V3 run."""
    if not run:
        return ""
    if not (runs_root / run).is_dir() and (runs_root / "v3" / run / "archive.sqlite").is_file():
        return f"#/v3/{quote(run)}"
    return f"#/run/{quote(run)}"


def serve(
    runs_root: Path,
    *,
    port: int = 8765,
    initial_run: str | None = None,
    open_browser: bool = False,
    replay_only: bool = False,
) -> None:
    srv = make_server(runs_root, port, replay_only=replay_only)
    url = f"http://127.0.0.1:{port}/" + initial_route(runs_root, initial_run)
    print(f"Ethosutra Live on {url}  ({'replay only' if replay_only else 'live'}; Ctrl+C to stop)", flush=True)
    if open_browser:
        webbrowser.open(url)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


_FALLBACK_PAGE = """<!doctype html><meta charset="utf-8"><title>Ethosutra Live</title>
<body style="font-family:system-ui;background:#0e1116;color:#d8dee9;padding:2rem">
<h1>Ethosutra Live</h1><p>The dashboard frontend has not been built. Run <code>npm install</code> and
<code>npm run build</code> in <code>web/</code>, or use the JSON API under <a style="color:#88c0d0"
href="/api/runs">/api/runs</a>.</p></body>"""
