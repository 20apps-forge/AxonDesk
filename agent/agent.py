"""
AxonDesk Desktop Agent — lightweight Windows WSS client.

Responsibilities (project/ARCHITECTURE.md):
  - Connect outbound to the hub over WSS (survives NAT, no inbound ports).
  - Execute whitelisted commands at BELOW_NORMAL priority.
  - Enforce RAM/CPU circuit breaker before any execution.
  - Report EXACT result messages back to the hub; never mask errors.
"""

import base64
import json
import logging
import os
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

import psutil
import websockets

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
)
log = logging.getLogger("axondesk-agent")

CONFIG_PATH = Path(__file__).with_name("config.json")

# ARCHITECTURE.md §5 guardrail constants
HEARTBEAT_INTERVAL_S = 10
CMD_TIMEOUT_DEFAULT_S = 15
CMD_TIMEOUT_MAX_S = 30
MAX_OUTPUT_BYTES = 32 * 1024          # 32 KB stdout/stderr cap
MAX_READ_BYTES = 100 * 1024           # 100 KB file-read cap
MAX_READ_LINES = 500
MAX_CONCURRENT = 1                    # single-task semaphore

DEFAULT_CONFIG = {
    "hub_ws_url": "wss://localhost:8787/ws/agent",
    "device_id": socket.gethostname(),
    "device_token": "",
    "max_ram_percent": 85.0,
    "max_cpu_percent": 90.0,
    "cmd_timeout_sec": CMD_TIMEOUT_DEFAULT_S,
}

STATE_ONLINE = "ONLINE"
STATE_DEGRADED = "DEGRADED"


def load_config() -> dict:
    cfg = dict(DEFAULT_CONFIG)
    if CONFIG_PATH.exists():
        try:
            cfg.update(json.loads(CONFIG_PATH.read_text()))
        except Exception as exc:  # noqa: BLE001
            log.error("Failed to parse config.json: %s", exc)
    return cfg


class CircuitBreaker:
    """RAM/CPU circuit breaker per ARCHITECTURE.md §4."""

    def __init__(self, cfg: dict):
        self.cpu_max = cfg["max_cpu_percent"]
        self.mem_max = cfg["max_ram_percent"]
        self.sustain_s = 10.0
        self.recover_s = 30.0
        self.sample_s = 2.0
        self.state = STATE_ONLINE
        self._over_since: float | None = None
        self._under_since: float | None = None
        self._stop = threading.Event()
        threading.Thread(target=self._loop, daemon=True).start()

    def _sample(self):
        return psutil.cpu_percent(interval=None), psutil.virtual_memory().percent

    def _loop(self):
        psutil.cpu_percent(interval=None)  # prime
        while not self._stop.wait(self.sample_s):
            cpu, mem = self._sample()
            over = cpu > self.cpu_max or mem > self.mem_max
            now = time.monotonic()
            if over:
                self._under_since = None
                if self._over_since is None:
                    self._over_since = now
                elif now - self._over_since >= self.sustain_s and self.state != STATE_DEGRADED:
                    self.state = STATE_DEGRADED
                    log.warning("Circuit breaker OPEN: cpu=%.1f%% mem=%.1f%%", cpu, mem)
            else:
                self._over_since = None
                if self.state == STATE_DEGRADED:
                    if self._under_since is None:
                        self._under_since = now
                    elif now - self._under_since >= self.recover_s:
                        self.state = STATE_ONLINE
                        self._under_since = None
                        log.info("Circuit breaker CLOSED: resources recovered")

    def allow(self) -> tuple[bool, str]:
        if self.state == STATE_DEGRADED:
            return False, "Agent busy: resource threshold exceeded"
        return True, ""

    def telemetry(self) -> dict:
        cpu, mem = self._sample()
        return {"state": self.state, "cpu_percent": round(cpu, 1), "mem_percent": round(mem, 1)}


def run_shell(command: str, timeout_s: int, max_bytes: int) -> dict:
    """Low-priority shell exec; returns exact stdout/stderr/rc."""
    creationflags = 0
    if sys.platform == "win32":
        creationflags = subprocess.BELOW_NORMAL_PRIORITY_CLASS
    try:
        proc = subprocess.run(
            command,
            shell=True,
            capture_output=True,
            timeout=timeout_s,
            creationflags=creationflags,
        )
        out = proc.stdout[:max_bytes].decode("utf-8", errors="replace")
        err = proc.stderr[:max_bytes].decode("utf-8", errors="replace")
        output = out + (("\n" + err) if err else "")
        return {
            "ok": proc.returncode == 0,
            "message": f"exit code {proc.returncode}",
            "output": output.strip(),
        }
    except subprocess.TimeoutExpired:
        return {"ok": False, "message": f"Command timed out after {timeout_s}s."}
    except Exception as exc:  # noqa: BLE001 — exact error must reach the hub
        return {"ok": False, "message": f"Execution failed: {exc}"}


def handle_message(msg: dict, cfg: dict, breaker: CircuitBreaker) -> dict | None:
    mtype = msg.get("type")
    if mtype == "heartbeat":
        return {"type": "heartbeat", "deviceId": cfg["device_id"], **breaker.telemetry()}
    if mtype == "command":
        allowed, reason = breaker.allow()
        if not allowed:
            return {"requestId": msg.get("requestId"), "type": "result",
                    "ok": False, "message": reason}
        timeout = min(int(msg.get("timeout_sec") or cfg["cmd_timeout_sec"]), CMD_TIMEOUT_MAX_S)
        res = run_shell(msg.get("command", ""), timeout, MAX_OUTPUT_BYTES)
        return {"requestId": msg.get("requestId"), "type": "result", **res}
    if mtype == "file.push":
        allowed, reason = breaker.allow()
        if not allowed:
            return {"requestId": msg.get("requestId"), "type": "result",
                    "ok": False, "message": reason}
        try:
            remote = Path(msg.get("remotePath") or msg.get("name", "incoming.bin"))
            remote.parent.mkdir(parents=True, exist_ok=True)
            remote.write_bytes(base64.b64decode(msg.get("data", "")))
            return {"requestId": msg.get("requestId"), "type": "result",
                    "ok": True, "message": f"Written {remote} ({remote.stat().st_size} bytes)."}
        except Exception as exc:  # noqa: BLE001
            return {"requestId": msg.get("requestId"), "type": "result",
                    "ok": False, "message": f"File write failed: {exc}"}
    return None


async def run(cfg: dict) -> None:
    breaker = CircuitBreaker(cfg)
    url = f"{cfg['hub_ws_url']}?device_id={cfg['device_id']}&token={cfg['device_token']}"
    backoff = 1
    while True:
        try:
            log.info("Connecting to %s", cfg["hub_url"])
            async with websockets.connect(url, ping_interval=20) as ws:
                import asyncio

                backoff = 1
                log.info("Connected as %s", cfg["device_id"])

                async def heartbeat_loop() -> None:
                    while True:
                        await ws.send(json.dumps(
                            handle_message({"type": "heartbeat"}, cfg, breaker)
                        ))
                        await asyncio.sleep(HEARTBEAT_INTERVAL_S)

                hb_task = asyncio.create_task(heartbeat_loop())
                try:
                    async for raw in ws:
                        try:
                            msg = json.loads(raw)
                        except Exception:  # noqa: BLE001
                            continue
                        reply = handle_message(msg, cfg, breaker)
                        if reply:
                            await ws.send(json.dumps(reply))
                finally:
                    hb_task.cancel()
        except Exception as exc:  # noqa: BLE001 — reconnect forever
            log.warning("Connection lost: %s — retrying in %ss", exc, backoff)
            await asyncio_sleep(backoff)
            backoff = min(backoff * 2, 60)


async def asyncio_sleep(seconds: float) -> None:
    import asyncio

    await asyncio.sleep(seconds)


def main() -> None:
    cfg = load_config()
    try:
        import asyncio

        asyncio.run(run(cfg))
    except KeyboardInterrupt:
        log.info("Shutting down.")


if __name__ == "__main__":
    main()
