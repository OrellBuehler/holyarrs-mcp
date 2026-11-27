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
  READ,
  UPDATE,
  WRITE,
} from "../holyarrs/format.js";
import type { HolyArrsClient } from "../holyarrs/client.js";

const scheduleKinds = [
  "refresh_titles",
  "refresh_shows",
  "refresh_artists",
  "artist_pictures",
  "check_library_folders",
  "sync_outside_lists",
  "check_bridges",
  "sync_plex_watchlists",
  "feed_check",
  "grab_held",
  "search_missing",
  "rescan_library",
  "clean_holding",
  "health_check",
  "clean_releases",
  "clean_history",
  "subtitle_missing",
  "subtitle_better",
] as const;

const day = /^\d{4}-\d{2}-\d{2}$/;
const planHash = z
  .string()
  .regex(/^[0-9a-f]{64}$/)
  .describe("The plan_hash from the matching preview, unchanged");

const eventKinds =
  "Comma-separated Event kinds; a kind ending in * is a prefix (import_*, ask_*, subtitle_*, report_*, download_*, library_folder_*). Common kinds: title_added, title_refreshed, title_removed, list_synced, version_changed, gate_opened, search_done, search_failed, feed_checked, release_chosen, release_chosen_by_hand, release_held, release_turned_down, download_sent, download_finished, download_failed, download_vanished, import_done, import_partly_done, import_failed, import_rejected, file_replaced, adopted, renamed, rename_planned, file_held, file_missing, file_back, movie_file_removed, episodes_removed, holding_cleaned, needs_decision, stopped_looking, ask_made, ask_approved, ask_turned_down, ask_available, report_made, report_fixed, health_broken, health_recovered, free_space_low, library_scanned, library_rescanned, episodes_changed, albums_changed, media_server_told, alert_failed";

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

function summarizeRename(data: unknown, limit: number, detailed?: boolean) {
  if (detailed || !data || typeof data !== "object") return data;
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

const previewLimit = z
  .number()
  .int()
  .min(1)
  .max(5000)
  .optional()
  .describe(
    "Most steps to list (default 100); count, to_rename, skipped and the plan_hash always cover the whole plan",
  );

export function registerActivityTools(server: McpServer, client: HolyArrsClient) {
  server.tool(
    "get_calendar",
    "What is coming up: cinema, digital and disc dates of Library movies, the episodes of Library shows and the release days of albums by Library artists between from and to (UTC days). Each entry has a kind (cinema, digital, physical, episode, album), title_id, name, date, and for episodes season, episode, episode_name, air_day, state and keep_up_to_date (an episode's date is its exact air time when timed is true, else the air day); for albums the album, album_type and have/tracks. Defaults to the next 30 days from today. to is not included and may be at most a year after from. Albums MusicBrainz dates only by year or month are left out. Kids see only titles within their age limit.",
    {
      from: z.string().regex(day).optional().describe("First day, YYYY-MM-DD (default today)"),
      to: z
        .string()
        .regex(day)
        .optional()
        .describe(
          "End day, YYYY-MM-DD, not included, after from and at most a year later (default 30 days after from)",
        ),
      titles: z
        .enum(["all", "movies", "shows", "music"])
        .optional()
        .describe("Only this part of the Library (default all)"),
      detailed: z
        .boolean()
        .optional()
        .describe("Return the full entries (posters, cast, followers, versions)"),
    },
    READ,
    async ({ from, to, titles, detailed }) => {
      try {
        const data = await client.get(`/api/v1/calendar${buildQS({ from, to, titles })}`);
        const out = summarizeIn(data, "dates", summarizeDate, detailed);
        const dates = (data as { dates?: unknown } | null)?.dates;
        if (!detailed && Array.isArray(dates) && out && typeof out === "object") {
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
    "Page through History, the log of everything HolyArrs did, newest first: titles added, searches, releases chosen, downloads, imports, renames, deletes, scans, health, requests and reports. Needs the manage Library permission. Each event has id, at, kind, summary, title_id, title_name, episode (a show event names its episodes, such as S01E02 The Mill), version (such as 4K), download_id, job_id and actor. Also returns total, limit and offset. Narrow it with title_id (plus season), episode_id or album_id, kind and a day range. Defaults to the newest 50.",
    {
      title_id: id.optional().describe("Only events about this movie, show or artist"),
      season: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("With title_id: only the events of this season's episodes"),
      episode_id: id
        .optional()
        .describe(
          "Only events about this episode id (its slots, packs holding it and events naming it)",
        ),
      album_id: id
        .optional()
        .describe("Only events about this album id (its tracks and events naming the album)"),
      kind: z.string().min(1).max(2000).optional().describe(eventKinds),
      from: z.string().optional().describe("First day (2026-10-01) or RFC 3339 time, included"),
      to: z
        .string()
        .optional()
        .describe("Last day (2026-10-31), included; an exact RFC 3339 time is not included"),
      limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .optional()
        .describe("Events per page, 1 to 500 (default 50)"),
      offset: z.number().int().min(0).optional().describe("Events to skip, for the next page"),
      detailed: z
        .boolean()
        .optional()
        .describe("Return the raw events (PascalCase keys, data, created_by, group_key)"),
    },
    READ,
    async ({ title_id, season, episode_id, album_id, kind, from, to, limit, offset, detailed }) => {
      try {
        const qs = buildQS({
          title: title_id,
          season,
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
    "List the newest background Jobs (searches, imports, renames, scans, health checks), newest first. Needs the manage Library permission. Each job has id, kind, state (queued, running, done, failed, cancelled), progress 0 to 1, progress_note, attempt and max_attempts, subject (such as title:12), created_at, started_at, ended_at, error (code and message) and by (what asked for it). Use get_job for a job's result.",
    {
      limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .optional()
        .describe("Most jobs to return, 1 to 500 (default 50)"),
      detailed: z
        .boolean()
        .optional()
        .describe("Return the raw job objects (PascalCase keys, params, result)"),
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
    "List the Jobs running or waiting right now, running first, then by place in line (at most 50): id, kind, label, state (running or queued), progress 0 to 1, a short note on what it is doing, queued_at, started_at and by_person (a person asked for it rather than the clock). Needs the manage Library permission.",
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
    "Get one background Job: state, progress, attempts, times, error, params and result. The result holds what the job did, such as a rename's steps and counts or a scan's plan. Use it to follow up on the job_id that rename_library, rename_title or run_schedule answer. Needs the manage Library permission.",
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
    "List every scheduled Job kind and every supervised background loop. For each schedule: kind, label, enabled, every_s with its allowed min_s, max_s and step_s, state (waiting, queued, running, off, part_off or safe_mode), last_run, next_run, how the newest job ended (last_job, last_job_error, last_job_note) and its part. Loops give name, state, reason, stuck, restarts and the last and next pass. Needs the manage Library permission. Use the kind with update_schedule or run_schedule.",
    {
      detailed: z
        .boolean()
        .optional()
        .describe("Return the full objects including the about text of each schedule"),
    },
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
    "Change how often a scheduled Job kind runs and/or switch it on or off. Needs the settings permission. Send every_s, enabled or both. every_s must lie between the schedule's min_s and max_s from list_schedules and be a multiple of its step_s; the next run moves to now plus the new interval. enabled can only be changed for refresh_titles and rescan_library (409 for the others). Only the fields you send change.",
    {
      kind: z.enum(scheduleKinds).describe("Schedule kind from list_schedules"),
      every_s: z
        .number()
        .int()
        .positive()
        .optional()
        .describe(
          "Seconds between runs, within the schedule's min_s and max_s and a multiple of step_s",
        ),
      enabled: z
        .boolean()
        .optional()
        .describe("Turn the schedule on or off (refresh_titles and rescan_library only)"),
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
    "Run a scheduled Job kind now without moving its clock. Needs the manage Library permission. Answers job_id (follow it with get_job) and already: true when a job of that kind was already waiting or running (job_id is then that job). Refused with 409 while the kind's part is off or HolyArrs is in safe mode. Works for a schedule that is turned off too.",
    { kind: z.enum(scheduleKinds).describe("Schedule kind from list_schedules") },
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
    "Preview renaming the whole Library: every file whose name would change under the naming settings, with its old and new path (from, to), or a skip reason when it will not be renamed (found on disk and not imported, a file already there, a path too long). Changes nothing. Step one of two: the answer's plan_hash goes unchanged into rename_library, which renames only while the plan is still the same. Needs the manage Library permission.",
    {
      limit: previewLimit,
      detailed: z
        .boolean()
        .optional()
        .describe("Return the full plan with every step, subtitle file and folder id"),
    },
    READ,
    async ({ limit, detailed }) => {
      try {
        return ok(summarizeRename(await client.get("/api/v1/rename"), limit ?? 100, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "rename_library",
    "Rename every file the whole-Library preview showed, for real. Step two of two: first call preview_rename_library and pass its plan_hash here. Queues a rename Job (answers job_id; follow it with get_job). The job plans again and, when the plan changed since the preview (a file was added, the naming settings changed), fails with plan_changed and renames nothing, so preview again. Skipped steps are never renamed. Subtitle files move with their video. Needs the manage Library permission.",
    { plan_hash: planHash },
    WRITE,
    async ({ plan_hash }) => {
      try {
        return ok(await client.post("/api/v1/rename", { plan_hash }));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "preview_rename_title",
    "Preview renaming the files of one movie, show or artist: old and new path of each file (from, to) or a skip reason. Changes nothing. Step one of two: the answer's plan_hash and the file_id values go into rename_title. Needs the manage Library permission.",
    {
      id: id.describe("Library title id"),
      limit: previewLimit,
      detailed: z
        .boolean()
        .optional()
        .describe("Return the full plan with every step, subtitle file and folder id"),
    },
    READ,
    async ({ id, limit, detailed }) => {
      try {
        return ok(
          summarizeRename(await client.get(`/api/v1/titles/${id}/rename`), limit ?? 100, detailed),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "rename_title",
    "Rename the files of one title for real. Step two of two: first call preview_rename_title for the same title and pass its plan_hash here. Queues a rename Job (answers job_id; follow it with get_job) that plans again and fails with plan_changed, renaming nothing, when the plan differs from the preview. file_ids limits it to some of the previewed files (file_id of each step); leave it out to rename every file in the preview. Needs the manage Library permission.",
    {
      id: id.describe("Library title id"),
      plan_hash: planHash,
      file_ids: z
        .array(id)
        .min(1)
        .max(5000)
        .optional()
        .describe(
          "Only rename these files (file_id values from the preview); default every previewed file",
        ),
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
    "List deleted files that can still be restored from the holding folders, newest first: id (the file id for restore_from_holding), path (where it was in its Library folder), title_id, title, kind, title_deleted (the whole movie, show or artist was deleted with it), size, deleted_at, expires_at (when the daily clean-up empties it; absent when kept until emptied by hand) and replaced (an upgrade put a better copy in its place). Needs the manage Library permission.",
    {
      title_id: id.optional().describe("Only the held files of this title"),
      detailed: z
        .boolean()
        .optional()
        .describe("Return the full objects including the held_path and library folder"),
    },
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
    "Restore deleted files from the holding folders to where they were. Needs the manage Library permission. A place that is taken is never overwritten: the result for that file says taken (and can_swap), and you can call again with how. A deleted movie, show or artist comes back to the Library with its file, titles_back lists them and a rescan job is queued (rescan_job_id). Answers the result for each file id: restored or why not.",
    {
      ids: z.array(id).min(1).max(5000).describe("File ids from list_holding"),
      how: z
        .enum(["both", "swap"])
        .optional()
        .describe(
          "When the old place is taken: both keeps both files by restoring under a free name beside the other, swap sends the tracked copy there to Recently deleted first (only offered when can_swap is true). Default: stop and say so",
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
}
