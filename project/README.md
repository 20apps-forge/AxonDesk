# project/ — Development & Planning Knowledge Base

**Purpose:** The project's living technical encyclopedia. This folder is committed to git and holds ALL A-to-Z development detail: architecture specs, feature docs, per-page/per-function breakdowns, setup instructions, module rationale, file/logic maps, and phase/update logs.

## Rules

- **Every code change/update/fix/add MUST be documented here in markdown at the same time** — no change lands without its doc update.
- For each feature/page/function document: what it does, which files implement it, where the logic lives, why modules were chosen, how to set it up, and when/where it's used.
- Keep step/phase logs: what changed, when, and the reasoning.
- Existing frozen specs live here too — update them via documented change, never silently.

## Contents

| File | Status | Purpose |
|---|---|---|
| `MISSION_AND_FEATURES.md` | FROZEN | A-to-Z product & engineering spec — source of truth |
| `ARCHITECTURE.md` | FROZEN | SQLite schema, WSS protocol, MCP endpoints, guardrails |
| `UI_DESIGN_SYSTEM.md` | FROZEN | Design tokens & component contract |
| `README.md` | Living | This file |
| `MANIFEST.md` | Living | Index of all files in this folder |

## When to use

- Before/while implementing any feature — check specs here first
- After any code change — update or add the relevant markdown here
- Answering "where is X logic?", "why was Y built this way?", "how do I set up Z?"

## When NOT to use

- Dev-time scratch plans → `notes/`
- End-user how-to guides → `docs/`
