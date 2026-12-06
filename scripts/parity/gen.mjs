const KEYS = ["CreatedAt", "DownloadID", "FromPath", "ID", "Kind", "MediaInfo", "Mode", "Origin", "Plan", "Protected", "Quality", "RelativePath", "ReleaseName", "Result", "Size", "State", "VersionID", "absolute", "action", "actor", "actor_name", "air_day", "album", "album_id", "album_name", "album_types", "albums", "alerts", "annotations", "artist", "ask", "ask_4k", "asked_by", "audio_languages", "better_wanted", "biography", "body", "can_act", "can_import", "candidates", "category", "cleanup_wait", "clear_waiting", "client_hint", "client_item", "client_locked", "closed_by", "codec", "collection", "conditions", "confidence", "copies", "country", "covers", "created_at", "date", "decided_by", "description", "detail", "details_source", "directors", "disambiguation", "disc", "download_id", "downloader", "downloader_gone", "downloader_id", "downloading", "downloads", "dropped", "edition", "effect", "episode", "episode_order", "episodes", "eta", "failed", "file_id", "files", "folder", "folder_path", "forced", "found_by", "fresh", "from_fps", "from_path", "gate_open", "gate_reason", "gate_skipped", "genres", "good_enough", "good_enough_points", "grace_days", "guess", "has_4k", "has_copy", "has_file", "hash", "hearing_impaired", "hidden", "hold_until", "how", "id", "ids", "import_file", "import_folder", "in_library", "included", "keep_edition", "keep_up_to_date", "kind", "kinds", "known_for", "label", "language", "length_ms", "library_folder_id", "made", "made_by", "main", "match", "matched_at", "mbid", "missing", "mode", "movies", "name", "needs_force", "network", "never_add", "new_albums", "new_seasons", "next_air_date", "next_release", "next_try_at", "not_out_yet", "note", "origin", "original_language", "outcome", "outside", "outside_order", "overview", "own_traits", "owned_on", "pack", "pack_slot_ids", "parts", "passed", "path", "peers", "people", "person", "phase", "pick_rules", "pick_rules_id", "pick_rules_name", "picture", "place", "plan", "plex_label", "points", "pressing", "pressing_id", "progress", "protocol", "published_at", "quality", "rank", "rating", "ratio", "read", "reading", "reason", "reasons", "refused_why", "relative_path", "release_date", "release_gate", "release_id", "release_name", "release_statuses", "replaced", "result", "retry_at", "route", "rules", "runtime", "score", "season", "season_choice", "season_count", "seasons", "secondary_types", "seeders", "seeds", "show", "similar", "since", "site", "size", "size_bytes", "skip", "slot_id", "slot_ids", "slot_state", "slots", "source", "source_id", "source_name", "specs", "speed", "stage", "state", "stats", "status", "step", "streaming", "studio", "subject", "subtitles", "sync", "tags", "terms", "text", "timed", "title", "title_id", "title_kind", "title_name", "titles", "tmdb", "tmdb_episode", "tmdb_season", "to_fps", "topic", "track", "track_index", "track_name", "tracker_problem", "tracks", "tries", "turned_down_for", "type", "up_speed", "user_key", "version", "version_id", "versions", "why", "year"];
const ENVELOPES = ["albums", "artists", "asks", "checks", "dates", "downloads", "episodes", "events", "files", "follows", "imports", "items", "matches", "missing", "more", "movies", "people", "pressings", "priority", "releases", "reports", "schedules", "services", "sites", "sources", "titles", "tracks", "wishes", "shows", "jobs", "rules", "users", "folders", "alerts", "bridges", "downloaders", "pick_rules", "traits", "tags", "logs", "lines", "entries", "results", "candidates", "copies", "slots", "versions", "seasons", "subtitles", "providers", "requests", "holding", "holdings", "reasons", "health", "clients", "stats", "kinds", "groups", "collections", "searches", "history", "plan", "settings", "sections", "hits", "list", "data", "records"];

const generic = (value) => Object.fromEntries(KEYS.map((k) => [k, value(k)]));

const STRUCT = {
  id: 1,
  kind: "movie",
  name: "Dune",
  year: 2024,
  stage: "released",
  state: "in_library",
  keep_up_to_date: true,
  library_folder_id: 4,
  pick_rules_id: 2,
  tags: ["a", "b"],
  ids: { tmdb: "1", imdb: "tt1" },
  size_bytes: 12345,
  progress: 0.5,
  rating: 7.5,
  score: 90,
  size: 1000,
  seeders: 5,
  peers: 7,
  rank: 1,
  points: 12,
  step: 3,
  main: true,
  passed: true,
  good_enough: false,
  needs_force: false,
  has_file: true,
  has_copy: false,
  can_act: true,
  can_import: false,
  hidden: false,
  never_add: false,
  forced: false,
  fresh: true,
  published_at: "2020-01-01T00:00:00Z",
  versions: [
    { id: 10, label: "Main", main: true, keep_up_to_date: true, pick_rules_name: "HD", library_folder_id: 4 },
    { id: 11, label: "4K", main: false, keep_up_to_date: true, pick_rules_name: "4K" },
  ],
  slots: [
    { id: 100, version: "Main", version_id: 10, state: "in_library" },
    { id: 101, version: "4K", version_id: 11, state: "wanted" },
    { id: 102, version_id: 10, state: "wanted" },
    { id: 103, version_id: 10 },
  ],
  show: { status: "continuing", season_count: 2, episodes: 10, missing: 1, next_air_date: "2026-09-01" },
  artist: { status: "active", albums: 3, tracks: 30, album_types: ["Album"] },
  seasons: [{ number: 1 }, { number: 2 }],
  reasons: [
    { effect: "fail", text: "too small" },
    { effect: "warn", text: "old" },
    { effect: "hold", text: "wait" },
    { effect: "pass", text: "fine" },
    { text: "no effect" },
    null,
  ],
  episode: { label: "S01E02", name: "Pilot" },
  pack: [1, 2, 3],
  pack_slot_ids: [1, 2],
  slot_ids: [100, 101],
  copies: [
    { version: "Main", pick_rules: "HD", episodes: 1, album: "A", outcome: "ok", passed: true, points: 5, step: 2, good_enough: true, has_file: true, reasons: [{ effect: "fail", text: "x" }] },
  ],
  files: [
    { path: "/m/a.mkv", name: "a.mkv", size: 5, kind: "video", quality: "HD", in_library: false, note: "n", guess: { title_id: 1, title_name: "T", confidence: 0.9 } },
    { ID: 7, VersionID: 10, RelativePath: "a.mkv", Size: 5, State: "ok", Origin: "o", Protected: false, Quality: "HD", ReleaseName: null, MediaInfo: { edition: "Extended", audio_languages: ["en"] } },
  ],
  candidates: [{ id: 1, kind: "movie", name: "C", year: 2020, score: 9 }],
  result: [{ outcome: "ok" }, { outcome: "failed", error: "e1" }, { error: "e2" }],
  plan: [{}, {}],
  audio_languages: ["en", "de"],
  MediaInfo: { edition: "Extended", audio_languages: ["en"] },
  genres: ["Drama"],
  directors: ["D"],
  people: [{ name: "P" }],
  conditions: { last_watched_days: 30 },
  downloads: [],
};

export const ITEM = { ...generic((k) => `s-${k}`), ...STRUCT };
export const NUMS = generic(() => 7);
export const NULLS = generic(() => null);
export const FALSY = generic((k) => (k.length % 2 ? 0 : ""));
export const ARRAYS = generic(() => [null, 1, "a", {}]);
export const OBJECTS = generic(() => ({ id: 1, name: "n", label: "l", effect: "fail", text: "t" }));
export const ROWS = [ITEM, NUMS, NULLS, FALSY, ARRAYS, OBJECTS, {}];
const BAD_ROWS = [null, 5, "x", [], [1]];
const envelope = (rows) => ({ ...Object.fromEntries(ENVELOPES.map((k) => [k, rows])), total: 3, more: false, pending: true, running_job_ids: [1], rules_changed: true, count: 2 });

export const REPLIES = {
  array: { body: [ITEM, { ...ITEM, id: 2, name: "Other", state: "wanted", main: false }] },
  rows: { body: ROWS },
  rows_with_bad: { body: [ITEM, ...BAD_ROWS] },
  object: { body: ITEM },
  envelope: { body: envelope([ITEM, { ...ITEM, id: 2 }]) },
  envelope_rows: { body: envelope(ROWS) },
  envelope_bad_rows: { body: envelope([ITEM, ...BAD_ROWS]) },
  envelope_null_items: { body: envelope([null]) },
  envelope_null: { body: Object.fromEntries(ENVELOPES.map((k) => [k, null])) },
  envelope_nonarray: { body: Object.fromEntries(ENVELOPES.map((k, i) => [k, [{ a: 1 }, 5, "s", true, { length: 2 }][i % 5]])) },
  envelope_title: { body: { ...envelope([ITEM]), title: ITEM, job_id: 4 } },
  envelope_title_bad: { body: { title: [1, 2], titles: [] } },
  envelope_title_null_items: { body: { title: NULLS } },
  empty_array: { body: [] },
  empty_object: { body: {} },
  null: { body: null },
  text: { raw: "plain text", headers: { "Content-Type": "text/plain" } },
  no_type: { raw: "no type", headers: {} },
  json_empty: { raw: "", headers: { "Content-Type": "application/json" } },
  text_empty: { raw: "", headers: { "Content-Type": "text/plain" } },
  no_content: { status: 204 },
  error_json: { status: 400, raw: '{"error":"bad thing parity-key","field":"x","n":1.0}', headers: { "Content-Type": "application/json" } },
  error_json_plain: { status: 409, raw: '{"error":"conflict"}', headers: { "Content-Type": "application/json" } },
  error_json_array: { status: 400, body: [{ error: "x" }] },
  error_json_number_error: { status: 400, raw: '{"error":5,"x":1}', headers: { "Content-Type": "application/json" } },
  error_text: { status: 500, raw: "boom http://u:p@host/x?token=abc", headers: { "Content-Type": "text/plain" } },
  error_empty: { status: 502, raw: "", headers: {} },
  not_found: { status: 404, raw: "404 page not found", headers: {} },
  array_with_null: { body: [null] },
  array_with_primitives: { body: [1, "a", true, [1]] },
  array_with_bare: { body: [{}] },
  length_object: { body: { length: 3 } },
  number: { body: 5 },
  string_json: { body: "str" },
  bad_json: { raw: "{not json", headers: { "Content-Type": "application/json" } },
  redirect: { status: 302, headers: { Location: "http://127.0.0.1:1/elsewhere" }, raw: "" },
};

const PATTERN_SAMPLES = {
  "^(tmdb|tvdb|tvmaze|imdb|mbid|musicbrainz):[A-Za-z0-9-]{1,40}$": "tmdb:693134",
  "^[0-9]{1,12}$": "693134",
  "^\\d{4}-\\d{2}-\\d{2}$": "2026-09-01",
  "^[a-z_]{1,40}$": "rss_sync",
  "^[0-9a-f]{64}$": "a".repeat(64),
  "^\\d{4}-\\d{2}-\\d{2}(T[\\d:.]+(Z|[+-]\\d{2}:\\d{2}))?$": "2026-09-01",
  "^[A-Za-z]{2}$": "CH",
};

export const sample = (prop, name = "", all = true) => {
  if (prop.const !== undefined) return prop.const;
  if (prop.anyOf) return sample(prop.anyOf[0], name, all);
  if (Array.isArray(prop.type)) return sample({ ...prop, type: prop.type[0] }, name, all);
  if (prop.enum) return prop.enum[0];
  switch (prop.type) {
    case "string":
      if (prop.pattern) return PATTERN_SAMPLES[prop.pattern] ?? `PATTERN?${prop.pattern}`;
      return "x".repeat(Math.max(prop.minLength ?? 1, 1));
    case "integer":
    case "number":
      return Math.max(1, prop.minimum ?? 1);
    case "boolean":
      return true;
    case "array":
      return Array.from({ length: Math.max(prop.minItems ?? 1, 1) }, () => sample(prop.items ?? {}, name, all));
    case "object": {
      if (!prop.properties) return { a: 1, b: "x" };
      const required = new Set(prop.required ?? []);
      const out = {};
      for (const [k, p] of Object.entries(prop.properties)) if (all || required.has(k)) out[k] = sample(p, k, all);
      return out;
    }
    default:
      return "x";
  }
};

export function argSets(tool) {
  const props = tool.inputSchema.properties ?? {};
  const required = new Set(tool.inputSchema.required ?? []);
  const minimal = {};
  const full = {};
  const flipped = {};
  for (const [name, prop] of Object.entries(props)) {
    const value = sample(prop, name, true);
    full[name] = value;
    if (required.has(name)) minimal[name] = sample(prop, name, false);
    flipped[name] = prop.type === "boolean" ? false : value;
  }
  return [
    ["minimal", minimal],
    ["full", full],
    ["flags-off", flipped],
  ];
}

export function badValues(prop, depth = 0) {
  const out = [];
  const type = Array.isArray(prop.type) ? prop.type[0] : prop.type;
  if (prop.const !== undefined) out.push(["const-false", false], ["const-str", "true"], ["const-num", 1], ["const-null", null]);
  if (prop.anyOf) out.push(["anyof-str", "x"], ["anyof-zero", 0], ["anyof-neg", -1], ["anyof-float", 1.5], ["anyof-obj", {}], ["anyof-null", null]);
  if (prop.enum) out.push(["enum", "__bad__"], ["enum-type", 5], ["enum-null", null]);
  if (type === "string") {
    out.push(["type", 123], ["null", null], ["array", []], ["object", {}], ["bool", true]);
    if (prop.minLength >= 1) out.push(["minLength", ""]);
    if (prop.maxLength != null && prop.maxLength < 5000) out.push(["maxLength", "x".repeat(prop.maxLength + 1)]);
    if (prop.pattern) {
      const good = PATTERN_SAMPLES[prop.pattern];
      out.push(["pattern", ".."], ["pattern-slash", "a/b"], ["pattern-empty", ""], ["pattern-newline", `${good}\n`], ["pattern-prefix", `x${good}`], ["pattern-suffix", `${good}x`], ["pattern-unicode-digits", "\u0663\u0662\u0661\u0660-\u0663\u0662-\u0661\u0660"], ["pattern-upper", String(good).toUpperCase()], ["pattern-space", ` ${good}`]);
    }
  } else if (type === "integer" || type === "number") {
    out.push(["type", "x"], ["null", null], ["bool", false], ["array", [1]], ["object", {}]);
    if (type === "integer") out.push(["int", 1.5], ["huge", 1e300], ["negative-huge", -1e300], ["2^53", 9007199254740992], ["-2^53", -9007199254740992], ["zero", 0], ["neg", -3]);
    if (prop.minimum != null && prop.minimum > -1e15) out.push(["minimum", prop.minimum - 1]);
    if (prop.maximum != null && prop.maximum < 1e15) out.push(["maximum", prop.maximum + 1]);
    if (prop.exclusiveMinimum != null) out.push(["exclusiveMinimum", prop.exclusiveMinimum]);
    if (prop.exclusiveMaximum != null) out.push(["exclusiveMaximum", prop.exclusiveMaximum]);
  } else if (type === "boolean") out.push(["type", "x"], ["null", null], ["num", 1], ["array", []]);
  else if (type === "array") {
    out.push(["type", "x"], ["null", null], ["object", {}]);
    if (prop.minItems >= 1) out.push(["minItems", []]);
    if (prop.maxItems != null && prop.maxItems < 1000) out.push(["maxItems", Array.from({ length: prop.maxItems + 1 }, () => sample(prop.items ?? {}))]);
    const it = prop.items ?? {};
    const itType = Array.isArray(it.type) ? it.type[0] : it.type;
    if (itType === "string") out.push(["item", [1]], ["item-null", [null]]);
    if (itType === "number" || itType === "integer") out.push(["item", ["a"]], ["item2", [1, null, "b"]], ["item3", [0]], ["item4", [1.5]], ["item5", [-1]]);
    if (it.enum) out.push(["item-enum", ["__bad__"]], ["item-enum2", ["__bad__", 7]]);
    if (itType === "object") {
      out.push(["item", [{}, 5]], ["item2", [[]]], ["item3", [null]]);
      if (depth < 2 && it.properties)
        for (const [k, p] of Object.entries(it.properties))
          for (const [label, value] of badValues(p, depth + 1)) out.push([`item.${k}:${label}`, [{ ...sample(it), [k]: value }]]);
    }
  } else if (type === "object") {
    out.push(["type", 5], ["array", []], ["null", null], ["string", "x"]);
    if (depth < 2 && prop.properties)
      for (const [k, p] of Object.entries(prop.properties))
        for (const [label, value] of badValues(p, depth + 1)) out.push([`${k}:${label}`, { ...sample(prop), [k]: value }]);
  }
  return out;
}
