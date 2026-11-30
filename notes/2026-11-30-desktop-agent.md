# 2026-11-30 — Python Desktop Agent (`agent/`) & Nuitka Builder

## Plan & Implementation
1. Inspected `hub/do-worker/src/index.ts`, `hub/functions/ws/agent.ts`, and `hub/functions/mcp/[deviceId].ts` to align 100% on `auth`, `heartbeat`, `tool_request`, `tool_response`, `file_chunk`, `file_chunk_ack`, and `control` frames.
2. Split `agent/` into modular components:
   - `agent/guardrails.py`: 5-layer hardware guardrails (`psutil` RAM/CPU circuit breaker, Windows `BELOW_NORMAL_PRIORITY_CLASS | CREATE_NO_WINDOW`, `asyncio.Semaphore(1)`, hard 15s/30s timeout with `taskkill /PID /T /F` + child cleanup, 32 KB output cap, 100 KB / 500-line read cap).
   - `agent/tools.py`: `get_system_info`, `execute_command`, `read_file` (offset/length/binary guard), `write_file` (`content` rewrite/append + `content_base64`), `list_directory` (depth + 100-entry cap), `delete_path` (root-drive guard), and chunked `file_chunk` upload assembly returning `file_chunk_ack`.
   - `agent/tray.py`: `pystray` + `pillow` tray icon (`Connected`/`Paused`/`Reconnecting`, Pause/Resume, Open `config.json`, Quit) with graceful headless fallback.
   - `agent/agent.py`: Executable/script-relative `config.json` bootstrap from `config.example.json`, outbound WSS with exponential backoff (`1s..30s`), 10s heartbeats, `control` (`pause`/`resume`/`kill`) handling.
   - `agent/build.bat`: Nuitka `--onefile --windows-console-mode=disable` builder producing `dist\AxonDesk.exe`.
   - `agent/test_agent.py`: Unit tests covering guardrails, timeout/process-tree cleanup, output caps, file tools, chunked upload, pause control, tray headless fallback, and WS frame shapes.

## Verification Log
- `python3 -m unittest agent/test_agent.py -v`: PASS (10/10).
