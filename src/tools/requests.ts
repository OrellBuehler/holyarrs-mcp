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
    "List requests (HolyArrs calls them asks), newest first. Approvers see everyone's, others only their own. Also returns counts (pending, processing, done, failed) and total. Default first 200.",
    {
      state: z.enum(askStates).optional().describe("Only this state"),
      kind: z.enum(["movie", "show", "artist"]).optional().describe("Only this kind"),
      limit: z.number().int().min(1).max(500).optional().describe("Default 200"),
      offset: z.number().int().min(0).optional().describe("Requests to skip"),
    },
    READ,
    async ({ state, kind, limit, offset }) => {
      try {
        const qs = buildQS({ state, kind, limit, offset });
        return ok(summarizeIn(await client.get(`/api/v1/asks${qs}`), "asks", summarizeAsk));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_request",
    "Get one request (ask): who asked, what was asked for, who decided, the note and where an approved one is now. Non-approvers see only their own.",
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
    "Ask for a movie, show or artist (HolyArrs calls a request an ask). Approved at once when the caller may approve, else it waits and counts against the weekly limit (get_request_limits). A repeat ask joins the first; 409 if already in the Library.",
    {
      id: z
        .string()
        .regex(askRef)
        .describe("tmdb:<n> movie; tmdb:/tvdb:/tvmaze:/imdb:<id> show; mbid:<id> artist"),
      kind: z.enum(askKinds).optional().describe("Default movie; must match the id"),
      seasons: z.array(z.number().int().min(0)).optional().describe("Shows: only these seasons"),
      albums: z
        .array(z.string().min(1))
        .optional()
        .describe("Artists: only these MusicBrainz album ids"),
      four_k: z.boolean().optional().describe("Movies and shows: ask for a 4K copy"),
    },
    WRITE,
    async ({ id, kind, seasons, albums, four_k }) => {
      try {
        const body = pruneUndefined({ id, kind, seasons, albums, four_k });
        return ok(await client.post("/api/v1/asks", body));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "approve_request",
    "Approve a request (ask): adds the title to the Library, searches for it and tells the asker. Needs the approve permission. Send only the id to approve as asked, or seasons or albums for part.",
    {
      id: id.describe("Request (ask) id"),
      note: z.string().max(500).optional().describe("Message for the people who asked"),
      library_folder_id: id.optional().describe("Add to this Library folder"),
      pick_rules_id: id.optional().describe("Use these Pick rules"),
      seasons: z.array(z.number().int().min(0)).optional().describe("Shows: only these seasons"),
      albums: z.array(z.string().min(1)).optional().describe("Artists: only these album ids"),
    },
    WRITE,
    async ({ id, note, library_folder_id, pick_rules_id, seasons, albums }) => {
      try {
        const body = pruneUndefined({ note, library_folder_id, pick_rules_id, seasons, albums });
        return ok(await client.post(`/api/v1/asks/${id}/approve`, body));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "turn_down_request",
    "Turn down a request (ask); the askers get the note and it stops counting against their weekly limit. Can be approved later. Needs the approve permission.",
    {
      id: id.describe("Request (ask) id"),
      note: z.string().max(500).optional().describe("Why, shown to the people who asked"),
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
    "Take a request (ask) back: the asker while it waits, approvers in any state. Only the request goes; the title, files, downloads and follows stay.",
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
    "DESTRUCTIVE: deletes request (ask) records in any state for good (people must ask again); titles, files, downloads and follows stay. Needs the approve permission. Send ids, or a filter alone to remove EVERY matching request: failed (approved, never reached the Library) or finished (ready or turned down).",
    {
      ids: z.array(id).max(5000).optional().describe("Request ids"),
      filter: z.enum(["failed", "finished"]).optional().describe("With ids, only those among them"),
    },
    DESTRUCTIVE,
    async ({ ids, filter }) => {
      try {
        if (!ids?.length && !filter) {
          throw new Error("Send ids, or a filter (failed or finished)");
        }
        const body = pruneUndefined({ ids, filter });
        return ok(await client.post("/api/v1/asks/remove", body));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_request_limits",
    "Get your weekly request limits per kind (limit, used, left in the rolling 7 days; no_limit for approvers) and whether a 4K copy can be asked for.",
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
    "Find who asked for Library titles: per title id, the people who asked and when, earliest first. Titles nobody asked for are left out.",
    { title_ids: z.array(id).min(1).max(200).describe("Library title ids (up to 200)") },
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
    "List problem reports on Library titles, open first then newest (default 200). Library managers see all and the open count, others only their own.",
    {
      state: z.enum(["open", "fixed"]).optional().describe("Only this state"),
      title_id: id.optional().describe("Only this Library title"),
      limit: z.number().int().min(1).max(500).optional().describe("Default 200"),
    },
    READ,
    async ({ state, title_id, limit }) => {
      try {
        const qs = buildQS({ state, title_id, limit });
        return ok(
          summarizeIn(await client.get(`/api/v1/reports${qs}`), "reports", summarizeReport),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "create_report",
    "Report a problem with a Library title that has files; the owner and admins are alerted. At most 20 open reports; the same open problem cannot be reported twice.",
    {
      title_id: id.describe("Library title id"),
      kind: z.enum(reportKinds).describe("What is wrong"),
      note: z.string().max(500).optional().describe("Details, such as the episode"),
    },
    WRITE,
    async ({ title_id, kind, note }) => {
      try {
        const body = pruneUndefined({ title_id, kind, note });
        return ok(await client.post("/api/v1/reports", body));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "fix_report",
    "Mark a problem report fixed, with an optional reply sent to the reporter. Needs the manage Library permission.",
    {
      id: id.describe("Report id"),
      reply: z.string().max(500).optional().describe("What was done, shown to the reporter"),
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
    "Reopen a fixed problem report whose problem came back (clears the reply). Needs the manage Library permission.",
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
    "List the Never-add list, newest first: movies and shows Outside lists skip and that cannot be added by hand. Needs the manage Library permission.",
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
    "Put a movie or show on the Never-add list: Outside lists skip it and adding it by hand is refused. Needs the manage Library permission. Adding a listed one changes nothing.",
    {
      tmdb_id: z.string().regex(tmdbNumber).describe("TMDB id, digits only"),
      name: z.string().min(1).describe("Name to show in the list"),
      kind: z.enum(["movie", "show"]).optional().describe("Default movie"),
    },
    WRITE,
    async ({ tmdb_id, name, kind }) => {
      try {
        return ok(await client.post("/api/v1/never-add", pruneUndefined({ tmdb_id, name, kind })));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "remove_never_add",
    "Take an entry off the Never-add list so the title can be added again. Needs the manage Library permission.",
    { id: id.describe("Entry id from list_never_add") },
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
    "List what you follow: Library shows and artists whose new episodes, seasons or albums notify you, and movies or shows followed by TMDB id.",
    {},
    READ,
    async () => {
      try {
        return ok(summarizeIn(await client.get("/api/v1/my/follows"), "follows", summarizeFollow));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "follow_title",
    "Follow a Library show or artist to hear about new episodes, seasons or albums; nothing is asked for or added. Repeating changes nothing.",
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
    "Stop following a title: no more new-episode or new-album notices.",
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
