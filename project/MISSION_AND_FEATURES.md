# AxonDesk — Mission, Product & Feature Specification

> **Status:** FROZEN (Pre-Feature Lock). This document is the single source of truth for what AxonDesk is, who it serves, and what it does. Any feature not defined here or in `project/ARCHITECTURE.md` is out of scope. AI agents MUST read this file before implementing any phase.

---

## Section 1: Project Identity

- **Project Name:** `AxonDesk`
- **Tagline:** *Ultra-lightweight, resource-guarded MCP bridge connecting AI agents to multiple desktops via Cloudflare Edge.*

### Core Components

1. **AxonDesk Edge Hub** (`hub/`) — Serverless MCP Server + Compact Multi-Device PWA Dashboard hosted on Cloudflare Workers & SQLite-backed Durable Objects.
2. **AxonDesk Desktop Agent** (`agent/`) — Standalone lightweight Windows executable (`AxonDesk.exe`) compiled with Nuitka (~15–25 MB typical idle RAM).

---

## Section 2: Project Mission & Vision

- **Mission:** Provide a free, self-hostable, ultra-lightweight bridge between modern AI models (ChatGPT, Claude, Cursor, MCP clients) and personal or workplace computers — without heavy local runtimes, unstable quick tunnels, or system-freezing RAM/CPU spikes.
- **Vision:** Make remote AI-assisted desktop control as reliable, safe, and resource-predictable as a native system service, enabling both solo developers and teams to manage multiple machines from one compact dashboard.

---

## Section 3: Why AxonDesk Is Being Built (Problem vs. Solution)

### The Problem with Existing Setups

- Running local Node.js MCP wrappers (`supergateway` + `desktop-commander`) alongside `cloudflared` spawns multiple heavy processes consuming ~150–250+ MB idle RAM.
- Lack of hardware resource limits allows heavy file reads or runaway shell commands to push RAM/CPU to 100%, freezing or shutting down the host PC.
- Free quick tunnels expire on network drops, breaking saved ChatGPT/Claude MCP URLs.
- Managing multiple computers requires separate tunnels, subdomains, and manual restarts.

### The AxonDesk Solution

- Replaces local Node.js + `cloudflared` with a single native `.exe` agent maintaining a persistent outbound `wss://` connection to Cloudflare Edge.
- Enforces a 5-layer hardware guardrail (RAM/CPU circuit breaker, `BELOW_NORMAL` process priority, single-task queue, hard timeout with process-tree kill, and output/file size caps).
- Provides a permanent custom domain URL, multi-device dashboard, and automatic reconnect on internet interruptions.

---

## Section 4: Who Can Use AxonDesk (Target Personas)

1. **ChatGPT Plus/Pro & Claude Users:** Connect personal PCs to web and mobile AI apps using a permanent Streamable HTTP MCP URL.
2. **Software Developers & DevOps Engineers:** Run builds, inspect logs, manage local Git repositories, and transfer files across Home PC, Office PC, and Windows Build Servers.
3. **Automation Builders & Freelancers:** Execute local scripts and file workflows remotely while keeping host machines protected from resource exhaustion.
4. **Open-Source Self-Hosters:** Deploy the entire hub on a **Cloudflare Free account** with zero recurring server costs.

---

## Section 5: Where AxonDesk Will Be Used (Environments & Integrations)

- **Cloud Infrastructure:** Cloudflare Free Tier (Workers with Static Assets + SQLite-backed Durable Objects using WebSocket Hibernation API).
- **Host Machines:** Windows 10, Windows 11, and Windows Server (x64 standalone `AxonDesk.exe`).
- **AI Clients:** ChatGPT (Custom MCP Plugins / Connectors), Claude Desktop/Web, VS Code (Copilot / Cline), Cursor, or any Streamable HTTP MCP client.
- **Control Interfaces:** Desktop Web Browsers (Sidebar layout) and Mobile Devices (Installable PWA behaving like a native mobile app).

---

## Section 6: When AxonDesk Will Be Used (Scenarios & Triggers)

- **Remote Mobile Access:** Controlling a home or office PC directly from the ChatGPT mobile app while traveling.
- **Multi-Machine Orchestration:** Switching between or coordinating tasks across multiple PCs (`Home-PC`, `Office-PC`, `Build-Server`) from a single hub.
- **Resource-Constrained Workloads:** Running AI-driven file and terminal automation on laptops or VPS instances where preventing RAM/CPU overload is critical.
- **Quick File Delivery:** Dragging and dropping files from a phone or another browser directly onto a remote desktop folder via the PWA Dashboard.

---

## Section 7: What Can Be Done with AxonDesk (Complete Feature Matrix)

1. **Multi-Device Management:** Register, rename, pause (emergency kill-switch), or revoke multiple PCs from one dashboard; each device receives an isolated MCP endpoint (`/mcp/:deviceId?token=...`).
2. **Live Hardware Telemetry:** Real-time monitoring of `Online/Offline` status, `CPU %`, `RAM %`, `RAM Used/Total (MB)`, OS version, and last heartbeat timestamp.
3. **Hardware-Guarded Terminal Execution (`execute_command`):**
   - Pre-execution circuit breaker blocks commands if RAM > 85% or CPU > 90%.
   - Executes subprocesses at Windows `BELOW_NORMAL_PRIORITY_CLASS`.
   - Single-task semaphore (`max_concurrent = 1`) queues overlapping AI tool calls.
   - Hard timeout (15s default, 30s max) terminates hung command trees (`taskkill /T /F`).
   - Caps stdout/stderr output at 32 KB to prevent memory spikes.
4. **Safe Filesystem Operations (`read_file`, `write_file`, `list_directory`, `delete_path`):**
   - Caps file reads at 100 KB / 500 lines per call to prevent large-file memory bloat.
   - Supports directory listing, file creation/editing, and controlled deletion.
5. **Drag-and-Drop File Transfer (PWA Dashboard):** Upload files via the global `Dropzone` component directly to a target folder on any connected PC.
6. **Live Execution Logs & Exact Toast Reporting:** Every tool call and UI action logs duration, status, and exact unmodified success/error messages.

---

## Section 8: How AxonDesk Works & How to Use It (End-to-End Workflow)

1. **Deploy Hub:** Deploy `hub/` to Cloudflare Workers (Free plan) on a custom domain (e.g., `mcp.yourdomain.com`) with an `ADMIN_KEY`.
2. **Register Device:** Log into the compact PWA Dashboard, click **Add Device** (e.g., `Home-PC`), and copy the generated `device_id`, `device_token`, and permanent MCP URL.
3. **Run Agent on PC:** Place `config.json` next to `AxonDesk.exe` and launch it. The agent establishes an outbound `wss://` tunnel to Cloudflare, sends heartbeats every 10s, and auto-reconnects if Wi-Fi/internet drops.
4. **Connect AI Client:** Paste `https://mcp.yourdomain.com/mcp/<device_id>?token=<device_token>` into ChatGPT (`Add custom MCP server` → `No authentication`) or Claude, and enable **Always Allow** for seamless automation.

---

## Section 9: Technology Stack

- **Edge Backend:** Cloudflare Workers, SQLite-backed Durable Objects (WebSocket Hibernation), Hono, `@modelcontextprotocol/sdk` (`WebStandardStreamableHTTPServerTransport`), Zod, TypeScript.
- **Compact Frontend PWA:** Vite, React, Tailwind CSS + central `globals.css` tokens (`"Segoe UI"` only, Light/Dark themes, zero box-shadows, max `4px` radius, History URL Router, `manifest.webmanifest` + `sw.js`).
- **Desktop Agent:** Python 3.12, `websockets`, `psutil`, `asyncio`, `pystray` + `pillow`, compiled into a standalone single-file `.exe` using **Nuitka**.

> Note: the current frontend uses the frozen custom `globals.css` token system (equivalent guarantees to Tailwind: single source of truth, zero page CSS). Tailwind is not required unless a later phase explicitly adopts it.

---

## Section 10: Concrete Usage Examples & Reference Scenarios

### Example 1 — Remote Project Check via ChatGPT

User asks ChatGPT from mobile: *"Check D:\Projects on Home-PC, find the latest error log, and summarize the last 50 lines."*

→ Edge Hub routes `list_directory` and `read_file` over WSS → Agent reads capped lines (100 KB / 500 lines) and returns output → ChatGPT summarizes.

### Example 2 — Hardware Circuit Breaker Protection

User triggers a heavy build script while PC RAM is at 88%.

→ Agent's `psutil` pre-check trips the circuit breaker and returns:

```
CircuitBreakerTriggered: System RAM at 88.4% (limit 85.0%). Command aborted to prevent system freeze.
```

→ PC stays responsive; the exact message is logged and toasted verbatim.

### Example 3 — Multi-PC File Transfer

User opens the AxonDesk PWA on mobile, selects `Office-PC`, and drops `invoice.pdf` into the `Dropzone`.

→ File chunks stream via Durable Object WSS → agent writes to `C:\Users\...\Desktop\invoice.pdf` → exact Toast confirmation with bytes written.

---

## Section 11: Strict Engineering & Anti-Hallucination Guardrails for AI Agents

- **No Scope Creep:** Only build features defined in `project/MISSION_AND_FEATURES.md` and `project/ARCHITECTURE.md`. Do not add unrequested databases, third-party auth providers, or bloated dependencies.
- **UI Freeze Compliance:** Strictly obey `AGENTS.md` and `project/UI_DESIGN_SYSTEM.md` — never write inline styles, custom CSS outside `globals.css`, shadows, rounded cards (>4px), bold `700+` fonts, or helper subtitle noise text.
- **Exact Error Transparency:** Always surface original, exact error strings from the Worker or Desktop Agent in both Toast notifications and Command Logs.
- **Phase-by-Phase Execution:** Complete only the currently requested phase, verify all files, and update `MEMORY.md` before stopping.
- **Read-Before-Build:** Before implementing ANY phase, read `AGENTS.md`, `MEMORY.md`, `project/UI_DESIGN_SYSTEM.md`, `project/ARCHITECTURE.md`, and this file. If any requirement is ambiguous, stop and ask — do not invent behavior.
