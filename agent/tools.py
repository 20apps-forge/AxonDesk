"""
AxonDesk MCP Tool Handlers & Chunked File Receiver (agent/tools.py).

Implements:
  - get_system_info
  - execute_command
  - read_file
  - write_file
  - list_directory
  - delete_path
  - file_chunk assembly
"""

from __future__ import annotations

import asyncio
import base64
import binascii
import hashlib
import math
import os
import platform
import shutil
import socket
import sys
import time
from pathlib import Path
from typing import Any

_AGENT_DIR = str(Path(__file__).resolve().parent)
if _AGENT_DIR not in sys.path:
    sys.path.insert(0, _AGENT_DIR)

from guardrails import (
    MAX_READ_BYTES,
    MAX_READ_LINES,
    HardwareGuardrails,
    psutil,
    sample_system_resources,
)

MAX_DIR_ENTRIES = 100
MAX_TOTAL_DIR_ENTRIES = 500
DEFAULT_LIST_DEPTH = 2
MAX_LIST_DEPTH = 5
MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_BATCH_BYTES = 10 * 1024 * 1024
MAX_WRITE_BYTES = MAX_FILE_BYTES
MAX_WRITE_B64_CHARS = ((MAX_WRITE_BYTES + 2) // 3) * 4 + 1024
MAX_TRANSFER_BYTES = MAX_FILE_BYTES
MAX_TRANSFER_B64_CHARS = ((MAX_TRANSFER_BYTES + 2) // 3) * 4 + 1024
PULL_CHUNK_B64_CHARS = 65_536
READ_PROBE_BYTES = 65_536
AGENT_BUSY_ERROR = "Agent busy: task in progress"


def _parse_int(raw: Any, name: str, default: int | None = None) -> int:
    if raw is None or raw == "":
        if default is not None:
            return default
        raise ValueError(f"InvalidParameter: '{name}' is required and must be an integer.")
    if isinstance(raw, bool):
        raise ValueError(f"InvalidParameter: '{name}' must be an integer.")
    try:
        return int(raw)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"InvalidParameter: '{name}' must be an integer (got {raw!r}).") from exc


def _decode_base64_strict(raw_b64: str, field_name: str = "data") -> bytes:
    cleaned = "".join(str(raw_b64 or "").split())
    try:
        return base64.b64decode(cleaned, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError(f"InvalidBase64: '{field_name}' is not valid base64 encoding.") from exc


def _default_upload_dir() -> Path:
    home = Path.home()
    for candidate in (home / "Desktop", home / "Downloads", home):
        if candidate.exists() and candidate.is_dir():
            return candidate
    return Path.cwd()


def resolve_safe_path(
    raw_path: str,
    allowed_directories: list[str] | None = None,
    default_base: Path | None = None,
) -> Path:
    """Normalize a target path and enforce optional allowed_directories whitelist."""
    cleaned = str(raw_path or "").strip()
    if not cleaned:
        raise ValueError("Path is required.")

    candidate = Path(cleaned).expanduser()
    if not candidate.is_absolute():
        base = default_base or Path.cwd()
        candidate = base / candidate
    resolved = candidate.resolve(strict=False)

    if allowed_directories:
        allowed_roots = [Path(d).expanduser().resolve(strict=False) for d in allowed_directories if str(d).strip()]
        if allowed_roots and not any(
            resolved == root or root in resolved.parents for root in allowed_roots
        ):
            raise PermissionError(
                f"PathAccessDenied: '{resolved}' is outside allowed_directories."
            )
    return resolved


def is_dangerous_root(target: Path, raw_path: str = "") -> bool:
    """Prevent deletion of drive roots, filesystem root, user home root, or OS directory."""
    raw_norm = raw_path.strip().replace("/", "\\")
    if len(raw_norm) in (2, 3) and raw_norm[1:2] == ":":
        return True

    resolved = target.resolve(strict=False)
    if resolved == resolved.parent:
        return True
    if resolved == Path.home().resolve(strict=False):
        return True

    if os.name == "nt":
        win_dir = Path(os.environ.get("SystemRoot", r"C:\Windows")).resolve(strict=False)
        if resolved == win_dir:
            return True

    return False


def _is_binary_bytes(sample: bytes) -> bool:
    if not sample:
        return False
    if b"\x00" in sample:
        return True
    # Check UTF-8 validity ignoring up to 3 trailing bytes in case sample splits a multi-byte rune
    for trim in range(0, min(4, len(sample))):
        chunk = sample[: len(sample) - trim] if trim else sample
        try:
            chunk.decode("utf-8", errors="strict")
            return False
        except UnicodeDecodeError:
            continue
    return True


class ToolExecutor:
    """Routes incoming MCP tool_request and file_chunk messages."""

    def __init__(self, cfg: dict, guardrails: HardwareGuardrails) -> None:
        self.cfg = cfg
        self.guardrails = guardrails
        self.started_at = time.time()
        self.allowed_directories: list[str] = list(cfg.get("allowed_directories") or [])
        self._transfers: dict[str, dict[str, Any]] = {}
        self._task_lock = asyncio.Lock()

    def _evict_stale_transfers(
        self,
        now: float | None = None,
        ttl_sec: float = 120.0,
        max_entries: int = 32,
    ) -> None:
        current = time.monotonic() if now is None else now
        stale_ids = [
            tid
            for tid, state in self._transfers.items()
            if (current - float(state.get("updated_at", 0.0))) > ttl_sec
        ]
        for tid in stale_ids:
            self._transfers.pop(tid, None)

        if len(self._transfers) > max_entries:
            overflow = len(self._transfers) - max_entries
            oldest = sorted(
                self._transfers.items(),
                key=lambda item: float(item[1].get("updated_at", 0.0)),
            )[:overflow]
            for tid, _ in oldest:
                self._transfers.pop(tid, None)

    def get_system_info(self, agent_state: str = "online", paused: bool = False) -> dict:
        _, _, sample = self.guardrails.breaker.check()
        disk_root = Path(os.environ.get("SystemDrive", "C:\\")) if os.name == "nt" else Path("/")
        try:
            usage = shutil.disk_usage(disk_root)
            disk_total_gb = round(usage.total / (1024.0 ** 3), 2)
            disk_free_gb = round(usage.free / (1024.0 ** 3), 2)
        except OSError:
            disk_total_gb = 0.0
            disk_free_gb = 0.0

        uptime_sec = int(max(0.0, time.time() - self.started_at))
        if psutil is not None:
            try:
                uptime_sec = int(max(0.0, time.time() - float(psutil.boot_time())))
            except Exception:
                pass

        effective_state = "paused" if paused else ("degraded" if self.guardrails.breaker.tripped else agent_state)
        return {
            "os_info": f"{platform.system()} {platform.release()} ({platform.version()})",
            "hostname": socket.gethostname(),
            "cpu_count": os.cpu_count() or 1,
            "cpu_percent": sample["cpu_percent"],
            "ram_percent": sample["ram_percent"],
            "ram_used_mb": sample["ram_used_mb"],
            "ram_total_mb": sample["ram_total_mb"],
            "disk_total_gb": disk_total_gb,
            "disk_free_gb": disk_free_gb,
            "uptime_sec": uptime_sec,
            "agent_state": effective_state,
            "paused": paused,
        }

    def read_file(self, args: dict) -> dict:
        allowed, reason, _ = self.guardrails.breaker.check()
        if not allowed:
            return {"ok": False, "error": reason}

        target = resolve_safe_path(args.get("path", ""), self.allowed_directories)
        if not target.exists():
            raise FileNotFoundError(f"FileNotFound: '{target}' does not exist.")
        if not target.is_file():
            raise IsADirectoryError(f"NotAFile: '{target}' is a directory.")

        offset = max(0, _parse_int(args.get("offset"), "offset", default=0))
        req_length = args.get("length")
        max_lines = (
            max(1, min(_parse_int(req_length, "length"), MAX_READ_LINES))
            if req_length is not None
            else MAX_READ_LINES
        )

        file_size = target.stat().st_size
        if file_size > MAX_FILE_BYTES:
            return {
                "ok": False,
                "error": (
                    f"FileTooLargeError: File '{target}' ({file_size} bytes) exceeds "
                    f"maximum allowed read_file size of {MAX_FILE_BYTES} bytes; use file_transfer."
                ),
            }

        with target.open("rb") as probe_fh:
            probe = probe_fh.read(READ_PROBE_BYTES)
        if _is_binary_bytes(probe):
            return {
                "ok": False,
                "error": f"BinaryFileError: Binary file not supported by read_file; use file_transfer ('{target}').",
            }

        collected: list[str] = []
        bytes_read = 0
        truncated = False

        with target.open("r", encoding="utf-8", errors="replace") as fh:
            for idx, line in enumerate(fh):
                if idx < offset:
                    continue
                if len(collected) >= max_lines:
                    truncated = True
                    break
                line_bytes = len(line.encode("utf-8", errors="replace"))
                if bytes_read + line_bytes > MAX_READ_BYTES:
                    if not collected:
                        # Single very long line: slice cleanly to MAX_READ_BYTES
                        slice_text = line.encode("utf-8", errors="replace")[:MAX_READ_BYTES].decode(
                            "utf-8", errors="ignore"
                        )
                        collected.append(slice_text)
                        bytes_read += len(slice_text.encode("utf-8"))
                    truncated = True
                    break
                collected.append(line)
                bytes_read += line_bytes

        content = "".join(collected)
        return {
            "ok": True,
            "message": f"Read {len(collected)} line(s) ({bytes_read} bytes) from {target}.",
            "result": {
                "path": str(target),
                "content": content,
                "offset": offset,
                "lines_read": len(collected),
                "bytes_read": bytes_read,
                "size": file_size,
                "truncated": truncated,
            },
        }

    def write_file(self, args: dict) -> dict:
        allowed, reason, _ = self.guardrails.breaker.check()
        if not allowed:
            return {"ok": False, "error": reason}

        target = resolve_safe_path(args.get("path", ""), self.allowed_directories)
        mode = str(args.get("mode") or "rewrite").strip().lower()
        if mode not in ("rewrite", "append"):
            raise ValueError("Invalid write_file mode; expected 'rewrite' or 'append'.")

        if args.get("content_base64") is not None:
            raw_b64 = str(args.get("content_base64") or "")
            if len(raw_b64) > MAX_WRITE_B64_CHARS:
                raise ValueError(
                    f"WritePayloadTooLarge: Payload exceeds maximum allowed size of {MAX_WRITE_BYTES} bytes."
                )
            raw_bytes = _decode_base64_strict(raw_b64, "content_base64")
            if len(raw_bytes) > MAX_WRITE_BYTES:
                raise ValueError(
                    f"WritePayloadTooLarge: Payload ({len(raw_bytes)} bytes) exceeds maximum allowed size of {MAX_WRITE_BYTES} bytes."
                )
            target.parent.mkdir(parents=True, exist_ok=True)
            open_mode = "ab" if mode == "append" else "wb"
            with target.open(open_mode) as fh:
                fh.write(raw_bytes)
            bytes_written = len(raw_bytes)
        else:
            text = str(args.get("content") if args.get("content") is not None else "")
            encoded = text.encode("utf-8")
            if len(encoded) > MAX_WRITE_BYTES:
                raise ValueError(
                    f"WritePayloadTooLarge: Payload ({len(encoded)} bytes) exceeds maximum allowed size of {MAX_WRITE_BYTES} bytes."
                )
            target.parent.mkdir(parents=True, exist_ok=True)
            open_mode = "a" if mode == "append" else "w"
            with target.open(open_mode, encoding="utf-8") as fh:
                fh.write(text)
            bytes_written = len(encoded)

        return {
            "ok": True,
            "message": f"Written {bytes_written} bytes to {target} ({mode}).",
            "result": {
                "path": str(target),
                "bytes_written": bytes_written,
                "mode": mode,
            },
        }

    def list_directory(self, args: dict) -> dict:
        allowed, reason, _ = self.guardrails.breaker.check()
        if not allowed:
            return {"ok": False, "error": reason}

        target = resolve_safe_path(args.get("path", "."), self.allowed_directories)
        if not target.exists():
            raise FileNotFoundError(f"PathNotFound: '{target}' does not exist.")
        if not target.is_dir():
            raise NotADirectoryError(f"NotADirectory: '{target}' is not a directory.")

        raw_depth = args.get("depth")
        depth = (
            DEFAULT_LIST_DEPTH
            if raw_depth is None
            else max(1, min(_parse_int(raw_depth, "depth"), MAX_LIST_DEPTH))
        )

        entries: list[dict[str, Any]] = []
        truncated = False

        def walk_dir(current: Path, current_depth: int) -> None:
            nonlocal truncated
            if truncated and len(entries) >= MAX_TOTAL_DIR_ENTRIES:
                return
            try:
                children = sorted(
                    current.iterdir(),
                    key=lambda p: (not p.is_dir(), p.name.lower()),
                )
            except OSError:
                return

            if not children:
                return
            if len(entries) >= MAX_TOTAL_DIR_ENTRIES:
                truncated = True
                return

            if len(children) > MAX_DIR_ENTRIES:
                truncated = True
                children = children[:MAX_DIR_ENTRIES]

            for child in children:
                if len(entries) >= MAX_TOTAL_DIR_ENTRIES:
                    truncated = True
                    return
                try:
                    is_dir = child.is_dir()
                except OSError:
                    is_dir = False
                try:
                    size = 0 if is_dir else child.stat().st_size
                except OSError:
                    size = 0
                rel = str(child.relative_to(target))
                entries.append(
                    {
                        "name": rel,
                        "path": str(child),
                        "type": "dir" if is_dir else "file",
                        "tag": "[DIR]" if is_dir else "[FILE]",
                        "size": size,
                    }
                )
                if is_dir and current_depth < depth:
                    walk_dir(child, current_depth + 1)
                    if truncated and len(entries) >= MAX_TOTAL_DIR_ENTRIES:
                        return

        walk_dir(target, 1)
        return {
            "ok": True,
            "message": f"Listed {len(entries)} entry(ies) in {target}.",
            "result": {
                "path": str(target),
                "depth": depth,
                "entries": entries,
                "truncated": truncated,
            },
        }

    def delete_path(self, args: dict) -> dict:
        allowed, reason, _ = self.guardrails.breaker.check()
        if not allowed:
            return {"ok": False, "error": reason}

        raw = str(args.get("path") or "")
        target = resolve_safe_path(raw, self.allowed_directories)
        if is_dangerous_root(target, raw):
            raise PermissionError(
                f"DeleteBlocked: Refusing to delete protected root path '{raw or target}'."
            )
        if not target.exists():
            raise FileNotFoundError(f"PathNotFound: '{target}' does not exist.")

        if target.is_dir() and not target.is_symlink():
            shutil.rmtree(target)
        else:
            target.unlink()

        return {
            "ok": True,
            "message": f"Deleted {target}.",
            "result": {"deleted": True, "path": str(target)},
        }

    async def handle_tool_request(
        self,
        msg: dict,
        agent_state: str = "online",
        paused: bool = False,
    ) -> dict:
        request_id = str(msg.get("request_id") or msg.get("requestId") or "")
        tool = str(msg.get("tool") or "")
        args = msg.get("args") if isinstance(msg.get("args"), dict) else {}

        if self._task_lock.locked():
            return {
                "type": "tool_response",
                "request_id": request_id,
                "ok": False,
                "message": AGENT_BUSY_ERROR,
                "result": None,
                "error": AGENT_BUSY_ERROR,
            }

        async with self._task_lock:
            try:
                if tool == "get_system_info":
                    info = await asyncio.to_thread(self.get_system_info, agent_state, paused)
                    return {
                        "type": "tool_response",
                        "request_id": request_id,
                        "ok": True,
                        "message": "System telemetry collected.",
                        "result": info,
                        "error": None,
                    }

                if tool == "execute_command":
                    res = await self.guardrails.execute_command(
                        command=str(args.get("command") or ""),
                        timeout_sec=args.get("timeout_sec"),
                        shell=str(args.get("shell") or "auto"),
                    )
                    return {
                        "type": "tool_response",
                        "request_id": request_id,
                        "ok": res["ok"],
                        "message": (
                            f"exit code {res['exit_code']} ({res['duration_ms']}ms)"
                            if res["ok"]
                            else str(res["error"] or "Command execution failed.")
                        ),
                        "result": {
                            "stdout": res["stdout"],
                            "stderr": res["stderr"],
                            "exit_code": res["exit_code"],
                            "duration_ms": res["duration_ms"],
                            "truncated": res["truncated"],
                            "status": res["status"],
                        },
                        "error": res["error"],
                    }

                if tool == "read_file":
                    out = await asyncio.to_thread(self.read_file, args)
                elif tool == "write_file":
                    out = await asyncio.to_thread(self.write_file, args)
                elif tool == "list_directory":
                    out = await asyncio.to_thread(self.list_directory, args)
                elif tool == "delete_path":
                    out = await asyncio.to_thread(self.delete_path, args)
                else:
                    return {
                        "type": "tool_response",
                        "request_id": request_id,
                        "ok": False,
                        "message": f"UnknownTool: '{tool}' is not supported.",
                        "result": None,
                        "error": f"UnknownTool: '{tool}' is not supported.",
                    }

                ok = bool(out.get("ok"))
                err = out.get("error")
                return {
                    "type": "tool_response",
                    "request_id": request_id,
                    "ok": ok,
                    "message": out.get("message") or err or ("Completed." if ok else "Failed."),
                    "result": out.get("result"),
                    "error": None if ok else str(err or out.get("message") or "Tool failed."),
                }
            except Exception as exc:  # noqa: BLE001 — preserve exact error
                err_msg = str(exc)
                return {
                    "type": "tool_response",
                    "request_id": request_id,
                    "ok": False,
                    "message": err_msg,
                    "result": None,
                    "error": err_msg,
                }

    async def handle_file_chunk_async(self, msg: dict) -> dict:
        transfer_id = str(msg.get("transfer_id") or "").strip()
        try:
            seq = _parse_int(msg.get("seq"), "seq", default=0)
        except ValueError:
            seq = 0
        request_id = str(msg.get("request_id") or f"{transfer_id}:{seq}")

        if self._task_lock.locked():
            return {
                "type": "file_chunk_ack",
                "request_id": request_id,
                "transfer_id": transfer_id,
                "seq": seq,
                "ok": False,
                "message": AGENT_BUSY_ERROR,
                "result": None,
                "error": AGENT_BUSY_ERROR,
            }

        async with self._task_lock:
            return await asyncio.to_thread(self.handle_file_chunk, msg)

    def handle_file_chunk(self, msg: dict) -> dict:
        self._evict_stale_transfers()
        transfer_id = str(msg.get("transfer_id") or "").strip()
        seq = 0
        name = Path(str(msg.get("name") or "upload.bin")).name
        request_id = str(msg.get("request_id") or f"{transfer_id}:0")
        multi_file = bool(msg.get("multi_file"))
        op = str(msg.get("op") or "push").strip().lower()

        try:
            seq = _parse_int(msg.get("seq"), "seq", default=0)
            request_id = str(msg.get("request_id") or f"{transfer_id}:{seq}")
            if not transfer_id:
                raise ValueError("Missing transfer_id.")

            allowed, reason, _ = self.guardrails.breaker.check()
            if not allowed:
                raise RuntimeError(reason)

            if op == "pull":
                raw_source = str(msg.get("remote_path") or msg.get("remotePath") or msg.get("path") or "").strip()
                if not raw_source:
                    raise ValueError("Missing remote_path for file pull.")
                source = resolve_safe_path(
                    raw_source,
                    self.allowed_directories,
                    default_base=_default_upload_dir(),
                )
                if not source.exists():
                    raise FileNotFoundError(f"FileNotFound: '{source}' does not exist.")
                if source.is_dir() or not source.is_file():
                    raise IsADirectoryError(f"NotAFile: '{source}' is not a regular file.")
                file_size = source.stat().st_size
                if file_size > MAX_FILE_BYTES:
                    raise ValueError(
                        f"FileTooLarge: '{source.name}' ({file_size} bytes) exceeds maximum allowed pull size of {MAX_FILE_BYTES} bytes."
                    )
                raw_bytes = source.read_bytes()
                sha256_hex = hashlib.sha256(raw_bytes).hexdigest()
                full_b64 = base64.b64encode(raw_bytes).decode("ascii")
                chunk_chars = max(1024, _parse_int(msg.get("chunk_size"), "chunk_size", default=PULL_CHUNK_B64_CHARS))
                total_chunks = max(1, math.ceil(len(full_b64) / chunk_chars))
                if seq < 0 or seq >= total_chunks:
                    raise ValueError(f"Invalid pull chunk sequence {seq} for total {total_chunks}.")
                chunk_data = full_b64[seq * chunk_chars : (seq + 1) * chunk_chars]
                return {
                    "type": "file_chunk_ack",
                    "request_id": request_id,
                    "transfer_id": transfer_id,
                    "seq": seq,
                    "ok": True,
                    "message": f"Pulled {source.name} ({len(raw_bytes)} bytes).",
                    "result": {
                        "name": source.name,
                        "path": str(source),
                        "size": len(raw_bytes),
                        "sha256": sha256_hex,
                        "seq": seq,
                        "total": total_chunks,
                        "data": chunk_data,
                    },
                    "error": None,
                }

            raw_total = _parse_int(msg.get("total"), "total", default=1)
            if raw_total < 1:
                raise ValueError(f"Invalid total chunk count: {raw_total}.")
            total = raw_total
            if seq < 0 or seq >= total:
                raise ValueError(f"Invalid chunk sequence {seq} for total {total}.")

            raw_dest = str(msg.get("remote_path") or msg.get("remotePath") or name).strip()
            default_base = _default_upload_dir()
            dest = resolve_safe_path(raw_dest, self.allowed_directories, default_base=default_base)
            if multi_file:
                if raw_dest and raw_dest != name:
                    if dest.exists() and not dest.is_dir():
                        raise FileExistsError(
                            "Target path is an existing file; specify a directory for multi-file upload."
                        )
                    dest = resolve_safe_path(str(dest / name), self.allowed_directories)
                elif dest.exists() and dest.is_dir():
                    dest = resolve_safe_path(str(dest / name), self.allowed_directories)
            elif raw_dest.endswith(("/", "\\")) or (dest.exists() and dest.is_dir()):
                dest = resolve_safe_path(str(dest / name), self.allowed_directories)

            now = time.monotonic()
            chunk_b64 = str(msg.get("data") or "")
            expected_sha256 = str(msg.get("sha256") or "").strip().lower()
            state = self._transfers.setdefault(
                transfer_id,
                {
                    "dest": dest,
                    "total": total,
                    "chunks": {},
                    "total_b64_chars": 0,
                    "sha256": "",
                    "updated_at": now,
                },
            )
            if state["total"] != total:
                raise ValueError(
                    f"Inconsistent chunk total for transfer '{transfer_id}': expected {state['total']}, got {total}."
                )
            if expected_sha256:
                state["sha256"] = expected_sha256
            prev_b64 = state["chunks"].get(seq, "")
            next_b64_chars = int(state.get("total_b64_chars", 0)) - len(prev_b64) + len(chunk_b64)
            if next_b64_chars > MAX_TRANSFER_B64_CHARS:
                raise ValueError(
                    f"Transfer exceeds maximum allowed size of {MAX_TRANSFER_BYTES} bytes."
                )
            state["updated_at"] = now
            state["total_b64_chars"] = next_b64_chars
            state["chunks"][seq] = chunk_b64

            if seq == total - 1:
                missing = [i for i in range(total) if i not in state["chunks"]]
                if missing:
                    raise ValueError(
                        f"Incomplete file transfer: received {len(state['chunks'])}/{total} chunks (missing chunk {missing[0]})."
                    )
                assembled_b64 = "".join(state["chunks"][i] for i in range(total))
                payload = _decode_base64_strict(assembled_b64, "data")
                if len(payload) > MAX_TRANSFER_BYTES:
                    raise ValueError(
                        f"Transfer ({len(payload)} bytes) exceeds maximum allowed size of {MAX_TRANSFER_BYTES} bytes."
                    )
                actual_sha256 = hashlib.sha256(payload).hexdigest().lower()
                expected = str(state.get("sha256") or "").strip().lower()
                if expected and actual_sha256 != expected:
                    raise ValueError(
                        f"FileCorruptError: SHA-256 checksum mismatch for '{dest.name}' (expected {expected}, got {actual_sha256})."
                    )
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(payload)
                self._transfers.pop(transfer_id, None)
                ok_msg = f"Uploaded {name} to {dest} ({len(payload)} bytes)."
                return {
                    "type": "file_chunk_ack",
                    "request_id": request_id,
                    "transfer_id": transfer_id,
                    "seq": seq,
                    "ok": True,
                    "message": ok_msg,
                    "result": {
                        "path": str(dest),
                        "bytes_written": len(payload),
                        "sha256": actual_sha256,
                    },
                    "error": None,
                }

            return {
                "type": "file_chunk_ack",
                "request_id": request_id,
                "transfer_id": transfer_id,
                "seq": seq,
                "ok": True,
                "message": f"Chunk {seq + 1}/{total} received.",
                "result": {"seq": seq, "total": total},
                "error": None,
            }
        except Exception as exc:  # noqa: BLE001
            if transfer_id:
                self._transfers.pop(transfer_id, None)
            err_msg = f"FileTransferFailed: {exc}"
            return {
                "type": "file_chunk_ack",
                "request_id": request_id,
                "transfer_id": transfer_id,
                "seq": seq,
                "ok": False,
                "message": err_msg,
                "result": None,
                "error": err_msg,
            }

