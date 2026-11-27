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

const PICK_RULES_BODY = `Rules document, a JSON object (get_pick_rules shows a full example). Keys:
- steps: [{quality, allowed}], the quality ladder from worst to best, each step once, at least one allowed. Video steps: cam, telesync, sd_tv, sd_dvd, 720p_tv, 720p_web, 720p_bluray, 1080p_tv, 1080p_web, 1080p_bluray, 1080p_remux, 2160p_web, 2160p_bluray, 2160p_remux. Music steps: lossy_low, lossy_mid, lossy_high, lossless, lossless_hires.
- good_enough_at: one allowed step; the point where HolyArrs stops looking for a better copy.
- traits: [{trait, points}], points (-2147483647 to 2147483647) added when a release has the trait. Video traits: hevc, ddp_audio, web_dl, upscaled, dubbed_only, hardcoded_subs, 3d, cam, telesync, remux, av1, dv, hdr10, hdr10plus, atmos, h264, dts_audio, truehd_audio, dv_no_fallback, sdr_4k. Music traits: cd_source, web_source, vinyl_source, log_cue, hires, mp3, aac, opus, vorbis, flac, alac, single_image, lossy_transcode, deluxe. Own traits are written "own:<id>" (the key from list_own_traits).
- must_have: trait keys a release has to have. never: trait keys that turn a release down (also sample, executable, password_protected, disc_image).
- min_points: fewest total points a release may have. upgrade_min_points: points a release must gain over the current file to replace it. good_enough_points: optional; a file also needs at least these points to count as good enough.
- size_limits: {"<step>" or "*": {min, max, preferred?, per_minute}} in bytes; with per_minute true the sizes are per minute of runtime.
- protocol: {prefer: torrent|usenet|either, wait_minutes_torrent, wait_minutes_usenet (0 to 10080), skip_wait_at_good_enough}.
- language: {wanted: [language codes such as en, de, fr], original_ok, wait_days (0 to 90), french_versions? (VFF, VFQ, VFI, VF2)}.
- order: quality_then_points or points_then_quality.
- proper_policy: {mode: take_any|same_group_only|prefer_only|ignore, max_age_days}.
- Optional: blocked_groups [release groups], tags [only Sources sharing one of these tags are searched], devices [apple_tv, fire_tv, roku, chromecast, web_browser], replace_under_min (bool), equal_steps [[step, ...]].`;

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
      "Test one Source now: asks it for its capabilities (or reads its RSS feed) and answers ok, milliseconds, a plain-words explanation and its health. A working answer ends a back-off pause; a failed test leaves the Source as it was but shows the failure in its health.",
  },
  {
    name: "pause_source",
    route: "sources",
    action: "pause",
    label: "Source",
    annotations: UPDATE,
    description:
      "Pause a Source (it shows as disabled, 'paused by you'): HolyArrs stops using it until resume_source. Returns the Source.",
  },
  {
    name: "resume_source",
    route: "sources",
    action: "resume",
    label: "Source",
    annotations: UPDATE,
    description: "Resume a Source that was paused by you. Returns the Source.",
  },
  {
    name: "retry_source",
    route: "sources",
    action: "try",
    label: "Source",
    annotations: WRITE,
    description:
      "Try a Source that HolyArrs paused itself (after failures) right now instead of waiting for its back-off. It ends the pause, runs the same check as test_source and, on a failure, puts the back-off pause back.",
  },
  {
    name: "check_bridge",
    route: "bridges",
    action: "check",
    label: "Bridge",
    annotations: WRITE,
    description:
      "Check one connected Jackett or Prowlarr now. For Jackett it reads the sites and keeps its Sources in step: a new site becomes a Source, a site that is gone loses its Source, and changed addresses or categories follow. For Prowlarr it asks Prowlarr to run its 'Sync App Indexers' now, which pushes its sites to HolyArrs. Returns the result (Jackett) and the bridge.",
  },
  {
    name: "test_downloader",
    route: "downloaders",
    action: "test",
    label: "Downloader",
    annotations: WRITE,
    description:
      "Test one saved Downloader: asks it for its version and answers ok, milliseconds, a plain-words explanation and its health. A working answer ends a rest, and a Downloader without a path pair learns its save root.",
  },
  {
    name: "pause_downloader",
    route: "downloaders",
    action: "pause",
    label: "Downloader",
    annotations: UPDATE,
    description:
      "Pause a Downloader: HolyArrs sends nothing new to it, and downloads already there are still followed. This does not pause the downloads inside the client. Returns the Downloader.",
  },
  {
    name: "resume_downloader",
    route: "downloaders",
    action: "resume",
    label: "Downloader",
    annotations: UPDATE,
    description:
      "Resume a paused Downloader, clearing any rest or failure count. Returns the Downloader.",
  },
  {
    name: "test_media_server",
    route: "media-servers",
    action: "test",
    label: "Media server",
    annotations: WRITE,
    description:
      "Test one media server (Plex, Jellyfin, Emby and others): checks the address and token. Answers ok and what it found, or an error when the server refuses.",
  },
  {
    name: "check_library_folder",
    route: "library-folders",
    action: "check",
    label: "Library folder",
    annotations: WRITE,
    description:
      "Check a Library folder now: path exists, is writable, free space and whether hardlinks work from the download folders. Returns the Library folder with its health and health_reason.",
  },
  {
    name: "undo_tidy_library_folder",
    route: "library-folders",
    action: "tidy/undo",
    label: "Library folder",
    annotations: WRITE,
    description:
      "Undo the last tidy of a Library folder: moves the files that tidy moved back and removes the folders it made. preview_tidy_library_folder shows how many files this would put back (undo_files). Returns {moved, failed}.",
  },
  {
    name: "sync_outside_list",
    route: "outside-lists",
    action: "sync",
    label: "Outside list",
    annotations: WRITE,
    description:
      "Read an Outside list (TMDB, Trakt or MDBList list) now instead of waiting for its schedule; new entries are added to the Library as the list is set up. Returns {job_id} of the queued sync; follow it with get_job.",
  },
  {
    name: "test_alert",
    route: "alerts",
    action: "test",
    label: "Alert",
    annotations: WRITE,
    description:
      "Send a real test message through one Alert (Discord, email, webhook, Telegram, ntfy, Gotify or Pushover). Returns {sent: true}, or an error when the service refused it.",
  },
];

export function registerProviderTools(server: McpServer, client: HolyArrsClient) {
  server.tool(
    "list_sources",
    "List Sources (HolyArrs's name for indexers: Torznab, Newznab, RSS feeds and built-in sites). Shows id, name, format, site, protocol, priority, state (enabled, paused after failures, or disabled by you), health, kinds, use_for, tags and last-day call counts. Pass detailed for the full payload (categories, limits, proxy, languages, masked keys). Adding or changing Sources holds keys, so it is done in the HolyArrs UI.",
    {
      detailed: z
        .boolean()
        .optional()
        .describe("Return the full Source objects instead of the summary"),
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
    "Get one Source's health and call statistics: the Source with its last-day summary, calls and failures per day, and the most recent calls with their outcome.",
    {
      id: id.describe("Source id"),
      days: z
        .number()
        .int()
        .min(1)
        .max(90)
        .optional()
        .describe("Days of history, 1 to 90 (default 14)"),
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
    "Run one test search on every enabled Source at once and report, per Source, whether it answered, how many results and how fast. Paused Sources are listed but not asked. Nothing is kept or paused; each call counts in the Source's stats. Use it to see which Sources work for a kind of title.",
    {
      query: z
        .string()
        .max(200)
        .optional()
        .describe("What to search for (default 'The Matrix'; an artist name for music)"),
      kind: z
        .enum(["movie", "show", "music"])
        .optional()
        .describe("Kind of search (default movie); Sources that do not serve the kind are skipped"),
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
    "List the built-in sites a Source can read directly (id, name, address, whether private, kinds served, pacing). The site id is what a Source's 'site' field holds.",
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
    "List connected Jackett and Prowlarr bridges: id, kind, address, last check, last error, how many sites they offer and how many Sources came from them. Also returns home_ip, this machine's home-network address. Connecting a bridge holds keys, so it is done in the HolyArrs UI; check_bridge refreshes one.",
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
    "List Downloaders (download clients: qBittorrent, Transmission, Deluge, rTorrent, aria2, SABnzbd, NZBGet). Shows id, name, kind, address, priority, categories, whether HolyArrs may change it (writable), active downloads and health. Pass detailed for the full payload (path map, seeding rules, masked secret). Adding or changing Downloaders holds keys, so it is done in the HolyArrs UI.",
    {
      detailed: z
        .boolean()
        .optional()
        .describe("Return the full Downloader objects instead of the summary"),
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
    "Set a Downloader's total speed cap, in bytes per second (1 MiB/s is 1048576). 0 means no limit, and both directions are always set together, so send the current value for the one you do not want to change. The client must support it (not every kind does).",
    {
      id: id.describe("Downloader id"),
      down: z.number().int().min(0).describe("Download limit in bytes per second, 0 for no limit"),
      up: z.number().int().min(0).describe("Upload limit in bytes per second, 0 for no limit"),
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
    "List media servers (Plex, Jellyfin, Emby and others HolyArrs tells about imports): id, name, kind, address, enabled, which events notify it (on_import, on_rename, on_delete), path mapping and the last result. The token is masked. Adding or changing media servers holds tokens, so it is done in the HolyArrs UI.",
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
    "Get where a Library movie or show opens on the Plex, Jellyfin and Emby media servers: a list of {server, kind, url}. Empty when no server has the title. Needs a Library title id (see list_titles).",
    { title_id: id.describe("Library title id") },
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
    "List Library folders (root folders): id, path, kind (movie, show or music), label, default Pick rules id, free space, health and health_reason, plus settings such as copies_expected, new_title_tags, look_only and flat.",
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
    "Queue a scan of a Library folder for movie, show or music folders HolyArrs could adopt. It is a dry run: nothing is adopted. Returns {job_id, dry_run: true}; follow the job with get_job: its result holds the plan (with a 'next' marker when the folder is big).",
    {
      id: id.describe("Library folder id"),
      after: z
        .string()
        .optional()
        .describe(
          "The 'next' marker of the previous plan, to scan the rest of a big folder; leave out to scan from the start",
        ),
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
    "Preview 'Tidy my folders' for a movie Library folder: loose movie files at its top get a folder of their own. Moves nothing. Returns moves (from, to, name, year, extra files), blocked (with the problem), unmatched files, undo_files (what undo_tidy_library_folder would put back) and a hash. Pass that hash to tidy_library_folder to apply exactly this plan.",
    { id: id.describe("Library folder id (a movie folder)") },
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
    "Apply 'Tidy my folders': moves the loose movie files shown by preview_tidy_library_folder into their own folders. Two steps: call the preview first and pass its hash here. The hash must still match, otherwise nothing moves (the folder changed since the preview). The last tidy can be undone with undo_tidy_library_folder. Returns {moved, failed}.",
    {
      id: id.describe("Library folder id (a movie folder)"),
      hash: z
        .string()
        .regex(hashPattern)
        .describe("The hash from preview_tidy_library_folder (64 hex characters)"),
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
    "List Pick rules (quality profiles): id, name, kinds (movie, show, music), whether ready-made (preset) and how many things use them (in_use). Use get_pick_rules for the rules themselves.",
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
    "Get one set of Pick rules in full: name, kinds, revision, the rules body (quality steps, traits and points, size limits, protocol, language, order) and what uses it. The body is the example to copy for create_pick_rules and update_pick_rules.",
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
    `Make a new set of Pick rules. Either send a complete body (every key except the optional ones; the server rejects one that misses steps, good_enough_at, protocol.prefer, order or proper_policy.mode), or pass base_id to start from an existing set's body and send only the keys that differ (the easy way to copy a ready-made set). kinds is one to three of movie, show, music; music rules cannot share kinds and use the music steps and traits.\n\n${PICK_RULES_BODY}`,
    {
      name: z
        .string()
        .min(1)
        .max(200)
        .describe("Name, unique among Pick rules (1 to 200 characters)"),
      kinds: z
        .array(z.enum(["movie", "show", "music"]))
        .min(1)
        .max(3)
        .describe("Kinds these rules are for; music cannot be combined with movie or show"),
      body: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          "The rules document. Required unless base_id is given; with base_id, its top-level keys replace the same keys of the base body",
        ),
      base_id: id
        .optional()
        .describe("Pick rules id whose body to start from (see list_pick_rules)"),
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
    `Change a set of Pick rules. The server replaces the whole set, so this reads the current one and merges what you send: name and kinds replace the old values, and the top-level keys of body replace the same keys of the stored body (send a nested key such as traits or size_limits in full). Ready-made sets keep their name and kinds but their rules may change. A set in use cannot lose a kind in use or switch between video and music. Saving queues a re-check of the titles that use it.\n\n${PICK_RULES_BODY}`,
    {
      id: id.describe("Pick rules id"),
      name: z.string().min(1).max(200).optional().describe("New name"),
      kinds: z
        .array(z.enum(["movie", "show", "music"]))
        .min(1)
        .max(3)
        .optional()
        .describe("New kinds, replacing the old list"),
      body: z
        .record(z.string(), z.unknown())
        .optional()
        .describe("Rules keys to change; keys left out keep their stored value"),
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
    "Delete a set of Pick rules. Refused when anything uses them (versions, Library folders, Outside lists, request settings, Movies and TV defaults; the error says what) and for ready-made sets.",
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
    "List your own traits (HolyArrs's custom formats): tests on a release's name, release group or size that Pick rules can give points to. Shows id, key (how Pick rules name it, own:<id>), name, match, terms and, for traits synced from TRaSH Guides or imported, the source and how many tests (spec_count). Pass detailed for the full tests.",
    {
      detailed: z
        .boolean()
        .optional()
        .describe("Return the full trait objects including synced tests (specs)"),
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
    "Terms (1 to 50). For name and group: plain words matched case-insensitively (anywhere in the name, or as the whole group), or a /regex/ pattern. For size: exactly one range in GB such as 60-, -8 or 2-8";
  const traitTerms = z.array(z.string()).min(1).max(50).describe(traitTermsText);

  server.tool(
    "create_own_trait",
    "Create an own trait: a named test on a release. match 'name' tests the release name, 'group' the release group, 'size' its size in GB. Use it in Pick rules through its key own:<id> (traits, must_have or never).",
    {
      name: z
        .string()
        .min(1)
        .max(60)
        .describe("Name, unique among your traits (1 to 60 characters)"),
      match: traitMatch.describe("What the terms test: name, group or size"),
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
    "Change an own trait. The server replaces name, match and terms together, so this reads the current trait and merges what you send. Pick rules that use it judge by the new terms from then on. Traits synced from TRaSH Guides or imported from an old app cannot be edited by hand.",
    {
      id: id.describe("Own trait id"),
      name: z.string().min(1).max(60).optional().describe("New name"),
      match: traitMatch.optional().describe("New match: name, group or size"),
      terms: traitTerms.optional().describe(traitTermsText),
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
    "Delete an own trait. It is also taken out of every Pick rules set's traits, must_have and never lists. Returns how many Pick rules changed (pick_rules_changed).",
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
    "List Outside lists (import lists: TMDB, Trakt and MDBList lists whose titles are added to the Library): id, name, kind, title_kind, ref, target Library folder and Pick rules, keep_up_to_date, search_on_add, release_gate, enabled, sync interval, and the last sync result or error.",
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
    "List Alerts (notifications to Discord, email, webhook, Telegram, ntfy, Gotify or Pushover): id, name, kind, enabled, the moments that trigger it, the last send time and error. Also returns the moments an Alert can listen to. Secrets are masked, and ntfy topics and Pushover user keys are hidden. Adding or changing Alerts holds secrets, so it is done in the HolyArrs UI.",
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
