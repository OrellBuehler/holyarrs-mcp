import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  READ,
  UPDATE,
  buildQS,
  err,
  id,
  ok,
  pick,
  pruneUndefined,
  summarizeIn,
} from "../holyarrs/format.js";
import type { HolyArrsClient } from "../holyarrs/client.js";
import { summarizeTitle } from "./titles.js";

type Row = Record<string, unknown>;

const rows = (v: unknown) => (Array.isArray(v) ? (v as Row[]) : []);

const SLOT_KEYS = [
  "id",
  "version",
  "version_id",
  "state",
  "reason",
  "good_enough",
  "points",
  "good_enough_points",
  "file_id",
];

const EPISODE_KEYS = [
  "id",
  "season",
  "episode",
  "absolute",
  "name",
  "air_day",
  "keep_up_to_date",
  "dropped",
  "outside_order",
  "tmdb_season",
  "tmdb_episode",
];

const ALBUM_KEYS = [
  "id",
  "name",
  "type",
  "secondary_types",
  "release_date",
  "state",
  "included",
  "keep_up_to_date",
  "dropped",
  "pressing",
  "pressing_id",
  "tracks",
  "in_library",
  "missing",
  "better_wanted",
  "not_out_yet",
];

const TRACK_KEYS = [
  "id",
  "disc",
  "number",
  "name",
  "length_ms",
  "release_date",
  "keep_up_to_date",
  "dropped",
];

function summarizeFile(f: Row): Row {
  return pruneUndefined({
    relative_path: f.RelativePath,
    size: f.Size,
    quality: f.Quality,
  });
}

function summarizeSlot(s: Row): Row {
  const file = s.file && typeof s.file === "object" ? summarizeFile(s.file as Row) : undefined;
  return pruneUndefined({ ...pick(s, SLOT_KEYS), file });
}

function summarizeEpisode(e: Row): Row {
  return { ...pick(e, EPISODE_KEYS), slots: rows(e.slots).map(summarizeSlot) };
}

function summarizeTrack(t: Row): Row {
  return { ...pick(t, TRACK_KEYS), slots: rows(t.slots).map(summarizeSlot) };
}

export function registerEpisodeTools(server: McpServer, client: HolyArrsClient) {
  server.tool(
    "list_seasons",
    "List a show's seasons: number (0 is specials), name, keep_up_to_date, episode counts (episodes, aired, in_library, missing, not_out_yet, better_wanted), whether it was dropped by the details source, and the next air date.",
    { id: id.describe("HolyArrs title id of a show") },
    READ,
    async ({ id }) => {
      try {
        return ok(await client.get(`/api/v1/titles/${id}/seasons`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_episodes",
    "List a show's episodes in aired order as compact summaries: id, season, episode, absolute number, name, air day, keep_up_to_date and each Version's Slot (state, reason, good enough). Use season to get one season. Add include_points for how each held file scores and include_files for each file's path and quality. Episode ids feed set_episode_kept_up_to_date and delete_title; slot ids feed get_title_points. Use detailed for the raw episode views (large).",
    {
      id: id.describe("HolyArrs title id of a show"),
      season: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("Only this season number (0 is specials); left out: every season"),
      include_points: z
        .boolean()
        .optional()
        .describe(
          "Score each held file with the Version's Pick rules (adds points and good_enough_points)",
        ),
      include_files: z
        .boolean()
        .optional()
        .describe(
          "Attach each Slot's file (path, size, quality); full media info only with detailed",
        ),
      detailed: z
        .boolean()
        .optional()
        .describe("Return the raw episode views with ids, runtime and stills (large payload)"),
    },
    READ,
    async ({ id, season, include_points, include_files, detailed }) => {
      try {
        const data = await client.get(
          `/api/v1/titles/${id}/episodes${buildQS({
            season,
            points: include_points ? 1 : undefined,
            files: include_files ? 1 : undefined,
          })}`,
        );
        const res = summarizeIn(data, "episodes", summarizeEpisode, detailed);
        const count = rows((data as Row | null)?.episodes).length;
        return ok(res && typeof res === "object" ? { count, ...(res as Row) } : res);
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "set_season_kept_up_to_date",
    "Turn keeping one season of a show up to date on or off. This switches the season and every episode in it, so searches and upgrades follow it. Returns the season's summary.",
    {
      id: id.describe("HolyArrs title id of a show"),
      season: z.number().int().min(0).describe("Season number (0 is specials), from list_seasons"),
      keep_up_to_date: z.boolean().describe("true to keep the season up to date, false to stop"),
    },
    UPDATE,
    async ({ id, season, keep_up_to_date }) => {
      try {
        return ok(await client.put(`/api/v1/titles/${id}/seasons/${season}`, { keep_up_to_date }));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "set_episode_kept_up_to_date",
    "Turn keeping one episode up to date on or off (searches and upgrades follow it). Returns the episode.",
    {
      id: id.describe("Episode id, from list_episodes"),
      keep_up_to_date: z.boolean().describe("true to keep the episode up to date, false to stop"),
    },
    UPDATE,
    async ({ id, keep_up_to_date }) => {
      try {
        return ok(await client.put(`/api/v1/episodes/${id}`, { keep_up_to_date }));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_episode_groups",
    "List the TMDB episode orders a show can follow (id, name, type, seasons, episodes) and the one it follows now (chosen, null for TMDB's own numbering). Empty for a show that is not on TMDB. Switch the order with update_title and episode_group_id.",
    { id: id.describe("HolyArrs title id of a show") },
    READ,
    async ({ id }) => {
      try {
        return ok(await client.get(`/api/v1/titles/${id}/episode-groups`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_artist_albums",
    "List an artist's albums, newest first, as compact summaries: id, name, type, release date, whether included by the artist's album kinds, keep_up_to_date, state (not_included, no_tracks, complete, not_out_yet, not_kept, partial, missing), the chosen Pressing and track counts (tracks, in_library, missing, better_wanted, not_out_yet). Use detailed for the raw records.",
    {
      id: id.describe("HolyArrs title id of an artist"),
      included: z
        .boolean()
        .optional()
        .describe("Only albums the artist's album kinds include (default false: every album)"),
      detailed: z
        .boolean()
        .optional()
        .describe("Return the raw album records with MusicBrainz ids and disambiguation"),
    },
    READ,
    async ({ id, included, detailed }) => {
      try {
        const data = await client.get(
          `/api/v1/titles/${id}/albums${buildQS({ included: included ? "true" : undefined })}`,
        );
        const res = summarizeIn(data, "albums", (a) => pick(a, ALBUM_KEYS), detailed);
        const count = rows((data as Row | null)?.albums).length;
        return ok(res && typeof res === "object" ? { count, ...(res as Row) } : res);
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_album",
    "Get one album: its summary (state, track counts, chosen Pressing), the title id of its artist and every Pressing (release) with id, name, status, country, date, formats, track count and whether it is the chosen one. Pressing track lists are left out unless detailed (use list_album_tracks for the chosen Pressing's tracks).",
    {
      id: id.describe("Album id, from list_artist_albums"),
      detailed: z
        .boolean()
        .optional()
        .describe("Include the full track list of every Pressing (large payload)"),
    },
    READ,
    async ({ id, detailed }) => {
      try {
        const data = await client.get(`/api/v1/albums/${id}`);
        return ok(
          summarizeIn(
            data,
            "pressings",
            (p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== "tracks")),
            detailed,
          ),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_album_tracks",
    "List the tracks of an album's chosen Pressing in disc and track order as compact summaries: id, disc, number, name, length, keep_up_to_date and each Version's Slot (state, reason, good enough). Track ids feed delete_title; slot ids feed get_title_points. Use detailed for the raw records.",
    {
      id: id.describe("Album id, from list_artist_albums"),
      detailed: z
        .boolean()
        .optional()
        .describe("Return the raw track records with recording ids and external ids"),
    },
    READ,
    async ({ id, detailed }) => {
      try {
        const data = await client.get(`/api/v1/albums/${id}/tracks`);
        const res = summarizeIn(data, "tracks", summarizeTrack, detailed);
        const count = rows((data as Row | null)?.tracks).length;
        return ok(res && typeof res === "object" ? { count, ...(res as Row) } : res);
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "update_album",
    "Change one album of an artist. Partial: send keep_up_to_date to switch the album and its tracks, and/or pressing_id to choose which Pressing (release) the album follows; the tracks follow the Pressing at once and a chosen Pressing is kept across refreshes. At least one is required. An album the artist's album kinds do not include cannot be changed (conflict). Returns the album summary.",
    {
      id: id.describe("Album id, from list_artist_albums"),
      keep_up_to_date: z
        .boolean()
        .optional()
        .describe("Keep the album and its tracks up to date, or stop"),
      pressing_id: id
        .optional()
        .describe("Pressing id to follow, from get_album; it must be one of this album's own"),
    },
    UPDATE,
    async ({ id, keep_up_to_date, pressing_id }) => {
      try {
        if (keep_up_to_date === undefined && pressing_id === undefined) {
          throw new Error("send keep_up_to_date and/or pressing_id");
        }
        return ok(
          await client.put(
            `/api/v1/albums/${id}`,
            pruneUndefined({ keep_up_to_date, pressing_id }),
          ),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "update_artist_choices",
    "Change which albums an artist includes. Partial: only the fields you pass change, but at least one is required. A details refresh is queued afterwards, so albums now included get their Pressings and tracks and albums no longer included lose theirs. Returns the summarized artist title and the job_id.",
    {
      id: id.describe("HolyArrs title id of an artist"),
      new_albums: z
        .enum(["all", "new", "none"])
        .optional()
        .describe(
          "Albums MusicBrainz adds later: all kept up to date, new (only those released after the artist was added) or none",
        ),
      album_types: z
        .array(z.enum(["album", "ep", "single", "broadcast", "other"]))
        .min(1)
        .optional()
        .describe("Main album kinds that are included"),
      secondary_types: z
        .array(
          z.enum([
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
          ]),
        )
        .min(1)
        .optional()
        .describe("Extra album kinds that are included; studio means an album with no extra kind"),
      release_statuses: z
        .array(z.enum(["official", "promotion", "bootleg", "pseudo-release"]))
        .min(1)
        .optional()
        .describe("Pressing statuses that count; an album with none of them is not included"),
    },
    UPDATE,
    async ({ id, ...choices }) => {
      try {
        const body = pruneUndefined(choices);
        if (Object.keys(body).length === 0) {
          throw new Error(
            "send at least one of new_albums, album_types, secondary_types and release_statuses",
          );
        }
        const res = (await client.put(`/api/v1/titles/${id}/artist`, body)) as Row;
        return ok(
          res && res.title && typeof res.title === "object"
            ? { ...res, title: summarizeTitle(res.title as Row) }
            : res,
        );
      } catch (e) {
        return err(e);
      }
    },
  );
}
