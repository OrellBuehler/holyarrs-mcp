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
  "ask_albums",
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

const versionFields = {
  label: z
    .string()
    .min(1)
    .max(40)
    .describe(
      "Version label such as 4K or HD: plain text of up to 40 characters, unique within the title, no brackets or path characters",
    ),
  pick_rules_id: id
    .optional()
    .describe("Pick rules for this Version (left out: the main Version's Pick rules)"),
  library_folder_id: id
    .optional()
    .describe(
      "Library folder for this Version (left out: the main Version's folder, and the label is added to the folder name in brackets)",
    ),
  keep_up_to_date: z
    .boolean()
    .optional()
    .describe("Keep this Version up to date (left out: follows the title)"),
  edition: z
    .string()
    .max(40)
    .optional()
    .describe("Movies only: the edition this copy must be, such as Director's Cut"),
  audio_languages: z
    .array(z.string())
    .max(16)
    .optional()
    .describe("Audio language codes this copy must have, such as en or ja (movies and shows)"),
  folder_name: z
    .string()
    .optional()
    .describe("Explicit folder name for this Version inside its Library folder"),
  four_k: z
    .boolean()
    .optional()
    .describe(
      "Make this the title's 4K copy (refused when it already has one). A Version labelled 4K or on Pick rules named 4K becomes it by itself",
    ),
};

const moreVersions = z
  .array(z.object(versionFields))
  .optional()
  .describe(
    "More wanted copies next to the main one, such as a 4K Version; each gets its own Pick rules, Library folder and one Slot per file",
  );

const follow = z
  .boolean()
  .optional()
  .describe("Put the title on the calling account's follow list and calendar (default true)");

const showSources = ["tmdb", "tvmaze", "tvdb"] as const;
const seasonChoices = ["all", "future", "latest", "none"] as const;
const episodeOrders = ["aired", "daily", "absolute"] as const;
const releaseGates = ["announced", "in_cinemas", "released"] as const;
const albumChoices = ["all", "future", "missing", "latest", "first", "none"] as const;
const albumTypes = ["album", "ep", "single", "broadcast", "other"] as const;
const secondaryTypes = [
  "studio",
  "compilation",
  "soundtrack",
  "spokenword",
  "interview",
  "audiobook",
  "audio drama",
  "live",
  "remix",
  "dj-mix",
  "mixtape/street",
  "demo",
  "field recording",
] as const;
const releaseStatuses = ["official", "promotion", "bootleg", "pseudo-release"] as const;

export function registerTitleTools(server: McpServer, client: HolyArrsClient) {
  server.tool(
    "list_titles",
    "List the Library: every movie, show and artist as a compact summary (id, kind, name, year, stage, keep_up_to_date, Pick rules, Library folder and path, release gate, tags, external ids, size, plus each Version's Slot state counts for movies and episode or album counts for shows and artists). Use q to search names, aliases and years, and kind to narrow to one kind. Use get_title for one full title, or detailed for the raw views (large).",
    {
      q: z
        .string()
        .max(256)
        .optional()
        .describe(
          "Search words matched as literal word prefixes across names, aliases and years, ignoring accents; all words must match (up to 16 words). Left out: the whole Library",
        ),
      kind: z
        .enum(["movie", "show", "artist"])
        .optional()
        .describe("Only titles of this kind (filtered here, the API has no such filter)"),
      detailed: z
        .boolean()
        .optional()
        .describe("Return the full title views with every Slot and picture link (large payload)"),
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
    "Get the full view of one title (movie, show or artist): ids, release gate and dates, Pick rules, Library folder, tags, every Version and, for movies, every Slot with its file and download. Shows carry their choices and season summaries (episodes come from list_episodes) and artists their choices and counts (albums come from list_artist_albums).",
    { id: id.describe("HolyArrs title id, from list_titles") },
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
    "Look a movie up in the metadata source before adding it, by name or by id such as 'tmdb:693134' or 'imdb:tt15239678'. Returns candidates with name, year, ids, overview and what the Library knows: title_id is set when the movie is already in the Library, never_add when it is on the Never-add list. Pass an entry's ids (tmdb:<id>) to add_movie. When metadata lookups are switched off the answer is a note with source_off true instead of results.",
    {
      term: z
        .string()
        .min(1)
        .max(200)
        .describe("Movie name, or an id such as tmdb:693134 or imdb:tt15239678"),
      year: z
        .number()
        .int()
        .positive()
        .optional()
        .describe("Release year to narrow a name search (ignored for id terms)"),
      detailed: z
        .boolean()
        .optional()
        .describe("Return the full lookup entries with poster links and cast (large payload)"),
    },
    READ,
    async ({ term, year, detailed }) => {
      try {
        const data = await client.get(`/api/v1/titles/lookup${buildQS({ term, year })}`);
        return ok(summarizeIn(data, "movies", (m) => pick(m, MOVIE_LOOKUP_KEYS), detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "lookup_show",
    "Look a show up in a details source before adding it, by name or by id such as 'tmdb:1399', 'tvdb:121361', 'tvmaze:82' or 'imdb:tt0944947'. Returns candidates with name, year, ids, status, network, overview and what the Library knows: title_id is set when the show is already in the Library, never_add when it is on the Never-add list. Pass an entry's ids to add_show. When metadata lookups are switched off the answer is a note with source_off true instead of results.",
    {
      term: z
        .string()
        .min(1)
        .max(200)
        .describe(
          "Show name, or an id such as tmdb:1399, tvdb:121361, tvmaze:82 or imdb:tt0944947",
        ),
      source: z
        .enum(showSources)
        .optional()
        .describe(
          "Details source to search (left out: the default from the show settings). tvdb needs a TVDB key set up in HolyArrs",
        ),
      detailed: z
        .boolean()
        .optional()
        .describe("Return the full lookup entries with poster links and cast (large payload)"),
    },
    READ,
    async ({ term, source, detailed }) => {
      try {
        const data = await client.get(`/api/v1/shows/lookup${buildQS({ term, source })}`);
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
    "Look an artist up on MusicBrainz before adding it, by name or by id such as 'mbid:5b11f4ce-a62d-471e-81fc-a69a8278c7da'. Returns candidates with mbid, name, type, country, status and what the Library knows: title_id is set when the artist is already in the Library, never_add when it is on the Never-add list. Pass an entry's mbid to add_artist. A name never searched before can answer with pending true and no results while the search keeps running: ask again a moment later. When metadata lookups are switched off the answer is a note with source_off true.",
    {
      term: z
        .string()
        .min(1)
        .max(200)
        .describe("Artist name, or an id such as mbid:5b11f4ce-a62d-471e-81fc-a69a8278c7da"),
      albums: z
        .boolean()
        .optional()
        .describe(
          "With an mbid term: also list the artist's albums (ask_albums) with whether the Library keeps each",
        ),
      detailed: z
        .boolean()
        .optional()
        .describe("Return the full lookup entries including popularity figures (large payload)"),
    },
    READ,
    async ({ term, albums, detailed }) => {
      try {
        const data = await client.get(
          `/api/v1/artists/lookup${buildQS({ term, albums: albums ? "true" : undefined })}`,
        );
        return ok(summarizeIn(data, "artists", (a) => pick(a, ARTIST_LOOKUP_KEYS), detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "add_movie",
    "Add a movie to the Library by external id. Creates the title with a main Version (plus any more_versions, such as a 4K copy), then queues a details refresh, a folder look and, with search_on_add, a search. Fields left out take the saved Movies and TV defaults. Fails with a conflict when the movie is already in the Library or on the Never-add list. When metadata lookups are switched off the answer is a note with source_off true and nothing is added. Use lookup_movie for the id. Returns the summarized title and the job_id.",
    {
      external_id: z
        .string()
        .min(1)
        .describe("Movie id from lookup_movie: tmdb:<number> or imdb:<tt id>, e.g. tmdb:693134"),
      library_folder_id: id
        .optional()
        .describe("Library folder (a movie folder) for the main Version"),
      pick_rules_id: id
        .optional()
        .describe("Pick rules (the quality profile) for the main Version"),
      keep_up_to_date: z
        .boolean()
        .optional()
        .describe("Keep the movie up to date, i.e. search for and upgrade its files"),
      release_gate: z
        .enum(releaseGates)
        .optional()
        .describe(
          "When searching may start: announced (as soon as it is known), in_cinemas, or released (digital or physical release)",
        ),
      gate_delay_days: z
        .number()
        .int()
        .min(0)
        .max(365)
        .optional()
        .describe("Days to wait after the release gate opens before searching (0 to 365)"),
      search_on_add: z
        .boolean()
        .optional()
        .describe("Search for the movie right after the folder look"),
      more_versions: moreVersions,
      follow,
    },
    WRITE,
    async ({ external_id, follow, ...rest }) => {
      try {
        const body = pruneUndefined({ id: external_id, ...rest, follow });
        return ok(summarizeTitleResult(await client.post("/api/v1/titles", body)));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "add_show",
    "Add a show to the Library by external id. Creates the title with a main Version (plus any more_versions), the seasons and episodes from the details source, then queues a folder look and, with search_on_add, a search of the whole show. Which seasons are kept up to date comes from seasons, and new_seasons says whether seasons added later are kept. Fields left out take the saved show and Movies and TV defaults. Use lookup_show for the id. Returns the summarized title and the job_id.",
    {
      external_id: z
        .string()
        .min(1)
        .describe(
          "Show id from lookup_show: tmdb:<id>, tvdb:<id>, tvmaze:<id> or imdb:<tt id>, e.g. tmdb:1399",
        ),
      library_folder_id: id
        .optional()
        .describe("Library folder (a show folder) for the main Version"),
      pick_rules_id: id
        .optional()
        .describe("Pick rules (the quality profile) for the main Version"),
      keep_up_to_date: z.boolean().optional().describe("Keep the show up to date"),
      seasons: z
        .enum(seasonChoices)
        .optional()
        .describe(
          "Which seasons start kept up to date: all (specials only when the settings say so), future (only episodes still to air), latest, or none",
        ),
      new_seasons: z
        .enum(["all", "none"])
        .optional()
        .describe("Whether seasons the source adds later are kept up to date"),
      episode_order: z
        .enum(episodeOrders)
        .optional()
        .describe(
          "aired (season and episode numbers), daily (air day, for talk and news shows) or absolute (anime)",
        ),
      details_source: z
        .enum(showSources)
        .optional()
        .describe("Where the show's details come from; tvdb needs a TVDB key set up in HolyArrs"),
      search_on_add: z.boolean().optional().describe("Search the whole show after the folder look"),
      more_versions: moreVersions,
      follow,
    },
    WRITE,
    async ({ external_id, follow, ...rest }) => {
      try {
        const body = pruneUndefined({ id: external_id, ...rest, follow });
        return ok(summarizeTitleResult(await client.post("/api/v1/shows", body)));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "add_artist",
    "Add an artist to the Library by MusicBrainz id. Creates the title with its albums; which albums start kept up to date comes from albums, and new_albums says what happens to albums MusicBrainz adds later. album_types, secondary_types and release_statuses decide which albums and Pressings count. Fields left out take the saved music settings. Fails with a conflict when the artist is already in the Library (the answer names the title id) or on the Never-add list. Use lookup_artist for the mbid. Returns the summarized title and the job_id.",
    {
      external_id: z
        .string()
        .min(1)
        .describe(
          "Artist id from lookup_artist: mbid:<MusicBrainz artist id> (musicbrainz:<id> and a bare id work too)",
        ),
      library_folder_id: id.optional().describe("Library folder (a music folder) for the artist"),
      pick_rules_id: id.optional().describe("Music Pick rules for the artist"),
      keep_up_to_date: z.boolean().optional().describe("Keep the artist up to date"),
      albums: z
        .enum(albumChoices)
        .optional()
        .describe(
          "Which albums start kept up to date: all included ones, future (not out yet), missing (no track file), latest (newest one out), first (oldest) or none",
        ),
      new_albums: z
        .enum(["all", "new", "none"])
        .optional()
        .describe(
          "Albums MusicBrainz adds later: all kept up to date, new (only those released after the artist was added) or none",
        ),
      album_types: z
        .array(z.enum(albumTypes))
        .min(1)
        .optional()
        .describe("Main album kinds that are included"),
      secondary_types: z
        .array(z.enum(secondaryTypes))
        .min(1)
        .optional()
        .describe("Extra album kinds that are included; studio means an album with no extra kind"),
      release_statuses: z
        .array(z.enum(releaseStatuses))
        .min(1)
        .optional()
        .describe("Pressing statuses that count; an album with none of them is not included"),
      follow,
    },
    WRITE,
    async ({ external_id, follow, ...rest }) => {
      try {
        const body = pruneUndefined({ id: external_id, ...rest, follow });
        return ok(summarizeTitleResult(await client.post("/api/v1/artists", body)));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "update_title",
    "Change settings on a title. Partial: only the fields you pass change, the rest keep their value. keep_up_to_date, pick_rules_id and library_folder_id apply to the main Version (use update_version for other Versions); release_gate and gate_delay_days are for movies; episode_order, new_seasons, season_choice, episode_group_id, details_source and pack_window are for shows. A new library_folder_id on a title that already holds files queues a dry-run move (see move_title to apply it). With dry_run true nothing is saved and the changes block shows which Slots would change.",
    {
      id: id.describe("HolyArrs title id"),
      keep_up_to_date: z
        .boolean()
        .optional()
        .describe(
          "Keep the title up to date. For a show this does not touch seasons and episodes, which keep their own switches",
        ),
      pick_rules_id: id.optional().describe("New Pick rules for the main Version"),
      library_folder_id: id.optional().describe("New Library folder for the main Version"),
      release_gate: z
        .enum(releaseGates)
        .optional()
        .describe("Movies only: when searching may start"),
      gate_delay_days: z
        .number()
        .int()
        .min(0)
        .max(365)
        .optional()
        .describe("Movies only: days to wait after the release gate opens (0 to 365)"),
      episode_order: z.enum(episodeOrders).optional().describe("Shows only: episode numbering"),
      new_seasons: z
        .enum(["all", "none"])
        .optional()
        .describe("Shows only: whether seasons the source adds later are kept up to date"),
      season_choice: z
        .enum(seasonChoices)
        .optional()
        .describe(
          "Shows only: re-apply a season choice. future keeps only episodes still to air, latest the newest season, none nothing, all everything",
        ),
      episode_group_id: z
        .string()
        .max(100)
        .optional()
        .describe(
          "Shows on TMDB only: id of one of the show's TMDB episode orders (from list_episode_groups), or an empty string for TMDB's own numbering. The show is refreshed after saving and the answer says rename_suggested when numbers moved",
        ),
      details_source: z
        .enum(showSources)
        .optional()
        .describe(
          "Shows only: switch to another details source; the show is found there by its known ids or the change is refused",
        ),
      pack_window: z
        .number()
        .int()
        .min(0)
        .max(10)
        .optional()
        .describe(
          "Shows only: take a season pack this many episodes at a time (0 switches it off, at most 10)",
        ),
      tags: z
        .array(z.string().min(1).max(40))
        .max(20)
        .optional()
        .describe(
          "Replace the title's tags (lowercase labels, spaces become '-'); they route its grabs and searches to the Downloaders and Sources that share a tag. An empty list clears them; left out keeps them",
        ),
      dry_run: z
        .boolean()
        .optional()
        .describe("Only show what would change, save nothing (default false)"),
    },
    UPDATE,
    async ({ id, dry_run, ...changes }) => {
      try {
        const res = await client.put(
          `/api/v1/titles/${id}${buildQS({ dry_run: dry_run ? 1 : undefined })}`,
          pruneUndefined(changes),
        );
        return ok(summarizeTitleResult(res));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "delete_title",
    "Delete a whole title from the Library, or only part of it: a season or episodes of a show, an album or tracks of an artist, or one file of a movie (send at most one of season, episode_ids, album_id, track_ids, file_id). DESTRUCTIVE and two steps. Called without apply (the default) it only returns the plan: what would be held, kept and protected, and how many downloads are running. Read the plan, then call again with apply true to do exactly that. Files on disk stay unless delete_files is true (default false); then only files HolyArrs imported or adopted go to the holding folder (emptied after holding_days), and files it only found are never touched. Protected copies stop the delete unless acknowledge_protection and delete_files are both true. never_add puts a whole movie, show or artist on the Never-add list so lists do not add it again (not for parts).",
    {
      id: id.describe("HolyArrs title id"),
      apply: z
        .boolean()
        .optional()
        .describe(
          "false or left out: only return the plan. true: carry the delete out (default false)",
        ),
      delete_files: z
        .boolean()
        .optional()
        .describe(
          "Also move the title's imported and adopted files to the holding folder (default false: the files stay on disk)",
        ),
      never_add: z
        .boolean()
        .optional()
        .describe("Whole title only: put it on the Never-add list (default false)"),
      acknowledge_protection: z
        .boolean()
        .optional()
        .describe(
          "Allow deleting protected copies; only works together with delete_files (default false)",
        ),
      season: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("Shows: delete only this season number (0 is specials)"),
      episode_ids: z
        .array(id)
        .min(1)
        .max(5000)
        .optional()
        .describe("Shows: delete only these episodes (ids from list_episodes)"),
      album_id: id
        .optional()
        .describe("Artists: delete only this album (ids from list_artist_albums)"),
      track_ids: z
        .array(id)
        .min(1)
        .max(5000)
        .optional()
        .describe("Artists: delete only these tracks (ids from list_album_tracks)"),
      file_id: id
        .optional()
        .describe("Movies: delete only this one file (file ids from list_title_copies)"),
    },
    DESTRUCTIVE,
    async ({
      id,
      apply,
      delete_files,
      never_add,
      acknowledge_protection,
      season,
      episode_ids,
      album_id,
      track_ids,
      file_id,
    }) => {
      try {
        const scope = pruneUndefined({ season, episode_ids, album_id, track_ids, file_id });
        if (Object.keys(scope).length > 1) {
          throw new Error(
            "send at most one of season, episode_ids, album_id, track_ids and file_id",
          );
        }
        const body = pruneUndefined({
          apply: apply ?? false,
          delete_files: delete_files ?? false,
          never_add: never_add ?? false,
          acknowledge_protection,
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
    "Move a title's main Version to another Library folder. Two steps: without apply (the default) it queues a dry run that plans the move, and the plan is read from the returned job (GET /api/v1/jobs/{job_id}); with apply true it moves the files. Only files HolyArrs imported or adopted are moved, never ones it merely found, and a look-only Library folder cannot be a target. Other Versions keep their own folders. The folder must suit the kind: a movie, show or music folder.",
    {
      id: id.describe("HolyArrs title id"),
      library_folder_id: id.describe("Target Library folder id"),
      apply: z
        .boolean()
        .optional()
        .describe("true to really move the files; false or left out: queue the dry-run plan only"),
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
    "Queue a refresh of one title: read its names, dates, episodes or albums and posters from the metadata source again. Returns the queued job ids.",
    { id: id.describe("HolyArrs title id") },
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
    "Queue a metadata refresh for several titles at once (each as its own kind). title_ids is required: this tool deliberately cannot refresh the whole Library, which the API does when the list is empty. Returns one queued job id per title.",
    {
      title_ids: z.array(id).min(1).max(500).describe("HolyArrs title ids to refresh (1 to 500)"),
    },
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
    "Queue a rescan of one title: refresh its episode list, then look at the files in its Library folder again so new or changed files are picked up. Returns the job_id; the job's counts are read from GET /api/v1/jobs/{job_id}.",
    { id: id.describe("HolyArrs title id") },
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
    "Add one more wanted copy (a Version, such as 4K) to a title already in the Library, with its own Pick rules and Library folder. A movie gets one Slot, a show one Slot per episode (not out yet until it airs). A show's Version needs a show Library folder, a movie's a movie folder. The label must be unique within the title. Returns the new Version.",
    { id: id.describe("HolyArrs title id"), ...versionFields },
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
    "Change one Version of a title. Partial: only the fields you pass change. Moving a Version to another Library folder is not possible here (use move_title for the main Version). The Good enough flag of the Version's filled Slots is worked out again with the new Pick rules. Returns the Version.",
    {
      id: id.describe("HolyArrs title id"),
      version_id: id.describe("Version id, from get_title"),
      label: z
        .string()
        .min(1)
        .max(40)
        .optional()
        .describe("New label: plain text of up to 40 characters, unique within the title"),
      pick_rules_id: id.optional().describe("New Pick rules for this Version"),
      keep_up_to_date: z.boolean().optional().describe("Keep this Version up to date"),
      edition: z
        .string()
        .max(40)
        .optional()
        .describe("Movies only: the edition this copy must be; an empty string clears it"),
      audio_languages: z
        .array(z.string())
        .max(16)
        .optional()
        .describe(
          "Audio language codes this copy must have, such as en or ja; an empty list clears them",
        ),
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
    "Remove a Version that is not the main one, together with its Slots. Nothing on disk changes and no file is deleted: the API refuses (conflict) while the Version still holds a present or missing file, a download or import is under way for it, or a finished download waits to be imported, and it always refuses the main Version. Use delete_title with file_id or delete_files to deal with files first.",
    {
      id: id.describe("HolyArrs title id"),
      version_id: id.describe("Version id of a non-main Version, from get_title"),
    },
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
    "list_title_copies",
    "List a movie's copies: its active main files (path, size, quality, origin, protected, edition, audio languages) beside its Versions with their edition and audio requirements. Use it to see what a movie holds per Version and to get file ids for delete_title.",
    {
      id: id.describe("HolyArrs title id of a movie"),
      detailed: z
        .boolean()
        .optional()
        .describe("Return the raw file records with full media info (large; keys are PascalCase)"),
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
    "Show how a Version's Pick rules score the file one Slot holds: the file's quality step, the traits that fit it with their points, the total, and the good enough step and points (and whether the file meets the Version's edition and audio choices). Get slot ids from get_title (movies) or list_episodes and list_album_tracks.",
    {
      id: id.describe("HolyArrs title id"),
      slot_id: id.describe("Id of a Slot of this title that holds a file"),
    },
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
    "List the movie series (collections) that have at least one movie in the Library, with their id, source id, name, how many of their movies are owned and those movies' title ids.",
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
    "Get one movie series with its current movies in the Library: for each movie its state, Versions and files, including whether a copy is protected.",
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
    "List every tag in use on titles, Downloaders, Sources and Library folders with how many of each carry it. A title's tags send its grabs to the Downloaders that share a tag and its searches to the Sources that do. Set a title's tags with update_title.",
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
