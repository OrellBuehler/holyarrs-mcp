import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  buildQS,
  ok,
  err,
  pick,
  pruneUndefined,
  summarizeIn,
  id,
  DELETE,
  DESTRUCTIVE,
  READ,
  UPDATE,
  WRITE,
} from "../holyarrs/format.js";
import type { HolyArrsClient } from "../holyarrs/client.js";

const askKinds = ["movie", "show", "artist"] as const;
const askStates = ["asked", "approved", "turned_down", "available"] as const;
const reportKinds = ["picture", "sound", "subtitles", "wont_play", "other"] as const;

const askRef = /^(tmdb|tvdb|tvmaze|imdb|mbid|musicbrainz):[A-Za-z0-9-]{1,40}$/;
const tmdbNumber = /^[0-9]{1,12}$/;

const episodePicks = z.array(
  z.object({
    season: z.number().int().min(0).describe("Season number"),
    episodes: z.array(z.number().int().positive()).describe("Episode numbers in that season"),
  }),
);

const songPicks = z.array(
  z.object({
    album: z.string().min(1).describe("Album MusicBrainz id"),
    recordings: z
      .array(z.string().min(1))
      .describe("MusicBrainz recording ids of the songs to keep"),
  }),
);

function tidy(obj: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && v !== ""),
  );
}

function personName(who: unknown) {
  if (!who || typeof who !== "object") return undefined;
  return (who as { name?: unknown }).name;
}

function summarizeAsk(a: Record<string, unknown>) {
  return tidy({
    ...pick(a, [
      "id",
      "kind",
      "name",
      "year",
      "ref",
      "state",
      "state_label",
      "season_words",
      "album_words",
      "quality",
      "asked_at",
      "title_id",
      "note",
      "problem",
      "mine",
    ]),
    asked_by: personName(a.asked_by),
    decided_by: personName(a.decided_by),
  });
}

function summarizeReport(r: Record<string, unknown>) {
  return tidy({
    ...pick(r, [
      "id",
      "created_at",
      "title_id",
      "title_name",
      "title_kind",
      "year",
      "where",
      "kind",
      "note",
      "state",
      "closed_at",
      "reply",
      "mine",
    ]),
    made_by: personName(r.made_by),
    closed_by: personName(r.closed_by),
  });
}

function summarizeFollow(f: Record<string, unknown>) {
  return tidy(
    pick(f, ["title_id", "kind", "name", "year", "followed_at", "tmdb_id", "mbid", "artist"]),
  );
}

export function registerRequestTools(server: McpServer, client: HolyArrsClient) {
  server.tool(
    "list_requests",
    "List requests (HolyArrs calls them asks): what people asked for, newest first with waiting ones on top. People who may approve see everyone's requests, everyone else only their own. Returns id, kind, name, year, ref, state (asked, approved, turned_down, available), state_label, season_words or album_words, quality, asked_by, asked_at, decided_by, title_id (once approved and added), note and problem (why an approved request will not reach the Library). Also returns counts (pending, processing, done, failed) and total for everything visible, whatever the filters and paging cut. Defaults to the first 200.",
    {
      mine: z
        .boolean()
        .optional()
        .describe("Only requests you made or joined (people who approve otherwise see everyone's)"),
      state: z
        .enum(askStates)
        .optional()
        .describe(
          "Only this state: asked (waiting for approval), approved, turned_down or available (in the Library)",
        ),
      kind: z.enum(askKinds).optional().describe("Only movies, shows or artists"),
      limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .optional()
        .describe("Page size, 1 to 500 (default 200)"),
      offset: z.number().int().min(0).optional().describe("Requests to skip, for the next page"),
      detailed: z
        .boolean()
        .optional()
        .describe("Return the full request objects (people, albums, episodes, poster, step)"),
    },
    READ,
    async ({ mine, state, kind, limit, offset, detailed }) => {
      try {
        const qs = buildQS({ mine: mine ? "1" : undefined, state, kind, limit, offset });
        return ok(
          summarizeIn(await client.get(`/api/v1/asks${qs}`), "asks", summarizeAsk, detailed),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_request",
    "Get one request (HolyArrs calls them asks) with everyone who asked, the asked-for seasons, episodes or albums, who decided and when, the decline or approval note, and where an approved one is now (step, problem). People who do not approve only see their own.",
    { id: id.describe("Request (ask) id") },
    READ,
    async ({ id }) => {
      try {
        return ok(await client.get(`/api/v1/asks/${id}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "create_request",
    "Ask for a movie, a show or an artist's music (a request; HolyArrs calls it an ask). The id is source:number and the kind decides the source: movie takes tmdb:<TMDB movie id> (tmdb:693134); show takes tmdb:, tvdb:, tvmaze: or imdb: plus the id (tvdb:81189, imdb:tt0903747); artist takes mbid:<MusicBrainz artist id> (a UUID). A show with no seasons or episodes is the whole show (every season but specials); an artist with no albums is the whole artist. A second ask for the same thing joins the first (joined or already in the answer). Approved straight away when the caller may auto-approve; otherwise someone who may approve decides. Counts against the weekly limit unless the caller may approve (see get_request_limits). A title already in the Library answers 409 with its title_id.",
    {
      id: z
        .string()
        .regex(askRef)
        .describe(
          "What to ask for: tmdb:<n> for a movie; tmdb:, tvdb:, tvmaze: or imdb: <id> for a show; mbid:<MusicBrainz artist id> for an artist",
        ),
      kind: z
        .enum(askKinds)
        .optional()
        .describe("movie (default), show or artist; must match the id source"),
      seasons: z
        .array(z.number().int().min(0))
        .optional()
        .describe("Shows only: ask for these seasons; leave out for the whole show"),
      episodes: episodePicks
        .optional()
        .describe(
          "Shows only: single episodes of other seasons, such as [{season: 2, episodes: [1, 2, 5]}]",
        ),
      future_only: z
        .boolean()
        .optional()
        .describe(
          "Shows only: ask for the seasons and episodes that air from now on; cannot be combined with seasons or episodes",
        ),
      albums: z
        .array(z.string().min(1))
        .optional()
        .describe(
          "Artists only: MusicBrainz album (release group) ids; leave out for the whole artist",
        ),
      follow: z
        .boolean()
        .optional()
        .describe(
          "Put the title on your calendar and hear about new episodes or albums (default true)",
        ),
      four_k: z
        .boolean()
        .optional()
        .describe("Movies and shows: ask for a 4K copy (same as quality 4k)"),
      quality: z
        .string()
        .max(40)
        .optional()
        .describe(
          "Movies and shows: the line of what people can ask for, by id (standard, 4k); get_request_limits lists the ones you may use",
        ),
    },
    WRITE,
    async ({ id, kind, seasons, episodes, future_only, albums, follow, four_k, quality }) => {
      try {
        const body = pruneUndefined({
          id,
          kind,
          seasons,
          episodes,
          future_only,
          albums,
          follow,
          four_k,
          quality,
        });
        return ok(await client.post("/api/v1/asks", body));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "approve_request",
    "Approve a request (ask). Needs the approve permission. Adds the title to the Library with the chosen or default Library folder and Pick rules, searches for it unless the Requests setting says otherwise, and tells the people who asked. Send nothing but the id to approve it as asked. To approve only part of it: seasons and episodes for a show (with both, they are the final pick; they may add episodes that were not asked), albums and songs for an artist. Answers the request in its new state and a notice when the quality picked was not used because the title already has that copy.",
    {
      id: id.describe("Request (ask) id"),
      note: z
        .string()
        .max(500)
        .optional()
        .describe("Message for the people who asked, up to 500 characters"),
      library_folder_id: z
        .number()
        .int()
        .positive()
        .optional()
        .describe("Library folder to add it to; leave out for the Requests setting default"),
      pick_rules_id: z
        .number()
        .int()
        .positive()
        .optional()
        .describe("Pick rules to use; leave out for the Requests setting default"),
      quality: z
        .string()
        .max(40)
        .optional()
        .describe(
          "Approve a movie or show as another quality line (standard, 4k); leave out for as asked",
        ),
      audio_languages: z
        .array(z.string().min(2).max(8))
        .optional()
        .describe("Movies and shows: audio languages wanted, as base codes such as en or ja"),
      seasons: z
        .array(z.number().int().min(0))
        .optional()
        .describe("Shows: approve only these seasons, whole (any season the request touches)"),
      episodes: episodePicks
        .optional()
        .describe("Shows: approve single episodes, such as [{season: 2, episodes: [1, 2]}]"),
      albums: z
        .array(z.string().min(1))
        .optional()
        .describe("Artists: approve only these album MusicBrainz ids"),
      songs: songPicks
        .optional()
        .describe(
          "Artists: keep only some songs of the approved albums; the other songs are switched off once the album's tracks are in the Library",
        ),
    },
    WRITE,
    async ({
      id,
      note,
      library_folder_id,
      pick_rules_id,
      quality,
      audio_languages,
      seasons,
      episodes,
      albums,
      songs,
    }) => {
      try {
        const body = pruneUndefined({
          note,
          library_folder_id,
          pick_rules_id,
          quality,
          audio_languages,
          seasons,
          episodes,
          albums,
          songs,
        });
        return ok(await client.post(`/api/v1/asks/${id}/approve`, body));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "turn_down_request",
    "Turn down a request (ask). Needs the approve permission. The people who asked get the optional note, and a turned down request no longer counts against their weekly limit. A turned down request can be approved later.",
    {
      id: id.describe("Request (ask) id"),
      note: z
        .string()
        .max(500)
        .optional()
        .describe("Why, shown to the people who asked (up to 500 characters)"),
    },
    WRITE,
    async ({ id, note }) => {
      try {
        return ok(await client.post(`/api/v1/asks/${id}/turn-down`, pruneUndefined({ note })));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "delete_request",
    "Take a request (ask) back. As the person who asked, this works while it waits for approval (others who asked too keep it). People who may approve can remove a request in any state. Only the request goes: the title, its files, downloads and follows stay.",
    { id: id.describe("Request (ask) id") },
    DELETE,
    async ({ id }) => {
      try {
        return ok(await client.delete(`/api/v1/asks/${id}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "remove_requests",
    "Remove several requests (asks) at once. Needs the approve permission. DESTRUCTIVE: the request records are deleted in any state and cannot be brought back (people would have to ask again); the titles, files, downloads and follows stay. Send ids to remove exactly those requests, or a filter: failed (approved requests that will not reach the Library: no title was added, or it was deleted from the Library since; ones approved moments ago are not counted yet) or finished (requests that are ready in the Library or turned down). A filter without ids removes EVERY matching request. A filter with ids, or only with ids, removes just the listed requests that still match. Answers how many were removed; ids that are gone already are skipped.",
    {
      ids: z.array(id).max(5000).optional().describe("Request (ask) ids to remove"),
      filter: z
        .enum(["failed", "finished"])
        .optional()
        .describe(
          "failed or finished. Without ids it removes every request that matches; with ids it narrows them to the ones that still match",
        ),
      only: z
        .enum(["failed", "finished"])
        .optional()
        .describe(
          "With ids and no filter: of those ids, remove only the requests that are still failed (or finished). Safest way to clean a list you looked at, since nothing outside ids can go",
        ),
      failed_downloads: z
        .array(id)
        .max(5000)
        .optional()
        .describe(
          "Ids of approved requests whose download failed, removed while still approved; goes with filter failed only",
        ),
    },
    DESTRUCTIVE,
    async ({ ids, filter, only, failed_downloads }) => {
      try {
        if (!ids?.length && !filter) {
          throw new Error("Send ids, or a filter (failed or finished)");
        }
        const body = pruneUndefined({ ids, filter, only, failed_downloads });
        return ok(await client.post("/api/v1/asks/remove", body));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_request_limits",
    "Get your weekly request limits: per kind (movies, shows, music) the limit per week, how many you used and how many are left in the rolling 7 days (no_limit is true for people who may approve). Also lists the quality lines you may ask for (ids for the quality parameter of create_request) and whether a 4K copy can be asked for.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/asks/limit"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_asked_by",
    "Find out who asked for titles in the Library: for each title id, the people who asked (id, name, when they first asked and whether it was you), earliest first. Titles nobody asked for are left out of the answer.",
    {
      title_ids: z.array(id).min(1).max(200).describe("Library title ids to look up, up to 200"),
    },
    READ,
    async ({ title_ids }) => {
      try {
        return ok(await client.get(`/api/v1/asked-by${buildQS({ title_id: title_ids })}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_reports",
    "List problem reports on Library titles (picture, sound, subtitles, won't play, other). People who manage the Library see every report and the number still open; everyone else sees only their own. Open reports come first, then newest. Returns id, title_id, title_name, where (such as S02E03 or Season 2), kind, note, state (open or fixed), made_by, closed_by, closed_at and reply. Defaults to 200.",
    {
      state: z.enum(["open", "fixed"]).optional().describe("Only open or only fixed reports"),
      title_id: id.optional().describe("Only reports on this Library title"),
      mine: z.boolean().optional().describe("Only reports you made"),
      limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .optional()
        .describe("Most reports to return, 1 to 500 (default 200)"),
      detailed: z
        .boolean()
        .optional()
        .describe("Return the full report objects (poster, version, file, labels)"),
    },
    READ,
    async ({ state, title_id, mine, limit, detailed }) => {
      try {
        const qs = buildQS({ state, title_id, mine: mine ? "1" : undefined, limit });
        return ok(
          summarizeIn(
            await client.get(`/api/v1/reports${qs}`),
            "reports",
            summarizeReport,
            detailed,
          ),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "create_report",
    "Report a problem with a title that has files in the Library (picture, sound, subtitles, won't play or other). The owner and admins are alerted. Only title_id and kind are needed; season, item_id, album_id and version_id narrow it to a part of the title. You may have 20 open reports at most, and the same problem cannot be reported twice while it is open (409).",
    {
      title_id: id.describe("Library title id"),
      kind: z
        .enum(reportKinds)
        .describe("What is wrong: picture, sound, subtitles, wont_play or other"),
      note: z.string().max(500).optional().describe("Details, up to 500 characters"),
      season: z.number().int().min(0).optional().describe("Shows: the season it is about"),
      item_id: id
        .optional()
        .describe("An episode or track id it is about (a movie's own item is found)"),
      album_id: id.optional().describe("Artists: the album id it is about"),
      version_id: id.optional().describe("The Version id (such as the 4K copy) it is about"),
    },
    WRITE,
    async ({ title_id, kind, note, season, item_id, album_id, version_id }) => {
      try {
        const body = pruneUndefined({
          title_id,
          kind,
          note,
          season,
          item_id,
          album_id,
          version_id,
        });
        return ok(await client.post("/api/v1/reports", body));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "fix_report",
    "Mark a problem report fixed, with an optional reply that goes to the person who reported it as a message and an alert. Needs the manage Library permission. A report that is already fixed answers 409.",
    {
      id: id.describe("Report id"),
      reply: z
        .string()
        .max(500)
        .optional()
        .describe("What was done, shown to the reporter (up to 500 characters)"),
    },
    WRITE,
    async ({ id, reply }) => {
      try {
        return ok(await client.post(`/api/v1/reports/${id}/fix`, pruneUndefined({ reply })));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "reopen_report",
    "Open a fixed problem report again, for a problem that came back. Needs the manage Library permission. The reply is cleared. A report that is still open answers 409.",
    { id: id.describe("Report id") },
    WRITE,
    async ({ id }) => {
      try {
        return ok(await client.post(`/api/v1/reports/${id}/reopen`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_never_add",
    "List the Never-add list, newest first: movies and shows that Outside lists skip and that cannot be added by hand. Returns id, kind, ids (such as tmdb), name, reason and created_at. Needs the manage Library permission.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/never-add"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "add_never_add",
    "Put a movie or show on the Never-add list: Outside lists skip it from now on and adding it by hand is refused. Needs the manage Library permission. Adding something already on the list changes nothing (the answer then has id 0).",
    {
      tmdb_id: z.string().regex(tmdbNumber).describe("TMDB id as a string of digits, such as 603"),
      name: z.string().min(1).describe("Name to show in the list"),
      reason: z.string().optional().describe("Why it is on the list"),
      kind: z.enum(["movie", "show"]).optional().describe("movie (default) or show"),
    },
    WRITE,
    async ({ tmdb_id, name, reason, kind }) => {
      try {
        return ok(
          await client.post("/api/v1/never-add", pruneUndefined({ tmdb_id, name, reason, kind })),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "remove_never_add",
    "Take an entry off the Never-add list so the title can be added again. Needs the manage Library permission.",
    { id: id.describe("Never-add entry id from list_never_add") },
    DELETE,
    async ({ id }) => {
      try {
        return ok(await client.delete(`/api/v1/never-add/${id}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_follows",
    "List what you follow: the shows and artists in the Library whose new episodes, seasons or albums you hear about, and movies or shows followed by TMDB id before they land. Returns title_id, kind, name, year and followed_at.",
    {
      detailed: z
        .boolean()
        .optional()
        .describe("Return the full follow objects including the unfollow address"),
    },
    READ,
    async ({ detailed }) => {
      try {
        return ok(
          summarizeIn(await client.get("/api/v1/my/follows"), "follows", summarizeFollow, detailed),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "follow_title",
    "Follow a show or artist in the Library to hear about its new episodes, seasons or albums in the app and through your channels, batched per title per hour (a movie followed before its file arrives is announced once when it does). Nothing is asked for or added. Following twice changes nothing. Answers title_id and following.",
    { id: id.describe("Library title id") },
    UPDATE,
    async ({ id }) => {
      try {
        return ok(await client.put(`/api/v1/titles/${id}/follow`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "unfollow_title",
    "Stop following a title: no more new-episode or new-album notices for it. Answers title_id and following.",
    { id: id.describe("Library title id") },
    UPDATE,
    async ({ id }) => {
      try {
        return ok(await client.delete(`/api/v1/titles/${id}/follow`));
      } catch (e) {
        return err(e);
      }
    },
  );
}
