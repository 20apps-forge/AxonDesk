# Baseline Freeze v3 — Snapshot & Audit Reconciliation

- **Timestamp:** 2026-11-30T09:19:00-08:00
- **Supersedes:** `notes/2026-11-30-baseline-freeze-v2.md` (Cycle 1 — all 5/5 phases completed)
- **Synced With:** `project/BASELINE.md` (v3) & `notes/2026-11-30-008-production-forensic-audit-report.md` (24 verified findings)

---

## 1. What Changed Since Baseline v2 (Now Frozen in v3)

1. **Cycle 1 Phases 01–05 (`BUG-01`..`BUG-22`):** Completed & verified.
2. **Multi-Device Nickname Management & Unified `/mcp/hub` (`notes/2026-11-30-006`):** Added `devices.nickname`, `users.mcp_token_hash`/`mcp_token_enc`, `PATCH /api/users/devices/:id`, `GET/POST /api/users/mcp-hub`, `list_devices` MCP tool, and nickname-based routing.
3. **Universal Multi-Auth MCP Settings & OAuth 2.0 (`notes/2026-11-30-007`):** Added `/users/mcp-settings`, `mcp_clients` & `oauth_tokens` tables, 5 auth modes (`no_auth`, `bearer`, `oauth2`, `api_key`, `query_token`), `/mcp/c/:clientId/:secretSlug`, `/api/oauth/{register,authorize,token}`, and `/.well-known/{oauth-authorization-server,oauth-protected-resource}`.

---

## 2. Measured Baseline v3 Verification Results

| Verification Check | Result |
|---|---|
| `npm --prefix hub run typecheck` | **PASS** (0 errors) |
| Node `.mjs` tests (`authLogic`, `apiHelpers`, `demoWorkspace`, `deviceNickname`, `mcpClients`) | **20 / 20 PASS** |
| TSX `.ts` tests (`authLogic`, `routingLogic`) | **8 / 8 PASS** |
| Python Agent tests (`agent/test_agent.py`) | **13 / 13 PASS** |
| Total Automated Tests Passing at Freeze | **41 / 41 PASS** |

---

## 3. Baseline v3 ↔ Forensic Report Reconciliation (24 / 24 Mapped)

| Audit Range | Category | Mapped Phase |
|---|---|---|
| `AUDIT-01`, `AUDIT-02`, `AUDIT-03` | Critical Production Showstoppers (CF WS 500, CF MCP Client snake/camel mismatch, Agent infinite spin-loop) | **Phase 01** |
| `AUDIT-04`, `AUDIT-05`, `AUDIT-06`, `AUDIT-09`, `AUDIT-16` | OAuth 2.0 RFC Security, DCR Abuse Limits, Consent CSRF & `/.well-known/*` 404 | **Phase 02** |
| `AUDIT-07`, `AUDIT-08`, `AUDIT-11`, `AUDIT-12`, `AUDIT-13`, `AUDIT-14`, `AUDIT-15`, `AUDIT-17`, `AUDIT-18` | Node ↔ DO Backend Engine Parity, DB Orphan Cleanup, Local Pause Sync & WS Hardening | **Phase 03** |
| `AUDIT-10`, `AUDIT-19` | Python Desktop Agent Thread-Safe Quit & File/Directory Tool Guardrails | **Phase 04** |
| `AUDIT-20`, `AUDIT-21`, `AUDIT-22`, `AUDIT-23`, `AUDIT-24` | UI/UX Consistency, Mobile Nav, Landing Copy, `.env.example`, `_middleware` Perf & Full Test Runner | **Phase 05** |

All 24 verified findings are 100% reconciled with zero omissions. Ready for sequential Scope-Locked execution starting with **Phase 01**.
