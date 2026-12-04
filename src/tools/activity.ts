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

const day = /^\d{4}-\d{2}-\d{2}$/;
const planHash = z
  .string()
  .regex(/^[0-9a-f]{64}$/)
  .describe("plan_hash from the matching preview");

const eventKinds =
  "Comma-separated event kinds; a trailing * is a prefix (import_*, ask_*). E.g. title_added, download_failed, needs_decision";

const scheduleKind = z
  .string()
  .regex(/^[a-z_]{1,40}$/)
  .describe("Schedule kind from list_schedules");

const detailedParam = z.boolean().optional().describe("Raw payload");

function tidy(obj: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && v !== ""),
  );
}

function snake(key: string) {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .toLowerCase();
}

function snakeKeys(obj: unknown): Record<string, unknown> {
  if (!obj || typeof obj !== "object") return {};
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [snake(k), v]));
}

function actorKind(actor: unknown) {
  if (!actor || typeof actor !== "object") return undefined;
  return (actor as { kind?: unknown }).kind;
}

function summarizeDate(d: Record<string, unknown>) {
  return tidy({
    ...pick(d, ["kind", "title_id", "name", "year"]),
    date: typeof d.date === "string" && d.timed !== true ? d.date.slice(0, 10) : d.date,
    timed: d.timed === true ? true : undefined,
    ...pick(d, [
      "air_day",
      "season",
      "episode",
      "episode_name",
      "album",
      "album_type",
      "have",
      "tracks",
      "state",
      "keep_up_to_date",
      "following",
    ]),
  });
}

function summarizeEvent(raw: Record<string, unknown>) {
  const e = snakeKeys(raw);
  return tidy({
    ...pick(e, [
      "id",
      "at",
      "kind",
      "summary",
      "title_id",
      "title_name",
      "episode",
      "version",
      "download_id",
      "job_id",
    ]),
    actor: e.actor_name ?? actorKind(e.actor),
  });
}

function jobBase(raw: unknown) {
  const j = snakeKeys(raw);
  const subject = j.subject as { type?: unknown; id?: unknown } | null | undefined;
  return {
    j,
    out: tidy({
      ...pick(j, ["id", "kind"]),
      subject: subject && typeof subject === "object" ? `${subject.type}:${subject.id}` : undefined,
      ...pick(j, [
        "state",
        "progress",
        "progress_note",
        "attempt",
        "max_attempts",
        "created_at",
        "started_at",
        "ended_at",
        "error",
      ]),
      by: actorKind(j.asked_by),
    }),
  };
}

function summarizeJob(raw: Record<string, unknown>) {
  return jobBase(raw).out;
}

function summarizeJobDetail(raw: unknown) {
  const { j, out } = jobBase(raw);
  return tidy({ ...out, ...pick(j, ["priority", "run_after", "dedupe_key", "params", "result"]) });
}

function summarizeSchedule(s: Record<string, unknown>) {
  return tidy(
    pick(s, [
      "kind",
      "label",
      "enabled",
      "every_s",
      "min_s",
      "max_s",
      "step_s",
      "state",
      "last_run",
      "next_run",
      "last_job",
      "last_job_error",
      "last_job_note",
      "part",
    ]),
  );
}

function summarizeLoop(l: Record<string, unknown>) {
  return tidy(
    pick(l, [
      "name",
      "state",
      "reason",
      "stuck",
      "restarts",
      "every_s",
      "last_pass",
      "next_pass",
      "part",
    ]),
  );
}

function summarizeStep(s: Record<string, unknown>) {
  return tidy({
    ...pick(s, ["file_id", "title_id", "title_name", "album_id", "from", "to", "skip"]),
    subtitles: Array.isArray(s.subtitles) ? s.subtitles.length : undefined,
  });
}

function summarizeRename(data: unknown, limit: number) {
  if (!data || typeof data !== "object") return data;
  const { plan_hash, steps } = data as { plan_hash?: unknown; steps?: unknown };
  if (!Array.isArray(steps)) return data;
  const list = steps as Record<string, unknown>[];
  const skipped = list.filter((s) => s.skip).length;
  const shown = list.slice(0, limit);
  return {
    plan_hash,
    count: list.length,
    to_rename: list.length - skipped,
    skipped,
    shown: shown.length,
    steps: shown.map(summarizeStep),
  };
}

function summarizeHeld(h: Record<string, unknown>) {
  return tidy(
    pick(h, [
      "id",
      "path",
      "title_id",
      "title",
      "kind",
      "title_deleted",
      "size",
      "deleted_at",
      "expires_at",
      "replaced",
    ]),
  );
}

const previewLimit = z.number().int().min(1).optional().describe("Steps to list (default 100)");
const renameTitles = z
  .array(id)
  .min(1)
  .optional()
  .describe("Only these titles (default the whole Library)");

export function registerActivityTools(server: McpServer, client: HolyArrsClient) {
  server.tool(
    "get_calendar",
    "What is coming up: cinema, digital and disc dates of Library movies, episodes of shows and album releases. Defaults to the next 30 days; to is excluded.",
    {
      from: z.string().regex(day).optional().describe("First day, YYYY-MM-DD (default today)"),
      to: z.string().regex(day).optional().describe("End day, excluded (default from + 30)"),
      titles: z.enum(["all", "movies", "shows", "music"]).optional().describe("Only this part"),
    },
    READ,
    async ({ from, to, titles }) => {
      try {
        const data = await client.get(`/api/v1/calendar${buildQS({ from, to, titles })}`);
        const out = summarizeIn(data, "dates", summarizeDate);
        const dates = (data as { dates?: unknown } | null)?.dates;
        if (Array.isArray(dates) && out && typeof out === "object") {
          return ok({ ...out, count: dates.length });
        }
        return ok(out);
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_history",
    "Page through History, the log of everything HolyArrs did, newest first (default 50). Needs manage Library permission.",
    {
      title_id: id.optional().describe("Only events about this title"),
      episode_id: id.optional().describe("Only events about this episode"),
      album_id: id.optional().describe("Only events about this album"),
      kind: z.string().min(1).optional().describe(eventKinds),
      from: z.string().optional().describe("Day (2026-10-01) or RFC 3339 time"),
      to: z.string().optional().describe("Day, included (or RFC 3339 time, excluded)"),
      limit: z.number().int().min(1).max(500).optional().describe("Default 50"),
      offset: z.number().int().min(0).optional().describe("Events to skip"),
      detailed: detailedParam,
    },
    READ,
    async ({ title_id, episode_id, album_id, kind, from, to, limit, offset, detailed }) => {
      try {
        const qs = buildQS({
          title: title_id,
          episode: episode_id,
          album: album_id,
          kind,
          from,
          to,
          limit,
          offset,
        });
        return ok(
          summarizeIn(await client.get(`/api/v1/events${qs}`), "events", summarizeEvent, detailed),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_jobs",
    "List the newest background Jobs (searches, imports, renames, scans), newest first. Use get_job for a result.",
    {
      limit: z.number().int().min(1).max(500).optional().describe("Default 50"),
      detailed: detailedParam,
    },
    READ,
    async ({ limit, detailed }) => {
      try {
        return ok(
          summarizeIn(
            await client.get(`/api/v1/jobs${buildQS({ limit })}`),
            "jobs",
            summarizeJob,
            detailed,
          ),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_active_jobs",
    "List the Jobs running or waiting right now (at most 50), running first.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/jobs/active"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_job",
    "Get one Job with its error, params and result. Use the job_id that rename_library, rename_title or run_schedule answer.",
    { id: id.describe("Job id") },
    READ,
    async ({ id }) => {
      try {
        return ok(summarizeJobDetail(await client.get(`/api/v1/jobs/${id}`)));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_schedules",
    "List every scheduled Job kind (min_s, max_s, step_s, last and next run) and the loops; the kind goes to update_schedule and run_schedule.",
    { detailed: detailedParam },
    READ,
    async ({ detailed }) => {
      try {
        const data = await client.get("/api/v1/schedules");
        return ok(
          summarizeIn(
            summarizeIn(data, "schedules", summarizeSchedule, detailed),
            "loops",
            summarizeLoop,
            detailed,
          ),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "update_schedule",
    "Change how often a Job kind runs and/or switch it on or off; only sent fields change. every_s must be within min_s and max_s and a multiple of step_s. Needs the settings permission.",
    {
      kind: scheduleKind,
      every_s: z.number().int().positive().optional().describe("Seconds between runs"),
      enabled: z.boolean().optional().describe("refresh_titles and rescan_library only"),
    },
    UPDATE,
    async ({ kind, every_s, enabled }) => {
      try {
        if (every_s === undefined && enabled === undefined) {
          throw new Error("Send every_s, enabled, or both");
        }
        return ok(
          await client.put(
            `/api/v1/schedules/${encodeURIComponent(kind)}`,
            pruneUndefined({ every_s, enabled }),
          ),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "run_schedule",
    "Run a scheduled Job kind now without moving its clock. Answers job_id (see get_job), or already: true when one is running. 409 while its part is off or in safe mode.",
    { kind: scheduleKind },
    WRITE,
    async ({ kind }) => {
      try {
        return ok(await client.post(`/api/v1/schedules/${encodeURIComponent(kind)}/run`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "preview_rename_library",
    "Preview renaming the whole Library, or title_ids, under the naming settings: old and new path (from, to) or a skip reason per file. Changes nothing. Step one of two: pass the plan_hash to rename_library with the same title_ids.",
    { title_ids: renameTitles, limit: previewLimit },
    READ,
    async ({ title_ids, limit }) => {
      try {
        const data = title_ids
          ? await client.post("/api/v1/rename/preview", { title_ids })
          : await client.get("/api/v1/rename");
        return ok(summarizeRename(data, limit ?? 100));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "rename_library",
    "Rename every file the Library preview showed. Step two of two: call preview_rename_library first and pass its plan_hash and the same title_ids. Queues a rename Job (answers job_id); it renames nothing and fails with plan_changed if the plan changed.",
    { plan_hash: planHash, title_ids: renameTitles },
    WRITE,
    async ({ plan_hash, title_ids }) => {
      try {
        return ok(await client.post("/api/v1/rename", pruneUndefined({ plan_hash, title_ids })));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "preview_rename_title",
    "Preview renaming one title's files: old and new path (from, to) or a skip reason. Changes nothing. Step one of two: pass the plan_hash to rename_title.",
    { id: id.describe("Library title id") },
    READ,
    async ({ id }) => {
      try {
        return ok(summarizeRename(await client.get(`/api/v1/titles/${id}/rename`), 100));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "rename_title",
    "Rename one title's files. Step two of two: call preview_rename_title first and pass its plan_hash. Queues a rename Job (answers job_id); it renames nothing and fails with plan_changed if the plan changed.",
    {
      id: id.describe("Library title id"),
      plan_hash: planHash,
      file_ids: z.array(id).min(1).optional().describe("Only these file_ids (default all)"),
    },
    WRITE,
    async ({ id, plan_hash, file_ids }) => {
      try {
        return ok(
          await client.post(`/api/v1/titles/${id}/rename`, pruneUndefined({ plan_hash, file_ids })),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_holding",
    "List deleted files that can still be restored from the holding folders, newest first; id goes to restore_from_holding and delete_from_holding.",
    { title_id: id.optional().describe("Only this title"), detailed: detailedParam },
    READ,
    async ({ title_id, detailed }) => {
      try {
        return ok(
          summarizeIn(
            await client.get(`/api/v1/holding${buildQS({ title_id })}`),
            "files",
            summarizeHeld,
            detailed,
          ),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "restore_from_holding",
    "Restore deleted files from the holding folders. A taken place is never overwritten: the result says taken (and can_swap), then call again with how. A deleted title comes back to the Library.",
    {
      ids: z.array(id).min(1).describe("File ids from list_holding"),
      how: z
        .enum(["both", "swap"])
        .optional()
        .describe(
          "If the place is taken: both keeps both, swap replaces the tracked copy (needs can_swap)",
        ),
    },
    WRITE,
    async ({ ids, how }) => {
      try {
        return ok(await client.post("/api/v1/holding/restore", pruneUndefined({ ids, how })));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "delete_from_holding",
    "DESTRUCTIVE: delete files from the holding folders for good, before their keep time is over. Cannot be undone; nothing can restore them afterwards. Owner only. Returns a result per file.",
    {
      ids: z.array(id).min(1).max(5000).describe("File ids from list_holding"),
      confirm: z.literal(true).describe("Must be true: the files are gone for good"),
    },
    DESTRUCTIVE,
    async ({ ids }) => {
      try {
        return ok(await client.post("/api/v1/holding/delete", { ids }));
      } catch (e) {
        return err(e);
      }
    },
  );
}
