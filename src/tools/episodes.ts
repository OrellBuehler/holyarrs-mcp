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
  "mbid",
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

function summarizeSlot(s: Row): Row {
  return pick(s, SLOT_KEYS);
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
    "List a show's seasons (0 is specials) with episode counts and next air date.",
    { id: id.describe("Show title id") },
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
    "List a show's episodes in aired order with Slot states. Episode ids go to set_episode_kept_up_to_date and delete_title; slot ids to get_title_points.",
    {
      id: id.describe("Show title id"),
      season: z.number().int().min(0).optional().describe("Only this season"),
    },
    READ,
    async ({ id, season }) => {
      try {
        const data = await client.get(`/api/v1/titles/${id}/episodes${buildQS({ season })}`);
        const res = summarizeIn(data, "episodes", summarizeEpisode);
        const count = rows((data as Row | null)?.episodes).length;
        return ok(res && typeof res === "object" ? { count, ...(res as Row) } : res);
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "set_season_kept_up_to_date",
    "Turn keeping a season (and all its episodes) up to date on or off.",
    {
      id: id.describe("Show title id"),
      season: z.number().int().min(0).describe("Season number"),
      keep_up_to_date: z.boolean().describe("Keep up to date, or stop"),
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
    "Turn keeping one episode up to date on or off.",
    {
      id: id.describe("Episode id from list_episodes"),
      keep_up_to_date: z.boolean().describe("Keep up to date, or stop"),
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
    "List a show's TMDB episode orders and the chosen one (null is TMDB's own). Change it with update_title (episode_group_id).",
    { id: id.describe("Show title id") },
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
    "List an artist's albums, newest first, with state, chosen Pressing and track counts.",
    {
      id: id.describe("Artist title id"),
      included: z.boolean().optional().describe("Only included albums"),
    },
    READ,
    async ({ id, included }) => {
      try {
        const data = await client.get(
          `/api/v1/titles/${id}/albums${buildQS({ included: included ? "true" : undefined })}`,
        );
        const res = summarizeIn(data, "albums", (a) => pick(a, ALBUM_KEYS));
        const count = rows((data as Row | null)?.albums).length;
        return ok(res && typeof res === "object" ? { count, ...(res as Row) } : res);
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_album",
    "Get one album with its artist title id and every Pressing, the chosen one flagged. Tracks: list_album_tracks.",
    { id: id.describe("Album id from list_artist_albums") },
    READ,
    async ({ id }) => {
      try {
        const data = await client.get(`/api/v1/albums/${id}`);
        return ok(
          summarizeIn(data, "pressings", (p) =>
            Object.fromEntries(Object.entries(p).filter(([k]) => k !== "tracks")),
          ),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_album_tracks",
    "List the tracks of an album's chosen Pressing with Slots. Track ids go to delete_title, slot ids to get_title_points.",
    { id: id.describe("Album id from list_artist_albums") },
    READ,
    async ({ id }) => {
      try {
        const data = await client.get(`/api/v1/albums/${id}/tracks`);
        const res = summarizeIn(data, "tracks", summarizeTrack);
        const count = rows((data as Row | null)?.tracks).length;
        return ok(res && typeof res === "object" ? { count, ...(res as Row) } : res);
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "update_album",
    "Change one album: keep_up_to_date and/or pressing_id; tracks follow a chosen Pressing. 409 if the artist's kinds exclude the album.",
    {
      id: id.describe("Album id from list_artist_albums"),
      keep_up_to_date: z.boolean().optional().describe("Keep up to date, or stop"),
      pressing_id: id.optional().describe("Pressing id from get_album"),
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
    "Change which albums an artist includes; only passed fields change. Queues a refresh: newly included albums get Pressings and tracks, excluded ones lose theirs.",
    {
      id: id.describe("Artist title id"),
      new_albums: z
        .enum(["all", "new", "none"])
        .optional()
        .describe("Later-added albums; new = released after adding"),
      album_types: z
        .array(z.enum(["album", "ep", "single", "broadcast", "other"]))
        .min(1)
        .optional()
        .describe("Main kinds included"),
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
        .describe("Extra kinds included; studio = no extra kind"),
    },
    UPDATE,
    async ({ id, ...choices }) => {
      try {
        const body = pruneUndefined(choices);
        if (Object.keys(body).length === 0) {
          throw new Error("send at least one of new_albums, album_types and secondary_types");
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
