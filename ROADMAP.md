# canvas-mcp Roadmap

This document is the top-level index of planned work. Items with dedicated design documents link to them; all others are specified here.

**Status legend:** `[ ]` planned · `[~]` in progress · `[x]` complete (kept for history)

---

## 1. Test Suite Restructuring

> Full specification: [TESTING.md](TESTING.md)

Four discrete issues, each independently actionable:

| # | Status | Issue |
|---|--------|-------|
| 1.1 | `[x]` | `packages/core` has no unit tests — add `packages/core/tests/unit/` covering `ConfigManager`, `renderTemplate`, attendance matching, CSV parsing, Levenshtein, and context tools (10 test files, 81 tests). `SecureStore` does not yet have dedicated tests. |
| 1.2 | `[x]` | Integration tests live at the repo root — move `tests/integration/` into `packages/teacher/tests/integration/` and consolidate vitest configs |
| 1.3 | `[x]` | `context.test.ts` tests a core-package function but lives in teacher's unit tree — move to `packages/core/tests/unit/tools/` |
| 1.4 | `[x]` | `connectivity.test.ts` is a one-off environment check with a misleading name — rename to `environment.test.ts` |

---

## 2. Template System Generalization

> Full specification: [docs/TEMPLATE_SYSTEM_ROADMAP.md](docs/TEMPLATE_SYSTEM_ROADMAP.md)

Move program-specific scaffolding out of source code and into a user-editable template directory (`~/.config/mcp/canvas-mcp/templates/`). Introduces a JSON manifest format, Handlebars rendering, and a `blueprint` / `manual` dual-mode interface for `build_module`.

| # | Status | Task |
|---|--------|------|
| 2.1 | `[x]` | Create `TemplateService` — directory scanning, manifest parsing, version validation, Handlebars rendering |
| 2.2 | `[x]` | Convert hardcoded templates to default JSON/HBS files under `src/templates/defaults/`; seed to user config dir on first run |
| 2.3 | `[x]` | Update `build_module` schema: replace `template` discriminant with `mode: blueprint \| manual` |
| 2.4 | `[x]` | Update `create_item`: add optional `template_name` / `template_data` fields |
| 2.5 | `[x]` | Add `type: 'templates'` to `list_items` for LLM introspection |
| 2.6 | `[x]` | Remove hardcoded scaffolding logic from `src/templates/index.ts` |

---

## 3. PII / Privacy Improvements

> Context and tradeoffs: [docs/PII_ARCHITECTURE.md](docs/PII_ARCHITECTURE.md)

### 3.1 Eliminate the Disk Sidecar

**Status:** `[x]` *(resolved by removal)*

`SidecarManager` and its plaintext `pii_session.json` file existed only so Gemini CLI hooks could read the token→name mapping. Both were removed along with Gemini CLI support, so the planned Unix-socket replacement is no longer needed. The session token map now lives only in memory.

### 3.2 Server-Start Roster Pre-Fetch

**Status:** Removed

The startup enrollment fetch existed to write the sidecar before the first message, closing a first-message blindspot in the Gemini CLI `before_model` hook. It was removed along with the hook. `RosterStore` still preloads known students into `SecureStore` at startup.

### 3.3 Fuzzy Name Matching in `before_model` Hook

**Status:** Removed

The three-phase fuzzy matching pipeline ran inside the Gemini CLI `before_model` hook and was removed with it. The hand-rolled Levenshtein function remains in `packages/core/src/matching/` for attendance name matching.

### 3.4 Cleanup on Fatal Startup Errors

**Status:** `[x]`

`SecureStore` was moved to module scope so the `cleanup()` function is reachable from the top-level `.catch()` handler, not just from signal handlers registered inside `main()`. Ensures the in-memory session key is zeroed regardless of how the process exits.

---

## 4. Distribution

### 4.1 HTTP/SSE Transport

**Status:** `[ ]` *(someday)*

Add HTTP/SSE as an alternative transport alongside stdio. Required for containerized distribution and enables a persistent-server model (one container, many client connections) rather than per-session process spawning.

The MCP SDK supports `StreamableHTTPServerTransport`. This would be an opt-in mode (`--transport http --port 3000`) with stdio remaining the default.

### 4.2 Docker Image and Containerized Distribution

**Status:** `[ ]` *(someday)*

Package canvas-mcp as a Docker image for distribution to other teachers. Target workflow: `docker compose up`, then point the AI client at `http://localhost:3000`. Eliminates the Node.js install requirement for end users.

**Prerequisites:** HTTP/SSE transport (4.1) must land first. The `docker run --rm -i` pattern for stdio-over-Docker is functional but too awkward to recommend to non-technical instructors.

**Scope when ready:**
- Publish image to Docker Hub
- Ship a `docker-compose.yml` with volume mounts for `~/.config/mcp/canvas-mcp/` (config and templates)
- Update README setup instructions with a Docker path alongside the current bare-metal path

---

## 5. Attendance Import

> Full specification: [docs/briefs/attendance-import-brief.md](docs/briefs/attendance-import-brief.md)

Import attendance from Zoom participant CSVs into Canvas gradebook. Two-step `parse` → `submit` workflow with FERPA-blinded output.

| # | Status | Task |
|---|--------|------|
| 5.1 | `[x]` | `import_attendance` tool with `parse` action — CSV parsing, roster matching, blinded response |
| 5.2 | `[x]` | `import_attendance` tool with `submit` action — grade posting with dry-run support |
| 5.3 | `[x]` | Integration tests for parse, submit, dry-run, PII blinding |
| 5.4 | `[x]` | Zoom CSV duplicate column bug fix (parser preferred meeting-level columns over participant-level) |
| 5.5 | `[x]` | Test hardening — dedicated seed assignment, per-server parse state (`WeakMap`), grade restoration fix, name-map re-parse test, `min_duration` filtering test |
| 5.6 | `[x]` | Improved name matching — part-to-part Levenshtein comparison, pronoun stripping in CSV parser, full-string tiebreaker for tied fuzzy matches, case-insensitive host filtering |

---

## 6. MCP SDK Discriminated Union Workaround Revert

> Full specification: [docs/MCP_SDK_DISCRIMINATED_UNION_WORKAROUND.md](docs/MCP_SDK_DISCRIMINATED_UNION_WORKAROUND.md)

> **Blocked:** This item cannot proceed until the MCP SDK fixes `normalizeObjectSchema()` to handle discriminated unions. The upstream fix timeline is unknown — track [issue #1643](https://github.com/modelcontextprotocol/typescript-sdk/issues/1643). No action required in this repo until then.

The MCP SDK silently drops `z.discriminatedUnion()` schemas. Eight tools were refactored to flat `z.object()` as a workaround. When the SDK ships a fix:

| # | Status | Task |
|---|--------|------|
| 5.1 | `[ ]` | Check out commit `0ae3e39`, restore `z.discriminatedUnion()` schemas in `find.ts`, `reporting.ts`, `modules.ts` |
| 5.2 | `[ ]` | Remove `!` non-null assertions added to handler code |
| 5.3 | `[ ]` | Run `npm run build && npm run test:unit` to verify |
