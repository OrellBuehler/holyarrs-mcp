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
  DESTRUCTIVE,
  READ,
  UPDATE,
  WRITE,
} from "../holyarrs/format.js";
import type { HolyArrsClient } from "../holyarrs/client.js";

const detailedParam = z
  .boolean()
  .optional()
  .describe("Return the full server payload instead of the summary (default false)");

const subtitleKeys = [
  "language",
  "forced",
  "hearing_impaired",
  "place",
  "state",
  "origin",
  "site",
  "relative_path",
  "track_index",
  "codec",
  "score",
  "tries",
  "next_try_at",
  "made",
  "picture",
];

function summarizeSubtitle(s: Record<string, unknown>) {
  const sync = s.sync as Record<string, unknown> | undefined;
  return pruneUndefined({
    id: s.ID ?? s.id,
    ...pick(s, subtitleKeys),
    sync: sync && Object.keys(sync).length ? sync : undefined,
  });
}

function summarizeWish(w: Record<string, unknown>) {
  return pruneUndefined({
    id: w.ID ?? w.id,
    ...pick(w, ["title_id", "version_id", "item_id", "languages"]),
  });
}

function summarizeFile(f: Record<string, unknown>) {
  const subtitles = Array.isArray(f.subtitles) ? f.subtitles : [];
  return pruneUndefined({
    ...pick(f, ["file_id", "item_id", "version_id", "version_label", "relative_path", "wish"]),
    subtitles: subtitles.map((s) => summarizeSubtitle(s as Record<string, unknown>)),
  });
}

function summarizeSite(s: Record<string, unknown>) {
  return pruneUndefined({
    id: s.ID ?? s.id,
    ...pick(s, [
      "name",
      "kind",
      "url",
      "state",
      "pause_reason",
      "paused_until",
      "failures",
      "downloads_today",
      "priority",
      "has_account",
      "machine_made",
      "allow_local_network",
      "limits",
    ]),
  });
}

const want = z.object({
  language: z
    .string()
    .min(2)
    .max(10)
    .describe("Language code such as en, de, fr-ca or es-419 (see list_subtitle_languages)"),
  hearing_impaired: z
    .enum(["normal", "hi", "either"])
    .optional()
    .describe(
      "normal (default): a normal subtitle, a hearing-impaired one also counts; hi: only hearing-impaired; either: both kinds count",
    ),
  forced: z
    .boolean()
    .optional()
    .describe("Want the forced track (foreign-speech parts only) instead of a full subtitle"),
  translate_from: z
    .string()
    .min(2)
    .max(10)
    .optional()
    .describe(
      "When no subtitle in this language is found, translate one from this language with the owner's translator (needs a translator set up)",
    ),
});

export function registerSubtitleTools(server: McpServer, client: HolyArrsClient) {
  server.tool(
    "list_title_subtitles",
    "Show the subtitle state of one movie or show: its own wish rows (the languages wanted for the title, a Version or one episode) and every main video file with the wish that applies to it (and where that wish comes from: episode, version, title or default) and its subtitle rows (built-in tracks, files beside the video, and wanted ones not found yet). Each subtitle's id is what sync_subtitle and turn_down_subtitle take. Music titles are refused.",
    {
      id: id.describe("Title id of the movie or show"),
      detailed: detailedParam,
    },
    READ,
    async ({ id, detailed }) => {
      try {
        const data = await client.get(`/api/v1/titles/${id}/subtitles`);
        const files = summarizeIn(data, "files", summarizeFile, detailed);
        return ok(summarizeIn(files, "wishes", summarizeWish, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_missing_subtitles",
    "List wished subtitles that are not there yet, by title then episode, with how often HolyArrs tried (state wanted, or none_good_enough when nothing passed the score) and when it tries next. Narrow by language, kind or one title. Returns the page and the overall total; detailed also adds the per-title counts. Use search_missing_subtitles to go and look for them.",
    {
      language: z
        .string()
        .optional()
        .describe("Only this language, such as en or fr-ca (see list_subtitle_languages)"),
      kind: z.enum(["movie", "episode"]).optional().describe("Only movies or only episodes"),
      title_id: id.optional().describe("Only this movie or show (its title id)"),
      limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .optional()
        .describe("Rows per page (1 to 500, default 100 on the server)"),
      offset: z.number().int().min(0).optional().describe("Rows to skip (default 0)"),
      detailed: detailedParam,
    },
    READ,
    async ({ language, kind, title_id, limit, offset, detailed }) => {
      try {
        const qs = buildQS({ language, kind, title: title_id, limit, offset });
        const data = await client.get(`/api/v1/subtitles/missing${qs}`);
        if (detailed) return ok(data);
        const rows = summarizeIn(
          data,
          "missing",
          (m) =>
            pick(m, [
              "file_id",
              "item_id",
              "title_id",
              "title",
              "kind",
              "season",
              "episode",
              "language",
              "forced",
              "hearing_impaired",
              "state",
              "tries",
              "next_try_at",
            ]),
          detailed,
        );
        return ok({ ...(rows as Record<string, unknown>), titles: undefined });
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "search_subtitles",
    "Queue a subtitle search for the video files of a title (a whole movie or show, or one episode with item_id) or for a single file (file_id). Send title_id or file_id; file_id wins when both are given. The search runs as a background job and downloads the best subtitle for each wish that is not met; the answer says how many files were queued and their job ids. Music is refused.",
    {
      title_id: id.optional().describe("Search every file of this movie or show"),
      item_id: id.optional().describe("With title_id: only this episode (item id)"),
      file_id: id.optional().describe("Search just this one video file"),
    },
    WRITE,
    async ({ title_id, item_id, file_id }) => {
      try {
        if (title_id === undefined && file_id === undefined) {
          return err("Send title_id or file_id");
        }
        return ok(
          await client.post(
            "/api/v1/subtitles/search",
            pruneUndefined({ title_id, item_id, file_id }),
          ),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "search_missing_subtitles",
    "Queue a subtitle search for every video file that is missing a wished subtitle (up to 1000 missing rows at once). With no filters it covers the whole library, which can be a lot of requests to the subtitle sites; narrow it by kind, language or one title. The searches run as background jobs; the answer says how many files were queued. See list_missing_subtitles for what is missing.",
    {
      kind: z.enum(["movie", "episode"]).optional().describe("Only movies or only episodes"),
      language: z
        .string()
        .optional()
        .describe("Only this language, such as en or fr-ca (see list_subtitle_languages)"),
      title_id: id.optional().describe("Only this movie or show (its title id)"),
    },
    WRITE,
    async ({ kind, language, title_id }) => {
      try {
        return ok(
          await client.post(
            "/api/v1/subtitles/missing/search",
            pruneUndefined({ kind, language, title_id }),
          ),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "set_subtitle_wish",
    "Set which subtitle languages a title wants. The wish REPLACES the previous one for the same place: the whole title (default), one Version (version_id) or one episode (item_id), never two at once. Send the full language list (an empty list means no subtitles wanted there, at most 10), or inherit: true to delete the wish so the place falls back to the title or the default languages from the subtitle settings. HolyArrs checks the title's files against the new wish right away (from disk, no downloading); use search_subtitles afterwards to fetch what is missing. Returns the title's wish rows.",
    {
      id: id.describe("Title id of the movie or show"),
      languages: z
        .array(want)
        .max(10)
        .optional()
        .describe(
          "The full wish: every language wanted ([] for none). Required unless inherit is true",
        ),
      inherit: z
        .boolean()
        .optional()
        .describe("Delete this place's own wish so it inherits again (languages is then ignored)"),
      item_id: id.optional().describe("Set the wish of this one episode (item id) instead"),
      version_id: id.optional().describe("Set the wish of this one Version instead"),
    },
    UPDATE,
    async ({ id, languages, inherit, item_id, version_id }) => {
      try {
        if (!inherit && languages === undefined) {
          return err("Send languages (use [] for no subtitles) or inherit: true");
        }
        const data = await client.put(
          `/api/v1/titles/${id}/subtitle-wish`,
          pruneUndefined({
            languages: inherit ? undefined : languages,
            inherit,
            item_id,
            version_id,
          }),
        );
        return ok(summarizeIn(data, "wishes", summarizeWish));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "sync_subtitle",
    "Fix the timing of a subtitle file saved beside the video: shift every cue by offset_ms (positive is later, within 10 minutes either way) and/or rescale by a frame-rate change (from_fps and to_fps together, such as 25 to 23.976). The previous text is moved to the holding folder so it can be restored. It is not repeat-safe: running it twice shifts twice. Works only on a subtitle that is present beside the video and that HolyArrs saved (not one that was already there). Returns the new subtitle row, which gets a new id.",
    {
      id: id.describe("Subtitle id (see list_title_subtitles)"),
      offset_ms: z
        .number()
        .int()
        .min(-600000)
        .max(600000)
        .optional()
        .describe("Milliseconds to shift every cue, negative for earlier"),
      from_fps: z
        .number()
        .min(1)
        .max(120)
        .optional()
        .describe("Frame rate the subtitle was timed for; needs to_fps"),
      to_fps: z
        .number()
        .min(1)
        .max(120)
        .optional()
        .describe("Frame rate of the video; needs from_fps"),
    },
    WRITE,
    async ({ id, offset_ms, from_fps, to_fps }) => {
      try {
        const data = await client.post(
          `/api/v1/subtitles/${id}/sync`,
          pruneUndefined({ offset_ms, from_fps, to_fps }),
        );
        return ok(summarizeSubtitle(data as Record<string, unknown>));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "turn_down_subtitle",
    "Reject a subtitle HolyArrs fetched from a site because it is wrong (wrong film, bad quality). The file is moved to the holding folder, not deleted, the subtitle is marked replaced, that exact candidate is never fetched again for this video, and a new search is queued for a replacement. Only subtitles fetched from a site can be turned down. Cannot be undone through the API.",
    {
      id: id.describe("Subtitle id (see list_title_subtitles)"),
      reason: z
        .string()
        .max(500)
        .optional()
        .describe(
          "Why it is wrong, such as 'wrong film' (kept with the rejection, cut at 500 characters)",
        ),
    },
    DESTRUCTIVE,
    async ({ id, reason }) => {
      try {
        return ok(
          await client.post(`/api/v1/subtitles/${id}/turn-down`, pruneUndefined({ reason })),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_subtitle_languages",
    "List every language a subtitle wish may name, as a code and an English name (en English, fr-ca French (Canada), es-419 Spanish (Latin America)). Use the codes in set_subtitle_wish and in the language filters.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/subtitles/languages"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_subtitle_sites",
    "List the subtitle sites HolyArrs fetches from, by priority: kind, state (enabled, paused or disabled), why a site is paused and until when, recent failures, downloads used today, limits and whether account details are stored. Account details themselves are never returned. Adding, changing and removing sites is not offered here because they hold credentials.",
    { detailed: detailedParam },
    READ,
    async ({ detailed }) => {
      try {
        return ok(
          summarizeIn(await client.get("/api/v1/subtitle-sites"), "sites", summarizeSite, detailed),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "test_subtitle_site",
    "Test one subtitle site by running a real search on it for a known open movie (or a known show on a shows-only site). Changes nothing and never pauses the site. Returns ok, how many subtitles it found and a plain-words message about what went wrong when it failed. Needs a key whose user may change settings.",
    { id: id.describe("Subtitle site id (see list_subtitle_sites)") },
    WRITE,
    async ({ id }) => {
      try {
        return ok(await client.post(`/api/v1/subtitle-sites/${id}/test`));
      } catch (e) {
        return err(e);
      }
    },
  );
}
