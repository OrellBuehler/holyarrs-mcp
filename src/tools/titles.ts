import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  DELETE,
  DESTRUCTIVE,
  READ,
  UPDATE,
  WRITE,
  buildQS,
  err,
  id,
  ok,
  pick,
  pruneUndefined,
  summarizeIn,
} from "../holyarrs/format.js";
import type { HolyArrsClient } from "../holyarrs/client.js";

type Row = Record<string, unknown>;

const rows = (v: unknown) => (Array.isArray(v) ? (v as Row[]) : []);

const TITLE_KEYS = [
  "id",
  "kind",
  "name",
  "year",
  "stage",
  "keep_up_to_date",
  "release_gate",
  "gate_open",
  "gate_reason",
  "pick_rules_id",
  "pick_rules_name",
  "library_folder_id",
  "folder_path",
  "tags",
  "ids",
  "size_bytes",
];

const VERSION_KEYS = ["id", "label", "main", "keep_up_to_date", "pick_rules_name"];

const SHOW_KEYS = [
  "status",
  "season_count",
  "episodes",
  "in_library",
  "missing",
  "not_out_yet",
  "better_wanted",
  "downloading",
  "failed",
  "next_air_date",
  "details_source",
  "episode_order",
  "season_choice",
  "new_seasons",
];

const ARTIST_KEYS = [
  "status",
  "albums",
  "included",
  "tracks",
  "in_library",
  "missing",
  "not_out_yet",
  "better_wanted",
  "next_release",
  "new_albums",
  "album_types",
  "secondary_types",
  "release_statuses",
];

export function summarizeTitle(t: Row): Row {
  const slots = rows(t.slots);
  const versions = rows(t.versions).map((v) => {
    const states: Record<string, number> = {};
    for (const s of slots) {
      if (s.version_id !== v.id) continue;
      const state = String(s.state);
      states[state] = (states[state] ?? 0) + 1;
    }
    return {
      ...pick(v, VERSION_KEYS),
      ...(Object.keys(states).length ? { slot_states: states } : {}),
    };
  });
  return pruneUndefined({
    ...pick(t, TITLE_KEYS),
    versions,
    show: t.show ? pick(t.show, SHOW_KEYS) : undefined,
    artist: t.artist ? pick(t.artist, ARTIST_KEYS) : undefined,
  });
}

function summarizeTitleResult(data: unknown) {
  if (!data || typeof data !== "object") return data;
  const obj = data as Row;
  if (!obj.title || typeof obj.title !== "object") return data;
  return { ...obj, title: summarizeTitle(obj.title as Row) };
}

const MOVIE_LOOKUP_KEYS = [
  "name",
  "year",
  "ids",
  "title_id",
  "never_add",
  "owned_on",
  "has_4k",
  "hidden",
  "ask",
  "ask_4k",
  "original_language",
  "runtime",
  "rating",
  "score",
  "genres",
  "directors",
  "studio",
  "overview",
];

const SHOW_LOOKUP_KEYS = [
  "name",
  "year",
  "source",
  "ids",
  "title_id",
  "never_add",
  "owned_on",
  "copies",
  "hidden",
  "ask",
  "status",
  "network",
  "original_language",
  "runtime",
  "rating",
  "score",
  "genres",
  "overview",
];

const ARTIST_LOOKUP_KEYS = [
  "mbid",
  "name",
  "type",
  "disambiguation",
  "country",
  "status",
  "score",
  "title_id",
  "never_add",
  "ask",
];

function summarizeFile(f: Row): Row {
  const media = (f.MediaInfo && typeof f.MediaInfo === "object" ? f.MediaInfo : {}) as Row;
  return pruneUndefined({
    id: f.ID,
    version_id: f.VersionID,
    relative_path: f.RelativePath,
    size: f.Size,
    state: f.State,
    origin: f.Origin,
    protected: f.Protected,
    quality: f.Quality,
    release_name: f.ReleaseName ?? undefined,
    edition: media.edition,
    audio_languages: media.audio_languages,
  });
}

const ref = z.number();
const titleId = id.describe("Title id");

const seasonChoices = ["all", "future", "latest", "none"] as const;
const albumChoices = ["all", "future", "missing", "latest", "first", "none"] as const;

const releaseGates = ["announced", "in_cinemas", "released"] as const;
const newSeasons = ["all", "none"] as const;

const addCommon = {
  keep_up_to_date: z.boolean().optional().describe("false adds it without fetching anything"),
  library_folder_id: ref.optional().describe("Library folder id"),
  pick_rules_id: ref.optional().describe("Pick rules id"),
  tags: z.array(z.string()).optional().describe("Tags to set"),
};

const lookupDetailed = z.boolean().optional().describe("Raw entries (large)");

export function registerTitleTools(server: McpServer, client: HolyArrsClient) {
  server.tool(
    "list_titles",
    "List the Library as summaries (stage, Pick rules, folder, tags, Slot states or episode/album counts). get_title gives one in full.",
    {
      q: z.string().optional().describe("Word prefixes of names, aliases or years"),
      kind: z.enum(["movie", "show", "artist"]).optional().describe("Only this kind"),
      detailed: z.boolean().optional().describe("Raw views (large)"),
    },
    READ,
    async ({ q, kind, detailed }) => {
      try {
        const data = (await client.get(`/api/v1/titles${buildQS({ q })}`)) as Row;
        const titles = rows(data?.titles).filter((t) => !kind || t.kind === kind);
        const res = summarizeIn({ ...data, titles }, "titles", summarizeTitle, detailed);
        return ok({ count: titles.length, ...(res as Row) });
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_title",
    "Get one title in full, with its Versions and Slots. Episodes come from list_episodes, albums from list_artist_albums.",
    { id: id.describe("Title id, from list_titles") },
    READ,
    async ({ id }) => {
      try {
        return ok(await client.get(`/api/v1/titles/${id}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "lookup_movie",
    "Look a movie up by name or id (tmdb:693134, imdb:tt15239678) before add_movie. A title_id means it is in the Library already.",
    {
      term: z.string().describe("Movie name or id"),
      detailed: lookupDetailed,
    },
    READ,
    async ({ term, detailed }) => {
      try {
        const data = await client.get(`/api/v1/titles/lookup${buildQS({ term })}`);
        return ok(summarizeIn(data, "movies", (m) => pick(m, MOVIE_LOOKUP_KEYS), detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "lookup_show",
    "Look a show up by name or id (tmdb:1399, tvdb:121361, tvmaze:82, imdb:tt0944947) before add_show. A title_id means it is in the Library already.",
    { term: z.string().describe("Show name or id"), detailed: lookupDetailed },
    READ,
    async ({ term, detailed }) => {
      try {
        const data = await client.get(`/api/v1/shows/lookup${buildQS({ term })}`);
        return ok(
          summarizeIn(
            data,
            "shows",
            (s) => ({ ...pick(s, SHOW_LOOKUP_KEYS), season_count: rows(s.seasons).length }),
            detailed,
          ),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "lookup_artist",
    "Look an artist up on MusicBrainz by name or mbid:<id> before add_artist. A title_id means it is in the Library already; pending true: ask again shortly.",
    {
      term: z.string().describe("Artist name or id"),
      detailed: lookupDetailed,
    },
    READ,
    async ({ term, detailed }) => {
      try {
        const data = await client.get(`/api/v1/artists/lookup${buildQS({ term })}`);
        return ok(summarizeIn(data, "artists", (a) => pick(a, ARTIST_LOOKUP_KEYS), detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "add_movie",
    "Add a movie to the Library; options left out use the saved defaults.",
    {
      external_id: z.string().describe("Id from lookup_movie, e.g. tmdb:693134"),
      ...addCommon,
      release_gate: z.enum(releaseGates).optional().describe("Earliest point to fetch it"),
      search_on_add: z.boolean().optional().describe("Search right after adding"),
    },
    WRITE,
    async ({ external_id, ...rest }) => {
      try {
        const body = pruneUndefined({ id: external_id, ...rest });
        return ok(summarizeTitleResult(await client.post("/api/v1/titles", body)));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "add_show",
    "Add a show to the Library; options left out use the saved defaults.",
    {
      external_id: z.string().describe("Id from lookup_show, e.g. tmdb:1399"),
      ...addCommon,
      seasons: z.enum(seasonChoices).optional().describe("Seasons to keep up to date"),
      season_numbers: z
        .array(z.number().int().min(0))
        .optional()
        .describe("Keep only these seasons up to date (0: specials); wins over seasons"),
      new_seasons: z.enum(newSeasons).optional().describe("Keep seasons added later"),
      search_on_add: z.boolean().optional().describe("Search right after adding"),
    },
    WRITE,
    async ({ external_id, ...rest }) => {
      try {
        const body = pruneUndefined({ id: external_id, ...rest });
        return ok(summarizeTitleResult(await client.post("/api/v1/shows", body)));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "add_artist",
    "Add an artist to the Library; options left out use the saved music settings (see update_artist_choices).",
    {
      external_id: z.string().describe("mbid:<id> from lookup_artist"),
      ...addCommon,
      albums: z.enum(albumChoices).optional().describe("Albums to keep up to date"),
    },
    WRITE,
    async ({ external_id, ...rest }) => {
      try {
        const body = pruneUndefined({ id: external_id, ...rest });
        return ok(summarizeTitleResult(await client.post("/api/v1/artists", body)));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "update_title",
    "Change title settings; only fields you pass change. Pick rules and folder apply to the main Version (update_version for others); a new folder on a title with files only queues a dry-run move (see move_title).",
    {
      id: titleId,
      keep_up_to_date: z.boolean().optional().describe("Keep it up to date"),
      pick_rules_id: ref.optional().describe("Pick rules id"),
      library_folder_id: ref.optional().describe("Library folder id"),
      release_gate: z.enum(releaseGates).optional().describe("Movies: earliest point to fetch"),
      new_seasons: z.enum(newSeasons).optional().describe("Shows: keep seasons added later"),
      season_choice: z.enum(seasonChoices).optional().describe("Shows: re-apply a season choice"),
      episode_group_id: z
        .string()
        .optional()
        .describe("TMDB shows: id from list_episode_groups; empty resets"),
      tags: z.array(z.string()).optional().describe("Replace all tags (empty clears)"),
    },
    UPDATE,
    async ({ id, ...changes }) => {
      try {
        const res = await client.put(`/api/v1/titles/${id}`, pruneUndefined(changes));
        return ok(summarizeTitleResult(res));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "delete_title",
    "Delete a title, or one part of it (at most one of season, episode_ids, album_id, file_id). DESTRUCTIVE, two steps: without apply it returns only the plan; read it, then repeat with apply true. Files stay on disk unless delete_files.",
    {
      id: titleId,
      apply: z.boolean().optional().describe("true carries it out (default: plan only)"),
      delete_files: z.boolean().optional().describe("Also move the files to the holding folder"),
      season: z.number().optional().describe("Shows: only this season (0: specials)"),
      episode_ids: z.array(ref).min(1).optional().describe("Shows: only these episodes"),
      album_id: ref.optional().describe("Artists: only this album"),
      file_id: ref.optional().describe("Movies: only this file (list_title_copies)"),
      never_add: z.boolean().optional().describe("Whole title: also put it on Never-add"),
    },
    DESTRUCTIVE,
    async ({ id, apply, delete_files, season, episode_ids, album_id, file_id, never_add }) => {
      try {
        const scope = pruneUndefined({ season, episode_ids, album_id, file_id });
        if (Object.keys(scope).length > 1) {
          throw new Error("send at most one of season, episode_ids, album_id and file_id");
        }
        const body = pruneUndefined({
          apply: apply ?? false,
          delete_files: delete_files ?? false,
          never_add,
          ...scope,
        });
        return ok(await client.post(`/api/v1/titles/${id}/delete`, body));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "move_title",
    "Move a title's main Version to another Library folder. Without apply it queues a dry run (the plan is on the job); apply true moves the files.",
    {
      id: titleId,
      library_folder_id: ref.describe("Target folder id"),
      apply: z.boolean().optional().describe("true moves the files (default: dry run)"),
    },
    WRITE,
    async ({ id, library_folder_id, apply }) => {
      try {
        return ok(
          await client.post(`/api/v1/titles/${id}/move`, {
            library_folder_id,
            apply: apply ?? false,
          }),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "refresh_title",
    "Queue a metadata refresh of one title (names, dates, episodes or albums, posters).",
    { id: titleId },
    WRITE,
    async ({ id }) => {
      try {
        return ok(await client.post(`/api/v1/titles/${id}/refresh`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "refresh_titles",
    "Queue a metadata refresh for 1 to 500 titles (not the whole Library). Returns a job id per title.",
    { title_ids: z.array(ref).min(1).max(500).describe("Title ids") },
    WRITE,
    async ({ title_ids }) => {
      try {
        return ok(await client.post("/api/v1/titles/refresh", { title_ids }));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "rescan_title",
    "Queue a rescan of one title: refresh its episodes, then re-read its Library folder.",
    { id: titleId },
    WRITE,
    async ({ id }) => {
      try {
        return ok(await client.post(`/api/v1/titles/${id}/rescan`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "add_version",
    "Add another wanted copy (a Version such as 4K) to a title. The label must be unique within the title.",
    {
      id: titleId,
      label: z.string().describe("Version label, such as 4K"),
      pick_rules_id: ref.optional().describe("Pick rules id (default: main's)"),
      library_folder_id: ref.optional().describe("Library folder id (default: main's)"),
    },
    WRITE,
    async ({ id, ...version }) => {
      try {
        return ok(await client.post(`/api/v1/titles/${id}/versions`, pruneUndefined(version)));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "update_version",
    "Change one Version of a title; only the fields you pass change.",
    {
      id: titleId,
      version_id: id.describe("Version id (get_title)"),
      pick_rules_id: ref.optional().describe("New Pick rules id"),
      keep_up_to_date: z.boolean().optional().describe("Keep this Version up to date"),
      edition: z.string().optional().describe("Movies: required edition (empty clears)"),
      audio_languages: z
        .array(z.string())
        .optional()
        .describe("Required audio language codes (empty clears)"),
    },
    UPDATE,
    async ({ id, version_id, ...changes }) => {
      try {
        return ok(
          await client.put(`/api/v1/titles/${id}/versions/${version_id}`, pruneUndefined(changes)),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "remove_version",
    "Remove a non-main Version and its Slots; no file is deleted. Refused (409) while it holds a file or a download runs; use delete_title with file_id first.",
    { id: titleId, version_id: id.describe("Non-main Version id") },
    DELETE,
    async ({ id, version_id }) => {
      try {
        return ok(await client.delete(`/api/v1/titles/${id}/versions/${version_id}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_version_folders",
    "For a Version whose files went missing because its folder was renamed on disk: list folders it may now be in (found = missing files there) and the missing count. Pick one for set_version_folder.",
    { id: titleId, version_id: id.describe("Version id (get_title)") },
    READ,
    async ({ id, version_id }) => {
      try {
        return ok(await client.get(`/api/v1/titles/${id}/versions/${version_id}/relink`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "set_version_folder",
    "Point a Version at the folder it was renamed to on disk, then scan the title again. Moves and deletes nothing.",
    {
      id: titleId,
      version_id: id.describe("Version id (get_title)"),
      folder: z.string().min(1).describe("Folder name inside the Library folder"),
    },
    UPDATE,
    async ({ id, version_id, folder }) => {
      try {
        return ok(
          await client.post(`/api/v1/titles/${id}/versions/${version_id}/relink`, { folder }),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_title_copies",
    "List a movie's files (path, size, quality, protected, edition) beside its Versions. Gives file ids for delete_title.",
    {
      id: id.describe("Movie title id"),
      detailed: z.boolean().optional().describe("Raw records (large)"),
    },
    READ,
    async ({ id, detailed }) => {
      try {
        const data = await client.get(`/api/v1/titles/${id}/copies`);
        return ok(summarizeIn(data, "files", summarizeFile, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_title_points",
    "Show how Pick rules score the file in one Slot: quality step, trait points, total, good enough bar.",
    { id: titleId, slot_id: ref.describe("Slot id holding a file") },
    READ,
    async ({ id, slot_id }) => {
      try {
        return ok(await client.get(`/api/v1/titles/${id}/points${buildQS({ slot: slot_id })}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_collections",
    "List movie series (collections) with a movie in the Library: movies owned and their title ids.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/collections"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_collection",
    "Get one movie series with its Library movies, Versions, files and protection.",
    { id: id.describe("Collection id, from list_collections") },
    READ,
    async ({ id }) => {
      try {
        return ok(await client.get(`/api/v1/collections/${id}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_tags",
    "List the tags in use on titles, Downloaders, Sources and folders. Matching tags route a title's grabs and searches; set a title's tags with update_title.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/tags"));
      } catch (e) {
        return err(e);
      }
    },
  );
}
