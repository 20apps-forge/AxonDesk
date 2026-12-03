"""
AxonDesk 5-Layer Hardware Guardrails (agent/guardrails.py).

Layers enforced:
1. Pre-execution RAM & CPU circuit breaker (psutil, with POSIX /proc fallback).
2. Low Windows process priority (BELOW_NORMAL_PRIORITY_CLASS | CREATE_NO_WINDOW).
3. Single-task concurrency queue (asyncio.Semaphore(1)).
4. Hard timeout (default 15s, max 30s) + full process-tree kill (taskkill /T /F).
5. Strict output (32 KB) and file-read (100 KB / 500 lines) caps.
"""

from __future__ import annotations

import asyncio
import os
import signal
import subprocess
import time
from pathlib import Path

try:
    import psutil  # type: ignore
except ImportError:  # pragma: no cover - fallback for minimal Python test envs
    psutil = None  # type: ignore

DEFAULT_MAX_RAM_PERCENT = 85.0
DEFAULT_MAX_CPU_PERCENT = 90.0
DEFAULT_CMD_TIMEOUT_SEC = 15
MAX_CMD_TIMEOUT_SEC = 30
MAX_OUTPUT_BYTES = 32 * 1024       # 32 KB combined stdout + stderr cap
MAX_READ_BYTES = 100 * 1024        # 100 KB file-read cap
MAX_READ_LINES = 500
MAX_CONCURRENT_TASKS = 1
TRUNCATE_MARKER = "\n[Output truncated at 32 KB]"

if psutil is not None:
    try:
        psutil.cpu_percent(interval=None)
    except Exception:
        pass


def _linux_fallback_resources() -> dict:
    ram_total_mb = 0.0
    ram_used_mb = 0.0
    ram_percent = 0.0
    meminfo = Path("/proc/meminfo")
    if meminfo.exists():
        info: dict[str, int] = {}
        for line in meminfo.read_text(encoding="utf-8", errors="ignore").splitlines():
            parts = line.split(":", 1)
            if len(parts) == 2:
                nums = parts[1].strip().split()
                if nums and nums[0].isdigit():
                    info[parts[0]] = int(nums[0])
        total_kb = info.get("MemTotal", 0)
        avail_kb = info.get("MemAvailable", info.get("MemFree", 0))
        if total_kb > 0:
            used_kb = max(total_kb - avail_kb, 0)
            ram_total_mb = round(total_kb / 1024.0, 1)
            ram_used_mb = round(used_kb / 1024.0, 1)
            ram_percent = round((used_kb / total_kb) * 100.0, 1)

    cpu_percent = 0.0
    try:
        load1 = os.getloadavg()[0]
        cores = os.cpu_count() or 1
        cpu_percent = round(min(100.0, (load1 / cores) * 100.0), 1)
    except (AttributeError, OSError):
        cpu_percent = 0.0

    return {
        "cpu_percent": cpu_percent,
        "ram_percent": ram_percent,
        "ram_used_mb": ram_used_mb,
        "ram_total_mb": ram_total_mb,
    }


_CPU_SAMPLE_WINDOW_SEC = 2.0
_LAST_CPU_SAMPLE_AT = 0.0
_LAST_CPU_PERCENT: float | None = None
_LAST_PSUTIL_OBJ: object | None = None

CIRCUIT_BREAKER_SUSTAINED_SEC = 10.0
CIRCUIT_COOLDOWN_SEC = 30.0


def sample_system_resources(refresh: bool = False) -> dict:
    """Measure current CPU and RAM usage with a 2s non-blocking cache window."""
    global _LAST_CPU_SAMPLE_AT, _LAST_CPU_PERCENT, _LAST_PSUTIL_OBJ

    if psutil is not None:
        vm = psutil.virtual_memory()
        now = time.monotonic()
        same_psutil = _LAST_PSUTIL_OBJ is psutil
        if (
            not refresh
            and same_psutil
            and _LAST_CPU_PERCENT is not None
            and (now - _LAST_CPU_SAMPLE_AT) < _CPU_SAMPLE_WINDOW_SEC
        ):
            cpu = _LAST_CPU_PERCENT
        else:
            try:
                cpu = float(psutil.cpu_percent(interval=None))
            except TypeError:
                cpu = float(psutil.cpu_percent())
            _LAST_PSUTIL_OBJ = psutil
            _LAST_CPU_SAMPLE_AT = now
            _LAST_CPU_PERCENT = cpu

        return {
            "cpu_percent": round(cpu, 1),
            "ram_percent": round(float(vm.percent), 1),
            "ram_used_mb": round(float(vm.used) / (1024.0 * 1024.0), 1),
            "ram_total_mb": round(float(vm.total) / (1024.0 * 1024.0), 1),
        }
    return _linux_fallback_resources()


def truncate_output(
    stdout: str,
    stderr: str,
    max_bytes: int = MAX_OUTPUT_BYTES,
) -> tuple[str, str, bool]:
    """Enforce a strict combined byte cap across stdout and stderr."""
    out_bytes = stdout.encode("utf-8", errors="replace")
    err_bytes = stderr.encode("utf-8", errors="replace")
    total_len = len(out_bytes) + len(err_bytes)
    if total_len <= max_bytes:
        return stdout, stderr, False

    marker_bytes = TRUNCATE_MARKER.encode("utf-8")
    budget = max(0, max_bytes - len(marker_bytes))

    if len(out_bytes) >= budget:
        trimmed_out = out_bytes[:budget].decode("utf-8", errors="ignore") + TRUNCATE_MARKER
        return trimmed_out, "", True

    remaining = budget - len(out_bytes)
    trimmed_err = err_bytes[:remaining].decode("utf-8", errors="ignore") + TRUNCATE_MARKER
    return stdout, trimmed_err, True


def kill_process_tree(pid: int) -> None:
    """Terminate a process and all descendant processes cleanly."""
    if pid <= 0:
        return

    if os.name == "nt":
        try:
            subprocess.run(
                ["taskkill", "/PID", str(pid), "/T", "/F"],
                capture_output=True,
                check=False,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except Exception:
            pass

    if psutil is not None:
        try:
            parent = psutil.Process(pid)
            children = parent.children(recursive=True)
            for child in children:
                try:
                    child.kill()
                except Exception:
                    pass
            try:
                parent.kill()
            except Exception:
                pass
            psutil.wait_procs(children + [parent], timeout=2)
            return
        except Exception:
            pass

    if os.name != "nt":
        try:
            pgid = os.getpgid(pid)
            os.killpg(pgid, signal.SIGKILL)
        except Exception:
            try:
                os.kill(pid, signal.SIGKILL)
            except Exception:
                pass


class CircuitBreaker:
    """
    Pre-execution RAM & CPU threshold guard with sustained-breach latching
    (10s continuous threshold breach -> 30s healthy cooldown before auto-recovery).
    """

    def __init__(
        self,
        max_ram_percent: float = DEFAULT_MAX_RAM_PERCENT,
        max_cpu_percent: float = DEFAULT_MAX_CPU_PERCENT,
        sustained_sec: float = CIRCUIT_BREAKER_SUSTAINED_SEC,
        cooldown_sec: float = CIRCUIT_COOLDOWN_SEC,
        require_sustained: bool = False,
    ) -> None:
        self.max_ram_percent = float(max_ram_percent)
        self.max_cpu_percent = float(max_cpu_percent)
        self.sustained_sec = max(0.0, float(sustained_sec))
        self.cooldown_sec = max(0.0, float(cooldown_sec))
        self.require_sustained = bool(require_sustained)
        self._breach_started_at: float | None = None
        self._tripped: bool = False
        self._tripped_at: float | None = None
        self._healthy_since: float | None = None
        self._degraded_until: float = 0.0

    @property
    def tripped(self) -> bool:
        return self._tripped

    def reset_trip(self) -> None:
        self._breach_started_at = None
        self._tripped = False
        self._tripped_at = None
        self._healthy_since = None
        self._degraded_until = 0.0

    def check(self, now: float | None = None) -> tuple[bool, str, dict]:
        current = time.monotonic() if now is None else float(now)
        sample = sample_system_resources()
        ram = float(sample["ram_percent"])
        cpu = float(sample["cpu_percent"])
        over_limit = ram > self.max_ram_percent or cpu > self.max_cpu_percent

        if over_limit:
            self._healthy_since = None
            if self._breach_started_at is None:
                self._breach_started_at = current
            breach_duration = current - self._breach_started_at
            if breach_duration >= self.sustained_sec:
                self._tripped = True
                self._tripped_at = current
                self._degraded_until = current + self.cooldown_sec

            if self._tripped or not self.require_sustained:
                msg = (
                    f"CircuitBreakerTriggered: System RAM at {ram:.1f}% "
                    f"(limit {self.max_ram_percent:.1f}%) or CPU at {cpu:.1f}% "
                    f"(limit {self.max_cpu_percent:.1f}%). Task aborted to prevent system freeze."
                )
                return False, msg, sample
            return True, "", sample

        # Below threshold: clear short transient breach if not tripped
        self._breach_started_at = None
        if self._tripped:
            if self._healthy_since is None:
                self._healthy_since = current
                self._degraded_until = current + self.cooldown_sec
            if (current - self._healthy_since) >= self.cooldown_sec:
                self.reset_trip()
                return True, "", sample
            remaining = max(0.1, self._degraded_until - current)
            msg = (
                f"CircuitBreakerTriggered: Agent busy: resource threshold exceeded "
                f"(cooldown {remaining:.1f}s remaining; System RAM at {ram:.1f}%, CPU at {cpu:.1f}%)."
            )
            return False, msg, sample

        return True, "", sample


class HardwareGuardrails:
    """Applies all 5 hardware guardrail layers to command execution."""

    def __init__(self, cfg: dict | None = None) -> None:
        cfg = cfg or {}
        self.breaker = CircuitBreaker(
            max_ram_percent=float(cfg.get("max_ram_percent", DEFAULT_MAX_RAM_PERCENT)),
            max_cpu_percent=float(cfg.get("max_cpu_percent", DEFAULT_MAX_CPU_PERCENT)),
            sustained_sec=float(cfg.get("circuit_sustained_sec", CIRCUIT_BREAKER_SUSTAINED_SEC)),
            cooldown_sec=float(cfg.get("circuit_cooldown_sec", CIRCUIT_COOLDOWN_SEC)),
            require_sustained=bool(cfg.get("circuit_require_sustained", False)),
        )
        self.default_timeout_sec = self.clamp_timeout(
            cfg.get("cmd_timeout_sec", DEFAULT_CMD_TIMEOUT_SEC),
            fallback=DEFAULT_CMD_TIMEOUT_SEC,
        )
        self.semaphore = asyncio.Semaphore(MAX_CONCURRENT_TASKS)

    @staticmethod
    def clamp_timeout(raw: int | float | None, fallback: int = DEFAULT_CMD_TIMEOUT_SEC) -> int:
        try:
            val = int(raw) if raw is not None else fallback
        except (TypeError, ValueError):
            val = fallback
        return max(1, min(val, MAX_CMD_TIMEOUT_SEC))

    def update_limits(
        self,
        max_ram_percent: float | int | None = None,
        max_cpu_percent: float | int | None = None,
        default_timeout_sec: float | int | None = None,
    ) -> dict:
        if max_ram_percent is not None:
            try:
                ram = float(max_ram_percent)
                self.breaker.max_ram_percent = max(50.0, min(ram, 99.0))
            except (TypeError, ValueError):
                pass

        if max_cpu_percent is not None:
            try:
                cpu = float(max_cpu_percent)
                self.breaker.max_cpu_percent = max(50.0, min(cpu, 99.0))
            except (TypeError, ValueError):
                pass

        if default_timeout_sec is not None:
            self.default_timeout_sec = self.clamp_timeout(
                default_timeout_sec,
                fallback=self.default_timeout_sec,
            )

        return {
            "max_ram_percent": self.breaker.max_ram_percent,
            "max_cpu_percent": self.breaker.max_cpu_percent,
            "default_timeout_sec": self.default_timeout_sec,
        }

    async def execute_command(
        self,
        command: str,
        timeout_sec: int | float | None = None,
        shell: str = "auto",
    ) -> dict:
        if not command or not command.strip():
            return {
                "ok": False,
                "status": "error",
                "error": "Command is required.",
                "exit_code": None,
                "duration_ms": 0,
                "stdout": "",
                "stderr": "",
                "truncated": False,
            }

        allowed, reason, _ = self.breaker.check()
        if not allowed:
            return {
                "ok": False,
                "status": "rejected",
                "error": reason,
                "exit_code": None,
                "duration_ms": 0,
                "stdout": "",
                "stderr": "",
                "truncated": False,
            }

        timeout = self.clamp_timeout(timeout_sec, fallback=self.default_timeout_sec)

        async with self.semaphore:
            allowed_after_wait, reason_after_wait, _ = self.breaker.check()
            if not allowed_after_wait:
                return {
                    "ok": False,
                    "status": "rejected",
                    "error": reason_after_wait,
                    "exit_code": None,
                    "duration_ms": 0,
                    "stdout": "",
                    "stderr": "",
                    "truncated": False,
                }

            started = time.monotonic()
            proc = None
            try:
                kwargs: dict = {
                    "stdout": asyncio.subprocess.PIPE,
                    "stderr": asyncio.subprocess.PIPE,
                }
                if os.name == "nt":
                    below_normal = getattr(subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0x00004000)
                    no_window = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
                    new_group = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0x00000200)
                    kwargs["creationflags"] = below_normal | no_window | new_group
                    if shell == "powershell":
                        proc = await asyncio.create_subprocess_exec(
                            "powershell.exe",
                            "-NoProfile",
                            "-NonInteractive",
                            "-Command",
                            command,
                            **kwargs,
                        )
                    else:
                        proc = await asyncio.create_subprocess_shell(command, **kwargs)
                else:
                    kwargs["start_new_session"] = True
                    if shell == "powershell":
                        import shutil as _shutil

                        pwsh_bin = _shutil.which("pwsh") or _shutil.which("powershell")
                        if not pwsh_bin:
                            return {
                                "ok": False,
                                "status": "error",
                                "error": "PowerShell (pwsh) is not installed on this host.",
                                "exit_code": None,
                                "duration_ms": 0,
                                "stdout": "",
                                "stderr": "",
                                "truncated": False,
                            }
                        proc = await asyncio.create_subprocess_exec(
                            pwsh_bin,
                            "-NoProfile",
                            "-NonInteractive",
                            "-Command",
                            command,
                            **kwargs,
                        )
                    else:
                        proc = await asyncio.create_subprocess_shell(command, **kwargs)

                raw_stdout, raw_stderr = await asyncio.wait_for(
                    proc.communicate(),
                    timeout=float(timeout),
                )
                duration_ms = int((time.monotonic() - started) * 1000)
                out_text = raw_stdout.decode("utf-8", errors="replace")
                err_text = raw_stderr.decode("utf-8", errors="replace")
                capped_out, capped_err, truncated = truncate_output(out_text, err_text)
                rc = proc.returncode if proc.returncode is not None else -1
                return {
                    "ok": rc == 0,
                    "status": "ok" if rc == 0 else "error",
                    "error": None if rc == 0 else f"Command exited with code {rc}.",
                    "exit_code": rc,
                    "duration_ms": duration_ms,
                    "stdout": capped_out.strip(),
                    "stderr": capped_err.strip(),
                    "truncated": truncated,
                }
            except asyncio.TimeoutError:
                duration_ms = int((time.monotonic() - started) * 1000)
                if proc is not None and proc.pid:
                    await asyncio.to_thread(kill_process_tree, proc.pid)
                    try:
                        await asyncio.wait_for(proc.wait(), timeout=2.0)
                    except Exception:
                        pass
                return {
                    "ok": False,
                    "status": "timeout",
                    "error": f"Command timed out after {timeout}s; process tree terminated.",
                    "exit_code": None,
                    "duration_ms": duration_ms,
                    "stdout": "",
                    "stderr": "",
                    "truncated": False,
                }
            except Exception as exc:  # noqa: BLE001
                duration_ms = int((time.monotonic() - started) * 1000)
                return {
                    "ok": False,
                    "status": "error",
                    "error": f"Execution failed: {exc}",
                    "exit_code": None,
                    "duration_ms": duration_ms,
                    "stdout": "",
                    "stderr": "",
                    "truncated": False,
                }

