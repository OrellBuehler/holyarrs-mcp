import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { z } from "zod";
import { registerActivityTools } from "../tools/activity.js";
import { collectTools, mockJson, mockError, stubFetch, callAt, payload } from "./helpers.js";

const { tools, schemas, descriptions, annotations } = collectTools(registerActivityTools);

const BASE = "http://holyarrs:6262/api/v1";
const HASH = "a".repeat(64);

function shape(name: string) {
  return z.object(schemas.get(name) as z.ZodRawShape);
}

const EVENT = {
  ID: 41,
  CreatedAt: "2026-11-27T20:00:00Z",
  CreatedBy: { kind: "job", id: 5 },
  UpdatedAt: "2026-11-27T20:00:00Z",
  UpdatedBy: { kind: "job", id: 5 },
  At: "2026-11-27T19:59:00Z",
  Actor: { kind: "user", id: 2 },
  Kind: "import_done",
  TitleID: 12,
  SlotID: 300,
  DownloadID: 8,
  JobID: null,
  Summary: "Imported S01E02 The Mill",
  Data: { release_id: 4 },
  GroupKey: "download:8",
  ViaPlugin: null,
  title_name: "Severance",
  episode: "S01E02 The Mill",
  version: "4K",
  actor_name: "anna",
};

const JOB = {
  ID: 13,
  CreatedAt: "2026-11-27T20:06:09Z",
  CreatedBy: { kind: "system" },
  UpdatedAt: "2026-11-27T20:06:10Z",
  UpdatedBy: { kind: "system" },
  Kind: "rename_files",
  Subject: { type: "title", id: 12 },
  Params: { title_ids: [12], plan_hash: HASH },
  Priority: "normal",
  State: "failed",
  Progress: 0.5,
  ProgressNote: "Renaming",
  Attempt: 2,
  MaxAttempts: 5,
  RunAfter: "2026-11-27T20:06:09Z",
  StartedAt: "2026-11-27T20:06:09Z",
  EndedAt: "2026-11-27T20:06:10Z",
  Result: { renamed: 0 },
  Error: { code: "plan_changed", message: "The plan changed since the preview: preview again." },
  AskedBy: { kind: "user", id: 1 },
  DedupeKey: "rename_files:12",
};

describe("activity tools", () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = stubFetch();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("calendar", () => {
    const DATES = {
      from: "2026-11-27",
      to: "2026-12-27",
      titles: "all",
      my_follows: 3,
      people: 2,
      dates: [
        {
          title_id: 5,
          name: "Dune",
          year: 2021,
          kind: "digital",
          date: "2026-12-01T00:00:00Z",
          timed: false,
          poster: "/api/v1/artwork/d",
          genres: ["Sci-Fi"],
          followers: [{ id: 2, name: "anna" }],
          following: true,
        },
        {
          title_id: 12,
          name: "Severance",
          kind: "episode",
          date: "2026-12-03T02:00:00Z",
          timed: true,
          air_day: "2026-12-02",
          season: 2,
          episode: 3,
          episode_name: "Who Is Alive?",
          state: "wanted",
          keep_up_to_date: true,
          network: "Apple TV+",
        },
        {
          title_id: 31,
          name: "Portishead",
          kind: "album",
          date: "2026-12-10T00:00:00Z",
          timed: false,
          album: "Third",
          album_type: "album",
          tracks: 11,
          have: 4,
        },
      ],
    };

    it("asks for the default window when nothing is given", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ dates: [] }));
      await tools.get("get_calendar")!({});
      expect(callAt(mockFetch).url).toBe(`${BASE}/calendar`);
    });

    it("forwards from, to and titles", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ dates: [] }));
      await tools.get("get_calendar")!({ from: "2026-12-01", to: "2026-12-08", titles: "shows" });
      expect(callAt(mockFetch).url).toBe(
        `${BASE}/calendar?from=2026-12-01&to=2026-12-08&titles=shows`,
      );
    });

    it("summarizes the entries and keeps the envelope", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(DATES));
      const body = payload(await tools.get("get_calendar")!({}));
      expect(body).toMatchObject({
        from: "2026-11-27",
        to: "2026-12-27",
        titles: "all",
        my_follows: 3,
        people: 2,
        count: 3,
      });
      expect(body.dates[0]).toEqual({
        kind: "digital",
        title_id: 5,
        name: "Dune",
        year: 2021,
        date: "2026-12-01",
        following: true,
      });
      expect(body.dates[1]).toEqual({
        kind: "episode",
        title_id: 12,
        name: "Severance",
        date: "2026-12-03T02:00:00Z",
        timed: true,
        air_day: "2026-12-02",
        season: 2,
        episode: 3,
        episode_name: "Who Is Alive?",
        state: "wanted",
        keep_up_to_date: true,
      });
      expect(body.dates[2]).toMatchObject({ album: "Third", have: 4, tracks: 11 });
    });

    it("only accepts YYYY-MM-DD days and known parts", () => {
      const schema = shape("get_calendar");
      expect(schema.safeParse({ from: "2026-12-01", titles: "music" }).success).toBe(true);
      expect(schema.safeParse({ from: "12/01/2026" }).success).toBe(false);
      expect(schema.safeParse({ to: "2026-12-01T00:00:00Z" }).success).toBe(false);
      expect(schema.safeParse({ titles: "everything" }).success).toBe(false);
    });
  });

  describe("history", () => {
    it("maps its filters onto the events query", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ events: [], total: 0, limit: 20, offset: 40 }));
      await tools.get("get_history")!({
        title_id: 12,
        kind: "import_*,download_failed",
        from: "2026-11-01",
        to: "2026-11-30",
        limit: 20,
        offset: 40,
      });
      expect(callAt(mockFetch).url).toBe(
        `${BASE}/events?title=12&kind=import_*%2Cdownload_failed&from=2026-11-01&to=2026-11-30&limit=20&offset=40`,
      );
    });

    it("narrows to one episode or album", async () => {
      mockFetch.mockResolvedValue(mockJson({ events: [] }));
      await tools.get("get_history")!({ episode_id: 31 });
      expect(callAt(mockFetch, 0).url).toBe(`${BASE}/events?episode=31`);
      await tools.get("get_history")!({ album_id: 8 });
      expect(callAt(mockFetch, 1).url).toBe(`${BASE}/events?album=8`);
    });

    it("summarizes the PascalCase events into snake_case", async () => {
      mockFetch.mockResolvedValueOnce(
        mockJson({ events: [EVENT], total: 120, limit: 50, offset: 0 }),
      );
      const body = payload(await tools.get("get_history")!({}));
      expect(callAt(mockFetch).url).toBe(`${BASE}/events`);
      expect(body).toMatchObject({ total: 120, limit: 50, offset: 0 });
      expect(body.events[0]).toEqual({
        id: 41,
        at: "2026-11-27T19:59:00Z",
        kind: "import_done",
        summary: "Imported S01E02 The Mill",
        title_id: 12,
        title_name: "Severance",
        episode: "S01E02 The Mill",
        version: "4K",
        download_id: 8,
        actor: "anna",
      });
    });

    it("names the kind of actor when no person did it, and leaves out empty ids", async () => {
      mockFetch.mockResolvedValueOnce(
        mockJson({
          events: [
            {
              ID: 3,
              At: "2026-11-27T20:06:09Z",
              Actor: { kind: "job", id: 5 },
              Kind: "library_rescanned",
              TitleID: null,
              DownloadID: null,
              JobID: 5,
              Summary: "Rescanned 0 Library folders",
            },
          ],
          total: 1,
        }),
      );
      const event = payload(await tools.get("get_history")!({})).events[0];
      expect(event).toEqual({
        id: 3,
        at: "2026-11-27T20:06:09Z",
        kind: "library_rescanned",
        summary: "Rescanned 0 Library folders",
        job_id: 5,
        actor: "job",
      });
    });

    it("also reads events that already use snake_case keys", async () => {
      mockFetch.mockResolvedValueOnce(
        mockJson({
          events: [
            {
              id: 9,
              at: "2026-11-27T20:00:00Z",
              kind: "title_added",
              title_id: 4,
              summary: "Added",
            },
          ],
        }),
      );
      const event = payload(await tools.get("get_history")!({})).events[0];
      expect(event).toEqual({
        id: 9,
        at: "2026-11-27T20:00:00Z",
        kind: "title_added",
        summary: "Added",
        title_id: 4,
      });
    });

    it("can return the raw events", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ events: [EVENT], total: 1 }));
      const body = payload(await tools.get("get_history")!({ detailed: true }));
      expect(body.events[0].ID).toBe(41);
      expect(body.events[0].Data).toEqual({ release_id: 4 });
    });

    it("lists the event kinds a person can filter by", () => {
      const kind = (schemas.get("get_history") as Record<string, z.ZodType>).kind;
      for (const k of ["import_*", "download_failed", "title_added", "needs_decision", "ask_*"]) {
        expect(kind.description, k).toContain(k);
      }
    });
  });

  describe("jobs", () => {
    it("list_jobs summarizes the PascalCase jobs", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ jobs: [JOB] }));
      const body = payload(await tools.get("list_jobs")!({ limit: 10 }));
      expect(callAt(mockFetch).url).toBe(`${BASE}/jobs?limit=10`);
      expect(body.jobs[0]).toEqual({
        id: 13,
        kind: "rename_files",
        subject: "title:12",
        state: "failed",
        progress: 0.5,
        progress_note: "Renaming",
        attempt: 2,
        max_attempts: 5,
        created_at: "2026-11-27T20:06:09Z",
        started_at: "2026-11-27T20:06:09Z",
        ended_at: "2026-11-27T20:06:10Z",
        error: {
          code: "plan_changed",
          message: "The plan changed since the preview: preview again.",
        },
        by: "user",
      });
    });

    it("list_jobs leaves out missing fields and can return raw jobs", async () => {
      mockFetch.mockResolvedValueOnce(
        mockJson({
          jobs: [
            {
              ID: 14,
              Kind: "clean_releases",
              Subject: null,
              State: "queued",
              Progress: 0,
              ProgressNote: null,
              Attempt: 0,
              MaxAttempts: 5,
              StartedAt: null,
              EndedAt: null,
              Error: null,
              AskedBy: { kind: "system" },
            },
          ],
        }),
      );
      const job = payload(await tools.get("list_jobs")!({})).jobs[0];
      expect(callAt(mockFetch).url).toBe(`${BASE}/jobs`);
      expect(job).toEqual({
        id: 14,
        kind: "clean_releases",
        state: "queued",
        progress: 0,
        attempt: 0,
        max_attempts: 5,
        by: "system",
      });

      mockFetch.mockResolvedValueOnce(mockJson({ jobs: [JOB] }));
      const raw = payload(await tools.get("list_jobs")!({ detailed: true }));
      expect(raw.jobs[0].Params).toBeDefined();
    });

    it("list_active_jobs returns what the server answers", async () => {
      const active = {
        jobs: [
          { id: 3, kind: "rename_files", label: "rename files", state: "running", progress: 0.4 },
        ],
      };
      mockFetch.mockResolvedValueOnce(mockJson(active));
      const res = await tools.get("list_active_jobs")!({});
      expect(callAt(mockFetch).url).toBe(`${BASE}/jobs/active`);
      expect(payload(res)).toEqual(active);
    });

    it("get_job answers one job in snake_case with its params and result", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(JOB));
      const body = payload(await tools.get("get_job")!({ id: 13 }));
      expect(callAt(mockFetch).url).toBe(`${BASE}/jobs/13`);
      expect(body).toMatchObject({
        id: 13,
        kind: "rename_files",
        state: "failed",
        priority: "normal",
        run_after: "2026-11-27T20:06:09Z",
        dedupe_key: "rename_files:12",
        params: { title_ids: [12], plan_hash: HASH },
        result: { renamed: 0 },
        error: { code: "plan_changed" },
        by: "user",
      });
      expect(body.ID).toBeUndefined();
      expect(body.created_by).toBeUndefined();
    });

    it("get_job returns a missing job as an error", async () => {
      mockFetch.mockResolvedValueOnce(mockError(404, JSON.stringify({ error: "no such job" })));
      const res = await tools.get("get_job")!({ id: 999 });
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain("no such job");
    });
  });

  describe("schedules", () => {
    const SCHEDULES = {
      safe_mode: false,
      schedules: [
        {
          kind: "refresh_titles",
          label: "Refresh movie details",
          about: "Reads names, dates and artwork of every movie again from TMDB.",
          every_s: 86400,
          min_s: 21600,
          max_s: 604800,
          step_s: 3600,
          enabled: true,
          last_run: "2026-11-27T20:06:09Z",
          next_run: "2026-11-28T20:06:09Z",
          state: "waiting",
          last_job: "done",
          part: "movies",
        },
      ],
      loops: [
        {
          key: "stage:backups",
          kind: "stage",
          name: "Backups",
          state: "running",
          reason: "",
          since: "2026-11-27T20:06:09Z",
          stuck: false,
          restarts: 0,
          every_s: 600,
          last_pass: "2026-11-27T20:06:09Z",
          next_pass: "2026-11-27T20:16:09Z",
          part: "core",
        },
      ],
    };

    it("list_schedules summarizes schedules and loops", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(SCHEDULES));
      const body = payload(await tools.get("list_schedules")!({}));
      expect(callAt(mockFetch).url).toBe(`${BASE}/schedules`);
      expect(body.safe_mode).toBe(false);
      expect(body.schedules[0]).toEqual({
        kind: "refresh_titles",
        label: "Refresh movie details",
        enabled: true,
        every_s: 86400,
        min_s: 21600,
        max_s: 604800,
        step_s: 3600,
        state: "waiting",
        last_run: "2026-11-27T20:06:09Z",
        next_run: "2026-11-28T20:06:09Z",
        last_job: "done",
        part: "movies",
      });
      expect(body.loops[0]).toEqual({
        name: "Backups",
        state: "running",
        stuck: false,
        restarts: 0,
        every_s: 600,
        last_pass: "2026-11-27T20:06:09Z",
        next_pass: "2026-11-27T20:16:09Z",
        part: "core",
      });
    });

    it("list_schedules can return everything", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(SCHEDULES));
      const body = payload(await tools.get("list_schedules")!({ detailed: true }));
      expect(body.schedules[0].about).toContain("TMDB");
      expect(body.loops[0].key).toBe("stage:backups");
    });

    it("update_schedule sends only the fields given", async () => {
      mockFetch
        .mockResolvedValueOnce(mockJson(SCHEDULES.schedules[0]))
        .mockResolvedValueOnce(mockJson(SCHEDULES.schedules[0]))
        .mockResolvedValueOnce(mockJson(SCHEDULES.schedules[0]));
      await tools.get("update_schedule")!({ kind: "refresh_titles", every_s: 43200 });
      expect(callAt(mockFetch).method).toBe("PUT");
      expect(callAt(mockFetch).url).toBe(`${BASE}/schedules/refresh_titles`);
      expect(callAt(mockFetch).body).toEqual({ every_s: 43200 });

      await tools.get("update_schedule")!({ kind: "rescan_library", enabled: false });
      expect(callAt(mockFetch, 1).body).toEqual({ enabled: false });

      await tools.get("update_schedule")!({ kind: "refresh_titles", every_s: 3600, enabled: true });
      expect(callAt(mockFetch, 2).body).toEqual({ every_s: 3600, enabled: true });
    });

    it("update_schedule refuses an empty change before calling the server", async () => {
      const res = await tools.get("update_schedule")!({ kind: "refresh_titles" });
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain("Send every_s, enabled, or both");
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it("update_schedule shows the server's bounds message", async () => {
      mockFetch.mockResolvedValueOnce(
        mockError(
          400,
          JSON.stringify({ error: "every_s must be 6 hours to 7 days in steps of 1 hour" }),
        ),
      );
      const res = await tools.get("update_schedule")!({ kind: "refresh_titles", every_s: 60 });
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain("every_s must be 6 hours to 7 days");
    });

    it("run_schedule posts to the run route without a body", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ job_id: 14, already: false }, 202));
      const res = await tools.get("run_schedule")!({ kind: "clean_releases" });
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/schedules/clean_releases/run`);
      expect(call.body).toBeUndefined();
      expect(payload(res)).toEqual({ job_id: 14, already: false });
    });

    it("only accepts the schedule kinds HolyArrs has", () => {
      for (const name of ["update_schedule", "run_schedule"]) {
        const schema = shape(name);
        expect(schema.safeParse({ kind: "feed_check", every_s: 600 }).success, name).toBe(true);
        for (const bad of ["../jobs", "feed_check/run", "feed_check?x=1", "FEED", ""]) {
          expect(schema.safeParse({ kind: bad, every_s: 600 }).success, `${name} ${bad}`).toBe(
            false,
          );
        }
      }
    });
  });

  describe("renaming", () => {
    const STEPS = [
      {
        file_id: 100,
        title_id: 5,
        title_name: "Dune",
        version_id: 6,
        library_folder_id: 1,
        origin: "imported",
        from: "Dune (2021)/dune.mkv",
        to: "Dune (2021)/Dune (2021).mkv",
        subtitles: [{ from: "Dune (2021)/dune.en.srt", to: "Dune (2021)/Dune (2021).en.srt" }],
      },
      {
        file_id: 101,
        title_id: 6,
        title_name: "Arrival",
        version_id: 7,
        library_folder_id: 1,
        origin: "found",
        from: "Arrival/a.mkv",
        skip: "found on disk, not imported or adopted; HolyArrs never renames it",
      },
      {
        file_id: 102,
        title_id: 7,
        title_name: "Heat",
        version_id: 8,
        library_folder_id: 1,
        origin: "adopted",
        from: "Heat/h.mkv",
        to: "Heat (1995)/Heat (1995).mkv",
      },
    ];

    it("preview_rename_library summarizes the plan and keeps the hash", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ plan_hash: HASH, steps: STEPS }));
      const body = payload(await tools.get("preview_rename_library")!({}));
      const call = callAt(mockFetch);
      expect(call.method).toBe("GET");
      expect(call.url).toBe(`${BASE}/rename`);
      expect(body).toMatchObject({ plan_hash: HASH, count: 3, to_rename: 2, skipped: 1, shown: 3 });
      expect(body.steps[0]).toEqual({
        file_id: 100,
        title_id: 5,
        title_name: "Dune",
        from: "Dune (2021)/dune.mkv",
        to: "Dune (2021)/Dune (2021).mkv",
        subtitles: 1,
      });
      expect(body.steps[1].skip).toContain("never renames");
      expect(body.steps[1].to).toBeUndefined();
    });

    it("preview_rename_library lists at most limit steps but counts them all", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ plan_hash: HASH, steps: STEPS }));
      const body = payload(await tools.get("preview_rename_library")!({ limit: 2 }));
      expect(body).toMatchObject({ plan_hash: HASH, count: 3, shown: 2 });
      expect(body.steps).toHaveLength(2);
    });

    it("preview_rename_library handles an empty plan", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ plan_hash: HASH, steps: [] }));
      expect(payload(await tools.get("preview_rename_library")!({}))).toEqual({
        plan_hash: HASH,
        count: 0,
        to_rename: 0,
        skipped: 0,
        shown: 0,
        steps: [],
      });
    });

    it("rename_library posts the plan hash from the preview", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ job_id: 21 }, 202));
      const res = await tools.get("rename_library")!({ plan_hash: HASH });
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/rename`);
      expect(call.body).toEqual({ plan_hash: HASH });
      expect(payload(res)).toEqual({ job_id: 21 });
    });

    it("rename_library and rename_title need a real plan hash", () => {
      for (const [name, args] of [
        ["rename_library", {}],
        ["rename_title", { id: 5 }],
      ] as const) {
        const schema = shape(name);
        expect(schema.safeParse({ ...args, plan_hash: HASH }).success, name).toBe(true);
        for (const bad of ["", "abc", "A".repeat(64), `${HASH}0`, "../x"]) {
          expect(schema.safeParse({ ...args, plan_hash: bad }).success, `${name} ${bad}`).toBe(
            false,
          );
        }
        expect(schema.safeParse(args).success, name).toBe(false);
      }
    });

    it("explains the two-step flow in both apply tools", () => {
      expect(descriptions.get("rename_library")).toContain("preview_rename_library");
      expect(descriptions.get("rename_library")).toContain("plan_hash");
      expect(descriptions.get("rename_title")).toContain("preview_rename_title");
      expect(descriptions.get("preview_rename_library")).toContain("rename_library");
      expect(descriptions.get("preview_rename_title")).toContain("rename_title");
    });

    it("preview_rename_title previews one title", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ plan_hash: HASH, steps: [STEPS[0]] }));
      const body = payload(await tools.get("preview_rename_title")!({ id: 5 }));
      expect(callAt(mockFetch).url).toBe(`${BASE}/titles/5/rename`);
      expect(body).toMatchObject({ plan_hash: HASH, count: 1, to_rename: 1, skipped: 0 });
      expect(body.steps[0].file_id).toBe(100);
    });

    it("rename_title posts the hash, and the file ids only when given", async () => {
      mockFetch
        .mockResolvedValueOnce(mockJson({ job_id: 22 }, 202))
        .mockResolvedValueOnce(mockJson({ job_id: 23 }, 202));
      await tools.get("rename_title")!({ id: 5, plan_hash: HASH });
      expect(callAt(mockFetch).method).toBe("POST");
      expect(callAt(mockFetch).url).toBe(`${BASE}/titles/5/rename`);
      expect(callAt(mockFetch).body).toEqual({ plan_hash: HASH });

      await tools.get("rename_title")!({ id: 5, plan_hash: HASH, file_ids: [100, 102] });
      expect(callAt(mockFetch, 1).body).toEqual({ plan_hash: HASH, file_ids: [100, 102] });
    });
  });

  describe("holding", () => {
    const HELD = {
      id: 77,
      path: "Dune (2021)/Dune (2021).mkv",
      held_path: "/holding/2026-11-20/Dune.mkv",
      folder: "Movies",
      title_id: 5,
      title: "Dune",
      kind: "movie",
      title_deleted: true,
      size: 12345,
      deleted_at: "2026-11-20T10:00:00Z",
      expires_at: "2026-12-20T10:00:00Z",
    };

    it("list_holding summarizes the held files", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ files: [HELD] }));
      const body = payload(await tools.get("list_holding")!({}));
      expect(callAt(mockFetch).url).toBe(`${BASE}/holding`);
      expect(body.files[0]).toEqual({
        id: 77,
        path: "Dune (2021)/Dune (2021).mkv",
        title_id: 5,
        title: "Dune",
        kind: "movie",
        title_deleted: true,
        size: 12345,
        deleted_at: "2026-11-20T10:00:00Z",
        expires_at: "2026-12-20T10:00:00Z",
      });
    });

    it("list_holding narrows to one title and can return the raw files", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ files: [HELD] }));
      const body = payload(await tools.get("list_holding")!({ title_id: 5, detailed: true }));
      expect(callAt(mockFetch).url).toBe(`${BASE}/holding?title_id=5`);
      expect(body.files[0].held_path).toBe("/holding/2026-11-20/Dune.mkv");
    });

    it("restore_from_holding posts the ids, and how only when given", async () => {
      mockFetch
        .mockResolvedValueOnce(
          mockJson({
            results: [{ id: 77, result: "restored" }],
            titles_back: [5],
            rescan_job_id: 30,
          }),
        )
        .mockResolvedValueOnce(mockJson({ results: [{ id: 78, result: "restored" }] }));
      const res = await tools.get("restore_from_holding")!({ ids: [77] });
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/holding/restore`);
      expect(call.body).toEqual({ ids: [77] });
      expect(payload(res)).toMatchObject({ titles_back: [5], rescan_job_id: 30 });

      await tools.get("restore_from_holding")!({ ids: [78], how: "both" });
      expect(callAt(mockFetch, 1).body).toEqual({ ids: [78], how: "both" });
    });

    it("restore_from_holding needs ids and a known how", () => {
      const schema = shape("restore_from_holding");
      expect(schema.safeParse({ ids: [1], how: "swap" }).success).toBe(true);
      expect(schema.safeParse({ ids: [] }).success).toBe(false);
      expect(schema.safeParse({ ids: [1], how: "overwrite" }).success).toBe(false);
    });
  });

  it("marks reads as read-only and writes as non-destructive", () => {
    for (const name of [
      "get_calendar",
      "get_history",
      "list_jobs",
      "list_active_jobs",
      "get_job",
      "list_schedules",
      "preview_rename_library",
      "preview_rename_title",
      "list_holding",
    ]) {
      expect(annotations.get(name), name).toEqual({ readOnlyHint: true });
    }
    expect(annotations.get("update_schedule")).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    });
    for (const name of ["run_schedule", "rename_library", "rename_title", "restore_from_holding"]) {
      expect(annotations.get(name), name).toEqual({ readOnlyHint: false, destructiveHint: false });
    }
  });

  it("rename by title ids previews with a POST and renames with the same ids", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ plan_hash: "a".repeat(64), steps: [] }));
    const body = payload(await tools.get("preview_rename_library")!({ title_ids: [3, 4] }));
    expect(callAt(mockFetch).url).toBe(`${BASE}/rename/preview`);
    expect(callAt(mockFetch).method).toBe("POST");
    expect(callAt(mockFetch).body).toEqual({ title_ids: [3, 4] });
    expect(body.plan_hash).toBe("a".repeat(64));

    mockFetch.mockResolvedValueOnce(mockJson({ job_id: 5 }));
    await tools.get("rename_library")!({ plan_hash: "a".repeat(64), title_ids: [3, 4] });
    expect(callAt(mockFetch, 1).url).toBe(`${BASE}/rename`);
    expect(callAt(mockFetch, 1).body).toEqual({ plan_hash: "a".repeat(64), title_ids: [3, 4] });
  });

  it("delete_from_holding needs confirm true and is destructive", async () => {
    const schema = z.object(schemas.get("delete_from_holding") as z.ZodRawShape);
    expect(schema.safeParse({ ids: [5] }).success).toBe(false);
    expect(schema.safeParse({ ids: [5], confirm: false }).success).toBe(false);
    expect(schema.safeParse({ ids: [], confirm: true }).success).toBe(false);
    expect(schema.safeParse({ ids: [5], confirm: true }).success).toBe(true);
    expect(annotations.get("delete_from_holding")).toMatchObject({ destructiveHint: true });
    expect(descriptions.get("delete_from_holding")).toContain("Cannot be undone");

    mockFetch.mockResolvedValueOnce(mockJson({ results: [{ id: 5, result: "deleted" }] }));
    const res = await tools.get("delete_from_holding")!({ ids: [5], confirm: true });
    expect(callAt(mockFetch).url).toBe(`${BASE}/holding/delete`);
    expect(callAt(mockFetch).body).toEqual({ ids: [5] });
    expect(payload(res).results[0].id).toBe(5);
  });
});
