# PII Blinding Architecture

## 1. Overview

The privacy layer allows users to analyze student data without exposing PII to the LLM. The MCP server replaces student names and Canvas IDs with opaque session tokens; the real names stay encrypted in the server's memory.

This is an **opt-in feature** (`privacy.blindingEnabled: true` in `config.json`). The server is fully compatible with all MCP clients and needs no client-side hooks.

---

## 2. Core Principles

1. **Opt-In Blinding:** Disabled by default. Enabled via `config.json` (`privacy.blindingEnabled: true`).
2. **Fixed-Format Tokens:** Tokens use the `[STUDENT_NNN]` format and stay stable for the life of the session.
3. **Client-Agnostic Server:** The server does not detect the client type. It returns tokenized responses only.
4. **Memory-Only Token Map:** The token↔name mapping lives only in `SecureStore`'s encrypted in-memory store. No mapping file is written for clients to read.

---

## 3. Technical Architecture

### A. `SecureStore` (`packages/core/src/security/secure-store.ts`)

Manages in-memory PII encryption and tokenization:
- Generates a `sessionId` (UUID) once in the constructor.
- Maps Canvas user IDs → `[STUDENT_NNN]` tokens; encrypts real names with AES-256-GCM using a per-session key that never touches disk.
- Token format (`[STUDENT_NNN]`) is stable across calls.

### B. Configuration (`packages/core/src/config/schema.ts`)

The `privacy` block in `CanvasTeacherConfig`:
```typescript
privacy: {
  blindingEnabled: boolean   // default: false
}
```

### C. Server Lifecycle (`packages/teacher/src/index.ts`)

- **Startup:** `SecureStore` is instantiated at module scope. Students already in the persisted roster (`RosterStore`) are preloaded into `SecureStore`, so they have tokens before any tool call.
- **Shutdown:** A module-scope `cleanup()` function calls `SecureStore.destroy()`, which zero-fills the session key and encrypted entries. It is registered on `SIGINT`, `SIGTERM`, `SIGHUP`, `uncaughtException`, and the top-level `.catch()` handler for fatal startup errors.

### D. Tool Call Lifecycle

When `blindingEnabled` is `true`, every reporting tool that tokenizes PII follows this sequence:

1. Tokenize students via `SecureStore`.
2. Return the blinded result as a single plain-text content block of tokenized JSON.

MCP `audience` annotations are intentionally omitted. Some MCP clients do not implement audience filtering and either ignore or drop annotated content blocks, which causes the model to loop because it never sees the tool result.

---

## 4. Seeing Real Names

Tool responses and the model's replies show `[STUDENT_NNN]` tokens. To see who a token refers to, call `student_pii(action='resolve', student_token='[STUDENT_001]')`, which returns the student's name and Canvas ID. `student_pii(action='list')` returns every token registered in the current session.

Because tool responses carry no `audience` annotations, a resolved name is returned like any other tool result and enters the model's context for that conversation.

---

## 5. Known Tradeoffs & Caveats

### 5.1 Opt-In Default vs. Existing Always-On Blinding
Phase 6 shipped always-on blinding. With opt-in blinding, an existing user who upgrades will have `privacy.blindingEnabled` default to `false`, silently disabling their existing protection. The `ConfigManager` migration detects a missing `privacy` key in the on-disk config and writes `blindingEnabled: true` on first run.
