"""
AxonDesk Desktop Agent — lightweight Windows WSS client (agent/agent.py).

Responsibilities (project/ARCHITECTURE.md & hub/do-worker/src/index.ts):
  - Resolve config.json next to executable/script; generate template if missing.
  - Connect outbound to hub_ws_url with ?device_id=...&token=... and send auth frame.
  - Stream 10s heartbeats with live CPU/RAM telemetry & agent_state.
  - Route tool_request, file_chunk, and control frames without blocking heartbeats.
  - Auto-reconnect with exponential backoff (1s -> 2s -> 4s -> 8s -> max 30s).
"""

from __future__ import annotations

import asyncio
import json
import logging
import platform
import socket
import sys
from pathlib import Path
from typing import Awaitable, Callable
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

AGENT_DIR = Path(__file__).resolve().parent
if str(AGENT_DIR) not in sys.path:
    sys.path.insert(0, str(AGENT_DIR))

from guardrails import HardwareGuardrails, sample_system_resources
from tools import ToolExecutor
from tray import AgentTray

try:
    import websockets  # type: ignore
except ImportError:  # pragma: no cover - allows unit testing without websockets installed
    websockets = None  # type: ignore

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
)
log = logging.getLogger("axondesk-agent")

AGENT_VERSION = "1.0.0"
HEARTBEAT_INTERVAL_SEC = 10
BACKOFF_INITIAL_SEC = 1
BACKOFF_MAX_SEC = 30
PAUSED_ERROR = "AgentPaused: Remote execution is paused from AxonDesk Hub."

DEFAULT_CONFIG: dict = {
    "hub_ws_url": "wss://pc.sotflo.com/ws/agent",
    "device_id": socket.gethostname(),
    "device_token": "change-me",
    "max_ram_percent": 85,
    "max_cpu_percent": 90,
    "cmd_timeout_sec": 15,
    "allowed_directories": [],
}


def resolve_app_dir() -> Path:
    """Resolve directory containing AxonDesk.exe (frozen/Nuitka) or agent.py."""
    if getattr(sys, "frozen", False) or "__compiled__" in globals():
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent


def load_or_init_config(base_dir: Path | None = None) -> tuple[dict, Path, bool]:
    """
    Load config.json from base_dir. If missing, create a template from
    config.example.json (or DEFAULT_CONFIG) and return (cfg, config_path, created).
    """
    target_dir = base_dir or resolve_app_dir()
    config_path = target_dir / "config.json"
    example_path = target_dir / "config.example.json"
    created = False

    if not config_path.exists():
        template = dict(DEFAULT_CONFIG)
        if example_path.exists():
            try:
                loaded_ex = json.loads(example_path.read_text(encoding="utf-8"))
                if isinstance(loaded_ex, dict):
                    template.update(loaded_ex)
            except Exception as exc:  # noqa: BLE001
                log.warning("Could not read %s: %s", example_path, exc)
        config_path.write_text(json.dumps(template, indent=2) + "\n", encoding="utf-8")
        created = True
        log.info(
            "Created template config at %s. Set hub_ws_url, device_id, and device_token, then restart AxonDesk.",
            config_path,
        )

    cfg = dict(DEFAULT_CONFIG)
    try:
        raw = json.loads(config_path.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            cfg.update(raw)
    except Exception as exc:  # noqa: BLE001
        log.error("Failed to parse %s: %s", config_path, exc)

    return cfg, config_path, created


class AxonAgent:
    """Core asyncio WSS agent with heartbeat, control state, and tool execution."""

    def __init__(self, cfg: dict, config_path: Path | None = None) -> None:
        self.cfg = cfg
        self.config_path = config_path or (resolve_app_dir() / "config.json")
        self.guardrails = HardwareGuardrails(cfg)
        self.tools = ToolExecutor(cfg, self.guardrails)
        self.paused = False
        self.stopping = False
        self._ws = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self._sleep_task: asyncio.Task | None = None
        self._backoff = BACKOFF_INITIAL_SEC
        self._send_lock: asyncio.Lock | None = None
        self._active_tasks: set[asyncio.Task] = set()
        self.tray = AgentTray(
            config_path=self.config_path,
            on_toggle_pause=self.toggle_pause,
            on_quit=self.request_stop,
        )

    async def send_heartbeat_now(self) -> bool:
        ws = self._ws
        if ws is None:
            return False
        try:
            await ws.send(json.dumps(self.build_heartbeat_payload()))
            return True
        except Exception:
            return False

    def _schedule_heartbeat(self) -> None:
        if self._ws is None:
            return
        loop = self._loop
        if loop is not None and loop.is_running():
            try:
                loop.call_soon_threadsafe(lambda: loop.create_task(self.send_heartbeat_now()))
                return
            except RuntimeError:
                pass
        try:
            running = asyncio.get_running_loop()
            running.create_task(self.send_heartbeat_now())
        except RuntimeError:
            pass

    def set_paused(self, paused: bool, notify_hub: bool = True) -> None:
        self.paused = bool(paused)
        self.tray.set_status("paused" if self.paused else "connected")
        log.info("Agent state changed: %s", "paused" if self.paused else "online")
        if notify_hub:
            self._schedule_heartbeat()

    def toggle_pause(self) -> bool:
        self.set_paused(not self.paused, notify_hub=True)
        return self.paused

    def request_stop(self) -> None:
        self.stopping = True

        def _stop_on_loop(target_loop: asyncio.AbstractEventLoop) -> None:
            ws = self._ws
            if ws is not None:
                target_loop.create_task(ws.close())
            sleep_task = self._sleep_task
            if sleep_task is not None and not sleep_task.done():
                sleep_task.cancel()

        loop = self._loop
        if loop is not None and loop.is_running():
            try:
                loop.call_soon_threadsafe(_stop_on_loop, loop)
                return
            except RuntimeError:
                pass

        try:
            running = asyncio.get_running_loop()
            _stop_on_loop(running)
        except RuntimeError:
            pass

    async def _sleep_backoff(self, delay: float) -> None:
        sleep_task = asyncio.create_task(asyncio.sleep(delay))
        self._sleep_task = sleep_task
        try:
            await sleep_task
        except asyncio.CancelledError:
            if not self.stopping:
                raise
        finally:
            if self._sleep_task is sleep_task:
                self._sleep_task = None

    def current_agent_state(self) -> str:
        if self.paused:
            return "paused"
        ok, _, _ = self.guardrails.breaker.check()
        return "online" if ok else "degraded"

    def build_ws_url(self) -> str:
        base = str(self.cfg.get("hub_ws_url") or DEFAULT_CONFIG["hub_ws_url"]).strip()
        parsed = urlparse(base)
        query = dict(parse_qsl(parsed.query))
        query["device_id"] = str(self.cfg.get("device_id") or "")
        query["token"] = str(self.cfg.get("device_token") or "")
        return urlunparse(parsed._replace(query=urlencode(query)))

    def build_auth_payload(self) -> dict:
        return {
            "type": "auth",
            "device_id": str(self.cfg.get("device_id") or ""),
            "token": str(self.cfg.get("device_token") or ""),
            "name": str(self.cfg.get("device_name") or socket.gethostname()),
            "os_info": f"{platform.system()} {platform.release()}",
            "agent_version": AGENT_VERSION,
        }

    def build_heartbeat_payload(self) -> dict:
        sample = sample_system_resources()
        return {
            "type": "heartbeat",
            "device_id": str(self.cfg.get("device_id") or ""),
            "cpu_percent": sample["cpu_percent"],
            "ram_percent": sample["ram_percent"],
            "ram_used_mb": sample["ram_used_mb"],
            "ram_total_mb": sample["ram_total_mb"],
            "paused": self.paused,
            "agent_state": self.current_agent_state(),
        }

    async def handle_incoming(
        self,
        msg: dict,
        send_fn: Callable[[dict], Awaitable[None]],
    ) -> None:
        mtype = str(msg.get("type") or "")

        if mtype == "auth_ok":
            self._backoff = BACKOFF_INITIAL_SEC
            if "paused" in msg:
                self.set_paused(bool(msg["paused"]), notify_hub=False)
            else:
                self.tray.set_status("paused" if self.paused else "connected")
            if isinstance(msg.get("guardrails"), dict):
                gr = msg["guardrails"]
                self.guardrails.update_limits(
                    max_ram_percent=gr.get("max_ram_percent"),
                    max_cpu_percent=gr.get("max_cpu_percent"),
                    default_timeout_sec=gr.get("default_timeout_sec"),
                )
            log.info("Authenticated as device '%s'", msg.get("device_id") or self.cfg.get("device_id"))
            return

        if mtype == "auth_failed":
            log.error("Hub rejected authentication: %s", msg.get("message") or "Unknown error")
            if self._ws is not None:
                await self._ws.close()
            return

        if mtype == "control":
            action = str(msg.get("action") or "").lower()
            if action == "pause":
                self.set_paused(True, notify_hub=False)
            elif action == "resume":
                self.set_paused(False, notify_hub=False)
            elif action in ("disconnect", "kill"):
                log.warning("Received '%s' control command from Hub; pausing and reconnecting.", action)
                self.set_paused(True, notify_hub=False)
                if self._ws is not None:
                    await self._ws.close()
            elif action in ("shutdown", "terminate"):
                log.warning("Received '%s' shutdown command from Hub.", action)
                self.request_stop()
            elif action == "update_guardrails":
                payload = msg.get("guardrails") if isinstance(msg.get("guardrails"), dict) else msg
                updated = self.guardrails.update_limits(
                    max_ram_percent=payload.get("max_ram_percent"),
                    max_cpu_percent=payload.get("max_cpu_percent"),
                    default_timeout_sec=payload.get("default_timeout_sec"),
                )
                log.info("Updated guardrails from Hub: %s", updated)
            return

        if mtype == "tool_request":
            request_id = str(msg.get("request_id") or msg.get("requestId") or "")
            if self.paused:
                await send_fn(
                    {
                        "type": "tool_response",
                        "request_id": request_id,
                        "ok": False,
                        "message": PAUSED_ERROR,
                        "result": None,
                        "error": PAUSED_ERROR,
                    }
                )
                return

            response = await self.tools.handle_tool_request(
                msg,
                agent_state=self.current_agent_state(),
                paused=self.paused,
            )
            await send_fn(response)
            return

        if mtype == "file_chunk":
            transfer_id = str(msg.get("transfer_id") or "")
            try:
                seq = int(msg.get("seq") or 0)
            except (TypeError, ValueError):
                seq = 0
            request_id = str(msg.get("request_id") or f"{transfer_id}:{seq}")
            if self.paused:
                await send_fn(
                    {
                        "type": "file_chunk_ack",
                        "request_id": request_id,
                        "transfer_id": transfer_id,
                        "seq": seq,
                        "ok": False,
                        "message": PAUSED_ERROR,
                        "result": None,
                        "error": PAUSED_ERROR,
                    }
                )
                return

            ack = await self.tools.handle_file_chunk_async(msg)
            await send_fn(ack)

    async def _send_json(self, ws, payload: dict) -> None:
        if self._send_lock is None:
            self._send_lock = asyncio.Lock()
        async with self._send_lock:
            await ws.send(json.dumps(payload))

    def _spawn_message_task(self, msg: dict, ws) -> None:
        async def _runner() -> None:
            try:
                await self.handle_incoming(msg, lambda payload: self._send_json(ws, payload))
            except Exception as exc:  # noqa: BLE001
                log.error("Failed handling frame %s: %s", msg.get("type"), exc)

        task = asyncio.create_task(_runner())
        self._active_tasks.add(task)
        task.add_done_callback(self._active_tasks.discard)

    async def run(self) -> None:
        if websockets is None:
            raise RuntimeError("Missing 'websockets' dependency. Run: pip install -r requirements.txt")

        token = str(self.cfg.get("device_token") or "").strip()
        if not token or token == "change-me":
            log.warning(
                "device_token is not configured in %s. Edit config.json and set valid credentials.",
                self.config_path,
            )

        self._loop = asyncio.get_running_loop()
        self.tray.start()
        self._backoff = BACKOFF_INITIAL_SEC
        self._send_lock = asyncio.Lock()

        try:
            while not self.stopping:
                ws_url = self.build_ws_url()
                self.tray.set_status("paused" if self.paused else "reconnecting")
                clean_close_info: str | None = None
                try:
                    log.info("Connecting to %s", self.cfg.get("hub_ws_url"))
                    async with websockets.connect(ws_url, ping_interval=20, ping_timeout=20) as ws:
                        self._ws = ws
                        if self.stopping:
                            self._ws = None
                            break
                        await self._send_json(ws, self.build_auth_payload())


                        async def heartbeat_loop() -> None:
                            try:
                                while not self.stopping:
                                    await asyncio.sleep(HEARTBEAT_INTERVAL_SEC)
                                    await self._send_json(ws, self.build_heartbeat_payload())
                            except asyncio.CancelledError:
                                raise
                            except Exception as exc:  # noqa: BLE001
                                log.warning("Heartbeat loop failed (%s); closing WebSocket to reconnect.", exc)
                                try:
                                    await ws.close()
                                except Exception:
                                    pass

                        hb_task = asyncio.create_task(heartbeat_loop())
                        try:
                            async for raw in ws:
                                if self.stopping:
                                    break
                                try:
                                    msg = json.loads(raw)
                                except Exception:
                                    continue
                                if isinstance(msg, dict):
                                    self._spawn_message_task(msg, ws)
                        finally:
                            hb_task.cancel()
                            try:
                                await hb_task
                            except asyncio.CancelledError:
                                pass
                            self._ws = None
                        close_code = getattr(ws, "close_code", None)
                        close_reason = getattr(ws, "close_reason", None)
                        clean_close_info = (
                            f"code={close_code} reason={close_reason or 'normal'}"
                            if close_code is not None
                            else "closed cleanly"
                        )
                except asyncio.CancelledError:
                    break
                except Exception as exc:  # noqa: BLE001
                    if self.stopping:
                        break
                    self.tray.set_status("paused" if self.paused else "reconnecting")
                    log.warning("WebSocket disconnected (%s); reconnecting in %ss", exc, self._backoff)
                    await self._sleep_backoff(self._backoff)
                    self._backoff = min(self._backoff * 2, BACKOFF_MAX_SEC)
                    continue

                if self.stopping:
                    break
                self.tray.set_status("paused" if self.paused else "reconnecting")
                log.warning(
                    "WebSocket closed (%s); reconnecting in %ss",
                    clean_close_info or "closed cleanly",
                    self._backoff,
                )
                await self._sleep_backoff(self._backoff)
                self._backoff = min(self._backoff * 2, BACKOFF_MAX_SEC)
        finally:
            self._sleep_task = None
            for task in list(self._active_tasks):
                task.cancel()
            self._loop = None
            self.tray.stop()


def main() -> None:
    cfg, config_path, _ = load_or_init_config()
    agent = AxonAgent(cfg, config_path=config_path)
    try:
        asyncio.run(agent.run())
    except KeyboardInterrupt:
        log.info("AxonDesk Agent stopped.")


if __name__ == "__main__":
    main()
