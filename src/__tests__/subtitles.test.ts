import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { z } from "zod";
import { registerSubtitleTools } from "../tools/subtitles.js";
import { collectTools, mockJson, mockError, stubFetch, callAt, payload } from "./helpers.js";

const { tools, schemas, descriptions, annotations } = collectTools(registerSubtitleTools);

const BASE = "http://holyarrs:6262";

const SUBTITLE = {
  ID: 41,
  CreatedAt: "2026-11-01T10:00:00Z",
  CreatedBy: { kind: "job" },
  file_id: 7,
  language: "de",
  forced: false,
  hearing_impaired: false,
  place: "beside",
  relative_path: "Movies/Alien/Alien.de.srt",
  site: "OpenSubtitles",
  site_key: "abc",
  score: 88,
  score_parts: [{ name: "title", points: 40, matched: true }],
  origin: "fetched",
  state: "present",
  tries: 1,
  sync: {},
};

describe("subtitle tools", () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = stubFetch();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("list_title_subtitles summarizes wishes, files and subtitle rows", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        wishes: [
          {
            ID: 3,
            CreatedAt: "x",
            title_id: 5,
            languages: [{ language: "de", hearing_impaired: "normal", forced: false }],
          },
        ],
        files: [
          {
            file_id: 7,
            item_id: 9,
            version_id: 2,
            version_label: "Main",
            relative_path: "Movies/Alien/Alien.mkv",
            wish: { from: "title", languages: [{ language: "de" }] },
            subtitles: [SUBTITLE],
          },
        ],
      }),
    );
    const body = payload(await tools.get("list_title_subtitles")!({ id: 5 }));
    expect(callAt(mockFetch).url).toBe(`${BASE}/api/v1/titles/5/subtitles`);
    expect(body.wishes[0]).toEqual({
      id: 3,
      title_id: 5,
      languages: [{ language: "de", hearing_impaired: "normal", forced: false }],
    });
    const file = body.files[0];
    expect(file).toMatchObject({ file_id: 7, version_label: "Main", wish: { from: "title" } });
    expect(file.subtitles[0]).toEqual({
      id: 41,
      language: "de",
      forced: false,
      hearing_impaired: false,
      place: "beside",
      state: "present",
      origin: "fetched",
      site: "OpenSubtitles",
      relative_path: "Movies/Alien/Alien.de.srt",
      score: 88,
      tries: 1,
    });
  });

  it("list_title_subtitles surfaces the music refusal", async () => {
    mockFetch.mockResolvedValueOnce(mockError(409, '{"error":"music has no subtitles"}'));
    const res = await tools.get("list_title_subtitles")!({ id: 5 });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("music has no subtitles");
  });

  it("list_missing_subtitles sends filters under the server's names and summarizes", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        missing: [
          {
            file_id: 7,
            item_id: 9,
            title_id: 5,
            title: "Severance",
            kind: "episode",
            season: 1,
            episode: 2,
            language: "de",
            forced: false,
            hearing_impaired: false,
            state: "wanted",
            tries: 3,
            next_try_at: "2026-12-01T00:00:00Z",
            extra: "dropped",
          },
        ],
        total: 41,
        titles: [{ id: 5, name: "Severance", kind: "show", count: 12 }],
      }),
    );
    const body = payload(
      await tools.get("list_missing_subtitles")!({ title_id: 5, limit: 20, offset: 40 }),
    );
    expect(callAt(mockFetch).url).toBe(
      `${BASE}/api/v1/subtitles/missing?title=5&limit=20&offset=40`,
    );
    expect(body.total).toBe(41);
    expect(body.titles).toBeUndefined();
    expect(body.missing[0]).toMatchObject({ title: "Severance", season: 1, state: "wanted" });
    expect(body.missing[0].extra).toBeUndefined();
  });

  it("search_subtitles posts the title or file id", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ queued: 1, file_ids: [7], job_ids: [100] }));
    const res = await tools.get("search_subtitles")!({ title_id: 5 });
    const call = callAt(mockFetch);
    expect(call.method).toBe("POST");
    expect(call.url).toBe(`${BASE}/api/v1/subtitles/search`);
    expect(call.body).toEqual({ title_id: 5 });
    expect(payload(res).queued).toBe(1);

    mockFetch.mockResolvedValueOnce(mockJson({ queued: 1, file_ids: [7], job_ids: [] }));
    await tools.get("search_subtitles")!({ file_id: 7 });
    expect(callAt(mockFetch, 1).body).toEqual({ file_id: 7 });
  });

  it("search_subtitles needs a title or a file", async () => {
    const res = await tools.get("search_subtitles")!({});
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("title_id or file_id");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("search_missing_subtitles posts only the given filter", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ queued: 2, file_ids: [1, 2], job_ids: [] }));
    await tools.get("search_missing_subtitles")!({ title_id: 5 });
    const call = callAt(mockFetch);
    expect(call.method).toBe("POST");
    expect(call.url).toBe(`${BASE}/api/v1/subtitles/missing/search`);
    expect(call.body).toEqual({ title_id: 5 });

    mockFetch.mockResolvedValueOnce(mockJson({ queued: 0, file_ids: [], job_ids: [] }));
    await tools.get("search_missing_subtitles")!({});
    expect(callAt(mockFetch, 1).body).toEqual({});
  });

  it("set_subtitle_wish puts the full language list for the title", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        wishes: [{ ID: 8, CreatedAt: "x", title_id: 5, languages: [{ language: "en" }] }],
      }),
    );
    const languages = [
      { language: "en", hearing_impaired: "either", forced: false },
      { language: "de", forced: true },
    ];
    const res = await tools.get("set_subtitle_wish")!({ id: 5, languages });
    const call = callAt(mockFetch);
    expect(call.method).toBe("PUT");
    expect(call.url).toBe(`${BASE}/api/v1/titles/5/subtitle-wish`);
    expect(call.body).toEqual({ languages });
    expect(payload(res).wishes[0]).toEqual({ id: 8, title_id: 5, languages: [{ language: "en" }] });
  });

  it("set_subtitle_wish accepts an empty wish", async () => {
    mockFetch.mockResolvedValue(mockJson({ wishes: [] }));
    await tools.get("set_subtitle_wish")!({ id: 5, languages: [] });
    expect(callAt(mockFetch, 0).body).toEqual({ languages: [] });
  });

  it("set_subtitle_wish inherit sends no languages", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ wishes: [] }));
    await tools.get("set_subtitle_wish")!({
      id: 5,
      inherit: true,
      languages: [{ language: "en" }],
    });
    expect(callAt(mockFetch).body).toEqual({ inherit: true });
  });

  it("set_subtitle_wish refuses to guess when neither languages nor inherit is given", async () => {
    const res = await tools.get("set_subtitle_wish")!({ id: 5 });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("inherit");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("set_subtitle_wish validates languages and hearing_impaired", () => {
    const schema = z.object(schemas.get("set_subtitle_wish") as z.ZodRawShape);
    expect(schema.safeParse({ id: 5, languages: [{ language: "en" }] }).success).toBe(true);
    expect(
      schema.safeParse({ id: 5, languages: [{ language: "en", hearing_impaired: "loud" }] })
        .success,
    ).toBe(false);
    expect(schema.safeParse({ id: 5, languages: [{ language: "e" }] }).success).toBe(false);
    const eleven = Array.from({ length: 11 }, () => ({ language: "en" }));
    expect(schema.safeParse({ id: 5, languages: eleven }).success).toBe(false);
  });

  it("sync_subtitle posts the timing fix and returns the new row", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        ...SUBTITLE,
        ID: 55,
        sync: { offset_ms: 1500, from_fps: 0, to_fps: 0, from_subtitle_id: 41 },
      }),
    );
    const res = await tools.get("sync_subtitle")!({ id: 41, offset_ms: 1500 });
    const call = callAt(mockFetch);
    expect(call.method).toBe("POST");
    expect(call.url).toBe(`${BASE}/api/v1/subtitles/41/sync`);
    expect(call.body).toEqual({ offset_ms: 1500 });
    const body = payload(res);
    expect(body.id).toBe(55);
    expect(body.sync.from_subtitle_id).toBe(41);
    expect(body.ID).toBeUndefined();
  });

  it("sync_subtitle limits the offset like the server", () => {
    const schema = z.object(schemas.get("sync_subtitle") as z.ZodRawShape);
    expect(schema.safeParse({ id: 1, offset_ms: -600000 }).success).toBe(true);
    expect(schema.safeParse({ id: 1, offset_ms: 600001 }).success).toBe(false);
    expect(schema.safeParse({ id: 1, offset_ms: 1.5 }).success).toBe(false);
    expect(schema.safeParse({ id: 1, from_fps: 0.5, to_fps: 25 }).success).toBe(false);
    expect(
      schema.safeParse({ id: 1, breaks: [{ from_ms: 600000, offset_ms: 3600001 }] }).success,
    ).toBe(false);
    expect(schema.safeParse({ id: 1, breaks: [] }).success).toBe(false);
  });

  it("sync_subtitle sends breaks and a frame rate change as given", async () => {
    mockFetch.mockResolvedValue(mockJson({ ...SUBTITLE, ID: 56 }));
    const breaks = [{ from_ms: 600000, offset_ms: 4500 }];
    await tools.get("sync_subtitle")!({ id: 41, offset_ms: 1500, breaks });
    expect(callAt(mockFetch).body).toEqual({ offset_ms: 1500, breaks });
    await tools.get("sync_subtitle")!({ id: 41, from_fps: 25, to_fps: 23.976 });
    expect(callAt(mockFetch, 1).body).toEqual({ from_fps: 25, to_fps: 23.976 });
  });

  it("sync_subtitle refuses an empty fix or half a frame rate change", async () => {
    for (const args of [{ id: 41 }, { id: 41, from_fps: 25 }]) {
      const res = await tools.get("sync_subtitle")!(args);
      expect(res.isError).toBe(true);
    }
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("run_subtitle_clean picks the route by its one target", async () => {
    mockFetch.mockResolvedValue(mockJson({ changed: 1 }));
    await tools.get("run_subtitle_clean")!({ subtitle_id: 41 });
    await tools.get("run_subtitle_clean")!({ title_id: 7, found: true });
    await tools.get("run_subtitle_clean")!({ all: true });
    expect(callAt(mockFetch, 0).url).toBe(`${BASE}/api/v1/subtitles/41/clean`);
    expect(callAt(mockFetch, 1).url).toBe(`${BASE}/api/v1/titles/7/subtitles/clean?found=true`);
    expect(callAt(mockFetch, 2).url).toBe(`${BASE}/api/v1/subtitles/clean`);
    expect(callAt(mockFetch, 2).method).toBe("POST");
  });

  it("run_subtitle_clean needs exactly one target", async () => {
    for (const args of [{}, { all: false }, { subtitle_id: 41, title_id: 7 }, { found: true }]) {
      const res = await tools.get("run_subtitle_clean")!(args);
      expect(res.isError).toBe(true);
    }
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("sync_subtitle surfaces a refusal for a file that was already there", async () => {
    mockFetch.mockResolvedValueOnce(
      mockError(
        409,
        '{"error":"a subtitle file HolyArrs did not save is at that name; it is left alone"}',
      ),
    );
    const res = await tools.get("sync_subtitle")!({ id: 41, offset_ms: 100 });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("409");
    expect(res.content[0].text).toContain("left alone");
  });

  it("turn_down_subtitle posts an empty body and is marked destructive", async () => {
    mockFetch.mockResolvedValueOnce({
      ...mockJson({}),
      status: 204,
      text: () => Promise.resolve(""),
    });
    const res = await tools.get("turn_down_subtitle")!({ id: 41 });
    const call = callAt(mockFetch);
    expect(call.method).toBe("POST");
    expect(call.url).toBe(`${BASE}/api/v1/subtitles/41/turn-down`);
    expect(call.body).toEqual({});
    expect(payload(res)).toEqual({ success: true });
    expect(annotations.get("turn_down_subtitle")).toMatchObject({ destructiveHint: true });
    expect(descriptions.get("turn_down_subtitle")).toContain("holding folder");
  });

  it("list_subtitle_languages returns the languages as they come", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ languages: [{ code: "en", name: "English" }] }));
    const body = payload(await tools.get("list_subtitle_languages")!({}));
    expect(callAt(mockFetch).url).toBe(`${BASE}/api/v1/subtitles/languages`);
    expect(body.languages[0]).toEqual({ code: "en", name: "English" });
  });

  it("list_subtitle_sites summarizes and never carries account details", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        sites: [
          {
            ID: 2,
            CreatedAt: "x",
            name: "Podnapisi",
            kind: "podnapisi",
            url: "https://www.podnapisi.net",
            state: "paused",
            pause_reason: "rate_limited",
            paused_until: "2026-11-27T21:00:00Z",
            failures: 2,
            limits: { gap_ms: 1000, per_window: 60, window_seconds: 3600, downloads_per_day: 0 },
            downloads_today: 4,
            downloads_reset_at: "2026-11-28T00:00:00Z",
            allow_local_network: false,
            priority: 25,
            machine_made: false,
            has_account: true,
          },
        ],
      }),
    );
    const body = payload(await tools.get("list_subtitle_sites")!({}));
    expect(callAt(mockFetch).url).toBe(`${BASE}/api/v1/subtitle-sites`);
    expect(body.sites[0]).toMatchObject({
      id: 2,
      name: "Podnapisi",
      state: "paused",
      pause_reason: "rate_limited",
      has_account: true,
    });
    expect(body.sites[0].ID).toBeUndefined();
    expect(body.sites[0].CreatedAt).toBeUndefined();
    expect(body.sites[0].downloads_reset_at).toBeUndefined();
  });

  it("test_subtitle_site posts to the site's test route", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        ok: true,
        message: "The site answered: 12 subtitles for a test title.",
        found: 12,
      }),
    );
    const res = await tools.get("test_subtitle_site")!({ id: 2 });
    const call = callAt(mockFetch);
    expect(call.method).toBe("POST");
    expect(call.url).toBe(`${BASE}/api/v1/subtitle-sites/2/test`);
    expect(call.body).toBeUndefined();
    expect(payload(res)).toMatchObject({ ok: true, found: 12 });
  });

  it("offers no tool that creates, changes or removes a subtitle site", () => {
    expect([...tools.keys()].sort()).toEqual([
      "list_missing_subtitles",
      "list_subtitle_languages",
      "list_subtitle_sites",
      "list_title_subtitles",
      "run_subtitle_clean",
      "search_missing_subtitles",
      "search_subtitles",
      "set_subtitle_wish",
      "sync_subtitle",
      "test_subtitle_site",
      "turn_down_subtitle",
    ]);
  });

  it("path ids reject anything but positive integers", () => {
    for (const name of [
      "list_title_subtitles",
      "set_subtitle_wish",
      "sync_subtitle",
      "turn_down_subtitle",
      "test_subtitle_site",
    ]) {
      const schema = z.object(schemas.get(name) as z.ZodRawShape).pick({ id: true });
      for (const bad of ["../1", "1/2", 0, -1, 1.5]) {
        expect(schema.safeParse({ id: bad }).success, name).toBe(false);
      }
    }
  });
});
