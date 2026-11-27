import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { z } from "zod";
import { registerRequestTools } from "../tools/requests.js";
import { collectTools, mockJson, mockError, stubFetch, callAt, payload } from "./helpers.js";

const { tools, schemas, descriptions, annotations } = collectTools(registerRequestTools);

const BASE = "http://holyarrs:6262/api/v1";

const ASK = {
  id: 7,
  kind: "show",
  tmdb_id: "1399",
  ref: "tmdb:1399",
  seasons: [1, 2],
  season_words: "seasons 1 and 2",
  episodes: [],
  future_only: false,
  four_k: false,
  quality: "standard",
  quality_name: "",
  albums: [],
  name: "Severance",
  year: 2022,
  poster: "/api/v1/artwork/x",
  state: "turned_down",
  state_label: "Turned down",
  asked_by: { id: 2, name: "anna" },
  asked_at: "2026-11-01T10:00:00Z",
  people: [{ id: 2, name: "anna", asked_at: "2026-11-01T10:00:00Z" }],
  decided_by: { id: 1, name: "owner", display_name: "Boss" },
  decided_at: "2026-11-02T10:00:00Z",
  note: "Already on a service",
  auto_approved: false,
  mine: false,
};

function shape(name: string) {
  return z.object(schemas.get(name) as z.ZodRawShape);
}

describe("request tools", () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = stubFetch();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("list_requests asks for the default page and summarizes the asks", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        asks: [ASK],
        counts: { pending: 1, processing: 2, done: 3, failed: 0 },
        total: 6,
      }),
    );
    const res = await tools.get("list_requests")!({});
    const call = callAt(mockFetch);
    expect(call.url).toBe(`${BASE}/asks`);
    expect(call.method).toBe("GET");
    const body = payload(res);
    expect(body.counts).toEqual({ pending: 1, processing: 2, done: 3, failed: 0 });
    expect(body.total).toBe(6);
    expect(body.asks[0]).toEqual({
      id: 7,
      kind: "show",
      name: "Severance",
      year: 2022,
      ref: "tmdb:1399",
      state: "turned_down",
      state_label: "Turned down",
      season_words: "seasons 1 and 2",
      quality: "standard",
      asked_by: "anna",
      asked_at: "2026-11-01T10:00:00Z",
      decided_by: "owner",
      note: "Already on a service",
      mine: false,
    });
  });

  it("list_requests forwards its filters and paging", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ asks: [], counts: {}, total: 0 }));
    await tools.get("list_requests")!({
      mine: true,
      state: "asked",
      kind: "artist",
      limit: 20,
      offset: 40,
    });
    expect(callAt(mockFetch).url).toBe(
      `${BASE}/asks?mine=1&state=asked&kind=artist&limit=20&offset=40`,
    );

    mockFetch.mockResolvedValueOnce(mockJson({ asks: [], counts: {}, total: 0 }));
    await tools.get("list_requests")!({ mine: false });
    expect(callAt(mockFetch, 1).url).toBe(`${BASE}/asks`);
  });

  it("list_requests keeps albums, problems and the title id of an artist ask", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        asks: [
          {
            id: 9,
            kind: "artist",
            name: "Portishead",
            state: "approved",
            state_label: "Approved",
            album_words: "every album",
            title_id: 31,
            problem: "It was deleted from the Library after it was approved.",
            asked_by: { id: 3, name: "ben" },
            albums: [],
          },
        ],
        counts: {},
        total: 1,
      }),
    );
    const ask = payload(await tools.get("list_requests")!({})).asks[0];
    expect(ask).toMatchObject({
      album_words: "every album",
      title_id: 31,
      problem: "It was deleted from the Library after it was approved.",
      asked_by: "ben",
    });
    expect(ask.albums).toBeUndefined();
    expect(ask.decided_by).toBeUndefined();
  });

  it("list_requests can return the full asks", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ asks: [ASK], counts: {}, total: 1 }));
    const body = payload(await tools.get("list_requests")!({ detailed: true }));
    expect(body.asks[0].people).toHaveLength(1);
    expect(body.asks[0].asked_by).toEqual({ id: 2, name: "anna" });
  });

  it("get_request returns the full ask", async () => {
    mockFetch.mockResolvedValueOnce(mockJson(ASK));
    const res = await tools.get("get_request")!({ id: 7 });
    expect(callAt(mockFetch).url).toBe(`${BASE}/asks/7`);
    expect(payload(res).people).toHaveLength(1);
  });

  it("create_request posts a movie with only the given fields", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ ask: ASK, joined: false, already: false }, 201));
    const res = await tools.get("create_request")!({ id: "tmdb:693134" });
    const call = callAt(mockFetch);
    expect(call.method).toBe("POST");
    expect(call.url).toBe(`${BASE}/asks`);
    expect(call.body).toEqual({ id: "tmdb:693134" });
    expect(payload(res).ask.id).toBe(7);
  });

  it("create_request passes show and artist choices through", async () => {
    mockFetch
      .mockResolvedValueOnce(mockJson({ ask: ASK }, 201))
      .mockResolvedValueOnce(mockJson({ ask: ASK }, 201))
      .mockResolvedValueOnce(mockJson({ ask: ASK }, 201));
    await tools.get("create_request")!({
      id: "tvdb:81189",
      kind: "show",
      seasons: [1, 3],
      episodes: [{ season: 2, episodes: [1, 2, 5] }],
      follow: false,
      four_k: true,
      quality: "4k",
    });
    expect(callAt(mockFetch).body).toEqual({
      id: "tvdb:81189",
      kind: "show",
      seasons: [1, 3],
      episodes: [{ season: 2, episodes: [1, 2, 5] }],
      follow: false,
      four_k: true,
      quality: "4k",
    });

    await tools.get("create_request")!({ id: "imdb:tt0903747", kind: "show", future_only: true });
    expect(callAt(mockFetch, 1).body).toEqual({
      id: "imdb:tt0903747",
      kind: "show",
      future_only: true,
    });

    await tools.get("create_request")!({
      id: "mbid:8f6bd1e4-fbe1-4f50-aa9b-94c450ec0f11",
      kind: "artist",
      albums: ["0b7a2e0e-5a45-4d0e-9d36-5d3e2d0b1e1a"],
    });
    expect(callAt(mockFetch, 2).body).toEqual({
      id: "mbid:8f6bd1e4-fbe1-4f50-aa9b-94c450ec0f11",
      kind: "artist",
      albums: ["0b7a2e0e-5a45-4d0e-9d36-5d3e2d0b1e1a"],
    });
  });

  it("create_request reports a title already in the Library with its id", async () => {
    mockFetch.mockResolvedValueOnce(
      mockError(
        409,
        JSON.stringify({ error: "already in the Library", title_id: 12, ready: true }),
      ),
    );
    const res = await tools.get("create_request")!({ id: "tmdb:603" });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("409");
    expect(res.content[0].text).toContain("already in the Library");
    expect(res.content[0].text).toContain('"title_id":12');
  });

  it("create_request only accepts ids shaped source:value", () => {
    const schema = shape("create_request");
    expect(schema.safeParse({ id: "tmdb:603" }).success).toBe(true);
    expect(schema.safeParse({ id: "imdb:tt0903747", kind: "show" }).success).toBe(true);
    for (const bad of ["603", "tmdb:", "foo:1", "tmdb:1/../x", "tmdb:1 2", ""]) {
      expect(schema.safeParse({ id: bad }).success, bad).toBe(false);
    }
    expect(schema.safeParse({ id: "tmdb:1", kind: "album" }).success).toBe(false);
  });

  it("approve_request with no choices posts an empty body", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ ask: ASK }));
    const res = await tools.get("approve_request")!({ id: 7 });
    const call = callAt(mockFetch);
    expect(call.method).toBe("POST");
    expect(call.url).toBe(`${BASE}/asks/7/approve`);
    expect(call.body).toEqual({});
    expect(payload(res).ask.id).toBe(7);
  });

  it("approve_request sends the chosen folder, rules and partial picks", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({ ask: ASK, notice: "The quality you picked was not used" }),
    );
    const res = await tools.get("approve_request")!({
      id: 7,
      note: "Enjoy",
      library_folder_id: 3,
      pick_rules_id: 2,
      quality: "4k",
      audio_languages: ["en", "ja"],
      seasons: [1],
      episodes: [{ season: 2, episodes: [4] }],
      albums: ["0b7a2e0e-5a45-4d0e-9d36-5d3e2d0b1e1a"],
      songs: [{ album: "0b7a2e0e-5a45-4d0e-9d36-5d3e2d0b1e1a", recordings: ["r1", "r2"] }],
    });
    expect(callAt(mockFetch).body).toEqual({
      note: "Enjoy",
      library_folder_id: 3,
      pick_rules_id: 2,
      quality: "4k",
      audio_languages: ["en", "ja"],
      seasons: [1],
      episodes: [{ season: 2, episodes: [4] }],
      albums: ["0b7a2e0e-5a45-4d0e-9d36-5d3e2d0b1e1a"],
      songs: [{ album: "0b7a2e0e-5a45-4d0e-9d36-5d3e2d0b1e1a", recordings: ["r1", "r2"] }],
    });
    expect(payload(res).notice).toContain("not used");
  });

  it("approve_request limits the note to 500 characters", () => {
    const schema = shape("approve_request");
    expect(schema.safeParse({ id: 1, note: "x".repeat(500) }).success).toBe(true);
    expect(schema.safeParse({ id: 1, note: "x".repeat(501) }).success).toBe(false);
  });

  it("turn_down_request posts the note, or an empty body without one", async () => {
    mockFetch
      .mockResolvedValueOnce(mockJson({ ask: ASK }))
      .mockResolvedValueOnce(mockJson({ ask: ASK }));
    await tools.get("turn_down_request")!({ id: 7, note: "Already on Netflix" });
    expect(callAt(mockFetch).method).toBe("POST");
    expect(callAt(mockFetch).url).toBe(`${BASE}/asks/7/turn-down`);
    expect(callAt(mockFetch).body).toEqual({ note: "Already on Netflix" });

    await tools.get("turn_down_request")!({ id: 8 });
    expect(callAt(mockFetch, 1).body).toEqual({});
  });

  it("delete_request sends DELETE and reports success on 204", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 204,
      statusText: "No Content",
      headers: new Headers(),
      text: () => Promise.resolve(""),
    });
    const res = await tools.get("delete_request")!({ id: 7 });
    const call = callAt(mockFetch);
    expect(call.method).toBe("DELETE");
    expect(call.url).toBe(`${BASE}/asks/7`);
    expect(call.body).toBeUndefined();
    expect(payload(res)).toEqual({ success: true });
  });

  it("remove_requests removes exactly the ids sent", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ removed: 2 }));
    const res = await tools.get("remove_requests")!({ ids: [4, 5] });
    const call = callAt(mockFetch);
    expect(call.method).toBe("POST");
    expect(call.url).toBe(`${BASE}/asks/remove`);
    expect(call.body).toEqual({ ids: [4, 5] });
    expect(payload(res)).toEqual({ removed: 2 });
  });

  it("remove_requests passes filters, only and failed_downloads", async () => {
    mockFetch
      .mockResolvedValueOnce(mockJson({ removed: 9 }))
      .mockResolvedValueOnce(mockJson({ removed: 1 }))
      .mockResolvedValueOnce(mockJson({ removed: 3 }));
    await tools.get("remove_requests")!({ filter: "finished" });
    expect(callAt(mockFetch).body).toEqual({ filter: "finished" });

    await tools.get("remove_requests")!({ ids: [4, 5], only: "failed" });
    expect(callAt(mockFetch, 1).body).toEqual({ ids: [4, 5], only: "failed" });

    await tools.get("remove_requests")!({ filter: "failed", ids: [4], failed_downloads: [8, 9] });
    expect(callAt(mockFetch, 2).body).toEqual({
      filter: "failed",
      ids: [4],
      failed_downloads: [8, 9],
    });
  });

  it("remove_requests refuses to send nothing", async () => {
    for (const args of [{}, { ids: [] }, { only: "failed" }, { failed_downloads: [3] }]) {
      const res = await tools.get("remove_requests")!(args);
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain("Send ids, or a filter");
    }
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("remove_requests validates its ids and filter", () => {
    const schema = shape("remove_requests");
    expect(schema.safeParse({ ids: [1, 2], filter: "failed" }).success).toBe(true);
    expect(schema.safeParse({ ids: [0] }).success).toBe(false);
    expect(schema.safeParse({ ids: ["1"] }).success).toBe(false);
    expect(schema.safeParse({ filter: "all" }).success).toBe(false);
  });

  it("describes what remove_requests removes and what it leaves", () => {
    const text = descriptions.get("remove_requests")!;
    expect(text).toContain("DESTRUCTIVE");
    expect(text).toContain("EVERY matching request");
    expect(text).toContain("titles, files, downloads and follows stay");
  });

  it("get_request_limits returns the limits as they are", async () => {
    const limits = { no_limit: false, movies: { per_week: 5, used: 2, left: 3 } };
    mockFetch.mockResolvedValueOnce(mockJson(limits));
    const res = await tools.get("get_request_limits")!({});
    expect(callAt(mockFetch).url).toBe(`${BASE}/asks/limit`);
    expect(payload(res)).toEqual(limits);
  });

  it("get_asked_by repeats title_id for each title", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({ titles: { "12": { askers: [{ id: 2, name: "anna", me: true }] } } }),
    );
    const res = await tools.get("get_asked_by")!({ title_ids: [12, 30] });
    expect(callAt(mockFetch).url).toBe(`${BASE}/asked-by?title_id=12&title_id=30`);
    expect(payload(res).titles["12"].askers[0].name).toBe("anna");
  });

  it("get_asked_by needs at least one positive id and caps the list", () => {
    const schema = shape("get_asked_by");
    expect(schema.safeParse({ title_ids: [] }).success).toBe(false);
    expect(schema.safeParse({ title_ids: [0] }).success).toBe(false);
    expect(
      schema.safeParse({ title_ids: Array.from({ length: 201 }, (_, i) => i + 1) }).success,
    ).toBe(false);
  });

  describe("reports", () => {
    const REPORT = {
      id: 3,
      created_at: "2026-11-05T08:00:00Z",
      title_id: 12,
      title_name: "Severance",
      title_kind: "show",
      year: 2022,
      poster: "/api/v1/artwork/p",
      season: 2,
      episode: 3,
      where: "S02E03",
      kind: "subtitles",
      kind_label: "Subtitles",
      note: "Out of sync",
      state: "fixed",
      state_label: "Fixed",
      made_by: { id: 2, name: "anna" },
      closed_by: { id: 1, name: "owner" },
      closed_at: "2026-11-06T08:00:00Z",
      reply: "Replaced the file",
      mine: true,
    };

    it("list_reports summarizes and keeps the open count", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ open: 4, reports: [REPORT] }));
      const res = await tools.get("list_reports")!({});
      expect(callAt(mockFetch).url).toBe(`${BASE}/reports`);
      const body = payload(res);
      expect(body.open).toBe(4);
      expect(body.reports[0]).toEqual({
        id: 3,
        created_at: "2026-11-05T08:00:00Z",
        title_id: 12,
        title_name: "Severance",
        title_kind: "show",
        year: 2022,
        where: "S02E03",
        kind: "subtitles",
        note: "Out of sync",
        state: "fixed",
        closed_at: "2026-11-06T08:00:00Z",
        reply: "Replaced the file",
        mine: true,
        made_by: "anna",
        closed_by: "owner",
      });
    });

    it("list_reports forwards its filters and can return everything", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ open: 1, reports: [REPORT] }));
      const res = await tools.get("list_reports")!({
        state: "open",
        title_id: 12,
        mine: true,
        limit: 10,
        detailed: true,
      });
      expect(callAt(mockFetch).url).toBe(`${BASE}/reports?state=open&title_id=12&mine=1&limit=10`);
      expect(payload(res).reports[0].poster).toBe("/api/v1/artwork/p");
    });

    it("create_report posts only the given fields", async () => {
      mockFetch
        .mockResolvedValueOnce(mockJson({ report: REPORT }, 201))
        .mockResolvedValueOnce(mockJson({ report: REPORT }, 201));
      await tools.get("create_report")!({ title_id: 12, kind: "wont_play" });
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/reports`);
      expect(call.body).toEqual({ title_id: 12, kind: "wont_play" });

      await tools.get("create_report")!({
        title_id: 12,
        kind: "subtitles",
        note: "Out of sync",
        season: 2,
        item_id: 55,
        album_id: 6,
        version_id: 9,
      });
      expect(callAt(mockFetch, 1).body).toEqual({
        title_id: 12,
        kind: "subtitles",
        note: "Out of sync",
        season: 2,
        item_id: 55,
        album_id: 6,
        version_id: 9,
      });
    });

    it("create_report only accepts the known kinds", () => {
      const schema = shape("create_report");
      expect(schema.safeParse({ title_id: 1, kind: "picture" }).success).toBe(true);
      expect(schema.safeParse({ title_id: 1, kind: "audio" }).success).toBe(false);
      expect(schema.safeParse({ title_id: 1, kind: "other", note: "x".repeat(501) }).success).toBe(
        false,
      );
    });

    it("fix_report posts the reply, or an empty body", async () => {
      mockFetch
        .mockResolvedValueOnce(mockJson({ report: REPORT }))
        .mockResolvedValueOnce(mockJson({ report: REPORT }));
      await tools.get("fix_report")!({ id: 3, reply: "Replaced the file" });
      expect(callAt(mockFetch).method).toBe("POST");
      expect(callAt(mockFetch).url).toBe(`${BASE}/reports/3/fix`);
      expect(callAt(mockFetch).body).toEqual({ reply: "Replaced the file" });

      await tools.get("fix_report")!({ id: 4 });
      expect(callAt(mockFetch, 1).body).toEqual({});
    });

    it("reopen_report posts without a body", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ report: { ...REPORT, state: "open" } }));
      const res = await tools.get("reopen_report")!({ id: 3 });
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/reports/3/reopen`);
      expect(call.body).toBeUndefined();
      expect(payload(res).report.state).toBe("open");
    });

    it("surfaces a refusal as an error", async () => {
      mockFetch.mockResolvedValueOnce(
        mockError(409, JSON.stringify({ error: "this report is already fixed" })),
      );
      const res = await tools.get("fix_report")!({ id: 3 });
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain("409");
      expect(res.content[0].text).toContain("already fixed");
    });
  });

  describe("never-add", () => {
    const ENTRY = {
      id: 2,
      kind: "movie",
      ids: { tmdb: "603" },
      name: "The Matrix",
      reason: "seen it",
      created_at: "2026-11-01T00:00:00Z",
    };

    it("list_never_add returns the list", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ never_add: [ENTRY] }));
      const res = await tools.get("list_never_add")!({});
      expect(callAt(mockFetch).url).toBe(`${BASE}/never-add`);
      expect(payload(res).never_add[0].name).toBe("The Matrix");
    });

    it("add_never_add sends the TMDB id as a string", async () => {
      mockFetch
        .mockResolvedValueOnce(mockJson(ENTRY, 201))
        .mockResolvedValueOnce(mockJson(ENTRY, 201));
      await tools.get("add_never_add")!({ tmdb_id: "603", name: "The Matrix", reason: "seen it" });
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/never-add`);
      expect(call.body).toEqual({ tmdb_id: "603", name: "The Matrix", reason: "seen it" });

      await tools.get("add_never_add")!({ tmdb_id: "1399", name: "Game of Thrones", kind: "show" });
      expect(callAt(mockFetch, 1).body).toEqual({
        tmdb_id: "1399",
        name: "Game of Thrones",
        kind: "show",
      });
    });

    it("add_never_add rejects ids that are not digits", () => {
      const schema = shape("add_never_add");
      expect(schema.safeParse({ tmdb_id: "603", name: "x" }).success).toBe(true);
      for (const bad of [603, "tmdb:603", "6 3", "", "1".repeat(13)]) {
        expect(schema.safeParse({ tmdb_id: bad, name: "x" }).success, String(bad)).toBe(false);
      }
      expect(schema.safeParse({ tmdb_id: "603", name: "" }).success).toBe(false);
    });

    it("remove_never_add deletes the entry", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 204,
        statusText: "No Content",
        headers: new Headers(),
        text: () => Promise.resolve(""),
      });
      const res = await tools.get("remove_never_add")!({ id: 2 });
      const call = callAt(mockFetch);
      expect(call.method).toBe("DELETE");
      expect(call.url).toBe(`${BASE}/never-add/2`);
      expect(payload(res)).toEqual({ success: true });
    });
  });

  describe("follows", () => {
    it("list_follows summarizes the follows", async () => {
      mockFetch.mockResolvedValueOnce(
        mockJson({
          follows: [
            {
              title_id: 12,
              kind: "show",
              name: "Severance",
              year: 2022,
              followed_at: "2026-11-01T00:00:00Z",
              unfollow: "/api/v1/titles/12/follow",
            },
            {
              title_id: 0,
              kind: "movie",
              name: "",
              followed_at: "2026-11-02T00:00:00Z",
              tmdb_id: "603",
              unfollow: "/api/v1/metadata/movie/603/follow",
            },
          ],
        }),
      );
      const res = await tools.get("list_follows")!({});
      expect(callAt(mockFetch).url).toBe(`${BASE}/my/follows`);
      const follows = payload(res).follows;
      expect(follows[0]).toEqual({
        title_id: 12,
        kind: "show",
        name: "Severance",
        year: 2022,
        followed_at: "2026-11-01T00:00:00Z",
      });
      expect(follows[1].tmdb_id).toBe("603");
      expect(follows[1].unfollow).toBeUndefined();
    });

    it("list_follows can return the raw follows", async () => {
      mockFetch.mockResolvedValueOnce(
        mockJson({
          follows: [{ title_id: 12, kind: "show", unfollow: "/api/v1/titles/12/follow" }],
        }),
      );
      const res = await tools.get("list_follows")!({ detailed: true });
      expect(payload(res).follows[0].unfollow).toBe("/api/v1/titles/12/follow");
    });

    it("follow_title and unfollow_title use PUT and DELETE on the follow route", async () => {
      mockFetch
        .mockResolvedValueOnce(mockJson({ title_id: 12, following: true }))
        .mockResolvedValueOnce(mockJson({ title_id: 12, following: false }));
      const on = await tools.get("follow_title")!({ id: 12 });
      expect(callAt(mockFetch).method).toBe("PUT");
      expect(callAt(mockFetch).url).toBe(`${BASE}/titles/12/follow`);
      expect(callAt(mockFetch).body).toBeUndefined();
      expect(payload(on).following).toBe(true);

      const off = await tools.get("unfollow_title")!({ id: 12 });
      expect(callAt(mockFetch, 1).method).toBe("DELETE");
      expect(callAt(mockFetch, 1).url).toBe(`${BASE}/titles/12/follow`);
      expect(payload(off).following).toBe(false);
    });
  });

  it("returns API errors as error results", async () => {
    mockFetch.mockResolvedValueOnce(mockError(404, JSON.stringify({ error: "no such ask" })));
    const res = await tools.get("approve_request")!({ id: 99 });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("404");
    expect(res.content[0].text).toContain("no such ask");
  });

  it("names HolyArrs' own word for requests in the descriptions", () => {
    for (const name of ["list_requests", "get_request", "create_request", "approve_request"]) {
      expect(descriptions.get(name), name).toMatch(/\bask/);
    }
  });

  it("marks what is destructive and what is only a write", () => {
    expect(annotations.get("remove_requests")).toMatchObject({ destructiveHint: true });
    expect(annotations.get("remove_requests")!.idempotentHint).toBeUndefined();
    expect(annotations.get("delete_request")).toMatchObject({
      destructiveHint: true,
      idempotentHint: true,
    });
    expect(annotations.get("remove_never_add")).toMatchObject({ destructiveHint: true });
    for (const name of [
      "create_request",
      "approve_request",
      "turn_down_request",
      "create_report",
      "fix_report",
      "reopen_report",
      "add_never_add",
    ]) {
      expect(annotations.get(name), name).toMatchObject({
        readOnlyHint: false,
        destructiveHint: false,
      });
    }
    for (const name of ["follow_title", "unfollow_title"]) {
      expect(annotations.get(name), name).toMatchObject({
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
      });
    }
    for (const name of [
      "list_requests",
      "get_request",
      "get_request_limits",
      "get_asked_by",
      "list_reports",
      "list_never_add",
      "list_follows",
    ]) {
      expect(annotations.get(name), name).toEqual({ readOnlyHint: true });
    }
  });
});
