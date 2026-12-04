import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { z } from "zod";
import { registerDownloadTools } from "../tools/downloads.js";
import {
  collectTools,
  mockJson,
  mockText,
  mockError,
  stubFetch,
  callAt,
  payload,
} from "./helpers.js";

const { tools, schemas, descriptions, annotations } = collectTools(registerDownloadTools);

const BASE = "http://holyarrs:6262/api/v1";

const ownRow = {
  id: 12,
  state: "downloading",
  label: "Downloading",
  text: "",
  progress: 0.42,
  speed: 5_000_000,
  up_speed: 100,
  seeds: 14,
  peers: 2,
  eta: 900,
  active: true,
  phase: "downloading",
  name: "The.Show.S01.1080p",
  title_id: 9,
  title: "The Show",
  year: 2019,
  version: "1080p",
  downloader: "qBittorrent",
  path: "/downloads/The.Show.S01",
  downloader_kind: "qbittorrent",
  protocol: "torrent",
  size: 30_000_000_000,
  started_at: "2026-01-09T00:00:00Z",
  updated_at: "2026-01-09T01:00:00Z",
  slot_state: "downloading",
  can_act: true,
  kind: "show",
  episodes: [
    { slot_id: 1, season: 1, episode: 1, label: "S01E01", state: "downloading" },
    { slot_id: 2, season: 1, episode: 2, label: "S01E02", state: "downloading" },
  ],
  covers: "S01E01-E02, 2 episodes",
  downloader_id: 3,
  hash: "abc123",
  live_key: "3:abc123",
  source_name: "Tracker A",
};

const outsideRow = {
  id: 0,
  state: "seeding",
  phase: "done",
  name: "Some.Linux.ISO",
  size: 4_000_000_000,
  progress: 1,
  downloader: "qBittorrent",
  downloader_id: 3,
  hash: "def456",
  can_act: true,
  client_item: true,
  outside: true,
};

const view = {
  downloads: [ownRow, outsideRow],
  totals: { speed: 5_000_000, up_speed: 100 },
  clients: [{ id: 3, name: "qBittorrent", health: "ok" }],
  outside_total: 1,
  next_cursor: "",
  outside_rest: { "3": { protocol: "torrent", stages: { done: 1 } } },
  revs: { "3": 17 },
  boot: "48e453f725a9",
};

describe("download tools", () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = stubFetch();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("list_downloads", () => {
    it("reads the view without a query by default", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(view));
      await tools.get("list_downloads")!({});
      const call = callAt(mockFetch);
      expect(call.method).toBe("GET");
      expect(call.url).toBe(`${BASE}/downloads/view`);
    });

    it("summarizes HolyArrs' own rows and leaves out the outside ones", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(view));
      const data = payload(await tools.get("list_downloads")!({}));
      expect(data.downloads).toEqual([
        {
          id: 12,
          title: "The Show",
          title_id: 9,
          kind: "show",
          year: 2019,
          version: "1080p",
          covers: "S01E01-E02, 2 episodes",
          name: "The.Show.S01.1080p",
          phase: "downloading",
          state: "downloading",
          text: "",
          progress: 0.42,
          speed: 5_000_000,
          up_speed: 100,
          eta: 900,
          size: 30_000_000_000,
          downloader: "qBittorrent",
          downloader_id: 3,
          protocol: "torrent",
          seeds: 14,
          peers: 2,
          can_act: true,
          source_name: "Tracker A",
          hash: "abc123",
          slot_state: "downloading",
        },
      ]);
      expect(data.totals).toEqual({ speed: 5_000_000, up_speed: 100 });
      expect(data.clients).toEqual([{ id: 3, name: "qBittorrent", health: "ok" }]);
      expect(data.outside_total).toBe(1);
      for (const noise of ["outside_rest", "revs", "boot", "next_cursor"]) {
        expect(data).not.toHaveProperty(noise);
      }
    });

    it("passes the limit on", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(view));
      await tools.get("list_downloads")!({ limit: 50 });
      expect(callAt(mockFetch).url).toBe(`${BASE}/downloads/view?limit=50`);
    });

    it("returns the raw rows when detailed, still hiding outside rows", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(view));
      const data = payload(await tools.get("list_downloads")!({ detailed: true }));
      expect(data.downloads).toEqual([ownRow]);
      expect(data.boot).toBe("48e453f725a9");
    });
  });

  it("list_download_clients returns each Downloader's state", async () => {
    const body = {
      clients: [
        {
          id: 3,
          name: "qBittorrent",
          kind: "qbittorrent",
          protocol: "torrent",
          controls: true,
          torrent_controls: true,
          status: { paused: false, speed: 10, up_speed: 5, free_space: 1000 },
        },
      ],
    };
    mockFetch.mockResolvedValueOnce(mockJson(body));
    const res = await tools.get("list_download_clients")!({});
    const call = callAt(mockFetch);
    expect(call.method).toBe("GET");
    expect(call.url).toBe(`${BASE}/downloads/clients`);
    expect(payload(res)).toEqual(body);
  });

  describe("controls on one download", () => {
    it.each(["pause", "resume", "top", "recheck", "reannounce"])(
      "control_download posts %s to /downloads/{id}/%s without a body",
      async (action) => {
        mockFetch.mockResolvedValueOnce(mockJson({ ok: true }));
        const res = await tools.get("control_download")!({ id: 12, action });
        const call = callAt(mockFetch);
        expect(call.method).toBe("POST");
        expect(call.url).toBe(`${BASE}/downloads/12/${action}`);
        expect(call.body).toBeUndefined();
        expect(payload(res)).toEqual({ ok: true });
      },
    );

    it("control_download only accepts its six actions and cannot reach other routes", () => {
      const shape = z.object(schemas.get("control_download") as z.ZodRawShape);
      for (const action of ["pause", "resume", "top", "recheck", "reannounce", "cancel_removal"]) {
        expect(shape.safeParse({ id: 1, action }).success).toBe(true);
      }
      for (const action of ["remove", "../mark-failed", "pause-all", ""]) {
        expect(shape.safeParse({ id: 1, action }).success).toBe(false);
      }
      expect(shape.safeParse({ id: 1 }).success).toBe(false);
    });

    it("control_download cancel_removal posts to cancel-removal", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ cancelled: true }));
      const res = await tools.get("control_download")!({ id: 12, action: "cancel_removal" });
      expect(callAt(mockFetch).url).toBe(`${BASE}/downloads/12/cancel-removal`);
      expect(callAt(mockFetch).method).toBe("POST");
      expect(payload(res)).toEqual({ cancelled: true });
    });

    it("control_download says recheck and reannounce are torrent-only", () => {
      expect(descriptions.get("control_download")).toContain("torrent-only");
    });

    it("reports a Downloader that does not offer the control", async () => {
      mockFetch.mockResolvedValueOnce(
        mockError(409, JSON.stringify({ error: "this Downloader does not offer that control" })),
      );
      const res = await tools.get("control_download")!({ id: 12, action: "recheck" });
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain("does not offer that control");
    });

    it.each([
      [true, "pause-all"],
      [false, "resume-all"],
    ])("set_downloads_paused %s posts to /downloads/%s", async (paused, path) => {
      const body = { clients: [{ id: 3, name: "qBittorrent", controls: true }] };
      mockFetch.mockResolvedValueOnce(mockJson(body));
      const res = await tools.get("set_downloads_paused")!({ paused });
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/downloads/${path}`);
      expect(call.body).toBeUndefined();
      expect(payload(res)).toEqual(body);
    });

    it("set_downloads_paused needs the paused flag", () => {
      const shape = z.object(schemas.get("set_downloads_paused") as z.ZodRawShape);
      expect(shape.safeParse({}).success).toBe(false);
      expect(shape.safeParse({ paused: "yes" }).success).toBe(false);
      expect(shape.safeParse({ paused: false }).success).toBe(true);
    });
  });

  describe("remove_download", () => {
    it("never deletes files, turns down or searches unless asked", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ id: 12, state: "cleaned" }));
      await tools.get("remove_download")!({ id: 12 });
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/downloads/12/remove`);
      expect(call.body).toEqual({ delete_files: false, turn_down: false, search_again: false });
    });

    it("sends the choices it was given", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ id: 12, state: "cleaned" }));
      await tools.get("remove_download")!({ id: 12, delete_files: true, turn_down: true });
      expect(callAt(mockFetch).body).toEqual({
        delete_files: true,
        turn_down: true,
        search_again: false,
      });
    });

    it("tells the agent that the server defaults are not used", () => {
      const text = descriptions.get("remove_download")!;
      expect(text).toContain("delete_files");
      expect(text).toContain("this tool sends false");
    });

    it("reports a download that is being imported", async () => {
      mockFetch.mockResolvedValueOnce(
        mockError(
          409,
          JSON.stringify({ error: "HolyArrs is putting this download's files in the library" }),
        ),
      );
      const res = await tools.get("remove_download")!({ id: 12 });
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain("409");
    });
  });

  describe("mark_download_failed", () => {
    it("posts without a body", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ id: 12, state: "failed" }));
      const res = await tools.get("mark_download_failed")!({ id: 12 });
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/downloads/12/mark-failed`);
      expect(call.body).toBeUndefined();
      expect(payload(res)).toMatchObject({ state: "failed" });
    });

    it("is destructive and says what follows", () => {
      expect(annotations.get("mark_download_failed")).toEqual({
        readOnlyHint: false,
        destructiveHint: true,
      });
      const text = descriptions.get("mark_download_failed")!;
      expect(text).toContain("cannot be undone");
      expect(text).toContain("turned down");
      expect(text).toContain("searches for the next release");
      expect(text).toContain("files are deleted");
    });
  });

  it("import_download asks for the import again", async () => {
    mockFetch.mockResolvedValueOnce(mockText(""));
    const res = await tools.get("import_download")!({ id: 12 });
    const call = callAt(mockFetch);
    expect(call.method).toBe("POST");
    expect(call.url).toBe(`${BASE}/downloads/12/import`);
    expect(call.body).toBeUndefined();
    expect(payload(res)).toEqual({ success: true });
  });

  describe("list_imports", () => {
    const record = {
      ID: 4,
      CreatedAt: "2026-01-09T00:00:00Z",
      DownloadID: 12,
      FromPath: "/downloads/The.Show.S01",
      Kind: "show",
      Plan: [{ source_file: "a.mkv" }, { source_file: "b.mkv" }, { source_file: "c.mkv" }],
      Mode: "auto",
      Result: [
        { source_file: "a.mkv", outcome: "placed" },
        { source_file: "b.mkv", outcome: "placed" },
        { source_file: "c.mkv", outcome: "failed", error: "disk full" },
      ],
      State: "done",
    };

    it("reads the newest imports and summarizes them", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ imports: [record] }));
      const data = payload(await tools.get("list_imports")!({ limit: 10 }));
      expect(callAt(mockFetch).url).toBe(`${BASE}/imports?limit=10`);
      expect(data.imports).toEqual([
        {
          id: 4,
          download_id: 12,
          from_path: "/downloads/The.Show.S01",
          kind: "show",
          mode: "auto",
          state: "done",
          created_at: "2026-01-09T00:00:00Z",
          files: 3,
          outcomes: { placed: 2, failed: 1 },
          errors: ["disk full"],
        },
      ]);
    });

    it("handles an import without plan or result", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ imports: [{ ID: 5, State: "dry_run" }] }));
      const data = payload(await tools.get("list_imports")!({}));
      expect(callAt(mockFetch).url).toBe(`${BASE}/imports`);
      expect(data.imports).toEqual([{ id: 5, state: "dry_run" }]);
    });

    it("returns the raw records when detailed", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ imports: [record] }));
      const data = payload(await tools.get("list_imports")!({ detailed: true }));
      expect(data.imports[0]).toEqual(record);
    });
  });

  describe("download matches", () => {
    const match = {
      id: 5,
      downloader_id: 3,
      hash: "def456",
      name: "Some.Movie.2020.1080p",
      state: "unsure",
      covers: "",
      how: "title lookup",
      candidates: [
        {
          id: "tmdb:603",
          kind: "movie",
          name: "Some Movie",
          year: 2020,
          poster: "/p.jpg",
          score: 88,
        },
        {
          id: "tmdb:604",
          kind: "movie",
          name: "Some Movie 2",
          year: 2021,
          poster: "/q.jpg",
          score: 60,
        },
      ],
      matched_at: "2026-01-09T00:00:00Z",
    };
    const list = {
      matches: [match],
      counts: { linked: 4, unsure: 1, not_media: 0, skipped: 0 },
      pending: 2,
    };

    it("list_download_matches summarizes candidates without posters", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(list));
      const data = payload(await tools.get("list_download_matches")!({}));
      const call = callAt(mockFetch);
      expect(call.method).toBe("GET");
      expect(call.url).toBe(`${BASE}/downloads/matches`);
      expect(data.counts).toEqual(list.counts);
      expect(data.pending).toBe(2);
      expect(data.matches[0].candidates).toEqual([
        { id: "tmdb:603", kind: "movie", name: "Some Movie", year: 2020, score: 88 },
        { id: "tmdb:604", kind: "movie", name: "Some Movie 2", year: 2021, score: 60 },
      ]);
      expect(data.matches[0]).toMatchObject({
        id: 5,
        name: "Some.Movie.2020.1080p",
        state: "unsure",
      });
    });

    it("list_download_matches returns the raw matches when detailed", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(list));
      const data = payload(await tools.get("list_download_matches")!({ detailed: true }));
      expect(data.matches[0]).toEqual(match);
    });

    it.each([
      ["tmdb:603", { candidate: "tmdb:603" }],
      ["not_media", { not_media: true }],
      ["skip", { skip: true }],
    ])("answer_download_match sends %j", async (answer, body) => {
      mockFetch.mockResolvedValueOnce(mockJson({ id: 5, state: "linked" }));
      const res = await tools.get("answer_download_match")!({ id: 5, answer });
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/downloads/matches/5/pick`);
      expect(call.body).toEqual(body);
      expect(payload(res)).toEqual({ id: 5, state: "linked" });
    });

    it("run_download_matching posts to the matcher", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ ok: true, checked: 7 }));
      const res = await tools.get("run_download_matching")!({});
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/downloads/matches/run`);
      expect(call.body).toBeUndefined();
      expect(payload(res)).toEqual({ ok: true, checked: 7 });
    });
  });

  describe("confirm_download_edition", () => {
    it("puts the edition with confirm", async () => {
      mockFetch.mockResolvedValueOnce(
        mockJson({ download_id: 12, edition: "Director's Cut", confirmed: true }),
      );
      const res = await tools.get("confirm_download_edition")!({
        id: 12,
        edition: "Director's Cut",
        confirm: true,
      });
      const call = callAt(mockFetch);
      expect(call.method).toBe("PUT");
      expect(call.url).toBe(`${BASE}/downloads/12/edition`);
      expect(call.body).toEqual({ edition: "Director's Cut", confirm: true });
      expect(payload(res)).toMatchObject({ confirmed: true });
    });

    it("needs an edition and the confirm flag", () => {
      const shape = z.object(schemas.get("confirm_download_edition") as z.ZodRawShape);
      expect(shape.safeParse({ id: 1, edition: "Extended", confirm: true }).success).toBe(true);
      expect(shape.safeParse({ id: 1, edition: "", confirm: true }).success).toBe(false);
      expect(shape.safeParse({ id: 1, edition: "Extended" }).success).toBe(false);
    });
  });

  it("clear_waiting_downloads clears and reports how many still wait", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ left: 2 }));
    const res = await tools.get("clear_waiting_downloads")!({});
    const call = callAt(mockFetch);
    expect(call.method).toBe("POST");
    expect(call.url).toBe(`${BASE}/downloads/clear-now`);
    expect(call.body).toBeUndefined();
    expect(payload(res)).toEqual({ left: 2 });
    expect(descriptions.get("clear_waiting_downloads")).toContain("usenet");
  });

  describe("manual import", () => {
    const file = (n: number) => ({
      path: `/downloads/The.Show.S01/e${n}.mkv`,
      name: `e${n}.mkv`,
      size: 1_000_000_000,
      kind: "video",
      quality: "1080p",
      guess: {
        title_id: 9,
        title_name: "The Show",
        title_kind: "show",
        year: 2019,
        version_id: 2,
        season: 1,
        episode: n,
        slot_id: 100 + n,
        has_file: false,
        confidence: 0.9,
        detail: "name and season",
      },
      in_library: false,
    });

    it("scan_manual_import posts the path and summarizes the files", async () => {
      mockFetch.mockResolvedValueOnce(
        mockJson({ path: "/downloads/The.Show.S01", files: [file(1), file(2)], more: false }),
      );
      const data = payload(
        await tools.get("scan_manual_import")!({ path: "/downloads/The.Show.S01" }),
      );
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/manual-import/scan`);
      expect(call.body).toEqual({ path: "/downloads/The.Show.S01" });
      expect(data).toMatchObject({
        path: "/downloads/The.Show.S01",
        more: false,
        total: 2,
        shown: 2,
      });
      expect(data.files[0]).toEqual({
        path: "/downloads/The.Show.S01/e1.mkv",
        name: "e1.mkv",
        size: 1_000_000_000,
        kind: "video",
        quality: "1080p",
        in_library: false,
        guess: {
          title_id: 9,
          title_name: "The Show",
          title_kind: "show",
          year: 2019,
          version_id: 2,
          season: 1,
          episode: 1,
          slot_id: 101,
          has_file: false,
          confidence: 0.9,
          detail: "name and season",
        },
      });
    });

    it("scan_manual_import shows at most 200 files and says how many there are", async () => {
      const many = Array.from({ length: 250 }, (_, i) => file(i));
      mockFetch.mockResolvedValueOnce(mockJson({ path: "/d", files: many, more: true }));
      const data = payload(await tools.get("scan_manual_import")!({ path: "/d" }));
      expect(data).toMatchObject({ total: 250, shown: 200, more: true });
      expect(data.files).toHaveLength(200);
    });

    it("scan_manual_import returns the raw scan when detailed", async () => {
      const raw = { path: "/d", files: [file(1)], more: false };
      mockFetch.mockResolvedValueOnce(mockJson(raw));
      const data = payload(await tools.get("scan_manual_import")!({ path: "/d", detailed: true }));
      expect(data).toEqual(raw);
    });

    it("scan_manual_import reports a path outside the allowed places", async () => {
      mockFetch.mockResolvedValueOnce(
        mockError(
          400,
          JSON.stringify({ error: "give the full path of a folder or file the server can read" }),
        ),
      );
      const res = await tools.get("scan_manual_import")!({ path: "/etc" });
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain("400");
    });

    it("import_files_by_hand posts the items as given", async () => {
      const items = [
        { path: "/downloads/a.mkv", slot_id: 101 },
        { path: "/downloads/b.mkv", slot_id: 102, replace: true },
      ];
      const answer = {
        results: [
          { path: "/downloads/a.mkv", outcome: "placed", target: "/library/a.mkv" },
          { path: "/downloads/b.mkv", outcome: "refused", error: "this already has a file" },
        ],
        placed: 1,
      };
      mockFetch.mockResolvedValueOnce(mockJson(answer));
      const res = await tools.get("import_files_by_hand")!({ items });
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/manual-import`);
      expect(call.body).toEqual({ items });
      expect(payload(res)).toEqual(answer);
    });

    it("import_files_by_hand takes 1 to 500 items that each name a file and a Slot", () => {
      const shape = z.object(schemas.get("import_files_by_hand") as z.ZodRawShape);
      const item = { path: "/a.mkv", slot_id: 1 };
      expect(shape.safeParse({ items: [item] }).success).toBe(true);
      expect(shape.safeParse({ items: [] }).success).toBe(false);
      expect(shape.safeParse({ items: Array(501).fill(item) }).success).toBe(false);
      expect(shape.safeParse({ items: [{ slot_id: 1 }] }).success).toBe(false);
      expect(shape.safeParse({ items: [{ path: "/a.mkv" }] }).success).toBe(false);
    });

    it("says that replace moves the old file to Recently deleted", () => {
      expect(descriptions.get("import_files_by_hand")).toContain("replace is true");
    });
  });

  it("annotates each tool by what it does", () => {
    const read = [
      "list_downloads",
      "list_download_clients",
      "list_imports",
      "list_download_matches",
      "scan_manual_import",
    ];
    const update = ["control_download", "set_downloads_paused", "confirm_download_edition"];
    const write = [
      "import_download",
      "answer_download_match",
      "run_download_matching",
      "import_files_by_hand",
    ];
    const del = ["remove_download", "clear_waiting_downloads"];
    for (const name of read) expect(annotations.get(name), name).toEqual({ readOnlyHint: true });
    for (const name of update) {
      expect(annotations.get(name), name).toEqual({
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
      });
    }
    for (const name of write) {
      expect(annotations.get(name), name).toEqual({ readOnlyHint: false, destructiveHint: false });
    }
    for (const name of del) {
      expect(annotations.get(name), name).toEqual({
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
      });
    }
    expect(tools.size).toBe(read.length + update.length + write.length + del.length + 1);
  });

  it("no longer has the per-action control tools or the raw record list", () => {
    for (const name of [
      "pause_download",
      "resume_download",
      "move_download_to_top",
      "recheck_download",
      "reannounce_download",
      "pause_all_downloads",
      "resume_all_downloads",
      "list_download_records",
    ]) {
      expect(tools.has(name), name).toBe(false);
    }
  });

  it("takes only positive integers as download ids", () => {
    for (const name of [
      "control_download",
      "remove_download",
      "mark_download_failed",
      "import_download",
      "confirm_download_edition",
      "answer_download_match",
    ]) {
      const shape = schemas.get(name) as Record<string, z.ZodType>;
      for (const bad of ["../x", "1", 0, -3, 2.5]) {
        expect(shape.id.safeParse(bad).success, name).toBe(false);
      }
      expect(shape.id.safeParse(12).success, name).toBe(true);
    }
  });
});
