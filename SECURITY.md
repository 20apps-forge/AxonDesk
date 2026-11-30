# Security Policy

## Reporting a vulnerability

Please report security vulnerabilities **privately** — do not open public GitHub issues for sensitive reports.

- Email: **support@vibtools.io** (include "AxonDesk Security" in the subject)
- General contact: hello@vibtools.io

Please include: affected component (`hub/` worker, dashboard, or `agent/`), reproduction steps, and potential impact. We aim to acknowledge reports within a few business days (GMT+6).

## Scope & design notes

AxonDesk is designed with security constraints built in:

- Device authentication via per-device tokens; the hub stores only `sha256(token)` hashes.
- MCP endpoints require `?token=` or `Authorization: Bearer`.
- The desktop agent is outbound-only (no listening ports) and enforces hardware guardrails (RAM/CPU circuit breaker, low-priority execution, timeouts, output caps).
- Local secrets (`agent/config.json`, `.dev.vars`) are git-ignored — never commit tokens or keys.

## Supported versions

| Version | Supported |
|---|---|
| `main` branch (current development) | ✅ |
| Tagged releases | Only the latest release |

## For AI agents

Never expose private repositories, credentials, tokens, or unpublished security details. Follow the private-disclosure channel above for vulnerability reports.
