# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A STDIO MCP server that exposes the HolyArrs REST API (`/api/v1`) as tools for AI agents: the
library (movies, shows, artists), searches and releases, downloads, requests, subtitles, Sources,
Downloaders, Pick rules, settings and system health. Published to npm as
`@orellbuehler/holyarrs-mcp` and run via `npx`; the compiled `dist/index.js` is the `bin` entry. See
`README.md` for the tool catalog and env-var reference. Sibling projects with the same layout:
`sonarr-mcp`, `radarr-mcp`.

## Commands

```bash
npm run build         # tsc -> dist/
npm test              # vitest run (all tests)
npm run test:watch    # vitest watch
npm run lint          # eslint src
npm run typecheck     # tsc --noEmit
npm run format        # prettier --write .
npm run format:check  # prettier --check . (what CI runs)
npm run spec:update   # refresh holyarrs-openapi.json from the HolyArrs repo
```

Run a single test file or pattern:

```bash
npx vitest run src/__tests__/titles.test.ts
npx vitest run -t "delete_title"
```

CI (`.github/workflows/ci.yml`) runs `format:check`, `lint`, `typecheck`, and `test` in that order —
all must pass. Run them locally before committing.

## Architecture

Request flow: `index.ts` reads config, builds the server via `server.ts:createServer(client)`, and
connects it over stdio. Every tool goes through the one REST `client`.

- **`src/config.ts`** — reads env at import time and **exits the process** if `HOLYARRS_URL`/
  `HOLYARRS_SERVER` or `HOLYARRS_API_KEY` is missing. Normalizes the base URL (adds `http://`, strips
  trailing slashes and a trailing `/api/v1`, keeps a URL base path) and exports `client`.
- **`src/holyarrs/client.ts`** — `HolyArrsClient`, a thin `fetch` wrapper. Auth is the `X-Api-Key`
  header. Returns parsed JSON (or text for non-JSON) and `{ success: true }` for 204 and empty
  bodies. Requests use `redirect: "error"` so the key never goes to another origin. Errors throw
  `"<status> <statusText>: <message>"`, where the message is HolyArrs' `{"error": ...}` text plus any
  extra fields (a 409 plan or `needs_force`), with the API key scrubbed.
- **`src/holyarrs/format.ts`** — `buildQS` (arrays repeated), `ok`/`err`, `pruneUndefined`, `pick`,
  `summarizeIn` (maps the list inside an envelope like `{ titles: [...] }`), the `id` schema and the
  annotation presets.
- **`src/tools/*.ts`** — each exports a `register*Tools(server, client)` function that `server.ts`
  calls: `titles`, `episodes`, `releases`, `downloads`, `requests`, `activity`, `subtitles`,
  `providers`, `settings`, `system`, `discover`, `cleanup`.
- **`holyarrs-openapi.json`** — vendored copy of the HolyArrs OpenAPI description. Reference only,
  not used at runtime, and incomplete in places: the Go handlers in the HolyArrs repo
  (`app/backend/internal/**/routes*.go`) are the truth for params, bodies and whether a PUT is partial.

## Conventions

- **ESM with Node16 module resolution: all relative imports end in `.js`.**
- **Tool handler shape:** `server.tool(name, description, zodShape, annotations, async (args) => {
try { return ok(await client.get(...)); } catch (e) { return err(e); } })`.
- **Annotations follow the name prefix** and `server.test.ts` enforces it: `list_|get_|lookup_|
find_|preview_` are `READ`; `delete_|remove_|clear_` are destructive; `add_|create_|update_|set_|
test_|refresh_|rescan_|search_|sync_|pause_|resume_|approve_|run_` are non-destructive writes.
- **Every param has `.describe()`** (enforced). Keep descriptions short: the whole `tools/list` is
  ~100 KB and every client pays for it each turn. Aim for ≤ 600 bytes per tool; say defaults,
  two-step flows and what gets deleted, not internals.
- **Path ids are `id` from `format.ts`** (positive integers, enforced for params named `id`).
  Strings in a URL path are enums or strict regexes and go through `encodeURIComponent`.
- **Params are `snake_case`, and so is HolyArrs' JSON**, so bodies pass through. Some responses are
  Go structs with PascalCase keys (jobs, events, download records, subtitle rows) — summaries map
  them to snake_case.
- **List tools summarize by default** and offer `detailed: true` where the raw payload is useful.
- **Partial updates:** most HolyArrs PUTs change only the fields sent; send only the given fields.
  Where a PUT replaces the resource (Pick rules, own traits, clean-up rules, the release_gate/downloader/health/
  side_files settings sections) do read-modify-write.
- **Safe defaults.** File deletion is opt-in. Preview/apply flows (`apply`, `plan_hash`, tidy
  `hash`) default to the preview. `remove_download` sends explicit `false`s because the server
  defaults come from Settings and may delete files. `delete_from_holding` (permanent) needs
  `confirm: true`.
- **Out of scope:** restart/shutdown/safe mode/update install, backups, parts/stages/links control,
  users, auth/keys/SSO, migrate, plugins, data packs, import secrets, log download, and create/update
  of anything holding credentials (Sources, Bridges, Downloaders, media servers, Alerts, subtitle
  sites). HolyArrs masks secrets server-side; `list_alerts` also hides ntfy topics and Pushover user
  keys, which it returns in clear.
- **Don't add comments, docstrings, or type annotations** unless they already exist in the file.
- **Secrets:** the repo is public. Never log the API key; tests use fake credentials.

## Tests

Tests live in `src/__tests__/*.test.ts`, with shared fixtures in `src/__tests__/helpers.ts`.
`collectTools(...registrars)` passes a fake server to the `register*Tools` functions to capture
handlers, `stubFetch()` stubs global `fetch`, and `callAt(mockFetch, i)` gives the URL, method and
parsed body of each request. Assert both the outgoing request and the output shaping. `config.ts`
exits without env, so `config.test.ts` `vi.stubEnv(...)`s and then dynamically `import()`s it.
`server.test.ts` checks the whole server: unique names, annotations, descriptions and id schemas.

To try changes against a real instance, run HolyArrs locally with `HOLYARRS_OWNER_NAME`,
`HOLYARRS_OWNER_PASSWORD_FILE`, `HOLYARRS_API_KEY_FILE` (`hak_` + 43 URL-safe base64 characters) and
`HOLYARRS_API_KEY_SCOPES=read,write`, then point the built server at it.
