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
      expect(data.next_cursor).toBe("");
      for (const noise of ["outside_rest", "revs", "boot"]) expect(data).not.toHaveProperty(noise);
    });

    it("includes outside rows, paging and the downloader filter on request", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(view));
      const data = payload(
        await tools.get("list_downloads")!({
          limit: 50,
          downloader_id: 3,
          include_outside: true,
          outside_limit: 1000,
          cursor: "200",
        }),
      );
      expect(callAt(mockFetch).url).toBe(
        `${BASE}/downloads/view?limit=50&client=3&outside_limit=1000&cursor=200`,
      );
      expect(data.downloads).toHaveLength(2);
      expect(data.downloads[1]).toMatchObject({
        id: 0,
        name: "Some.Linux.ISO",
        outside: true,
        client_item: true,
        hash: "def456",
        downloader_id: 3,
      });
    });

    it("ignores outside paging when outside rows are not asked for", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(view));
      await tools.get("list_downloads")!({ outside_limit: 10, cursor: "5" });
      expect(callAt(mockFetch).url).toBe(`${BASE}/downloads/view`);
    });

    it("returns the raw rows when detailed, still hiding outside rows", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(view));
      const data = payload(await tools.get("list_downloads")!({ detailed: true }));
      expect(data.downloads).toEqual([ownRow]);
      expect(data.boot).toBe("48e453f725a9");
    });

    it("rejects a cursor that is not a number", () => {
      const shape = z.object(schemas.get("list_downloads") as z.ZodRawShape);
      expect(shape.safeParse({ cursor: "200" }).success).toBe(true);
      expect(shape.safeParse({ cursor: "../x" }).success).toBe(false);
    });

    it("says outside rows have no id", () => {
      expect(descriptions.get("list_downloads")).toContain("include_outside");
      expect(descriptions.get("list_downloads")).toContain("cannot act on them");
    });
  });

  describe("list_download_records", () => {
    const record = {
      ID: 12,
      CreatedAt: "2026-01-09T00:00:00Z",
      UpdatedAt: "2026-01-09T01:00:00Z",
      DownloaderID: 3,
      ReleaseID: 41,
      SlotIDs: [1, 2],
      ExternalID: "abc123",
      Progress: 0.5,
      Speed: 10,
      State: "downloading",
      StateReason: null,
      FilesSeen: [{ Name: "x" }],
      SavePath: "/downloads",
      StartedAt: "2026-01-09T00:00:00Z",
      FinishedAt: null,
      ConfirmedEdition: "",
    };

    it("reads the newest records and summarizes Go field names", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ downloads: [record] }));
      const data = payload(await tools.get("list_download_records")!({ limit: 5 }));
      expect(callAt(mockFetch).url).toBe(`${BASE}/downloads?limit=5`);
      expect(data.downloads).toEqual([
        {
          id: 12,
          downloader_id: 3,
          release_id: 41,
          slot_ids: [1, 2],
          external_id: "abc123",
          state: "downloading",
          state_reason: null,
          progress: 0.5,
          confirmed_edition: "",
          started_at: "2026-01-09T00:00:00Z",
          finished_at: null,
          updated_at: "2026-01-09T01:00:00Z",
        },
      ]);
    });

    it("also reads records that already use snake_case", async () => {
      mockFetch.mockResolvedValueOnce(
        mockJson({ downloads: [{ id: 2, downloader_id: 3, state: "finished" }] }),
      );
      const data = payload(await tools.get("list_download_records")!({}));
      expect(callAt(mockFetch).url).toBe(`${BASE}/downloads`);
      expect(data.downloads).toEqual([{ id: 2, downloader_id: 3, state: "finished" }]);
    });

    it("returns the raw records when detailed", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ downloads: [record] }));
      const data = payload(await tools.get("list_download_records")!({ detailed: true }));
      expect(data.downloads[0]).toEqual(record);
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
    it.each([
      ["pause_download", "pause"],
      ["resume_download", "resume"],
      ["move_download_to_top", "top"],
      ["recheck_download", "recheck"],
      ["reannounce_download", "reannounce"],
    ])("%s posts to /downloads/{id}/%s without a body", async (name, path) => {
      mockFetch.mockResolvedValueOnce(mockJson({ ok: true }));
      const res = await tools.get(name)!({ id: 12 });
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/downloads/12/${path}`);
      expect(call.body).toBeUndefined();
      expect(payload(res)).toEqual({ ok: true });
    });

    it("reports a Downloader that does not offer the control", async () => {
      mockFetch.mockResolvedValueOnce(
        mockError(409, JSON.stringify({ error: "this Downloader does not offer that control" })),
      );
      const res = await tools.get("recheck_download")!({ id: 12 });
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain("does not offer that control");
    });

    it.each([
      ["pause_all_downloads", "pause-all"],
      ["resume_all_downloads", "resume-all"],
    ])("%s posts to /downloads/%s", async (name, path) => {
      const body = { clients: [{ id: 3, name: "qBittorrent", controls: true }] };
      mockFetch.mockResolvedValueOnce(mockJson(body));
      const res = await tools.get(name)!({});
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/downloads/${path}`);
      expect(call.body).toBeUndefined();
      expect(payload(res)).toEqual(body);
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
      await tools.get("remove_download")!({
        id: 12,
        delete_files: true,
        turn_down: true,
        search_again: true,
      });
      expect(callAt(mockFetch).body).toEqual({
        delete_files: true,
        turn_down: true,
        search_again: true,
      });
    });

    it("tells the agent that the server defaults are not used", () => {
      const text = descriptions.get("remove_download")!;
      expect(text).toContain("delete_files");
      expect(text).toContain("this tool sends false");
      expect(text).toContain("search_again only has an effect together with turn_down");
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
      [{ candidate: "tmdb:603" }, { candidate: "tmdb:603" }],
      [{ not_media: true }, { not_media: true }],
      [{ skip: true }, { skip: true }],
    ])("answer_download_match sends %j", async (args, body) => {
      mockFetch.mockResolvedValueOnce(mockJson({ id: 5, state: "linked" }));
      const res = await tools.get("answer_download_match")!({ id: 5, ...args });
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/downloads/matches/5/pick`);
      expect(call.body).toEqual(body);
      expect(payload(res)).toEqual({ id: 5, state: "linked" });
    });

    it("answer_download_match needs exactly one answer", async () => {
      for (const args of [
        {},
        { skip: true, not_media: true },
        { candidate: "tmdb:1", skip: true },
        { skip: false },
      ]) {
        const res = await tools.get("answer_download_match")!({ id: 5, ...args });
        expect(res.isError).toBe(true);
        expect(res.content[0].text).toContain("exactly one");
      }
      expect(mockFetch).not.toHaveBeenCalled();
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
    it("puts the edition with confirm and retry", async () => {
      mockFetch.mockResolvedValueOnce(
        mockJson({ download_id: 12, edition: "Director's Cut", confirmed: true, job_id: 31 }),
      );
      const res = await tools.get("confirm_download_edition")!({
        id: 12,
        edition: "Director's Cut",
        confirm: true,
        retry: true,
      });
      const call = callAt(mockFetch);
      expect(call.method).toBe("PUT");
      expect(call.url).toBe(`${BASE}/downloads/12/edition`);
      expect(call.body).toEqual({ edition: "Director's Cut", confirm: true, retry: true });
      expect(payload(res)).toMatchObject({ confirmed: true, job_id: 31 });
    });

    it("sends only confirm and the edition by default", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ confirmed: true }));
      await tools.get("confirm_download_edition")!({ id: 12, edition: "Extended", confirm: true });
      expect(callAt(mockFetch).body).toEqual({ edition: "Extended", confirm: true });
    });

    it("needs an edition of 1 to 40 characters and the confirm flag", () => {
      const shape = z.object(schemas.get("confirm_download_edition") as z.ZodRawShape);
      expect(shape.safeParse({ id: 1, edition: "Extended", confirm: true }).success).toBe(true);
      expect(shape.safeParse({ id: 1, edition: "", confirm: true }).success).toBe(false);
      expect(shape.safeParse({ id: 1, edition: "x".repeat(41), confirm: true }).success).toBe(
        false,
      );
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

    it("scan_manual_import shows at most limit files and says how many there are", async () => {
      mockFetch.mockResolvedValueOnce(
        mockJson({ path: "/d", files: [file(1), file(2), file(3)], more: true }),
      );
      const data = payload(await tools.get("scan_manual_import")!({ path: "/d", limit: 2 }));
      expect(data).toMatchObject({ total: 3, shown: 2, more: true });
      expect(data.files).toHaveLength(2);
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
        {
          path: "/downloads/b.mkv",
          title_id: 9,
          season: 1,
          episode: 2,
          version_id: 2,
          mode: "move",
          replace: true,
        },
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

    it("import_files_by_hand takes 1 to 500 items and copy or move", () => {
      const shape = z.object(schemas.get("import_files_by_hand") as z.ZodRawShape);
      const item = { path: "/a.mkv", slot_id: 1 };
      expect(shape.safeParse({ items: [item] }).success).toBe(true);
      expect(shape.safeParse({ items: [] }).success).toBe(false);
      expect(shape.safeParse({ items: Array(501).fill(item) }).success).toBe(false);
      expect(shape.safeParse({ items: [{ ...item, mode: "copy" }] }).success).toBe(true);
      expect(shape.safeParse({ items: [{ ...item, mode: "link" }] }).success).toBe(false);
      expect(shape.safeParse({ items: [{ slot_id: 1 }] }).success).toBe(false);
    });

    it("says that copy is the default and move removes the original", () => {
      const text = descriptions.get("import_files_by_hand")!;
      expect(text).toContain("mode copy (the default)");
      expect(text).toContain("move removes the original");
    });
  });

  it("annotates each tool by what it does", () => {
    const read = [
      "list_downloads",
      "list_download_records",
      "list_download_clients",
      "list_imports",
      "list_download_matches",
      "scan_manual_import",
    ];
    const update = [
      "pause_download",
      "resume_download",
      "move_download_to_top",
      "pause_all_downloads",
      "resume_all_downloads",
      "confirm_download_edition",
    ];
    const write = [
      "recheck_download",
      "reannounce_download",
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

  it("takes only positive integers as download ids", () => {
    for (const name of [
      "pause_download",
      "resume_download",
      "move_download_to_top",
      "recheck_download",
      "reannounce_download",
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
