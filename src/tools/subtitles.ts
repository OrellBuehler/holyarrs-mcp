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
  language: z.string().min(2).max(10).describe("Code such as en, fr-ca, es-419"),
  hearing_impaired: z
    .enum(["normal", "hi", "either"])
    .optional()
    .describe("normal (default), hi only, or either"),
  forced: z.boolean().optional().describe("Forced (foreign-speech) track"),
});

const offsetMs = z.number().int().min(-600000).max(600000);
const fps = z.number().min(1).max(120);

export function registerSubtitleTools(server: McpServer, client: HolyArrsClient) {
  server.tool(
    "list_title_subtitles",
    "Show a title's subtitle state: wish rows and each video file with its wish and subtitle rows. Subtitle ids go to sync_subtitle and turn_down_subtitle.",
    { id: id.describe("Movie or show title id") },
    READ,
    async ({ id }) => {
      try {
        const data = await client.get(`/api/v1/titles/${id}/subtitles`);
        const files = summarizeIn(data, "files", summarizeFile);
        return ok(summarizeIn(files, "wishes", summarizeWish));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_missing_subtitles",
    "List wished subtitles not there yet, with tries and next try, plus the total. Use search_missing_subtitles to fetch them.",
    {
      title_id: id.optional().describe("Only this title"),
      limit: z.number().int().min(1).max(500).optional().describe("Rows per page (default 100)"),
      offset: z.number().int().min(0).optional().describe("Rows to skip"),
    },
    READ,
    async ({ title_id, limit, offset }) => {
      try {
        const qs = buildQS({ title: title_id, limit, offset });
        const data = await client.get(`/api/v1/subtitles/missing${qs}`);
        const rows = summarizeIn(data, "missing", (m) =>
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
        );
        return ok({ ...(rows as Record<string, unknown>), titles: undefined });
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "search_subtitles",
    "Queue a subtitle search for all files of a title or one file (file_id wins); answers how many files were queued. Music is refused.",
    {
      title_id: id.optional().describe("Search every file of this title"),
      file_id: id.optional().describe("Search just this video file"),
    },
    WRITE,
    async ({ title_id, file_id }) => {
      try {
        if (title_id === undefined && file_id === undefined) {
          return err("Send title_id or file_id");
        }
        return ok(
          await client.post("/api/v1/subtitles/search", pruneUndefined({ title_id, file_id })),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "search_missing_subtitles",
    "Queue a subtitle search for every file missing a wished subtitle (up to 1000 rows). Unfiltered it covers the whole library: many requests to the subtitle sites.",
    { title_id: id.optional().describe("Only this title") },
    WRITE,
    async ({ title_id }) => {
      try {
        return ok(
          await client.post("/api/v1/subtitles/missing/search", pruneUndefined({ title_id })),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "set_subtitle_wish",
    "Set a title's wanted subtitle languages, replacing its wish: send the full list ([] for none) or inherit: true to fall back to the defaults. Files are rechecked at once; fetch missing ones with search_subtitles.",
    {
      id: id.describe("Movie or show title id"),
      languages: z
        .array(want)
        .max(10)
        .optional()
        .describe("Full wish ([] for none); required unless inherit is true"),
      inherit: z.boolean().optional().describe("Delete the wish so it inherits again"),
    },
    UPDATE,
    async ({ id, languages, inherit }) => {
      try {
        if (!inherit && languages === undefined) {
          return err("Send languages (use [] for no subtitles) or inherit: true");
        }
        const data = await client.put(
          `/api/v1/titles/${id}/subtitle-wish`,
          pruneUndefined({ languages: inherit ? undefined : languages, inherit }),
        );
        return ok(summarizeIn(data, "wishes", summarizeWish));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "sync_subtitle",
    "Retime a saved subtitle: shift every cue by offset_ms, shift differently from given points on (breaks) and/or convert the frame rate (from_fps and to_fps together). Send at least one. Not repeat-safe: twice shifts twice. The old text goes to the holding folder. Only for subtitles HolyArrs saved. Returns the new row with a new id.",
    {
      id: id.describe("Subtitle id from list_title_subtitles"),
      offset_ms: offsetMs.optional().describe("Shift in ms, positive is later"),
      breaks: z
        .array(
          z.object({
            from_ms: z.number().int().min(0).describe("Cues starting here or later"),
            offset_ms: z
              .number()
              .int()
              .min(-3600000)
              .max(3600000)
              .describe("Their whole shift in ms, not added to the one before"),
          }),
        )
        .min(1)
        .max(50)
        .optional()
        .describe("Other shifts from points in the video on, in rising order"),
      from_fps: fps.optional().describe("Frame rate it was timed for, such as 25"),
      to_fps: fps.optional().describe("Frame rate of the video, such as 23.976"),
    },
    WRITE,
    async ({ id, ...fix }) => {
      try {
        const body = pruneUndefined(fix);
        if (Object.keys(body).length === 0) {
          throw new Error("send offset_ms, breaks and/or from_fps with to_fps");
        }
        if ((body.from_fps === undefined) !== (body.to_fps === undefined)) {
          throw new Error("from_fps and to_fps go together");
        }
        const data = await client.post(`/api/v1/subtitles/${id}/sync`, body);
        return ok(summarizeSubtitle(data as Record<string, unknown>));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "run_subtitle_clean",
    "Clean subtitles again by the subtitle settings' clean rules (such as ad lines): one subtitle, a title's, or with all true the whole library as a background job. Send exactly one of subtitle_id, title_id and all. Answers changed, or queued for all.",
    {
      subtitle_id: id.optional().describe("One subtitle, from list_title_subtitles"),
      title_id: id.optional().describe("Every subtitle of this title"),
      all: z.boolean().optional().describe("true: every subtitle in the library"),
      found: z
        .boolean()
        .optional()
        .describe(
          "Also clean subtitles other apps left beside the videos (default only saved ones)",
        ),
    },
    WRITE,
    async ({ subtitle_id, title_id, all, found }) => {
      try {
        const targets = [
          subtitle_id !== undefined && `/api/v1/subtitles/${subtitle_id}/clean`,
          title_id !== undefined && `/api/v1/titles/${title_id}/subtitles/clean`,
          all === true && "/api/v1/subtitles/clean",
        ].filter((t): t is string => typeof t === "string");
        if (targets.length !== 1) {
          throw new Error("send exactly one of subtitle_id, title_id and all: true");
        }
        return ok(await client.post(`${targets[0]}${buildQS({ found: found || undefined })}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "turn_down_subtitle",
    "Reject a wrong fetched subtitle: it moves to the holding folder, is never fetched again and a replacement search is queued. Cannot be undone through the API.",
    {
      id: id.describe("Subtitle id from list_title_subtitles"),
    },
    DESTRUCTIVE,
    async ({ id }) => {
      try {
        return ok(await client.post(`/api/v1/subtitles/${id}/turn-down`, {}));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_subtitle_languages",
    "List the language codes subtitle wishes may use, with English names (en, fr-ca, es-419).",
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
    "List the subtitle sites by priority with state, pause reason, failures and download limits. Credentials are never returned and sites cannot be added or changed here.",
    {},
    READ,
    async () => {
      try {
        return ok(summarizeIn(await client.get("/api/v1/subtitle-sites"), "sites", summarizeSite));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "test_subtitle_site",
    "Test a subtitle site with a real search (changes nothing, never pauses it). Returns ok, results found and a failure message. Needs settings permission.",
    { id: id.describe("Subtitle site id from list_subtitle_sites") },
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
