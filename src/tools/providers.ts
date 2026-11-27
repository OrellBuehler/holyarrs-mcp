import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  ok,
  err,
  id,
  buildQS,
  pick,
  pruneUndefined,
  summarizeIn,
  READ,
  WRITE,
  UPDATE,
  DELETE,
} from "../holyarrs/format.js";
import type { HolyArrsClient } from "../holyarrs/client.js";

const HIDDEN = "[hidden]";
const hashPattern = /^[0-9a-f]{64}$/;

const PICK_RULES_BODY = `Body keys (get_pick_rules shows an example):
steps [{quality, allowed}]: every step of the kind once, worst to best, at least one allowed (a preset's body lists them).
good_enough_at: an allowed step where the search for better stops.
traits [{trait, points}]: points added for a trait. Video: hevc, ddp_audio, web_dl, upscaled, dubbed_only, hardcoded_subs, 3d, cam, telesync, remux, av1, dv, hdr10, hdr10plus, atmos, h264, dts_audio, truehd_audio, dv_no_fallback, sdr_4k. Music: cd_source, web_source, vinyl_source, log_cue, hires, mp3, aac, opus, vorbis, flac, alac, single_image, lossy_transcode, deluxe. Own traits: own:<id> (list_own_traits).
must_have, never: trait keys (never also sample, executable, password_protected, disc_image).
min_points, upgrade_min_points (gain needed to replace the file), good_enough_points?
size_limits {"<step>" or "*": {min, max, preferred?, per_minute}}: bytes.
protocol {prefer: torrent|usenet|either, wait_minutes_torrent, wait_minutes_usenet, skip_wait_at_good_enough}.
language {wanted: [codes], original_ok, wait_days, french_versions?}.
order: quality_then_points|points_then_quality.
proper_policy {mode: take_any|same_group_only|prefer_only|ignore, max_age_days}.
Optional: blocked_groups, tags, devices, replace_under_min, equal_steps.`;

const summarizeSource = (s: Record<string, unknown>) =>
  pick(s, [
    "id",
    "name",
    "format",
    "site",
    "protocol",
    "priority",
    "state",
    "kinds",
    "use_for",
    "tags",
    "min_seeders",
    "downloader_id",
    "health",
    "summary",
  ]);

const summarizeDownloader = (d: Record<string, unknown>) =>
  pick(d, [
    "id",
    "name",
    "kind",
    "protocol",
    "url",
    "priority",
    "category",
    "category_movies",
    "category_shows",
    "category_music",
    "tags",
    "writable",
    "own_only",
    "active_downloads",
    "health",
    "checked_at",
  ]);

const summarizeOwnTrait = (t: Record<string, unknown>) => ({
  ...pick(t, ["id", "key", "name", "match", "terms", "source", "app"]),
  ...(Array.isArray(t.specs) ? { spec_count: t.specs.length } : {}),
});

function hideAlertSecrets(data: unknown): unknown {
  if (!data || typeof data !== "object") return data;
  const obj = data as Record<string, unknown>;
  if (!Array.isArray(obj.alerts)) return data;
  return {
    ...obj,
    alerts: obj.alerts.map((a: Record<string, unknown>) => ({
      ...a,
      ...(a.topic ? { topic: HIDDEN } : {}),
      ...(a.user_key ? { user_key: HIDDEN } : {}),
    })),
  };
}

const actions = [
  {
    name: "test_source",
    route: "sources",
    action: "test",
    label: "Source",
    annotations: WRITE,
    description:
      "Test a Source now: returns ok, milliseconds, an explanation and its health. Success ends a back-off pause; a failure only shows in its health.",
  },
  {
    name: "retry_source",
    route: "sources",
    action: "try",
    label: "Source",
    annotations: WRITE,
    description:
      "Try a Source that HolyArrs paused itself after failures right now instead of waiting: ends the pause and runs test_source; a failure restores the back-off.",
  },
  {
    name: "check_bridge",
    route: "bridges",
    action: "check",
    label: "Bridge",
    annotations: WRITE,
    description:
      "Check a Jackett or Prowlarr bridge now. Jackett: syncs its sites into Sources (a new site adds a Source, a gone site removes its Source). Prowlarr: runs its 'Sync App Indexers'. Returns the bridge.",
  },
  {
    name: "test_downloader",
    route: "downloaders",
    action: "test",
    label: "Downloader",
    annotations: WRITE,
    description:
      "Test a saved Downloader (asks for its version): returns ok, milliseconds, an explanation and its health. Success ends a rest.",
  },
  {
    name: "test_media_server",
    route: "media-servers",
    action: "test",
    label: "Media server",
    annotations: WRITE,
    description:
      "Test a media server's address and token. Returns ok and what it found, or the refusal.",
  },
  {
    name: "check_library_folder",
    route: "library-folders",
    action: "check",
    label: "Library folder",
    annotations: WRITE,
    description:
      "Check a Library folder now: path exists, writable, free space, hardlinks from the download folders. Returns the folder with health and health_reason.",
  },
  {
    name: "undo_tidy_library_folder",
    route: "library-folders",
    action: "tidy/undo",
    label: "Library folder",
    annotations: WRITE,
    description:
      "Undo the last tidy: moves the files back and removes the folders it made (preview_tidy_library_folder shows undo_files). Returns {moved, failed}.",
  },
  {
    name: "sync_outside_list",
    route: "outside-lists",
    action: "sync",
    label: "Outside list",
    annotations: WRITE,
    description:
      "Read an Outside list now instead of on schedule; new entries are added to the Library. Returns {job_id}; follow it with get_job.",
  },
  {
    name: "test_alert",
    route: "alerts",
    action: "test",
    label: "Alert",
    annotations: WRITE,
    description:
      "Send a real test message through an Alert. Returns {sent: true}, or the service's error.",
  },
];

const pausables = [
  {
    name: "set_source_paused",
    route: "sources",
    label: "Source",
    description:
      "Pause a Source (HolyArrs stops using it; shown 'paused by you') or resume one you paused. Returns the Source.",
  },
  {
    name: "set_downloader_paused",
    route: "downloaders",
    label: "Downloader",
    description:
      "Pause a Downloader (nothing new is sent to it; downloads already there are still followed and the client's own downloads keep running) or resume it, clearing any rest or failure count. Returns the Downloader.",
  },
];

export function registerProviderTools(server: McpServer, client: HolyArrsClient) {
  server.tool(
    "list_sources",
    "List Sources (indexers): id, name, format, site, protocol, priority, state (enabled, paused after failures, disabled by you), health, kinds, tags, last-day call counts. Added in the HolyArrs UI.",
    {
      detailed: z
        .boolean()
        .optional()
        .describe("Full objects (categories, limits, proxy) instead of the summary"),
    },
    READ,
    async ({ detailed }) => {
      try {
        return ok(
          summarizeIn(await client.get("/api/v1/sources"), "sources", summarizeSource, detailed),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_source_stats",
    "Get one Source's health and call stats: last-day summary, calls and failures per day, recent calls with outcome.",
    {
      id: id.describe("Source id"),
      days: z.number().int().min(1).max(90).optional().describe("Days of history (default 14)"),
    },
    READ,
    async ({ id, days }) => {
      try {
        return ok(await client.get(`/api/v1/sources/${id}/stats${buildQS({ days })}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "test_source_search",
    "Run one test search on every enabled Source and report per Source whether it answered, how many results and how fast. Nothing is paused; each call counts in the Source's stats.",
    {
      query: z
        .string()
        .max(200)
        .optional()
        .describe("Search text (default 'The Matrix'; an artist for music)"),
      kind: z
        .enum(["movie", "show", "music"])
        .optional()
        .describe("Kind of search (default movie)"),
    },
    WRITE,
    async ({ query, kind }) => {
      try {
        return ok(await client.post("/api/v1/sources/check", pruneUndefined({ query, kind })));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_source_sites",
    "List the built-in sites a Source can read directly: id (a Source's 'site' value), name, address, private, kinds, pacing.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/sources/sites"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_bridges",
    "List Jackett and Prowlarr bridges: id, kind, address, last check and error, sites offered, Sources made from them, plus home_ip. Bridges are added in the HolyArrs UI.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/bridges"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_downloaders",
    "List Downloaders (download clients): id, name, kind, address, priority, categories, writable, active downloads and health. Downloaders are added in the HolyArrs UI.",
    {
      detailed: z
        .boolean()
        .optional()
        .describe("Full objects (path map, seeding rules) instead of the summary"),
    },
    READ,
    async ({ detailed }) => {
      try {
        return ok(
          summarizeIn(
            await client.get("/api/v1/downloaders"),
            "downloaders",
            summarizeDownloader,
            detailed,
          ),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "set_downloader_speed_limit",
    "Set a Downloader's speed cap in bytes per second (1 MiB/s is 1048576), 0 for no limit. Both directions are set together, so resend the current value of the one you keep. Not every client kind supports it.",
    {
      id: id.describe("Downloader id"),
      down: z.number().int().min(0).describe("Download limit, bytes per second"),
      up: z.number().int().min(0).describe("Upload limit, bytes per second"),
    },
    UPDATE,
    async ({ id, down, up }) => {
      try {
        return ok(await client.put(`/api/v1/downloaders/${id}/speed-limit`, { down, up }));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_media_servers",
    "List media servers (Plex, Jellyfin, Emby...): id, name, kind, address, enabled, notify events, path mapping, last result. Media servers are added in the HolyArrs UI.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/media-servers"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_watch_links",
    "Get where a Library title opens on the Plex, Jellyfin and Emby servers: [{server, kind, url}], empty if none has it.",
    { title_id: id.describe("Library title id (list_titles)") },
    READ,
    async ({ title_id }) => {
      try {
        return ok(
          await client.get(`/api/v1/media-servers/watch-links${buildQS({ title: title_id })}`),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_library_folders",
    "List Library folders (root folders): id, path, kind, label, default Pick rules id, free space, health and settings such as look_only.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/library-folders"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "scan_library_folder",
    "Queue a dry-run scan of a Library folder for folders HolyArrs could adopt; nothing is adopted. Returns {job_id}; the get_job result holds the plan, with a 'next' marker for a big folder.",
    {
      id: id.describe("Library folder id"),
      after: z.string().optional().describe("Previous plan's 'next' marker, to scan the rest"),
    },
    WRITE,
    async ({ id, after }) => {
      try {
        return ok(
          await client.post(`/api/v1/library-folders/${id}/scan`, after ? { after } : undefined),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "preview_tidy_library_folder",
    "Preview 'Tidy my folders' for a movie Library folder (loose movie files get a folder each); moves nothing. Returns moves, blocked, unmatched, undo_files and a hash for tidy_library_folder.",
    { id: id.describe("Library folder id (movies)") },
    READ,
    async ({ id }) => {
      try {
        return ok(await client.get(`/api/v1/library-folders/${id}/tidy`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "tidy_library_folder",
    "Apply the tidy from preview_tidy_library_folder: pass its hash; if the folder changed since, nothing moves. Undo with undo_tidy_library_folder. Returns {moved, failed}.",
    {
      id: id.describe("Library folder id (movies)"),
      hash: z.string().regex(hashPattern).describe("Hash from the preview"),
    },
    WRITE,
    async ({ id, hash }) => {
      try {
        return ok(await client.post(`/api/v1/library-folders/${id}/tidy`, { hash }));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_pick_rules",
    "List Pick rules (quality profiles): id, name, kinds, preset, in_use. get_pick_rules shows the rules themselves.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/pick-rules"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_pick_rules",
    "Get one set of Pick rules in full: name, kinds, revision, body and what uses it. The body is the example for create_pick_rules and update_pick_rules.",
    { id: id.describe("Pick rules id") },
    READ,
    async ({ id }) => {
      try {
        return ok(await client.get(`/api/v1/pick-rules/${id}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "create_pick_rules",
    `Make a new set of Pick rules from a complete body, or pass base_id and send only the keys that differ from that set (easiest way to copy a preset). Music rules cannot share kinds with movie or show.\n${PICK_RULES_BODY}`,
    {
      name: z.string().min(1).max(200).describe("Unique name"),
      kinds: z
        .array(z.enum(["movie", "show", "music"]))
        .min(1)
        .max(3)
        .describe("Kinds these rules are for"),
      body: z
        .record(z.string(), z.unknown())
        .optional()
        .describe("Rules body; required without base_id, else its keys replace the base's"),
      base_id: id.optional().describe("Pick rules id to start from (list_pick_rules)"),
    },
    WRITE,
    async ({ name, kinds, body, base_id }) => {
      try {
        if (!body && base_id === undefined) throw new Error("Send body, or base_id to start from");
        let rules = body ?? {};
        if (base_id !== undefined) {
          const base = (await client.get(`/api/v1/pick-rules/${base_id}`)) as {
            body: Record<string, unknown>;
          };
          const { synced: _synced, ...baseBody } = base.body;
          rules = { ...baseBody, ...body };
        }
        return ok(await client.post("/api/v1/pick-rules", { name, kinds, body: rules }));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "update_pick_rules",
    "Change a set of Pick rules (body keys as in create_pick_rules; saving re-checks the titles that use it). Given top-level body keys replace the stored ones whole, so send a nested key such as traits in full. A set in use cannot lose a kind in use or switch between video and music.",
    {
      id: id.describe("Pick rules id"),
      name: z.string().min(1).max(200).optional().describe("New name"),
      kinds: z
        .array(z.enum(["movie", "show", "music"]))
        .min(1)
        .max(3)
        .optional()
        .describe("New kinds, replacing the old"),
      body: z
        .record(z.string(), z.unknown())
        .optional()
        .describe("Body keys to change; the rest keep their value"),
    },
    UPDATE,
    async ({ id, name, kinds, body }) => {
      try {
        const current = (await client.get(`/api/v1/pick-rules/${id}`)) as {
          name: string;
          kinds: string[];
          body: Record<string, unknown>;
        };
        return ok(
          await client.put(`/api/v1/pick-rules/${id}`, {
            name: name ?? current.name,
            kinds: kinds ?? current.kinds,
            body: { ...current.body, ...body },
          }),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "delete_pick_rules",
    "Delete a set of Pick rules. Refused for ready-made sets and when anything uses it (the error says what).",
    { id: id.describe("Pick rules id") },
    DELETE,
    async ({ id }) => {
      try {
        return ok(await client.delete(`/api/v1/pick-rules/${id}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_own_traits",
    "List own traits (custom formats): tests on a release's name, group or size that Pick rules can score. Shows id, key (own:<id>), name, match, terms, and for synced or imported ones source and spec_count.",
    {
      detailed: z.boolean().optional().describe("Include the synced tests (specs)"),
    },
    READ,
    async ({ detailed }) => {
      try {
        return ok(
          summarizeIn(
            await client.get("/api/v1/own-traits"),
            "own_traits",
            summarizeOwnTrait,
            detailed,
          ),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  const traitMatch = z.enum(["name", "group", "size"]);
  const traitTermsText =
    "1 to 50 terms. name/group: words (case-insensitive) or /regex/. size: one GB range such as 60-, -8 or 2-8";
  const traitTerms = z.array(z.string()).min(1).max(50).describe(traitTermsText);

  server.tool(
    "create_own_trait",
    "Create an own trait: a named test on a release's name, group or size in GB. Use it in Pick rules by its key own:<id> (traits, must_have or never).",
    {
      name: z.string().min(1).max(60).describe("Unique name"),
      match: traitMatch.describe("What the terms test"),
      terms: traitTerms,
    },
    WRITE,
    async ({ name, match, terms }) => {
      try {
        return ok(await client.post("/api/v1/own-traits", { name, match, terms }));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "update_own_trait",
    "Change an own trait; fields you leave out keep their value. Pick rules using it judge by the new terms. Traits synced from TRaSH Guides or imported cannot be edited.",
    {
      id: id.describe("Own trait id"),
      name: z.string().min(1).max(60).optional().describe("New name"),
      match: traitMatch.optional().describe("New match"),
      terms: traitTerms.optional().describe("New terms"),
    },
    UPDATE,
    async ({ id, name, match, terms }) => {
      try {
        const data = (await client.get("/api/v1/own-traits")) as {
          own_traits?: Record<string, unknown>[];
        };
        const current = data.own_traits?.find((t) => t.id === id);
        if (!current) throw new Error(`No own trait with id ${id}`);
        return ok(
          await client.put(`/api/v1/own-traits/${id}`, {
            name: name ?? current.name,
            match: match ?? current.match,
            terms: terms ?? current.terms,
          }),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "delete_own_trait",
    "Delete an own trait and take it out of every Pick rules set. Returns pick_rules_changed.",
    { id: id.describe("Own trait id") },
    DELETE,
    async ({ id }) => {
      try {
        return ok(await client.delete(`/api/v1/own-traits/${id}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_outside_lists",
    "List Outside lists (TMDB, Trakt and MDBList import lists): id, name, kind, target Library folder and Pick rules, flags, sync interval and last result or error.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/outside-lists"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_alerts",
    "List Alerts (Discord, email, webhook, Telegram, ntfy, Gotify, Pushover): id, name, kind, enabled, moments, last send and error, plus the moments available. Secrets are masked. Added in the HolyArrs UI.",
    {},
    READ,
    async () => {
      try {
        return ok(hideAlertSecrets(await client.get("/api/v1/alerts")));
      } catch (e) {
        return err(e);
      }
    },
  );

  for (const p of pausables) {
    server.tool(
      p.name,
      p.description,
      {
        id: id.describe(`${p.label} id`),
        paused: z.boolean().describe("true to pause, false to resume"),
      },
      UPDATE,
      async ({ id, paused }) => {
        try {
          return ok(await client.post(`/api/v1/${p.route}/${id}/${paused ? "pause" : "resume"}`));
        } catch (e) {
          return err(e);
        }
      },
    );
  }

  for (const a of actions) {
    server.tool(
      a.name,
      a.description,
      { id: id.describe(`${a.label} id`) },
      a.annotations,
      async ({ id }) => {
        try {
          return ok(await client.post(`/api/v1/${a.route}/${id}/${a.action}`));
        } catch (e) {
          return err(e);
        }
      },
    );
  }
}
