import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { z } from "zod";
import { registerReleaseTools } from "../tools/releases.js";
import { collectTools, mockJson, mockError, stubFetch, callAt, payload } from "./helpers.js";

const { tools, schemas, descriptions, annotations } = collectTools(registerReleaseTools);

const BASE = "http://holyarrs:6262/api/v1";

const rawRelease = {
  id: 41,
  name: "The.Movie.2020.1080p.BluRay.x264-GRP",
  size: 8_000_000_000,
  seeders: 12,
  peers: 3,
  protocol: "torrent",
  state: "refused",
  found_by: "hand_search",
  source_id: 2,
  source_name: "Tracker A",
  info_url: "https://tracker.example/torrent/41",
  title_id: 9,
  title_name: "The Movie",
  version: "1080p",
  slot_id: 77,
  published_at: "2026-01-08T00:00:00Z",
  outcome: "refused",
  passed: false,
  rank: 3,
  points: -20,
  good_enough: false,
  needs_force: true,
  gate_skipped: true,
  read: { resolution: 1080, source: "bluray", codec: "h264", group: "GRP" },
  reasons: [
    { code: "hard.size", effect: "fail", text: "too big for the Pick rules" },
    { code: "points.language", effect: "subtract", text: "no German audio (-20 points)" },
    { code: "hard.gate_skipped", effect: "warn", text: "the Release gate was skipped" },
    { code: "hard.language_wait", effect: "hold", text: "waiting for a German release" },
    { code: "points.total", effect: "rank", text: "Total: -20" },
  ],
  verdict: { outcome: "refused", reasons: [] },
  created_at: "2026-01-09T00:00:00Z",
};

describe("release tools", () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = stubFetch();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("search_title", () => {
    it("posts the chosen slot and choose flag to the title", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ job_ids: [5], imports_again: 0 }));
      const res = await tools.get("search_title")!({ id: 9, slot_id: 77, choose: false });
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/titles/9/search`);
      expect(call.body).toEqual({ slot_id: 77, choose: false });
      expect(payload(res)).toEqual({ job_ids: [5], imports_again: 0 });
    });

    it("sends the show and artist narrowing fields", async () => {
      mockFetch.mockResolvedValue(mockJson({ job_ids: [] }));
      await tools.get("search_title")!({ id: 4, season: 0 });
      expect(callAt(mockFetch, 0).body).toEqual({ season: 0 });
      await tools.get("search_title")!({ id: 4, album_id: 6 });
      expect(callAt(mockFetch, 1).body).toEqual({ album_id: 6 });
      await tools.get("search_title")!({ id: 4, item_id: 31 });
      expect(callAt(mockFetch, 2).body).toEqual({ item_id: 31 });
    });

    it("sends an empty body when nothing narrows the search", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ job_ids: [1] }));
      await tools.get("search_title")!({ id: 9 });
      expect(callAt(mockFetch).body).toEqual({});
    });

    it("explains choose and the two modes", () => {
      const text = descriptions.get("search_title")!;
      expect(text).toContain("unless choose is false");
      expect(text).toContain("only judges and stores");
      expect(text).toContain("list_releases");
      expect(text).toContain("choose_release");
    });

    it("reports a missing Source as an error", async () => {
      mockFetch.mockResolvedValueOnce(
        mockError(409, JSON.stringify({ error: "No Source to search." })),
      );
      const res = await tools.get("search_title")!({ id: 9 });
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain("409");
      expect(res.content[0].text).toContain("No Source to search.");
    });
  });

  describe("list_releases", () => {
    const envelope = {
      releases: [rawRelease],
      total: 1,
      limit: 100,
      offset: 0,
      running_job_ids: [12],
      rules_changed: false,
    };

    it("forwards every filter and the paging", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(envelope));
      await tools.get("list_releases")!({
        id: 9,
        slot_id: 1,
        item_id: 2,
        season: 3,
        album_id: 5,
        limit: 20,
      });
      const call = callAt(mockFetch);
      expect(call.method).toBe("GET");
      expect(call.url).toBe(
        `${BASE}/titles/9/releases?slot_id=1&item_id=2&season=3&album_id=5&limit=20`,
      );
    });

    it("has no query string without filters", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(envelope));
      await tools.get("list_releases")!({ id: 9 });
      expect(callAt(mockFetch).url).toBe(`${BASE}/titles/9/releases`);
    });

    it("summarizes releases and keeps the envelope", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-01-11T12:00:00Z"));
      mockFetch.mockResolvedValueOnce(mockJson(envelope));
      const data = payload(await tools.get("list_releases")!({ id: 9 }));
      expect(data).toMatchObject({
        total: 1,
        limit: 100,
        offset: 0,
        running_job_ids: [12],
        rules_changed: false,
      });
      const [r] = data.releases;
      expect(r).toMatchObject({
        id: 41,
        name: "The.Movie.2020.1080p.BluRay.x264-GRP",
        source_name: "Tracker A",
        protocol: "torrent",
        size: 8_000_000_000,
        seeders: 12,
        age_days: 3.5,
        outcome: "refused",
        passed: false,
        rank: 3,
        points: -20,
        needs_force: true,
        read: { resolution: 1080, source: "bluray", codec: "h264", group: "GRP" },
        refusal_reasons: ["too big for the Pick rules"],
        warnings: ["the Release gate was skipped", "waiting for a German release"],
      });
      expect(r).not.toHaveProperty("verdict");
      expect(r).not.toHaveProperty("reasons");
      expect(r).not.toHaveProperty("info_url");
    });

    it("leaves out empty reason lists and an unknown age", async () => {
      mockFetch.mockResolvedValueOnce(
        mockJson({ releases: [{ id: 1, name: "x", reasons: [], outcome: "chosen" }], total: 1 }),
      );
      const [r] = payload(await tools.get("list_releases")!({ id: 9 })).releases;
      expect(r).toEqual({ id: 1, name: "x", outcome: "chosen" });
    });

    it("returns the raw payload when detailed", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(envelope));
      const data = payload(await tools.get("list_releases")!({ id: 9, detailed: true }));
      expect(data.releases[0]).toEqual(rawRelease);
    });

    it("passes through a payload without releases", async () => {
      mockFetch.mockResolvedValueOnce(
        mockJson({ releases: [], total: 0, last_search: { found: 0 } }),
      );
      const data = payload(await tools.get("list_releases")!({ id: 9 }));
      expect(data).toEqual({ releases: [], total: 0, last_search: { found: 0 } });
    });
  });

  it("get_search_outcome reads the outcome of the title", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ empty: true, refused: true }));
    const res = await tools.get("get_search_outcome")!({ id: 9 });
    const call = callAt(mockFetch);
    expect(call.method).toBe("GET");
    expect(call.url).toBe(`${BASE}/titles/9/search-outcome`);
    expect(payload(res)).toEqual({ empty: true, refused: true });
  });

  describe("choose_release", () => {
    it("posts force and slot_id", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ release_id: 41, slot_id: 77, forced: true }));
      await tools.get("choose_release")!({ id: 41, force: true, slot_id: 77 });
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/releases/41/choose`);
      expect(call.body).toEqual({ force: true, slot_id: 77 });
    });

    it("does not force by default", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ release_id: 41 }));
      await tools.get("choose_release")!({ id: 41 });
      expect(callAt(mockFetch).body).toEqual({});
    });

    it("surfaces the needs-force reasons from a 409", async () => {
      mockFetch.mockResolvedValueOnce(
        mockError(
          409,
          JSON.stringify({
            error: "this Release failed the Pick rules (too big)",
            needs_force: true,
            reasons: ["too big"],
          }),
        ),
      );
      const res = await tools.get("choose_release")!({ id: 41 });
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain("409");
      expect(res.content[0].text).toContain("failed the Pick rules");
      expect(res.content[0].text).toContain('"needs_force":true');
      expect(res.content[0].text).toContain('"reasons":["too big"]');
    });

    it("explains the needs-force case", () => {
      const text = descriptions.get("choose_release")!;
      expect(text).toContain("409");
      expect(text).toContain("needs_force");
      expect(text).toContain("retry with force true only if they accept");
    });
  });

  describe("turn_down_release", () => {
    it("posts the reason", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ id: 41, state: "turned_down" }));
      await tools.get("turn_down_release")!({ id: 41, reason: "fake files" });
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/releases/41/turn-down`);
      expect(call.body).toEqual({ reason: "fake files" });
    });

    it("sends only what was given", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ id: 41 }));
      await tools.get("turn_down_release")!({ id: 41 });
      expect(callAt(mockFetch).body).toEqual({});
    });

    it("does not edit the shared Pick rules", () => {
      expect(schemas.get("turn_down_release")).not.toHaveProperty("block_group");
    });
  });

  describe("check_release_name", () => {
    const check = {
      name: "The.Movie.2020.1080p.BluRay.x264-GRP",
      parsed: {
        original: "The.Movie.2020.1080p.BluRay.x264-GRP",
        year: { value: 2020, conf: "sure" },
      },
      read: { resolution: 1080, source: "bluray", codec: "h264", group: "GRP" },
      title: {
        id: 9,
        name: "The Movie",
        kind: "movie",
        year: 2020,
        sure: true,
        detail: "name and year",
      },
      copies: [
        {
          version: "1080p",
          pick_rules: "HD",
          outcome: "refused",
          passed: false,
          points: -5,
          step: "hard",
          good_enough: false,
          has_file: true,
          reasons: [
            { code: "hard.size", effect: "fail", text: "too big" },
            { code: "points.total", effect: "rank", text: "Total: -5" },
          ],
        },
      ],
    };

    it("posts the name and options and reads without side effects", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(check));
      await tools.get("check_release_name")!({ name: check.name, title_id: 9 });
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/releases/name-check`);
      expect(call.body).toEqual({ name: check.name, title_id: 9 });
      expect(annotations.get("check_release_name")).toEqual({ readOnlyHint: true });
      expect(descriptions.get("check_release_name")).toContain("Nothing is stored");
    });

    it("summarizes the copies and drops the parse", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(check));
      const data = payload(await tools.get("check_release_name")!({ name: check.name }));
      expect(data).not.toHaveProperty("parsed");
      expect(data.read).toEqual(check.read);
      expect(data.title).toEqual(check.title);
      expect(data.copies).toEqual([
        {
          version: "1080p",
          pick_rules: "HD",
          outcome: "refused",
          passed: false,
          points: -5,
          step: "hard",
          good_enough: false,
          has_file: true,
          refusal_reasons: ["too big"],
        },
      ]);
    });

    it("keeps the note and a null title", async () => {
      mockFetch.mockResolvedValueOnce(
        mockJson({ name: "x", parsed: {}, title: null, copies: [], note: "no_title" }),
      );
      const data = payload(await tools.get("check_release_name")!({ name: "x" }));
      expect(data).toEqual({ name: "x", title: null, copies: [], note: "no_title" });
    });

    it("returns the full parse when detailed", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(check));
      const data = payload(
        await tools.get("check_release_name")!({ name: check.name, detailed: true }),
      );
      expect(data).toEqual(check);
    });

    it("needs a name", () => {
      const shape = z.object(schemas.get("check_release_name") as z.ZodRawShape);
      expect(shape.safeParse({}).success).toBe(false);
      expect(shape.safeParse({ name: "x" }).success).toBe(true);
    });
  });

  describe("bulk searches", () => {
    it.each([
      ["search_missing", "/search/missing"],
      ["search_better", "/search/better"],
    ])("%s posts the kind", async (name, path) => {
      mockFetch.mockResolvedValueOnce(mockJson({ job_ids: [3] }));
      const res = await tools.get(name)!({ kind: "show" });
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}${path}`);
      expect(call.body).toEqual({ kind: "show" });
      expect(payload(res)).toEqual({ job_ids: [3] });
    });

    it.each(["search_missing", "search_better"])(
      "%s searches every kind by default",
      async (name) => {
        mockFetch.mockResolvedValueOnce(mockJson({ job_ids: [3] }));
        await tools.get(name)!({});
        expect(callAt(mockFetch).body).toEqual({});
      },
    );

    it.each(["search_missing", "search_better"])("%s only accepts the three kinds", (name) => {
      const shape = z.object(schemas.get(name) as z.ZodRawShape);
      for (const kind of ["movie", "show", "artist"]) {
        expect(shape.safeParse({ kind }).success).toBe(true);
      }
      expect(shape.safeParse({ kind: "book" }).success).toBe(false);
    });

    it("run_feed_check posts without a body", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ job_ids: [8] }));
      const res = await tools.get("run_feed_check")!({});
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/search/feed-check`);
      expect(call.body).toBeUndefined();
      expect(payload(res)).toEqual({ job_ids: [8] });
    });
  });

  it("list_searches passes the limit and returns the two lists", async () => {
    const body = {
      running: [{ job_id: 1, state: "running" }],
      recent: [{ job_id: 2, outcome: "none" }],
    };
    mockFetch.mockResolvedValueOnce(mockJson(body));
    const res = await tools.get("list_searches")!({ limit: 25 });
    expect(callAt(mockFetch).url).toBe(`${BASE}/searches?limit=25`);
    expect(payload(res)).toEqual(body);
  });

  describe("held and turned down lists", () => {
    const held = {
      ...rawRelease,
      id: 50,
      state: "held",
      outcome: "held",
      passed: true,
      hold_until: "2026-01-12T00:00:00Z",
      reasons: [
        { code: "hard.language_wait", effect: "hold", text: "waiting for a German release" },
      ],
    };

    it("list_held_releases pages and summarizes", async () => {
      mockFetch.mockResolvedValueOnce(
        mockJson({ releases: [held], total: 1, limit: 10, offset: 5 }),
      );
      const data = payload(await tools.get("list_held_releases")!({ limit: 10 }));
      expect(callAt(mockFetch).url).toBe(`${BASE}/held?limit=10`);
      expect(data).toMatchObject({ total: 1, limit: 10, offset: 5 });
      expect(data.releases[0]).toMatchObject({
        id: 50,
        outcome: "held",
        hold_until: "2026-01-12T00:00:00Z",
        warnings: ["waiting for a German release"],
      });
      expect(data.releases[0]).not.toHaveProperty("verdict");
    });

    it("list_turned_down summarizes and shows the reason", async () => {
      const turned = {
        ...rawRelease,
        id: 51,
        state: "turned_down",
        reasons: [{ code: "turned_down.reason", effect: "fail", text: "turned down: fake files" }],
        turned_down_for: "S01E02",
      };
      mockFetch.mockResolvedValueOnce(
        mockJson({ releases: [turned], total: 1, limit: 50, offset: 0 }),
      );
      const data = payload(await tools.get("list_turned_down")!({}));
      expect(callAt(mockFetch).url).toBe(`${BASE}/turned-down`);
      expect(data.releases[0]).toMatchObject({
        id: 51,
        turned_down_for: "S01E02",
        refusal_reasons: ["turned down: fake files"],
      });
    });

    it.each(["list_held_releases", "list_turned_down"])(
      "%s returns raw releases when detailed",
      async (name) => {
        mockFetch.mockResolvedValueOnce(mockJson({ releases: [held], total: 1 }));
        const data = payload(await tools.get(name)!({ detailed: true }));
        expect(data.releases[0]).toEqual(held);
      },
    );

    it.each([
      ["remove_held_release", "/held/50", { id: 50 }, { removed: 1 }],
      ["remove_turned_down", "/turned-down/51", { id: 51 }, { removed: 1 }],
    ])("%s sends a DELETE", async (name, path, args, answer) => {
      mockFetch.mockResolvedValueOnce(mockJson(answer));
      const res = await tools.get(name)!(args);
      const call = callAt(mockFetch);
      expect(call.method).toBe("DELETE");
      expect(call.url).toBe(`${BASE}${path}`);
      expect(call.body).toBeUndefined();
      expect(payload(res)).toEqual(answer);
    });

    it("reports a release that is not on the list", async () => {
      mockFetch.mockResolvedValueOnce(
        mockError(404, JSON.stringify({ error: "the Release is not in that list" })),
      );
      const res = await tools.get("remove_held_release")!({ id: 99 });
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain("the Release is not in that list");
    });
  });

  describe("needs decision", () => {
    const item = {
      slot_id: 77,
      title_id: 9,
      title: "The Show",
      year: 2019,
      version: "1080p",
      versions: 1,
      kind: "show",
      why: "conflict",
      reason: "Nothing could be placed.",
      release_id: 41,
      release_name: "The.Show.S01.1080p",
      has_copy: false,
      since: "2026-01-09T00:00:00Z",
      download_id: 12,
      episode: {
        slot_id: 77,
        season: 1,
        episode: 2,
        label: "S01E02",
        name: "The Mill",
        state: "needs_a_decision",
      },
      pack_slot_ids: [77, 78],
      pack: [
        { slot_id: 77, label: "S01E02" },
        { slot_id: 78, label: "S01E03" },
        { slot_id: 79, label: "S01E04" },
      ],
      import_folder: "/downloads/The.Show.S01",
      reading: false,
    };

    it("list_needs_decision summarizes the items", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ items: [item], count: 1 }));
      const data = payload(await tools.get("list_needs_decision")!({}));
      const call = callAt(mockFetch);
      expect(call.method).toBe("GET");
      expect(call.url).toBe(`${BASE}/needs-decision`);
      expect(data.count).toBe(1);
      expect(data.items[0]).toEqual({
        slot_id: 77,
        title_id: 9,
        title: "The Show",
        year: 2019,
        version: "1080p",
        versions: 1,
        kind: "show",
        why: "conflict",
        reason: "Nothing could be placed.",
        release_id: 41,
        release_name: "The.Show.S01.1080p",
        has_copy: false,
        since: "2026-01-09T00:00:00Z",
        download_id: 12,
        pack_slot_ids: [77, 78],
        import_folder: "/downloads/The.Show.S01",
        reading: false,
        episode: "S01E02",
        episode_name: "The Mill",
        pack_episodes: 3,
      });
    });

    it("list_needs_decision returns the raw items when detailed", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ items: [item], count: 1 }));
      const data = payload(await tools.get("list_needs_decision")!({ detailed: true }));
      expect(data.items[0]).toEqual(item);
    });

    it.each(["search", "turn_down", "stop", "import"])(
      "decide_needs_decision posts %s to the slot",
      async (action) => {
        mockFetch.mockResolvedValueOnce(mockJson({ action }));
        await tools.get("decide_needs_decision")!({ id: 77, action });
        const call = callAt(mockFetch);
        expect(call.method).toBe("POST");
        expect(call.url).toBe(`${BASE}/needs-decision/77/decide`);
        expect(call.body).toEqual({ action });
      },
    );

    it("decide_needs_decision sends pack and replace", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ action: "import" }));
      await tools.get("decide_needs_decision")!({
        id: 77,
        action: "import",
        pack: false,
        replace: true,
      });
      expect(callAt(mockFetch).body).toEqual({ action: "import", pack: false, replace: true });
    });

    it("decide_needs_decision only accepts the four actions", () => {
      const shape = z.object(schemas.get("decide_needs_decision") as z.ZodRawShape);
      for (const action of ["search", "turn_down", "stop", "import"]) {
        expect(shape.safeParse({ id: 1, action }).success).toBe(true);
      }
      expect(shape.safeParse({ id: 1, action: "delete" }).success).toBe(false);
      expect(shape.safeParse({ id: 1 }).success).toBe(false);
    });

    it("says that the id is a slot id", () => {
      const shape = schemas.get("decide_needs_decision") as Record<string, z.ZodType>;
      expect(shape.id.description).toContain("slot_id");
      expect(shape.id.description).toContain("not a download id");
    });
  });

  it("annotates each tool by what it does", () => {
    const read = [
      "list_releases",
      "get_search_outcome",
      "list_release_files",
      "check_release_name",
      "list_searches",
      "list_held_releases",
      "list_turned_down",
      "list_needs_decision",
    ];
    const write = [
      "search_title",
      "choose_release",
      "turn_down_release",
      "search_missing",
      "search_better",
      "run_feed_check",
      "decide_needs_decision",
    ];
    const del = ["remove_held_release", "remove_turned_down"];
    for (const name of read) expect(annotations.get(name)).toEqual({ readOnlyHint: true });
    for (const name of write) {
      expect(annotations.get(name)).toEqual({ readOnlyHint: false, destructiveHint: false });
    }
    for (const name of del) {
      expect(annotations.get(name)).toEqual({
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
      });
    }
    expect(tools.size).toBe(read.length + write.length + del.length);
    for (const name of ["clear_held_releases", "clear_turned_down"]) {
      expect(tools.has(name), name).toBe(false);
    }
  });

  it("search_title sends words only for a list-only search", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ job_ids: [1] }));
    await tools.get("search_title")!({ id: 7, choose: false, words: "Dune 2021 2160p" });
    expect(callAt(mockFetch).body).toEqual({ choose: false, words: "Dune 2021 2160p" });

    const res = await tools.get("search_title")!({ id: 7, words: "Dune 2021" });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("choose false");
    expect(mockFetch).toHaveBeenCalledTimes(1);

    const schema = z.object(schemas.get("search_title") as z.ZodRawShape);
    expect(schema.safeParse({ id: 7, choose: false, words: "ab" }).success).toBe(false);
  });

  it("list_release_files reads the file list of a release", async () => {
    const files = { files: [{ path: "Dune/Dune.mkv", size: 123 }], total: 1 };
    mockFetch.mockResolvedValueOnce(mockJson(files));
    const res = await tools.get("list_release_files")!({ id: 88 });
    expect(callAt(mockFetch).url).toBe(`${BASE}/release-files/88`);
    expect(callAt(mockFetch).method).toBe("GET");
    expect(payload(res)).toEqual(files);
  });
});
