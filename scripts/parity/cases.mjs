import { ITEM, NULLS, NUMS } from "./gen.mjs";

const json = (body, status = 200) => ({ status, body });
const at = (method, path, response) => ({ method, path, response });
const raw = (text, headers = { "Content-Type": "application/json" }, status = 200) => ({ status, raw: text, headers });

const RULE = {
  id: 1,
  name: "old",
  kind: "movie",
  library_folder_id: 4,
  conditions: { last_watched_days: 30 },
  grace_days: 3,
  never_add: true,
  plex_label: false,
  state: "preview",
  extra: "dropped",
};
const RULES = "/api/v1/library/cleanup-rules";
const COND = { last_watched_days: 10 };

const cleanupGets = [
  json({ rules: [RULE] }),
  json({ rules: [{ id: 2 }, RULE] }),
  json({ rules: [{ id: 1 }] }),
  json({ rules: [{ id: 1.0, state: null, library_folder_id: null }] }),
  json({ rules: [] }),
  json({ rules: "x" }),
  json({ rules: {} }),
  json({}),
  json(null),
  json([]),
  json("text"),
  json({ rules: [null, RULE] }),
  json({ rules: [5, RULE] }),
  json({ rules: ["str"] }),
  json({ rules: [{ id: "1" }] }),
  json({ rules: [RULE, { ...RULE, name: "second" }] }),
  json({ error: "nope" }, 403),
];

const pickRulesCurrent = [
  { id: 3, name: "Cur", kinds: ["movie"], body: { a: 1, nested: { x: 1 }, synced: true } },
  { id: 3, name: "Cur", kinds: ["movie"], body: {} },
  { id: 3 },
  { id: 3, body: null },
  { id: 3, body: "str" },
  { id: 3, body: [1, 2] },
  { id: 3, body: 5 },
  { id: 3, name: null, kinds: null, body: { synced: 1 } },
  null,
  "str",
  5,
  [],
  { body: { synced: true, z: 1, a: 2 } },
];

const ownTraitLists = [
  { own_traits: [{ id: 5, name: "T", match: "release", terms: ["x"] }] },
  { own_traits: [{ id: 5 }] },
  { own_traits: [{ id: 6 }] },
  { own_traits: [] },
  { own_traits: "x" },
  { own_traits: {} },
  { own_traits: [null] },
  { own_traits: [5, { id: 5, name: null }] },
  {},
  null,
  [],
  "str",
  5,
];

export const cases = [];
const add = (...items) => cases.push(...items);

for (const reply of cleanupGets) {
  add(
    { tool: "update_cleanup_rule", args: { id: 1, name: "new" }, routes: [at("GET", RULES, reply), at("PUT", `${RULES}/1`, json(ITEM))] },
    { tool: "update_cleanup_rule", args: { id: 1, library_folder_id: null, state: "on", conditions: COND, grace_days: 0, never_add: false, plex_label: true, kind: "show" }, routes: [at("GET", RULES, reply), at("PUT", `${RULES}/1`, json(ITEM))] },
  );
}
add(
  { tool: "update_cleanup_rule", args: { id: 1 }, routes: [at("GET", RULES, json({ rules: [RULE] })), at("PUT", `${RULES}/1`, json({ error: "needs preview" }, 409))] },
  { tool: "update_cleanup_rule", args: { id: 1 }, routes: [at("GET", RULES, json({ rules: [RULE] })), at("PUT", `${RULES}/1`, { status: 204 })] },
  { tool: "update_cleanup_rule", args: { id: 1, conditions: { finished_by: { people: ["a"], days: 5 }, asked_by: [1, 2], extra: 1 } }, routes: [at("GET", RULES, json({ rules: [RULE] })), at("PUT", `${RULES}/1`, json(ITEM))] },
  { tool: "create_cleanup_rule", args: { name: "r", kind: "movie", conditions: COND }, otherwise: json(ITEM) },
  { tool: "create_cleanup_rule", args: { name: "r", kind: "show", conditions: { finished_by: { people: [], days: 1, x: 1 }, last_watched_days: 0, added_unwatched_days: 3650, asked_by: [1] }, library_folder_id: null, grace_days: 365, never_add: true, plex_label: false }, otherwise: json(ITEM) },
  { tool: "create_cleanup_rule", args: { name: "r", kind: "movie", conditions: {}, library_folder_id: 3 }, otherwise: json(ITEM) },
  { tool: "preview_cleanup_rule", args: {}, otherwise: json({}) },
  { tool: "preview_cleanup_rule", args: { id: 1, rule: { name: "r", kind: "movie", conditions: COND } }, otherwise: json({}) },
  { tool: "preview_cleanup_rule", args: { id: 1 }, otherwise: json({ matches: [{ id: 1, plan: [1] }, null], skipped: [{ plan: 1, a: 2 }] }) },
  { tool: "preview_cleanup_rule", args: { id: 1, detailed: true }, otherwise: json({ matches: [{ id: 1, plan: [1] }], skipped: [{ plan: 1, a: 2 }] }) },
  { tool: "preview_cleanup_rule", args: { id: 1 }, otherwise: json({ matches: [5, "s", [1]], skipped: [null] }) },
  { tool: "preview_cleanup_rule", args: { id: 1 }, otherwise: json({ matches: [{ plan: 1, b: 2 }, 5], skipped: "x" }) },
  { tool: "preview_cleanup_rule", args: { id: 1 }, otherwise: json({ matches: [[1, 2]], skipped: [{ "2": "x", "1": "y", plan: 1 }] }) },
  { tool: "preview_cleanup_rule", args: { rule: { name: "r", kind: "show", conditions: COND, library_folder_id: null } }, otherwise: json({ matches: [{ id: 1, plan: [1] }] }) },
  { tool: "preview_cleanup_rule", args: { rule: { name: "r", kind: "show", conditions: COND } }, otherwise: json(null) },
  { tool: "preview_cleanup_rule", args: { id: 1 }, otherwise: json("text") },
);

for (const current of pickRulesCurrent) {
  add(
    { tool: "update_pick_rules", args: { id: 3 }, routes: [at("GET", "/api/v1/pick-rules/3", json(current)), at("PUT", "/api/v1/pick-rules/3", json(ITEM))] },
    { tool: "update_pick_rules", args: { id: 3, name: "n", kinds: ["show", "music"], body: { b: 2, a: 3 } }, routes: [at("GET", "/api/v1/pick-rules/3", json(current)), at("PUT", "/api/v1/pick-rules/3", json(ITEM))] },
    { tool: "create_pick_rules", args: { name: "n", kinds: ["movie"], base_id: 3 }, routes: [at("GET", "/api/v1/pick-rules/3", json(current)), at("POST", "/api/v1/pick-rules", json(ITEM))] },
    { tool: "create_pick_rules", args: { name: "n", kinds: ["movie", "show"], base_id: 3, body: { z: 1, a: 9 } }, routes: [at("GET", "/api/v1/pick-rules/3", json(current)), at("POST", "/api/v1/pick-rules", json(ITEM))] },
  );
}
add(
  { tool: "create_pick_rules", args: { name: "n", kinds: ["movie"], body: { a: 1 } }, otherwise: json(ITEM) },
  { tool: "create_pick_rules", args: { name: "n", kinds: ["movie"], body: {} }, otherwise: json(ITEM) },
  { tool: "create_pick_rules", args: { name: "n", kinds: ["movie"] }, otherwise: json(ITEM) },
  { tool: "create_pick_rules", args: { name: "n", kinds: ["movie"], body: { synced: true, x: 1 }, base_id: 4 }, routes: [at("GET", "/api/v1/pick-rules/4", json({ body: { synced: false } })), at("POST", "/api/v1/pick-rules", json({ id: 9 }, 201))] },
  { tool: "update_pick_rules", args: { id: 3, name: "x" }, routes: [at("GET", "/api/v1/pick-rules/3", json({ error: "nf" }, 404))] },
  { tool: "update_pick_rules", args: { id: 3, name: "x" }, routes: [at("GET", "/api/v1/pick-rules/3", json({ name: "a", kinds: ["movie"], body: {} })), at("PUT", "/api/v1/pick-rules/3", json({ error: "in use" }, 409))] },
);

for (const list of ownTraitLists) {
  add(
    { tool: "update_own_trait", args: { id: 5 }, routes: [at("GET", "/api/v1/own-traits", json(list)), at("PUT", "/api/v1/own-traits/5", json(ITEM))] },
    { tool: "update_own_trait", args: { id: 5, name: "new", match: "name", terms: ["a", "b"] }, routes: [at("GET", "/api/v1/own-traits", json(list)), at("PUT", "/api/v1/own-traits/5", json(ITEM))] },
  );
}

for (const [label, reply] of [
  ["object", json({ a: 1, b: { c: 2 }, merged: true })],
  ["empty", json({})],
  ["null", json(null)],
  ["array", json([1, 2])],
  ["string", json("str")],
  ["number", json(5)],
  ["error", json({ error: "no" }, 500)],
  ["with-drop-keys", json({ a: 1, library_folder_id: 2, keep: true, locked: 1, secret_key: "x", status: "ok", words: [1], example: "e", example_files: [1] })],
]) {
  for (const section of ["naming", "files", "title_defaults", "release_gate", "search", "show", "music", "subtitle", "downloader", "request", "health", "side_files"]) {
    add(
      { tool: "update_settings", args: { section, settings: { x: 1, "2": "b", "1": "a", nested: { y: [1, 2] }, f: 1.5 } }, routes: [at("GET", `/api/v1/settings/${section}`, reply), at("PUT", new RegExp(`^/api/v1/settings/`), json(ITEM))], label },
    );
  }
}
for (const section of ["naming", "files", "title_defaults", "release_gate", "search", "show", "music", "subtitle", "downloader", "request", "health", "side_files"]) {
  add({ tool: "get_settings", args: { section }, otherwise: json({ a: 1 }) });
  add({ tool: "update_settings", args: { section, settings: {} }, otherwise: json({ a: 1, status: "x" }) });
}

add(
  { tool: "update_schedule", args: { kind: "rss_sync" }, otherwise: json({}) },
  { tool: "update_schedule", args: { kind: "rss_sync", enabled: false }, otherwise: json({}) },
  { tool: "update_schedule", args: { kind: "rss_sync", every_s: 60 }, otherwise: json({}) },
  { tool: "update_schedule", args: { kind: "rss_sync", every_s: 60, enabled: true }, otherwise: json({}) },
  { tool: "run_schedule", args: { kind: "rss_sync" }, otherwise: json({}) },
  { tool: "set_episode_kept_up_to_date", args: { id: 3, keep_up_to_date: null }, otherwise: json({}) },
  { tool: "set_episode_kept_up_to_date", args: { id: 3, keep_up_to_date: null, version_id: 2 }, otherwise: json({}) },
  { tool: "set_episode_kept_up_to_date", args: { id: 3, keep_up_to_date: false, version_id: 2 }, otherwise: json({}) },
  { tool: "set_episode_kept_up_to_date", args: { id: 3, keep_up_to_date: true }, otherwise: json({}) },
  { tool: "set_episode_kept_up_to_date", args: { id: 3 }, otherwise: json({}) },
  { tool: "update_artist_choices", args: { id: 3 }, otherwise: json({}) },
  { tool: "update_artist_choices", args: { id: 3, new_albums: "all" }, otherwise: json({ title: ITEM, other: 1 }) },
  { tool: "update_artist_choices", args: { id: 3, new_albums: "none", album_types: ["Album"], secondary_types: [] }, otherwise: json({ title: NULLS }) },
  { tool: "update_artist_choices", args: { id: 3, new_albums: "all" }, otherwise: json(null) },
  { tool: "update_artist_choices", args: { id: 3, new_albums: "all" }, otherwise: json("str") },
  { tool: "update_artist_choices", args: { id: 3, new_albums: "all" }, otherwise: json({ title: "str" }) },
  { tool: "update_artist_choices", args: { id: 3, new_albums: "all" }, otherwise: json({ title: [1] }) },
  { tool: "update_artist_choices", args: { id: 3, new_albums: "all" }, otherwise: json({ title: null }) },
  { tool: "update_artist_choices", args: { id: 3, new_albums: "all" }, otherwise: json({ title: 0 }) },
  { tool: "update_artist_choices", args: { id: 3, new_albums: "all" }, otherwise: json([1]) },
  { tool: "update_artist_choices", args: { id: 3, new_albums: "all" }, otherwise: json({ title: NUMS }) },
  { tool: "search_title", args: { id: 3, words: "abc" }, otherwise: json({}) },
  { tool: "search_title", args: { id: 3, words: "abc", choose: false }, otherwise: json({}) },
  { tool: "search_title", args: { id: 3, words: "abc", choose: true }, otherwise: json({}) },
  { tool: "search_title", args: { id: 3, slot_id: 1, item_id: 2, season: 0, album_id: 4, choose: false }, otherwise: json({}) },
  { tool: "search_title", args: { id: 3 }, otherwise: json({}) },
  { tool: "remove_requests", args: {}, otherwise: json({}) },
  { tool: "remove_requests", args: { ids: [] }, otherwise: json({}) },
  { tool: "remove_requests", args: { ids: [] , filter: "failed" }, otherwise: json({}) },
  { tool: "remove_requests", args: { ids: [1, 2] }, otherwise: json({}) },
  { tool: "remove_requests", args: { filter: "finished" }, otherwise: json({}) },
  { tool: "run_subtitle_clean", args: {}, otherwise: json({}) },
  { tool: "run_subtitle_clean", args: { subtitle_id: 1 }, otherwise: json({}) },
  { tool: "run_subtitle_clean", args: { subtitle_id: 1, found: true }, otherwise: json({}) },
  { tool: "run_subtitle_clean", args: { subtitle_id: 1, found: false }, otherwise: json({}) },
  { tool: "run_subtitle_clean", args: { title_id: 2, found: true }, otherwise: json({}) },
  { tool: "run_subtitle_clean", args: { all: true, found: true }, otherwise: json({}) },
  { tool: "run_subtitle_clean", args: { all: false }, otherwise: json({}) },
  { tool: "run_subtitle_clean", args: { all: true, title_id: 2 }, otherwise: json({}) },
  { tool: "run_subtitle_clean", args: { subtitle_id: 1, title_id: 2 }, otherwise: json({}) },
  { tool: "sync_subtitle", args: { id: 1 }, otherwise: json({}) },
  { tool: "sync_subtitle", args: { id: 1, from_fps: 25 }, otherwise: json({}) },
  { tool: "sync_subtitle", args: { id: 1, to_fps: 23.976 }, otherwise: json({}) },
  { tool: "sync_subtitle", args: { id: 1, from_fps: 25, to_fps: 23.976 }, otherwise: json(ITEM) },
  { tool: "sync_subtitle", args: { id: 1, offset_ms: -500, breaks: [{ from_ms: 0, offset_ms: 100 }, { from_ms: 5000, offset_ms: -3600000 }] }, otherwise: json(ITEM) },
  { tool: "sync_subtitle", args: { id: 1, offset_ms: 0 }, otherwise: json(NULLS) },
  { tool: "sync_subtitle", args: { id: 1, offset_ms: 5 }, otherwise: json(null) },
  { tool: "sync_subtitle", args: { id: 1, offset_ms: 5 }, otherwise: json("str") },
  { tool: "sync_subtitle", args: { id: 1, offset_ms: 5 }, otherwise: json([1]) },
  { tool: "sync_subtitle", args: { id: 1, offset_ms: 5 }, otherwise: json(5) },
  { tool: "delete_title", args: { id: 1 }, otherwise: json({}) },
  { tool: "delete_title", args: { id: 1, apply: true, delete_files: true, never_add: true }, otherwise: json({}) },
  { tool: "delete_title", args: { id: 1, season: 0 }, otherwise: json({}) },
  { tool: "delete_title", args: { id: 1, season: 1, album_id: 2 }, otherwise: json({}) },
  { tool: "delete_title", args: { id: 1, episode_ids: [1, 2] }, otherwise: json({}) },
  { tool: "delete_title", args: { id: 1, file_id: 9, never_add: false }, otherwise: json({}) },
  { tool: "delete_title", args: { id: 1, file_id: 9, episode_ids: [1] }, otherwise: json({}) },
  { tool: "update_album", args: { id: 1 }, otherwise: json({}) },
  { tool: "update_album", args: { id: 1, include: false }, otherwise: json({}) },
  { tool: "update_album", args: { id: 1, include: true }, otherwise: json({}) },
  { tool: "update_album", args: { id: 1, keep_up_to_date: false }, otherwise: json({}) },
  { tool: "update_album", args: { id: 1, keep_edition: "Deluxe" }, otherwise: json({}) },
  { tool: "update_album", args: { id: 1, keep_edition: "Deluxe", include: true }, otherwise: json({}) },
  { tool: "update_album", args: { id: 1, pressing_id: 4, include: true, keep_up_to_date: true }, otherwise: json({}) },
  { tool: "update_album", args: { id: 1, folder: "f", dry_run: true }, otherwise: json({}) },
  { tool: "update_album", args: { id: 1, folder: "f", dry_run: false }, otherwise: json({}) },
  { tool: "update_album", args: { id: 1, folder: "f", dry_run: true, include: true }, otherwise: json({}) },
  { tool: "update_album", args: { id: 1, dry_run: true }, otherwise: json({}) },
  { tool: "update_album", args: { id: 1, dry_run: true, include: true }, otherwise: json({}) },
  { tool: "update_album", args: { id: 1, keep_edition: "", dry_run: true }, otherwise: json({}) },
);

for (const reply of [
  json({ job_id: 1 }),
  json({ title: ITEM }),
  json({ title: NULLS }),
  json({ title: [] }),
  json({ title: "str" }),
  json({ title: 0 }),
  json({ title: null }),
  json({ titles: [] }),
  json(null),
  json("x"),
  json([ITEM]),
  json(5),
  { status: 204 },
  raw("not json"),
  raw("text", { "Content-Type": "text/plain" }),
  json({ error: "dup", needs_force: true }, 409),
]) {
  for (const tool of ["add_movie", "add_show", "add_artist"]) {
    add({ tool, args: { external_id: "tmdb:1", keep_up_to_date: false, library_folder_id: 1, pick_rules_id: 2, tags: ["a"] }, otherwise: reply });
  }
  add({ tool: "update_title", args: { id: 1, keep_up_to_date: true, tags: [] }, otherwise: reply });
}

add(
  { tool: "add_show", args: { external_id: "tmdb:1", seasons: "latest", season_numbers: [0, 1], new_seasons: "all", search_on_add: true }, otherwise: json(ITEM) },
  { tool: "add_movie", args: { external_id: "tmdb:1", release_gate: "in_cinemas", search_on_add: false }, otherwise: json(ITEM) },
  { tool: "add_artist", args: { external_id: "mbid:abc", albums: "first" }, otherwise: json(ITEM) },
  { tool: "update_title", args: { id: 1 }, otherwise: json(ITEM) },
  { tool: "update_title", args: { id: 1, episode_group_id: "" , release_gate: "released", new_seasons: "none", season_choice: "all", pick_rules_id: 3, library_folder_id: 4 }, otherwise: json(ITEM) },
  { tool: "get_title", args: { id: 5 }, otherwise: json({ big: 12345678901234567890, f: 1.0, e: 1e21, s: 1e-7, neg: -0, k: { 2: "b", 1: "a", z: 1, 10: "c" }, long: 98.8636363636363073 }) },
  { tool: "get_title", args: { id: 5.0 }, otherwise: json({}) },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 200, raw: "﻿{\"a\":1}", headers: { "Content-Type": "application/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 200, raw: '{"a":1}', headers: { "Content-Type": "Application/JSON" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 200, raw: '{"a":1}', headers: { "Content-Type": "application/json; charset=utf-8" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 200, raw: '{"a":1}', headers: { "Content-Type": "text/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 200, raw: "  [1, 2 ,3]\n", headers: { "Content-Type": "application/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 200, raw: "héllo wörld ✓ 🎉", headers: { "Content-Type": "text/plain; charset=utf-8" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 200, raw: '"\\u00e9\\ud83c\\udf89\\n\\u0001"', headers: { "Content-Type": "application/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 200, raw: "", headers: { "Content-Type": "text/plain" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 200, raw: "", headers: {} } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 200, raw: "null", headers: { "Content-Type": "application/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 200, raw: "[1,2", headers: { "Content-Type": "application/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 200, raw: "undefined", headers: { "Content-Type": "application/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 200, raw: '{"a":1}}', headers: { "Content-Type": "application/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 200, raw: "{'a':1}", headers: { "Content-Type": "application/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 200, raw: '{"a":01}', headers: { "Content-Type": "application/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 200, raw: '{"a":"x\ny"}', headers: { "Content-Type": "application/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 200, raw: '{"__proto__":{"x":1},"a":2}', headers: { "Content-Type": "application/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 200, raw: '{"a":1,"a":2}', headers: { "Content-Type": "application/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 200, raw: '{"a":1e400}', headers: { "Content-Type": "application/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 200, raw: '{"a":-1e400,"b":1E3,"c":0.1e-5,"d":123456789012345678}', headers: { "Content-Type": "application/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 404, raw: '{"error":"no such title"}', headers: { "Content-Type": "application/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 404, raw: "404 page not found", headers: { "Content-Type": "text/plain" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 403, raw: '{"error":"needs scope admin","need":["admin"],"have":["read","write"]}', headers: { "Content-Type": "application/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 401, raw: '{"error":"Unauthorized parity-key","x":{"y":[1,2]},"2":1,"1":2}', headers: { "Content-Type": "application/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 401, raw: "parity-key parity-key", headers: {} } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 500, raw: '{"error":""}', headers: { "Content-Type": "application/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 500, raw: '{"error":"a","b":null}', headers: { "Content-Type": "application/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 418, raw: "tea", headers: {} } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 422, raw: "bad", headers: {} } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 413, raw: "big", headers: {} } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 300, raw: "multi", headers: {} } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 304, raw: "", headers: {} } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 301, raw: "", headers: { Location: "/x" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 307, raw: "", headers: {} } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 303, raw: "", headers: { Location: "http://127.0.0.1:1/y" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 308, raw: "", headers: { Location: "/x" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 305, raw: "", headers: { Location: "/x" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 204, raw: "", headers: {} } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 205, raw: "", headers: {} } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 201, raw: "", headers: { "Content-Type": "application/json" } } },
  { tool: "get_title", args: { id: 5 }, otherwise: { status: 202, raw: "accepted", headers: {} } },
  { tool: "refresh_title", args: { id: 5 }, otherwise: { status: 204 } },
  { tool: "remove_version", args: { id: 5, version_id: 2 }, otherwise: { status: 204 } },
  { tool: "remove_version", args: { id: 5, version_id: 2 }, otherwise: json({ error: "holds a file" }, 409) },
  { tool: "lookup_movie", args: { term: "Breaking Bad & more+stuff é~'*()!" }, otherwise: json({ movies: [ITEM, null] }) },
  { tool: "lookup_movie", args: { term: "x", detailed: true }, otherwise: json({ movies: [ITEM] }) },
  { tool: "lookup_show", args: { term: "tvdb:81189" }, otherwise: json({ shows: [{ name: "x", seasons: [1, 2] }, { seasons: "abc" }, { seasons: { length: 4 } }, {}, { seasons: null }, 5, "s", null] }) },
  { tool: "lookup_show", args: { term: "tvdb:81189" }, otherwise: json({ shows: [{ seasons: 5 }, { seasons: [] }] }) },
  { tool: "lookup_artist", args: { term: "mbid:x" }, otherwise: json({ artists: [ITEM, 1], pending: true }) },
  { tool: "list_titles", args: { q: "a b", kind: "show" }, otherwise: json({ titles: [ITEM, { ...ITEM, kind: "show", versions: [{ id: 10 }] }, { kind: "show", slots: [{ version_id: 1, state: 2 }, { version_id: 1, state: null }, { version_id: 1 }, { version_id: 1, state: [1, 2] }, { version_id: 1, state: { a: 1 } }, { version_id: 1, state: "__proto__" }, { version_id: 1, state: "1" }, { version_id: 1, state: "a" }], versions: [{ id: 1.0 }, { id: "1" }, { id: null }, {}] }], total: 3, count: 99 }) },
  { tool: "list_titles", args: {}, otherwise: json({ titles: [{ kind: "movie", slots: [{ version_id: 1 }, null], versions: [{ id: 1 }] }] }) },
  { tool: "list_titles", args: {}, otherwise: json({ titles: [{ kind: "movie", slots: [], versions: [null] }] }) },
  { tool: "list_titles", args: {}, otherwise: json({ titles: [{ slots: [5], versions: [5] }, "s", 5, [1]] }) },
  { tool: "list_titles", args: { kind: "movie" }, otherwise: json({ titles: [null] }) },
  { tool: "list_titles", args: { kind: "movie" }, otherwise: json({ titles: [5, "s", { kind: "movie" }, [1]] }) },
  { tool: "list_titles", args: {}, otherwise: json({ titles: [null] }) },
  { tool: "list_titles", args: {}, otherwise: json({ titles: [{ slots: null }] }) },
  { tool: "list_titles", args: {}, otherwise: json({ titles: [{ slots: [1], versions: null }] }) },
  { tool: "list_titles", args: { detailed: true }, otherwise: json({ titles: [ITEM], more: 1 }) },
  { tool: "list_titles", args: {}, otherwise: json("abc") },
  { tool: "list_titles", args: {}, otherwise: json([1, 2]) },
  { tool: "list_titles", args: {}, otherwise: json(null) },
  { tool: "list_titles", args: {}, otherwise: json(5) },
  { tool: "list_titles", args: {}, otherwise: json(true) },
  { tool: "list_titles", args: { kind: "show" }, otherwise: json({ titles: { length: 2 } }) },
  { tool: "list_titles", args: { kind: "show" }, otherwise: json({ titles: "abc" }) },
  { tool: "list_titles", args: { detailed: true, kind: "show" }, otherwise: json({ titles: [{ kind: "show" }, { kind: "movie" }, 5] }) },
  { tool: "list_titles", args: { q: "é & ü" }, otherwise: json({ titles: [{ id: 1, show: 0, artist: "str" }, { id: 2, show: [], artist: [1] }, { id: 3, show: { status: null, season_count: 0 }, artist: 5 }] }) },
  { tool: "list_title_copies", args: { id: 1 }, otherwise: json({ files: [{ ID: 1, MediaInfo: null }, { ID: 2, MediaInfo: [1] }, { ID: 3, MediaInfo: "x" }, { ID: 4, MediaInfo: { edition: null, audio_languages: null } }, { ID: 5, ReleaseName: null }, { ID: 6, ReleaseName: "" }, { ID: 7, Protected: false, Size: 0 }, null, 5] }) },
  { tool: "list_title_copies", args: { id: 1 }, otherwise: json({ files: [{ MediaInfo: 0 }, { MediaInfo: false }, { MediaInfo: {} }, 1, "s", []] }) },
  { tool: "list_title_copies", args: { id: 1 }, otherwise: json({ files: [null] }) },
  { tool: "list_title_copies", args: { id: 1, detailed: true }, otherwise: json({ files: [null] }) },
  { tool: "get_title_points", args: { id: 1, slot_id: 2.5 }, otherwise: json({}) },
  { tool: "get_title_points", args: { id: 1, slot_id: 0 }, otherwise: json({}) },
  { tool: "get_title_points", args: { id: 1, slot_id: -1 }, otherwise: json({}) },
  { tool: "get_title_points", args: { id: 1, slot_id: 1e21 }, otherwise: json({}) },
  { tool: "get_title_points", args: { id: 1, slot_id: 1e-7 }, otherwise: json({}) },
  { tool: "get_title_points", args: { id: 1, slot_id: 123456789012 }, otherwise: json({}) },
  { tool: "get_title_points", args: { id: 1, slot_id: 0.1 }, otherwise: json({}) },
  { tool: "get_title_points", args: { id: 1, slot_id: 1.0 }, otherwise: json({}) },
  { tool: "refresh_titles", args: { title_ids: [1, 2.5, 1e21, -3, 0] }, otherwise: json({}) },
  { tool: "delete_title", args: { id: 1, season: 1e21 }, otherwise: json({}) },
  { tool: "delete_title", args: { id: 1, season: -0 }, otherwise: json({}) },
  { tool: "list_titles", args: { q: "a&b=c d+e%f/é~'*()! \u{1F389}" }, otherwise: json({ titles: [] }) },
);
