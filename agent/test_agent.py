"""Unit tests for AxonDesk Desktop Agent (agent/test_agent.py)."""

from __future__ import annotations

import asyncio
import base64
import importlib.util
import json
import os
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

AGENT_DIR = Path(__file__).resolve().parent
if str(AGENT_DIR) not in sys.path:
    sys.path.insert(0, str(AGENT_DIR))

_spec = importlib.util.spec_from_file_location("axondesk_agent_main", AGENT_DIR / "agent.py")
assert _spec and _spec.loader
agent_mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(agent_mod)

import guardrails
from guardrails import MAX_OUTPUT_BYTES, MAX_READ_BYTES, MAX_READ_LINES, HardwareGuardrails, truncate_output
from tools import MAX_TOTAL_DIR_ENTRIES, MAX_TRANSFER_BYTES, MAX_WRITE_BYTES, ToolExecutor


def _fake_psutil(cpu_pct: float, ram_pct: float, used_mb: float = 4096, total_mb: float = 16384):
    return SimpleNamespace(
        cpu_percent=lambda interval=None: cpu_pct,
        virtual_memory=lambda: SimpleNamespace(
            percent=ram_pct,
            used=int(used_mb * 1024 * 1024),
            total=int(total_mb * 1024 * 1024),
        ),
        boot_time=lambda: time.time() - 120,
    )


class GuardrailsTests(unittest.TestCase):
    def test_circuit_breaker_blocks_high_ram_with_exact_error(self) -> None:
        gr = HardwareGuardrails({"max_ram_percent": 85.0, "max_cpu_percent": 90.0})
        fake = _fake_psutil(cpu_pct=15.0, ram_pct=88.4)
        with patch.object(guardrails, "psutil", fake):
            res = asyncio.run(gr.execute_command("echo should-not-run"))
        self.assertFalse(res["ok"])
        self.assertEqual(res["status"], "rejected")
        self.assertEqual(
            res["error"],
            "CircuitBreakerTriggered: System RAM at 88.4% (limit 85.0%) or CPU at 15.0% (limit 90.0%). Task aborted to prevent system freeze.",
        )

    def test_circuit_breaker_blocks_high_cpu(self) -> None:
        gr = HardwareGuardrails({"max_ram_percent": 85.0, "max_cpu_percent": 90.0})
        fake = _fake_psutil(cpu_pct=93.5, ram_pct=40.0)
        with patch.object(guardrails, "psutil", fake):
            res = asyncio.run(gr.execute_command("echo should-not-run"))
        self.assertFalse(res["ok"])
        self.assertEqual(res["status"], "rejected")
        self.assertIn("CircuitBreakerTriggered:", res["error"])
        self.assertIn("CPU at 93.5%", res["error"])

    def test_hard_timeout_terminates_subprocess_and_child_tree(self) -> None:
        gr = HardwareGuardrails({"max_ram_percent": 99.0, "max_cpu_percent": 99.0, "cmd_timeout_sec": 1})
        with tempfile.TemporaryDirectory() as tmpdir:
            pid_file = Path(tmpdir) / "child.pid"
            child_code = (
                f"import os, subprocess, sys, time; "
                f"p = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(30)']); "
                f"open({str(pid_file)!r}, 'w').write(str(p.pid)); "
                f"time.sleep(30)"
            )
            cmd = f'"{sys.executable}" -c "{child_code}"'
            fake = _fake_psutil(cpu_pct=10.0, ram_pct=30.0)
            started = time.monotonic()
            with patch.object(guardrails, "psutil", fake):
                res = asyncio.run(gr.execute_command(cmd, timeout_sec=1))
            elapsed = time.monotonic() - started

            self.assertFalse(res["ok"])
            self.assertEqual(res["status"], "timeout")
            self.assertLess(elapsed, 5.0)
            if pid_file.exists():
                child_pid = int(pid_file.read_text(encoding="utf-8").strip())
                # Give OS a tiny moment to reap killed child
                time.sleep(0.1)
                if os.name != "nt":
                    with self.assertRaises(ProcessLookupError):
                        os.kill(child_pid, 0)

    def test_output_truncation_caps_at_32kb(self) -> None:
        big_out = "A" * (MAX_OUTPUT_BYTES + 4096)
        out, err, truncated = truncate_output(big_out, "err")
        self.assertTrue(truncated)
        self.assertEqual(err, "")
        self.assertIn("[Output truncated at 32 KB]", out)
        self.assertLessEqual(len(out.encode("utf-8")), MAX_OUTPUT_BYTES)

    def test_single_task_semaphore_serializes_execution(self) -> None:
        gr = HardwareGuardrails({"max_ram_percent": 99.0, "max_cpu_percent": 99.0})
        fake = _fake_psutil(cpu_pct=10.0, ram_pct=30.0)

        async def _run_two():
            cmd = f'"{sys.executable}" -c "import time; time.sleep(0.25); print(1)"'
            t0 = time.monotonic()
            r1, r2 = await asyncio.gather(
                gr.execute_command(cmd),
                gr.execute_command(cmd),
            )
            return r1, r2, time.monotonic() - t0

        with patch.object(guardrails, "psutil", fake):
            r1, r2, elapsed = asyncio.run(_run_two())
        self.assertTrue(r1["ok"] and r2["ok"])
        self.assertGreaterEqual(elapsed, 0.45)


class ToolsAndProtocolTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.cfg = {
            "hub_ws_url": "wss://hub.example.com/ws/agent",
            "device_id": "pc-test",
            "device_token": "tok-123",
            "max_ram_percent": 99.0,
            "max_cpu_percent": 99.0,
            "cmd_timeout_sec": 10,
            "allowed_directories": [str(self.root)],
        }
        self.gr = HardwareGuardrails(self.cfg)
        self.tools = ToolExecutor(self.cfg, self.gr)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_write_and_read_file_caps_and_binary_detection(self) -> None:
        fake = _fake_psutil(cpu_pct=10.0, ram_pct=25.0)
        target = self.root / "sub" / "sample.txt"
        lines = "\n".join(f"line-{i}" for i in range(700))
        write_res = self.tools.write_file({"path": str(target), "content": lines, "mode": "rewrite"})
        self.assertTrue(write_res["ok"])
        self.assertTrue(target.exists())

        with patch.object(guardrails, "psutil", fake):
            read_res = self.tools.read_file({"path": str(target), "offset": 10, "length": 600})
        self.assertTrue(read_res["ok"])
        self.assertEqual(read_res["result"]["lines_read"], MAX_READ_LINES)
        self.assertTrue(read_res["result"]["truncated"])
        self.assertTrue(read_res["result"]["content"].startswith("line-10"))

        # Test 100 KB cap with long lines
        huge_path = self.root / "huge.txt"
        self.tools.write_file({"path": str(huge_path), "content": ("X" * 2048 + "\n") * 100})
        with patch.object(guardrails, "psutil", fake):
            huge_read = self.tools.read_file({"path": str(huge_path)})
        self.assertTrue(huge_read["ok"])
        self.assertLessEqual(huge_read["result"]["bytes_read"], MAX_READ_BYTES)
        self.assertTrue(huge_read["result"]["truncated"])

        # Binary file rejection without decode crash
        bin_path = self.root / "binary.dat"
        self.tools.write_file({
            "path": str(bin_path),
            "content_base64": base64.b64encode(b"\x00\xfe\xff\x01binary").decode("ascii"),
        })
        with patch.object(guardrails, "psutil", fake):
            bin_read = self.tools.read_file({"path": str(bin_path)})
        self.assertFalse(bin_read["ok"])
        self.assertIn("BinaryFileError", bin_read["error"])

    def test_list_directory_and_delete_blocks_roots(self) -> None:
        (self.root / "dir_a").mkdir()
        (self.root / "dir_a" / "hello.txt").write_text("hi", encoding="utf-8")

        listed = self.tools.list_directory({"path": str(self.root), "depth": 2})
        self.assertTrue(listed["ok"])
        tags = {e["name"]: e["tag"] for e in listed["result"]["entries"]}
        self.assertEqual(tags["dir_a"], "[DIR]")
        self.assertEqual(tags[str(Path("dir_a") / "hello.txt")], "[FILE]")

        # Root drive / filesystem root deletion blocked
        for dangerous in ("C:\\", "D:\\", "/"):
            unrestricted = ToolExecutor({**self.cfg, "allowed_directories": []}, self.gr)
            with self.assertRaises(PermissionError):
                unrestricted.delete_path({"path": dangerous})

        del_res = self.tools.delete_path({"path": str(self.root / "dir_a")})
        self.assertTrue(del_res["ok"])
        self.assertFalse((self.root / "dir_a").exists())

    def test_file_chunk_assembly_and_ack(self) -> None:
        raw = b"Hello AxonDesk chunked upload!"
        b64 = base64.b64encode(raw).decode("ascii")
        mid = len(b64) // 2
        dest = self.root / "uploads" / "hello.txt"

        ack1 = self.tools.handle_file_chunk({
            "type": "file_chunk",
            "transfer_id": "tr-1",
            "request_id": "tr-1:0",
            "seq": 0,
            "total": 2,
            "name": "hello.txt",
            "remote_path": str(dest),
            "data": b64[:mid],
        })
        self.assertTrue(ack1["ok"])
        self.assertEqual(ack1["type"], "file_chunk_ack")
        self.assertEqual(ack1["request_id"], "tr-1:0")

        ack2 = self.tools.handle_file_chunk({
            "type": "file_chunk",
            "transfer_id": "tr-1",
            "request_id": "tr-1:1",
            "seq": 1,
            "total": 2,
            "name": "hello.txt",
            "remote_path": str(dest),
            "data": b64[mid:],
        })
        self.assertTrue(ack2["ok"])
        self.assertEqual(ack2["request_id"], "tr-1:1")
        self.assertEqual(dest.read_bytes(), raw)

    def test_agent_config_bootstrap_and_pause_control(self) -> None:
        cfg, cfg_path, created = agent_mod.load_or_init_config(self.root)
        self.assertTrue(created)
        self.assertTrue(cfg_path.exists())
        self.assertEqual(json.loads(cfg_path.read_text(encoding="utf-8"))["max_ram_percent"], 85)

        ag = agent_mod.AxonAgent(self.cfg, config_path=cfg_path)
        sent: list[dict] = []

        async def capture(frame: dict) -> None:
            sent.append(frame)

        asyncio.run(ag.handle_incoming({"type": "control", "action": "pause"}, capture))
        self.assertTrue(ag.paused)

        asyncio.run(
            ag.handle_incoming(
                {"type": "tool_request", "request_id": "req-1", "tool": "get_system_info", "args": {}},
                capture,
            )
        )
        self.assertEqual(len(sent), 1)
        self.assertFalse(sent[0]["ok"])
        self.assertEqual(sent[0]["error"], "AgentPaused: Remote execution is paused from AxonDesk Hub.")

        asyncio.run(ag.handle_incoming({"type": "control", "action": "resume"}, capture))
        self.assertFalse(ag.paused)
        fake = _fake_psutil(cpu_pct=12.0, ram_pct=34.0)
        with patch.object(guardrails, "psutil", fake), patch.object(
            sys.modules["tools"], "sample_system_resources", lambda: {
                "cpu_percent": 12.0, "ram_percent": 34.0, "ram_used_mb": 4096.0, "ram_total_mb": 16384.0
            }
        ):
            asyncio.run(
                ag.handle_incoming(
                    {"type": "tool_request", "request_id": "req-2", "tool": "get_system_info", "args": {}},
                    capture,
                )
            )
        self.assertTrue(sent[1]["ok"])
        self.assertEqual(sent[1]["request_id"], "req-2")
        self.assertEqual(sent[1]["result"]["ram_percent"], 34.0)

    def test_tray_headless_fallback_and_auth_heartbeat_frames(self) -> None:
        ag = agent_mod.AxonAgent(self.cfg, config_path=self.root / "config.json")
        # Graceful headless fallback should never raise
        started = ag.tray.start()
        self.assertIsInstance(started, bool)
        ag.tray.set_status("connected")
        ag.tray.stop()

        ws_url = ag.build_ws_url()
        self.assertIn("device_id=pc-test", ws_url)
        self.assertIn("token=tok-123", ws_url)

        auth_frame = ag.build_auth_payload()
        self.assertEqual(auth_frame["type"], "auth")
        self.assertEqual(auth_frame["device_id"], "pc-test")
        self.assertEqual(auth_frame["token"], "tok-123")
        self.assertIn("os_info", auth_frame)
        self.assertIn("agent_version", auth_frame)

        hb_frame = ag.build_heartbeat_payload()
        self.assertEqual(hb_frame["type"], "heartbeat")
        self.assertEqual(hb_frame["device_id"], "pc-test")
        self.assertIn("cpu_percent", hb_frame)
        self.assertIn("ram_percent", hb_frame)
        self.assertIn("ram_used_mb", hb_frame)
        self.assertIn("ram_total_mb", hb_frame)
        self.assertIn("agent_state", hb_frame)

    def test_auth_ok_guardrails_update_and_disconnect_vs_shutdown(self) -> None:
        ag = agent_mod.AxonAgent(self.cfg, config_path=self.root / "config.json")
        closed = {"count": 0}

        class FakeWs:
            async def close(self) -> None:
                closed["count"] += 1

        ag._ws = FakeWs()

        async def noop(_frame: dict) -> None:
            return None

        # auth_ok synchronizes paused state and global guardrails
        asyncio.run(
            ag.handle_incoming(
                {
                    "type": "auth_ok",
                    "device_id": "pc-test",
                    "paused": True,
                    "guardrails": {
                        "max_ram_percent": 77,
                        "max_cpu_percent": 82,
                        "default_timeout_sec": 22,
                    },
                },
                noop,
            )
        )
        self.assertTrue(ag.paused)
        self.assertFalse(ag.stopping)
        self.assertEqual(ag.guardrails.breaker.max_ram_percent, 77.0)
        self.assertEqual(ag.guardrails.breaker.max_cpu_percent, 82.0)
        self.assertEqual(ag.guardrails.default_timeout_sec, 22)

        # update_guardrails clamps invalid ranges
        asyncio.run(
            ag.handle_incoming(
                {
                    "type": "control",
                    "action": "update_guardrails",
                    "guardrails": {
                        "max_ram_percent": 10,
                        "max_cpu_percent": 150,
                        "default_timeout_sec": 999,
                    },
                },
                noop,
            )
        )
        self.assertEqual(ag.guardrails.breaker.max_ram_percent, 50.0)
        self.assertEqual(ag.guardrails.breaker.max_cpu_percent, 99.0)
        self.assertEqual(ag.guardrails.default_timeout_sec, 30)

        # disconnect/kill pauses and closes WS without permanently setting stopping=True
        ag.set_paused(False)
        asyncio.run(ag.handle_incoming({"type": "control", "action": "disconnect"}, noop))
        self.assertTrue(ag.paused)
        self.assertFalse(ag.stopping)
        self.assertEqual(closed["count"], 1)

        # explicit shutdown stops agent
        asyncio.run(ag.handle_incoming({"type": "control", "action": "shutdown"}, noop))
        self.assertTrue(ag.stopping)

    def test_cpu_sample_cache_and_stale_transfer_eviction(self) -> None:
        calls = {"cpu": 0}
        fake_ps = SimpleNamespace(
            cpu_percent=lambda interval=None: (calls.__setitem__("cpu", calls["cpu"] + 1) or 42.5),
            virtual_memory=lambda: SimpleNamespace(percent=50.0, used=1024 * 1024 * 1024, total=2 * 1024 * 1024 * 1024),
            boot_time=lambda: time.time() - 60,
        )
        with patch.object(guardrails, "psutil", fake_ps):
            s1 = guardrails.sample_system_resources()
            s2 = guardrails.sample_system_resources()
        self.assertEqual(s1["cpu_percent"], 42.5)
        self.assertEqual(s2["cpu_percent"], 42.5)
        self.assertEqual(calls["cpu"], 1)

        # Stale transfer (>120s) is evicted on next handle_file_chunk
        self.tools._transfers["stale-tr"] = {
            "dest": self.root / "stale.bin",
            "total": 3,
            "chunks": {0: "abc"},
            "updated_at": time.monotonic() - 300.0,
        }
        ack = self.tools.handle_file_chunk({
            "type": "file_chunk",
            "transfer_id": "fresh-tr",
            "request_id": "fresh-tr:0",
            "seq": 0,
            "total": 2,
            "name": "fresh.txt",
            "remote_path": str(self.root / "fresh.txt"),
            "data": base64.b64encode(b"part1").decode("ascii"),
        })
        self.assertTrue(ack["ok"])
        self.assertNotIn("stale-tr", self.tools._transfers)
        self.assertIn("fresh-tr", self.tools._transfers)

    def test_multi_file_upload_without_trailing_slash_and_regular_file_rejection(self) -> None:
        target_dir = self.root / "batch_out"
        a1 = self.tools.handle_file_chunk({
            "type": "file_chunk",
            "transfer_id": "m-1",
            "request_id": "m-1:0",
            "seq": 0,
            "total": 1,
            "name": "first.txt",
            "remote_path": str(target_dir),
            "multi_file": True,
            "data": base64.b64encode(b"one").decode("ascii"),
        })
        a2 = self.tools.handle_file_chunk({
            "type": "file_chunk",
            "transfer_id": "m-2",
            "request_id": "m-2:0",
            "seq": 0,
            "total": 1,
            "name": "second.txt",
            "remote_path": str(target_dir),
            "multi_file": True,
            "data": base64.b64encode(b"two").decode("ascii"),
        })
        self.assertTrue(a1["ok"])
        self.assertTrue(a2["ok"])
        self.assertEqual((target_dir / "first.txt").read_bytes(), b"one")
        self.assertEqual((target_dir / "second.txt").read_bytes(), b"two")

        existing_file = self.root / "already_file.txt"
        existing_file.write_text("occupied", encoding="utf-8")
        err_ack = self.tools.handle_file_chunk({
            "type": "file_chunk",
            "transfer_id": "m-3",
            "request_id": "m-3:0",
            "seq": 0,
            "total": 1,
            "name": "third.txt",
            "remote_path": str(existing_file),
            "multi_file": True,
            "data": base64.b64encode(b"three").decode("ascii"),
        })
        self.assertFalse(err_ack["ok"])
        self.assertIn("Target path is an existing file", err_ack["error"])

    def test_clean_close_exponential_backoff_and_auth_ok_reset(self) -> None:
        ag = agent_mod.AxonAgent(self.cfg, config_path=self.root / "config.json")
        sleep_calls: list[float] = []
        attempt = {"count": 0}

        class FakeCleanCloseWs:
            def __init__(self, messages: list[dict], close_code: int = 1000) -> None:
                self._messages = [json.dumps(m) for m in messages]
                self.close_code = close_code
                self.close_reason = "Server closed cleanly"
                self.closed = False

            async def __aenter__(self):
                return self

            async def __aexit__(self, exc_type, exc, tb):
                return False

            async def send(self, _raw: str) -> None:
                return None

            async def close(self) -> None:
                self.closed = True

            def __aiter__(self):
                return self

            async def __anext__(self) -> str:
                if not self._messages:
                    raise StopAsyncIteration
                return self._messages.pop(0)

        def fake_connect(_url: str, **_kwargs):
            attempt["count"] += 1
            if attempt["count"] == 1:
                # Rejected auth -> clean close; backoff must NOT reset and must sleep 1s
                return FakeCleanCloseWs([{"type": "auth_failed", "message": "Invalid token"}], close_code=4001)
            if attempt["count"] == 2:
                # Clean close without auth_ok -> backoff escalates to 2s
                return FakeCleanCloseWs([], close_code=1000)
            # 3rd attempt gets auth_ok (resets backoff to 1s) then closes cleanly -> sleeps 1s and stops
            return FakeCleanCloseWs([{"type": "auth_ok", "device_id": "pc-test"}], close_code=1000)

        async def fake_sleep(delay: float) -> None:
            # Ignore heartbeat loop sleeps (25s); record reconnect backoff sleeps
            if delay >= agent_mod.HEARTBEAT_INTERVAL_SEC:
                await asyncio.sleep(0.05)
                return
            sleep_calls.append(delay)
            if len(sleep_calls) >= 3:
                ag.stopping = True

        fake_websockets = SimpleNamespace(connect=fake_connect)
        with patch.object(agent_mod, "websockets", fake_websockets), patch.object(
            agent_mod.asyncio, "sleep", fake_sleep
        ):
            asyncio.run(ag.run())

        self.assertEqual(sleep_calls, [1, 2, 1])

    def test_request_stop_from_background_thread_closes_ws_and_exits(self) -> None:
        ag = agent_mod.AxonAgent(self.cfg, config_path=self.root / "config.json")
        connected_evt = threading.Event()
        ws_closed = {"count": 0}

        class BlockingWs:
            def __init__(self) -> None:
                self._closed_evt = asyncio.Event()
                self.close_code = 1000
                self.close_reason = "client quit"

            async def __aenter__(self):
                return self

            async def __aexit__(self, exc_type, exc, tb):
                return False

            async def send(self, _raw: str) -> None:
                connected_evt.set()

            async def close(self) -> None:
                ws_closed["count"] += 1
                self._closed_evt.set()

            def __aiter__(self):
                return self

            async def __anext__(self) -> str:
                await self._closed_evt.wait()
                raise StopAsyncIteration

        def fake_connect(_url: str, **_kwargs):
            return BlockingWs()

        def tray_thread_quit() -> None:
            connected_evt.wait(timeout=3.0)
            ag.request_stop()

        thread = threading.Thread(target=tray_thread_quit, daemon=True)
        thread.start()

        started = time.monotonic()
        fake_websockets = SimpleNamespace(connect=fake_connect)
        with patch.object(agent_mod, "websockets", fake_websockets):
            asyncio.run(ag.run())
        elapsed = time.monotonic() - started
        thread.join(timeout=2.0)

        self.assertTrue(ag.stopping)
        self.assertGreaterEqual(ws_closed["count"], 1)
        self.assertLess(elapsed, 3.0)

        # Also verify background-thread Quit interrupts a long reconnect backoff sleep immediately
        ag2 = agent_mod.AxonAgent(self.cfg, config_path=self.root / "config.json")
        ag2._backoff = 30
        failed_evt = threading.Event()

        def failing_connect(_url: str, **_kwargs):
            failed_evt.set()
            raise OSError("hub unreachable")

        def tray_quit_during_backoff() -> None:
            failed_evt.wait(timeout=2.0)
            time.sleep(0.05)
            ag2.request_stop()

        t2 = threading.Thread(target=tray_quit_during_backoff, daemon=True)
        t2.start()
        t2_start = time.monotonic()
        with patch.object(agent_mod, "websockets", SimpleNamespace(connect=failing_connect)):
            asyncio.run(ag2.run())
        t2_elapsed = time.monotonic() - t2_start
        t2.join(timeout=2.0)

        self.assertTrue(ag2.stopping)
        self.assertLess(t2_elapsed, 2.0)

    def test_write_file_circuit_breaker_and_payload_size_cap(self) -> None:
        gr_strict = HardwareGuardrails({**self.cfg, "max_ram_percent": 85.0, "max_cpu_percent": 90.0})
        tools_strict = ToolExecutor(self.cfg, gr_strict)
        target = self.root / "blocked.txt"

        # High RAM triggers CircuitBreaker before writing
        with patch.object(guardrails, "psutil", _fake_psutil(cpu_pct=15.0, ram_pct=91.0)):
            res = tools_strict.write_file({"path": str(target), "content": "hello"})
        self.assertFalse(res["ok"])
        self.assertIn("CircuitBreakerTriggered:", res["error"])
        self.assertFalse(target.exists())

        # Oversized text payload (> MAX_WRITE_BYTES) is rejected cleanly via handle_tool_request
        with patch.object(guardrails, "psutil", _fake_psutil(cpu_pct=10.0, ram_pct=20.0)):
            big_text = "A" * (MAX_WRITE_BYTES + 1)
            tool_resp = asyncio.run(
                tools_strict.handle_tool_request(
                    {
                        "request_id": "w-big-text",
                        "tool": "write_file",
                        "args": {"path": str(target), "content": big_text},
                    }
                )
            )
            self.assertFalse(tool_resp["ok"])
            self.assertIn("WritePayloadTooLarge:", tool_resp["error"])
            self.assertFalse(target.exists())

            # Oversized base64 payload (> MAX_WRITE_BYTES) is rejected cleanly
            big_b64 = base64.b64encode(b"B" * (MAX_WRITE_BYTES + 1)).decode("ascii")
            b64_resp = asyncio.run(
                tools_strict.handle_tool_request(
                    {
                        "request_id": "w-big-b64",
                        "tool": "write_file",
                        "args": {"path": str(target), "content_base64": big_b64},
                    }
                )
            )
            self.assertFalse(b64_resp["ok"])
            self.assertIn("WritePayloadTooLarge:", b64_resp["error"])
            self.assertFalse(target.exists())

    def test_list_directory_global_recursive_entry_cap(self) -> None:
        # 7 subdirs x 90 files = 637 total entries (> MAX_TOTAL_DIR_ENTRIES=500)
        for d_idx in range(7):
            sub = self.root / f"dir_{d_idx:02d}"
            sub.mkdir()
            for f_idx in range(90):
                (sub / f"f_{f_idx:03d}.txt").write_text("x", encoding="utf-8")

        listed = self.tools.list_directory({"path": str(self.root), "depth": 2})
        self.assertTrue(listed["ok"])
        self.assertEqual(len(listed["result"]["entries"]), MAX_TOTAL_DIR_ENTRIES)
        self.assertTrue(listed["result"]["truncated"])

    def test_file_chunk_rejects_empty_id_missing_chunks_and_oversized_transfer(self) -> None:
        dest = self.root / "bad_upload.bin"

        # Empty transfer_id rejected
        empty_ack = self.tools.handle_file_chunk({
            "type": "file_chunk",
            "transfer_id": "   ",
            "seq": 0,
            "total": 1,
            "name": "bad_upload.bin",
            "remote_path": str(dest),
            "data": base64.b64encode(b"ok").decode("ascii"),
        })
        self.assertFalse(empty_ack["ok"])
        self.assertIn("Missing transfer_id", empty_ack["error"])
        self.assertFalse(dest.exists())

        # Missing intermediate chunk (seq=1 arrives without seq=0) rejected
        incomplete_ack = self.tools.handle_file_chunk({
            "type": "file_chunk",
            "transfer_id": "inc-1",
            "seq": 1,
            "total": 2,
            "name": "bad_upload.bin",
            "remote_path": str(dest),
            "data": base64.b64encode(b"second-half").decode("ascii"),
        })
        self.assertFalse(incomplete_ack["ok"])
        self.assertIn("Incomplete file transfer", incomplete_ack["error"])
        self.assertNotIn("inc-1", self.tools._transfers)
        self.assertFalse(dest.exists())

        # Oversized transfer (> MAX_TRANSFER_BYTES) rejected before writing
        oversized_b64 = base64.b64encode(b"Z" * (MAX_TRANSFER_BYTES + 16)).decode("ascii")
        big_ack = self.tools.handle_file_chunk({
            "type": "file_chunk",
            "transfer_id": "big-1",
            "seq": 0,
            "total": 1,
            "name": "bad_upload.bin",
            "remote_path": str(dest),
            "data": oversized_b64,
        })
        self.assertFalse(big_ack["ok"])
        self.assertIn("exceeds maximum allowed size", big_ack["error"])
        self.assertNotIn("big-1", self.tools._transfers)
        self.assertFalse(dest.exists())

    def test_local_pause_immediate_heartbeat_and_push_pull_sha256(self) -> None:
        import hashlib

        # BUG-07: toggling pause locally while connected schedules an immediate heartbeat frame
        ag = agent_mod.AxonAgent(self.cfg, config_path=self.root / "config.json")
        sent_frames: list[dict] = []

        class CaptureWs:
            async def send(self, raw: str) -> None:
                sent_frames.append(json.loads(raw))

        async def _verify_pause_heartbeat() -> None:
            ag._loop = asyncio.get_running_loop()
            ag._ws = CaptureWs()
            ag.toggle_pause()
            await asyncio.sleep(0.02)
            ag.toggle_pause()
            await asyncio.sleep(0.02)

        asyncio.run(_verify_pause_heartbeat())
        self.assertEqual(len(sent_frames), 2)
        self.assertEqual(sent_frames[0]["type"], "heartbeat")
        self.assertTrue(sent_frames[0]["paused"])
        self.assertEqual(sent_frames[0]["agent_state"], "paused")
        self.assertEqual(sent_frames[1]["type"], "heartbeat")
        self.assertFalse(sent_frames[1]["paused"])
        self.assertEqual(sent_frames[1]["agent_state"], "online")

        # BUG-14 (push SHA-256): valid checksum succeeds, mismatched checksum is rejected without writing
        payload = b"Verified SHA-256 payload across chunks!" * 20
        expected_sha = hashlib.sha256(payload).hexdigest()
        b64 = base64.b64encode(payload).decode("ascii")
        corrupt_dest = self.root / "corrupt.bin"
        bad_ack = self.tools.handle_file_chunk({
            "type": "file_chunk",
            "op": "push",
            "transfer_id": "sha-bad",
            "seq": 0,
            "total": 1,
            "name": "corrupt.bin",
            "remote_path": str(corrupt_dest),
            "data": b64,
            "sha256": "0" * 64,
        })
        self.assertFalse(bad_ack["ok"])
        self.assertIn("FileCorruptError", bad_ack["error"])
        self.assertFalse(corrupt_dest.exists())

        good_dest = self.root / "verified.bin"
        good_ack = self.tools.handle_file_chunk({
            "type": "file_chunk",
            "op": "push",
            "transfer_id": "sha-ok",
            "seq": 0,
            "total": 1,
            "name": "verified.bin",
            "remote_path": str(good_dest),
            "data": b64,
            "sha256": expected_sha,
        })
        self.assertTrue(good_ack["ok"])
        self.assertEqual(good_ack["result"]["sha256"], expected_sha)
        self.assertEqual(good_dest.read_bytes(), payload)

        # BUG-14 (pull op="pull"): multi-chunk pull returns base64 slices + exact sha256
        pull_ack0 = self.tools.handle_file_chunk({
            "type": "file_chunk",
            "op": "pull",
            "transfer_id": "pull-1",
            "request_id": "pull-1:0",
            "seq": 0,
            "remote_path": str(good_dest),
            "chunk_size": 1024,
        })
        self.assertTrue(pull_ack0["ok"])
        self.assertEqual(pull_ack0["result"]["sha256"], expected_sha)
        self.assertEqual(pull_ack0["result"]["size"], len(payload))
        total_pull_chunks = pull_ack0["result"]["total"]
        collected_b64 = [pull_ack0["result"]["data"]]
        for seq in range(1, total_pull_chunks):
            next_ack = self.tools.handle_file_chunk({
                "type": "file_chunk",
                "op": "pull",
                "transfer_id": "pull-1",
                "request_id": f"pull-1:{seq}",
                "seq": seq,
                "remote_path": str(good_dest),
                "chunk_size": 1024,
            })
            self.assertTrue(next_ack["ok"])
            collected_b64.append(next_ack["result"]["data"])
        pulled_bytes = base64.b64decode("".join(collected_b64))
        self.assertEqual(pulled_bytes, payload)

    def test_phase03_sustained_circuit_breaker_and_30s_cooldown_recovery(self) -> None:
        # BUG-11: 10s sustained breach trips breaker and latches for 30s healthy cooldown
        gr_sustained = HardwareGuardrails({
            **self.cfg,
            "max_ram_percent": 85.0,
            "max_cpu_percent": 90.0,
            "circuit_sustained_sec": 10.0,
            "circuit_cooldown_sec": 30.0,
            "circuit_require_sustained": True,
        })
        breaker = gr_sustained.breaker
        t0 = 1000.0

        with patch.object(guardrails, "psutil", _fake_psutil(cpu_pct=95.0, ram_pct=50.0)):
            # Transient spike at t=0s and t=5s (< 10s sustained) is allowed when require_sustained=True
            ok0, _, _ = breaker.check(now=t0)
            ok5, _, _ = breaker.check(now=t0 + 5.0)
            self.assertTrue(ok0)
            self.assertTrue(ok5)
            self.assertFalse(breaker.tripped)

            # At t=10.5s (>= 10s sustained), breaker trips
            ok10, msg10, _ = breaker.check(now=t0 + 10.5)
            self.assertFalse(ok10)
            self.assertTrue(breaker.tripped)
            self.assertIn("CircuitBreakerTriggered:", msg10)

        # Even after CPU drops back to 20%, breaker remains tripped during the 30s cooldown
        with patch.object(guardrails, "psutil", _fake_psutil(cpu_pct=20.0, ram_pct=40.0)):
            ok_cool_start, msg_cool_start, _ = breaker.check(now=t0 + 11.0)
            self.assertFalse(ok_cool_start)
            self.assertTrue(breaker.tripped)
            self.assertIn("Agent busy: resource threshold exceeded", msg_cool_start)

            ok_cool_mid, msg_cool_mid, _ = breaker.check(now=t0 + 35.0)
            self.assertFalse(ok_cool_mid)
            self.assertIn("Agent busy: resource threshold exceeded", msg_cool_mid)

            # After 30.0s of continuous healthy samples (11.0 + 30.0 = 41.0), breaker auto-recovers
            ok_recovered, msg_recovered, _ = breaker.check(now=t0 + 41.1)
            self.assertTrue(ok_recovered)
            self.assertEqual(msg_recovered, "")
            self.assertFalse(breaker.tripped)

        # Also verify list_directory, delete_path, and handle_file_chunk (push) enforce CircuitBreaker
        gr_strict = HardwareGuardrails({**self.cfg, "max_ram_percent": 85.0, "max_cpu_percent": 90.0})
        tools_strict = ToolExecutor(self.cfg, gr_strict)
        sample_file = self.root / "to_delete.txt"
        sample_file.write_text("keep", encoding="utf-8")
        with patch.object(guardrails, "psutil", _fake_psutil(cpu_pct=96.0, ram_pct=40.0)):
            list_res = tools_strict.list_directory({"path": str(self.root)})
            self.assertFalse(list_res["ok"])
            self.assertIn("CircuitBreakerTriggered:", list_res["error"])

            del_res = tools_strict.delete_path({"path": str(sample_file)})
            self.assertFalse(del_res["ok"])
            self.assertIn("CircuitBreakerTriggered:", del_res["error"])
            self.assertTrue(sample_file.exists())

            push_res = tools_strict.handle_file_chunk({
                "type": "file_chunk",
                "op": "push",
                "transfer_id": "cb-push",
                "seq": 0,
                "total": 1,
                "name": "blocked.bin",
                "remote_path": str(self.root / "blocked.bin"),
                "data": base64.b64encode(b"123").decode("ascii"),
            })
            self.assertFalse(push_res["ok"])
            self.assertIn("CircuitBreakerTriggered:", push_res["error"])

    def test_phase03_non_blocking_busy_lock_and_async_offloading(self) -> None:
        # BUG-10 & BUG-12: concurrent tool_request or file_chunk while task is in progress returns immediate busy error
        async def _verify_busy_rejection() -> None:
            entered = asyncio.Event()
            release = asyncio.Event()

            orig_read = self.tools.read_file

            def slow_read(args: dict) -> dict:
                entered_loop.call_soon_threadsafe(entered.set)
                # Wait briefly on worker thread while concurrent requests arrive on event loop
                time.sleep(0.15)
                return orig_read(args)

            entered_loop = asyncio.get_running_loop()
            f_path = self.root / "busy_test.txt"
            f_path.write_text("hello busy lock", encoding="utf-8")

            with patch.object(self.tools, "read_file", side_effect=slow_read):
                t1 = asyncio.create_task(
                    self.tools.handle_tool_request(
                        {"request_id": "req-slow", "tool": "read_file", "args": {"path": str(f_path)}}
                    )
                )
                await asyncio.wait_for(entered.wait(), timeout=2.0)

                # Second concurrent tool request must reject immediately without waiting
                t0 = time.monotonic()
                r2 = await self.tools.handle_tool_request(
                    {"request_id": "req-fast-reject", "tool": "list_directory", "args": {"path": str(self.root)}}
                )
                reject_ms = (time.monotonic() - t0) * 1000.0
                self.assertFalse(r2["ok"])
                self.assertEqual(r2["error"], "Agent busy: task in progress")
                self.assertLess(reject_ms, 50.0)

                # Concurrent file_chunk_async also rejects immediately when busy
                chunk_reject = await self.tools.handle_file_chunk_async({
                    "type": "file_chunk",
                    "transfer_id": "busy-tr",
                    "seq": 0,
                    "total": 1,
                    "name": "b.txt",
                    "remote_path": str(self.root / "b.txt"),
                    "data": base64.b64encode(b"x").decode("ascii"),
                })
                self.assertFalse(chunk_reject["ok"])
                self.assertEqual(chunk_reject["error"], "Agent busy: task in progress")

                r1 = await t1
                self.assertTrue(r1["ok"])

        asyncio.run(_verify_busy_rejection())

    def test_phase03_strict_base64_int_parsing_tray_timing_and_build_pins(self) -> None:
        # BUG-13: strict base64 validation rejects non-base64 garbage
        bad_b64_res = asyncio.run(
            self.tools.handle_tool_request({
                "request_id": "bad-b64",
                "tool": "write_file",
                "args": {"path": str(self.root / "bad.bin"), "content_base64": "%%%NOT_BASE64%%%"},
            })
        )
        self.assertFalse(bad_b64_res["ok"])
        self.assertIn("InvalidBase64:", bad_b64_res["error"])

        # BUG-13: safe _parse_int rejects non-numeric offset/depth with InvalidParameter
        bad_int_res = asyncio.run(
            self.tools.handle_tool_request({
                "request_id": "bad-int",
                "tool": "list_directory",
                "args": {"path": str(self.root), "depth": "not-an-int"},
            })
        )
        self.assertFalse(bad_int_res["ok"])
        self.assertIn("InvalidParameter:", bad_int_res["error"])

        # BUG-13: binary message directs user to file_transfer
        bin_file = self.root / "late_binary.bin"
        # 10 KB of ASCII text followed by NUL binary bytes (caught by 64 KB READ_PROBE_BYTES)
        bin_file.write_bytes((b"A" * 10_240) + b"\x00\xff\xfe")
        bin_res = self.tools.read_file({"path": str(bin_file)})
        self.assertFalse(bin_res["ok"])
        self.assertIn("Binary file not supported by read_file; use file_transfer", bin_res["error"])

        # BUG-24: verify requirements.txt upper bounds and build.bat metadata flags
        req_text = (AGENT_DIR / "requirements.txt").read_text(encoding="utf-8")
        self.assertIn("websockets>=12.0,<15.0", req_text)
        self.assertIn("psutil>=5.9.0,<7.0.0", req_text)
        build_text = (AGENT_DIR / "build.bat").read_text(encoding="utf-8")
        self.assertIn("--assume-yes-for-downloads", build_text)
        self.assertIn("--windows-product-name=\"AxonDesk Agent\"", build_text)


if __name__ == "__main__":
    unittest.main()

