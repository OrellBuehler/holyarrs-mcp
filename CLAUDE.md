# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A STDIO MCP server that exposes the HolyArrs REST API (`/api/v1`) as tools for AI agents: the
library (movies, shows, artists), searches and releases, downloads, requests, subtitles, Sources,
Downloaders, Pick rules, settings and system health. A Rust crate (ported from TypeScript in 0.2.0)
that builds the binary `holyarrs-mcp`. It is distributed three ways: GitHub Release assets, `cargo
install --git`, and the npm package `@orellbuehler/holyarrs-mcp`, which bundles the prebuilt
binaries for five platforms behind a tiny Node launcher (`bin/holyarrs-mcp.js`). See `README.md` for
the tool catalog and env-var reference. Sibling projects with the same layout: `sonarr-mcp`,
`radarr-mcp`.

## Commands

```bash
cargo build --release                        # target/release/holyarrs-mcp
cargo test                                   # all unit and integration tests
cargo fmt --check                            # cargo fmt to fix
cargo clippy --all-targets -- -D warnings
scripts/check-npm-package.sh                 # needs binaries/linux-x64/holyarrs-mcp (see below)
scripts/check-api.sh                         # cargo test, then tool endpoints vs the spec and api-scope.txt
scripts/update-openapi.sh [tag]              # move holyarrs-openapi.json to a HolyArrs release (default: latest)
```

Run a single test file or pattern:

```bash
cargo test --test titles
cargo test --test titles delete_title
```

CI (`.github/workflows/ci.yml`) runs fmt, clippy, test, a build of all five targets (`build.yml`, a
reusable workflow also used by `publish.yml`) and `scripts/check-npm-package.sh`. Run fmt, clippy and
test locally before committing.

## Disk hygiene

`target/` grows to several GB. When work in this repo is finished, run `cargo clean`, and remove any
temporary worktrees (`git worktree remove`).

## Architecture

Request flow: `main.rs` reads `Config::from_env()`, builds one `HolyArrsClient` into a `Ctx`, builds
the registry with `server.rs:build_registry`, wraps it in `HolyArrsServer` and serves it over stdio
with `rmcp`. Every tool goes through the one REST client.

- **`src/main.rs`** - entry point. Stdio transport only (single-user). Prints the config error to
  stderr and exits 1 if `HOLYARRS_URL`/`HOLYARRS_SERVER` or `HOLYARRS_API_KEY` is missing.
- **`src/config.rs`** - `Config::from_lookup` reads the env. The base URL is normalized by
  `normalize_base_url` (adds `http://`, strips trailing slashes and a trailing `/api/v1` or `/api`,
  keeps a URL base path).
- **`src/holyarrs/client.rs`** - `HolyArrsClient`, a thin `reqwest` wrapper (rustls with the `ring`
  provider). Auth is the `X-Api-Key` header. `get`/`post`/`put`/`delete` return parsed JSON (or text
  for non-JSON responses) and `{"success": true}` for 204 and empty bodies. Redirects are never
  followed, so the API key is never forwarded to another origin; a redirect answer becomes an error
  that says so. Non-2xx responses become errors `"<status> <reason>: <message>"`, where the message is
  HolyArrs' `{"error": ...}` text plus any extra fields (a 409 plan or `needs_force`), with the API
  key scrubbed.
- **`src/holyarrs/format.rs`** - shared helpers: `Qs` (arrays are **repeated** as separate query
  params), `prune`, `pick`, `rows`, `summarize_in` (maps the list inside an envelope like
  `{ "titles": [...] }`), `error_text`, and the JS-property helpers `prop`/`read`/`chain`/`items`/
  `length`/`spread`/`strict_equal` that reproduce how the original TypeScript read upstream data
  (including the `TypeError` texts for `null`).
- **`src/js.rs`, `src/jsonparse.rs`** - helpers that reproduce JavaScript semantics (number
  formatting, `JSON.stringify` output, `String(v)`, `URLSearchParams` encoding, V8's `JSON.parse`
  error messages). The port keeps the output of the original TypeScript server byte for byte, so
  keep using these instead of the plain `serde_json`/`format!` equivalents. `Map::remove` reorders
  keys; use `shift_remove`.
- **`src/registry.rs`** - `Registry::tool(name, description, schema, Ann, handler)` collects tools;
  `Registry::call` validates arguments against the schema, runs the handler and returns an
  `Outcome { text, is_error }`. Handlers are `async fn(Ctx, Args) -> Result<Value>`. `Ann` is the
  annotation preset: `Read`, `Write`, `Update`, `Delete`, `Destructive`.
- **`src/schema.rs`** - the schema DSL: `string()`, `int()`, `number()`, `boolean()`,
  `string_enum(&[..])`, `array(..)`, `object(vec![("field", schema)])`, `record()` (free-form
  object), `unknown()`, `literal_true()`, with chained `.optional()`, `.nullable()`, `.describe()`,
  `.min()`, `.max()`, `.gt()`, `.regex()`. One `S` produces both the MCP JSON input schema and the
  argument validation, whose error messages follow the wording of the former TypeScript/Zod server.
  There is no regex engine: a `Pattern` is the JS source text (emitted as `pattern`) plus a
  hand-written matcher.
- **`src/server.rs`** - `build_registry` calls every `tools::*::register`; `HolyArrsServer` implements
  rmcp's `ServerHandler` on top of the registry. `serverInfo.version` is `env!("CARGO_PKG_VERSION")`.
  Unsupported MCP methods answer `Method not found`.
- **`src/tools/*.rs`** - one module per area, each exporting `register(&mut Registry)`: `titles`,
  `episodes`, `releases`, `downloads`, `requests`, `activity`, `subtitles`, `providers`, `settings`,
  `system`, `discover`, `cleanup`. Shared schema pieces are in `src/tools/shared.rs`.
- **`holyarrs-openapi.json`** - byte for byte the OpenAPI description of the HolyArrs release named
  in `holyarrs-openapi.version` (CI checks it with `scripts/check-openapi.sh`). Not used at runtime,
  and incomplete in places: the Go handlers in the HolyArrs repo
  (`app/backend/internal/**/routes*.go`) are the truth for params, bodies and whether a PUT is partial.

## API coverage and drift

- With `HOLYARRS_ENDPOINT_LOG` set, the test harness (`Env::call`) logs every request a tool makes.
  `scripts/api-contract.py` matches that log against the spec and fails for a request that is not in
  the spec, a deprecated operation, a query parameter the spec does not list, a tool no test calls,
  and a spec operation that has neither a tool nor a line in `api-scope.txt`. CI runs it after the
  tests; locally run `scripts/check-api.sh`.
- `api-scope.txt` accounts for every operation without a tool: `[out of scope]`, `[app screens]`
  (data only the web app needs) and `[not covered yet]` (the backlog; remove a line when a tool
  covers it). A line is `[METHOD ]path`, `*` matches anything. `[spec gaps]` holds the exact problem
  lines that are the spec's fault (a query parameter the handler reads but the spec omits). Stale
  lines fail.
- `api-drift.yml` runs weekly and on demand: it compares the pinned spec with the latest release and
  upstream `main` (`scripts/api-drift.py`) and opens or updates the `api-drift` issue when a newer
  release exists or an operation the tools use changed.
- To move to a new release: `scripts/update-openapi.sh [tag]` (prints what changed for the
  operations the tools use), then `scripts/check-api.sh`, give every new operation a tool or a line
  in `api-scope.txt` and adapt the tools whose operations changed.

## Conventions

- **Every tool has an annotation preset** and `tests/server.rs` enforces it by name prefix: `list_|
get_|lookup_|find_|preview_` are `Read`; `delete_|remove_|clear_` are `Delete` or `Destructive`;
  `add_|create_|update_|set_|test_|refresh_|rescan_|search_|sync_|pause_|resume_|approve_|run_` are
  non-destructive writes (`Write` or `Update`).
- **Every param has `.describe()`** (enforced). Keep descriptions short: the whole `tools/list` is
  ~100 KB and every client pays for it each turn. Aim for <= 600 bytes per tool; say defaults,
  two-step flows and what gets deleted, not internals.
- **Path ids are `id()` from `tools/shared.rs`** (positive integers, enforced for params named `id`).
  Strings in a URL path are enums or strict regexes and go through `enc` (`encodeURIComponent`).
- **Params are `snake_case`, and so is HolyArrs' JSON**, so bodies pass through. Some responses are
  Go structs with PascalCase keys (jobs, events, download records, subtitle rows) - summaries map
  them to snake_case.
- **List tools summarize by default** and offer `detailed: true` where the raw payload is useful.
- **Partial updates:** most HolyArrs PUTs change only the fields sent; send only the given fields.
  Where a PUT replaces the resource (Pick rules, own traits, clean-up rules, the
  release_gate/downloader/health/side_files settings sections) do read-modify-write.
- **Safe defaults.** File deletion is opt-in. Preview/apply flows (`apply`, `plan_hash`, tidy
  `hash`) default to the preview. `remove_download` sends explicit `false`s because the server
  defaults come from Settings and may delete files. `delete_from_holding` (permanent) needs
  `confirm: true`.
- **Out of scope:** restart/shutdown/safe mode/update install, backups, parts/stages/links control,
  users, auth/keys/SSO, migrate, plugins, data packs, import secrets, log download, and create/update
  of anything holding credentials (Sources, Bridges, Downloaders, media servers, Alerts, subtitle
  sites). HolyArrs masks secrets server-side; `list_alerts` also hides ntfy topics and Pushover user
  keys, which it returns in clear.
- **Don't add comments or docstrings** (per global preference).
- **Secrets:** the repo is public. Never log the API key; only read it from env. Tests use fake
  credentials.
- **Versions:** the committed version is the placeholder `0.0.0` in `Cargo.toml`, `Cargo.lock` and
  `package.json`; never bump it. A release stamps the real version at build time with
  `scripts/set-version.sh X.Y.Z` (`scripts/check-npm-package.sh` checks both files agree).

## Releasing

Actions > Publish > Run workflow > version (or `gh workflow run publish.yml -f version=X.Y.Z`),
from `main`. It builds with that version, tests, publishes to npm (retried on Sigstore flakes), then
creates the tag `vX.Y.Z` and the GitHub release with the binaries. After publishing it installs the
package with `npx` on Linux, macOS and Windows and checks `initialize` and `tools/list`
(`scripts/smoke-test.mjs`). Tick `dry_run` to build, test, `npm publish --dry-run` and smoke-test the
packed tarball without publishing. Drafting a release in the GitHub UI also publishes (version = tag
without the `v`). Dependabot patch and minor PRs merge themselves once CI passes
(`dependabot-automerge.yml`).

## Tests

Integration tests live in `tests/*.rs`, one per tool module, plus `client.rs` and `server.rs`;
`tests/common/mod.rs` holds the shared harness. Config, format, schema and JSON-parse unit tests sit
next to their code. Tool tests run the real registry against a wiremock server:
`env(register)` starts the server with the tools registered, `e.script(vec![ok(json!(..))])` queues
replies in order, `e.call("tool", json!({..}))` runs a tool, and `e.url(i)`, `e.method(i)` and
`e.body(i)` assert the exact path with query, method and body of each request. Assert both the
outgoing request and the output shaping. `server.rs` guards the tool names, count and order, the
annotations, the descriptions on every tool and param and the id schemas.

To try changes against a real instance, run HolyArrs locally with `HOLYARRS_OWNER_NAME`,
`HOLYARRS_OWNER_PASSWORD_FILE`, `HOLYARRS_API_KEY_FILE` (`hak_` + 43 URL-safe base64 characters) and
`HOLYARRS_API_KEY_SCOPES=read,write`, then point the built server at it.

## npm package and CI

`package.json` has no dependencies and no scripts. `bin/holyarrs-mcp.js` resolves
`binaries/<platform>-<arch>/holyarrs-mcp[.exe]`, spawns it with inherited stdio, forwards
SIGINT/SIGTERM/SIGHUP and mirrors its exit code or signal. `binaries/` is gitignored build output
filled by CI (`linux-x64`, `linux-arm64` as static musl builds, `darwin-x64`, `darwin-arm64`,
`win32-x64`). To try the package locally, build a release binary, copy it to
`binaries/linux-x64/holyarrs-mcp` (the directory for your platform) and run
`scripts/check-npm-package.sh`; delete `binaries/` afterwards.

`publish.yml` (GitHub release or manual dispatch) builds all targets through `build.yml`, lays the
artifacts out under `binaries/`, tests, publishes to npm with trusted publishing (skipping a version
already on npm) and, for releases, attaches the binaries and `SHA256SUMS` to the release. Every
action is pinned to a full commit SHA with the version as a trailing comment.
