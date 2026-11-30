# Changelog

All notable changes to AxonDesk are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- Project documentation suite: `project/MISSION_AND_FEATURES.md` (A-to-Z spec), `project/ARCHITECTURE.md` (frozen wire/schema/guardrail contract), `project/UI_DESIGN_SYSTEM.md` (design freeze).
- Dev-docs workflow: `notes/`, `docs/`, `project/README.md`, `MANIFEST.md` files; AGENTS.md read-first + docs-first rules.
- PWA scaffold: manifest, service worker, installable dashboard shell.
- UI kit: full `components/ui` primitive set + layout shell + section skeletons.
- Dependency-free history router with reload-safe unique URLs.
- Worker skeleton: Hono routes, `AxonHubDO` Durable Object, MCP tool definitions.
- Agent skeleton: WSS client, circuit breaker, low-priority exec, Nuitka build script.

### Changed
- `agent/config.example.json` moved to flat schema (`hub_ws_url`, `device_token`, `max_ram_percent`, `max_cpu_percent`, `cmd_timeout_sec`).
