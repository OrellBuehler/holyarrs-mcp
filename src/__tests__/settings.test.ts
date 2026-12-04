import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { z } from "zod";
import { registerSettingsTools } from "../tools/settings.js";
import { collectTools, mockJson, mockError, stubFetch, callAt, payload } from "./helpers.js";

const { tools, schemas, descriptions, annotations } = collectTools(registerSettingsTools);
const BASE = "http://holyarrs:6262/api/v1/settings";

const sections: [string, string][] = [
  ["naming", "naming"],
  ["files", "files"],
  ["title_defaults", "title-defaults"],
  ["release_gate", "release-gate"],
  ["search", "search"],
  ["show", "shows"],
  ["music", "music"],
  ["subtitle", "subtitles"],
  ["downloader", "downloaders"],
  ["request", "asks"],
  ["health", "health"],
  ["side_files", "side-files"],
];
const merging = ["release_gate", "downloader", "health", "side_files"];
const partial = sections.filter(([name]) => !merging.includes(name));

describe("settings tools", () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = stubFetch();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("has get_settings, update_settings, the status, the naming preview and the music apply", () => {
    expect([...tools.keys()].sort()).toEqual([
      "get_settings",
      "get_settings_status",
      "preview_naming",
      "sync_music_settings",
      "update_settings",
    ]);
    expect(annotations.get("get_settings")).toEqual({ readOnlyHint: true });
    expect(annotations.get("update_settings")).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    });
  });

  it("only offers the twelve sections, leaving out the ones that hold keys, tokens or switches", () => {
    const shape = z.object(schemas.get("get_settings") as z.ZodRawShape);
    for (const [name] of sections) {
      expect(shape.safeParse({ section: name }).success, name).toBe(true);
    }
    for (const name of [
      "ai",
      "metadata",
      "trakt_key",
      "mdblist_key",
      "proxy",
      "old_app_api",
      "url_base",
      "hands_off",
      "default_tracks",
      "plex_labels",
      "watch_history",
      "import_folders",
      "translator",
      "ui",
      "../x",
      "naming/example",
    ]) {
      expect(shape.safeParse({ section: name }).success, name).toBe(false);
    }
  });

  it.each(sections)("get_settings reads /settings/%s", async (name, path) => {
    mockFetch.mockResolvedValueOnce(mockJson({ some: "value" }));
    const res = await tools.get("get_settings")!({ section: name });
    const call = callAt(mockFetch);
    expect(call.method).toBe("GET");
    expect(call.url).toBe(`${BASE}/${path}`);
    expect(payload(res)).toEqual({ some: "value" });
  });

  it.each(partial)(
    "update_settings %s sends the given fields in one PUT without reading first",
    async (name, path) => {
      mockFetch.mockResolvedValueOnce(mockJson({ saved: true }));
      const res = await tools.get("update_settings")!({
        section: name,
        settings: { some_field: 5, flag: false, list: ["a"], nested: { x: 1 } },
      });
      expect(mockFetch).toHaveBeenCalledTimes(1);
      const call = callAt(mockFetch);
      expect(call.method).toBe("PUT");
      expect(call.url).toBe(`${BASE}/${path}`);
      expect(call.body).toEqual({ some_field: 5, flag: false, list: ["a"], nested: { x: 1 } });
      expect(payload(res)).toEqual({ saved: true });
    },
  );

  it("update_settings title_defaults sends only the nested fields given", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({}));
    await tools.get("update_settings")!({
      section: "title_defaults",
      settings: { movie: { pick_rules_id: 2 } },
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(callAt(mockFetch).url).toBe(`${BASE}/title-defaults`);
    expect(callAt(mockFetch).body).toEqual({ movie: { pick_rules_id: 2 } });
  });

  it("update_settings subtitle passes a clean map through whole", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({}));
    const clean = { "*": { ads: true }, de: { hi: true, caps: false } };
    await tools.get("update_settings")!({
      section: "subtitle",
      settings: { languages: ["de"], clean },
    });
    expect(callAt(mockFetch).body).toEqual({ languages: ["de"], clean });
  });

  it("update_settings naming returns the server's envelope", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        naming: { file_pattern: "{title}" },
        words: { title: "name" },
        example: "Dune.mkv",
      }),
    );
    const res = await tools.get("update_settings")!({
      section: "naming",
      settings: { file_pattern: "{title}" },
    });
    expect(callAt(mockFetch).body).toEqual({ file_pattern: "{title}" });
    expect(payload(res).example).toBe("Dune.mkv");
  });

  describe("sections the server replaces", () => {
    it("release_gate reads, merges the given fields and puts the whole section", async () => {
      mockFetch
        .mockResolvedValueOnce(
          mockJson({
            release_gate: "released",
            gate_delay_days: 0,
            bulk_search_respects_gate: true,
          }),
        )
        .mockResolvedValueOnce(mockJson({}));
      await tools.get("update_settings")!({
        section: "release_gate",
        settings: { gate_delay_days: 7 },
      });
      expect(callAt(mockFetch, 0).method).toBe("GET");
      expect(callAt(mockFetch, 0).url).toBe(`${BASE}/release-gate`);
      const put = callAt(mockFetch, 1);
      expect(put.method).toBe("PUT");
      expect(put.url).toBe(`${BASE}/release-gate`);
      expect(put.body).toEqual({
        release_gate: "released",
        gate_delay_days: 7,
        bulk_search_respects_gate: true,
      });
    });

    it("release_gate lets a false flag win over the stored true", async () => {
      mockFetch
        .mockResolvedValueOnce(
          mockJson({
            release_gate: "released",
            gate_delay_days: 0,
            bulk_search_respects_gate: true,
          }),
        )
        .mockResolvedValueOnce(mockJson({}));
      await tools.get("update_settings")!({
        section: "release_gate",
        settings: { bulk_search_respects_gate: false },
      });
      expect(callAt(mockFetch, 1).body.bulk_search_respects_gate).toBe(false);
      expect(callAt(mockFetch, 1).body.release_gate).toBe("released");
    });

    it("downloader keeps every stored field and drops the read-only downloads_sync", async () => {
      const current = {
        stalled_after_hours: 6,
        stalled_act_hours: 24,
        remove_failed: true,
        fail_dangerous: true,
        replace_vanished: true,
        grab_spacing_seconds: 2,
        try_next_downloader: true,
        remove_delete_files: true,
        remove_turn_down: false,
        remove_search_again: true,
        downloads_sync: "on",
        downloads_sab_outside: true,
        downloads_auto_add: false,
        dead_metadata_minutes: 0,
        crawl_kbps: 0,
        crawl_hours: 0,
      };
      mockFetch.mockResolvedValueOnce(mockJson(current)).mockResolvedValueOnce(mockJson(current));
      await tools.get("update_settings")!({
        section: "downloader",
        settings: { stalled_after_hours: 12, downloads_sync: "off" },
      });
      const { downloads_sync, ...rest } = current;
      expect(downloads_sync).toBe("on");
      expect(callAt(mockFetch, 1).url).toBe(`${BASE}/downloaders`);
      expect(callAt(mockFetch, 1).body).toEqual({ ...rest, stalled_after_hours: 12 });
    });

    it("health drops the read-only update_check_default", async () => {
      const current = {
        every_minutes: 5,
        flap_guard: 2,
        low_space_mb: 1024,
        update_check_url: "",
        update_check_local: false,
        update_prerelease: false,
        update_check_every_days: 1,
        update_check_default: "https://api.github.com/repos/HolyArrs/HolyArrs/releases/latest",
      };
      mockFetch.mockResolvedValueOnce(mockJson(current)).mockResolvedValueOnce(mockJson(current));
      await tools.get("update_settings")!({ section: "health", settings: { low_space_mb: 4096 } });
      const body = callAt(mockFetch, 1).body;
      expect(callAt(mockFetch, 1).url).toBe(`${BASE}/health`);
      expect(body).toEqual({
        every_minutes: 5,
        flap_guard: 2,
        low_space_mb: 4096,
        update_check_url: "",
        update_check_local: false,
        update_prerelease: false,
        update_check_every_days: 1,
      });
      expect(body.update_check_default).toBeUndefined();
    });

    it("side_files replaces the type list with the one given", async () => {
      mockFetch
        .mockResolvedValueOnce(mockJson({ on: false, types: ["srt"] }))
        .mockResolvedValueOnce(mockJson({ on: true, types: ["srt", "ass"] }));
      const res = await tools.get("update_settings")!({
        section: "side_files",
        settings: { on: true, types: ["srt", "ass"] },
      });
      expect(callAt(mockFetch, 1).url).toBe(`${BASE}/side-files`);
      expect(callAt(mockFetch, 1).body).toEqual({ on: true, types: ["srt", "ass"] });
      expect(payload(res)).toEqual({ on: true, types: ["srt", "ass"] });
    });

    it("does not put when the read fails", async () => {
      mockFetch.mockResolvedValueOnce(mockError(500, JSON.stringify({ error: "broken" })));
      const res = await tools.get("update_settings")!({
        section: "side_files",
        settings: { on: true },
      });
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain("broken");
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
  });

  it("returns the server's refusal as an error", async () => {
    mockFetch.mockResolvedValueOnce(
      mockError(400, JSON.stringify({ error: "feed_check_minutes is 0 (off) or 10 to 120" })),
    );
    const res = await tools.get("update_settings")!({
      section: "search",
      settings: { feed_check_minutes: 3 },
    });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("feed_check_minutes is 0 (off) or 10 to 120");
  });

  it("names the main fields of every section in the update_settings description", () => {
    const expected: Record<string, string[]> = {
      naming: ["file_pattern", "episode_pattern", "track_pattern"],
      files: ["holding_days", "min_free_mb"],
      title_defaults: ["library_folder_id", "keep_up_to_date"],
      release_gate: ["release_gate", "gate_delay_days", "bulk_search_respects_gate"],
      search: ["feed_check_minutes", "season_pack_upgrade"],
      show: ["season_choice", "episode_order"],
      music: ["album_choice", "pressing_rule"],
      subtitle: ["pass_mark_movie", "clean"],
      downloader: ["stalled_after_hours", "dead_metadata_minutes"],
      request: ["movies_per_week", "pick_rules_id"],
      health: ["every_minutes", "flap_guard"],
      side_files: ["on", "types"],
    };
    const text = descriptions.get("update_settings")!;
    expect(text).toContain("get_settings");
    for (const [name, fields] of Object.entries(expected)) {
      const line = text.split("\n").find((l) => l.startsWith(`${name}:`));
      expect(line, name).toBeDefined();
      for (const field of fields) expect(line, `${name} ${field}`).toContain(field);
    }
  });

  it("takes a section and a settings object", () => {
    const shape = z.object(schemas.get("update_settings") as z.ZodRawShape);
    expect(Object.keys(schemas.get("update_settings") as object)).toEqual(["section", "settings"]);
    expect(shape.safeParse({ section: "files", settings: { a: 1 } }).success).toBe(true);
    expect(shape.safeParse({ section: "files", settings: "text" }).success).toBe(false);
    expect(shape.safeParse({ section: "files" }).success).toBe(false);
    expect(shape.safeParse({ settings: { a: 1 } }).success).toBe(false);
    expect(shape.safeParse({ section: "proxy", settings: { a: 1 } }).success).toBe(false);
    expect(Object.keys(schemas.get("get_settings") as object)).toEqual(["section"]);
  });

  it("get_settings_status reads what needs attention", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        items: [
          { group: "library", page: "/settings/library-folders", text: "x", severity: "warning" },
        ],
        unset: {},
        known: [],
        metadata_up: true,
      }),
    );
    const res = await tools.get("get_settings_status")!({});
    const call = callAt(mockFetch);
    expect(call.method).toBe("GET");
    expect(call.url).toBe(`${BASE}/status`);
    expect(payload(res).items[0].severity).toBe("warning");
  });

  describe("preview_naming", () => {
    it("posts the unsaved settings to the example route", async () => {
      mockFetch.mockResolvedValueOnce(
        mockJson({
          example: "Dune [2024].mkv",
          example_folder: "Dune (2024)",
          example_episodes: {},
          example_music: {},
        }),
      );
      const res = await tools.get("preview_naming")!({
        settings: { file_pattern: "{title} [{year}]", colon: "dash" },
      });
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/naming/example`);
      expect(call.body).toEqual({ file_pattern: "{title} [{year}]", colon: "dash" });
      expect(payload(res).example).toBe("Dune [2024].mkv");
    });

    it("posts an empty object when no settings are given", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ example: "Dune.mkv" }));
      await tools.get("preview_naming")!({});
      expect(callAt(mockFetch).body).toEqual({});
    });

    it("is read-only and returns the server's refusal of a bad pattern", async () => {
      expect(annotations.get("preview_naming")).toEqual({ readOnlyHint: true });
      mockFetch.mockResolvedValueOnce(
        mockError(
          400,
          JSON.stringify({ error: "the file pattern must hold {title} or {sort_title}" }),
        ),
      );
      const res = await tools.get("preview_naming")!({ settings: { file_pattern: "nothing" } });
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain("must hold {title}");
    });
  });

  it("sync_music_settings posts only the fields given", async () => {
    mockFetch.mockResolvedValue(mockJson({ artists: 4 }));
    const res = await tools.get("sync_music_settings")!({});
    expect(callAt(mockFetch).url).toBe(`${BASE}/music/apply`);
    expect(callAt(mockFetch).method).toBe("POST");
    expect(callAt(mockFetch).body).toEqual({});
    expect(payload(res)).toEqual({ artists: 4 });

    await tools.get("sync_music_settings")!({ title_ids: [3, 9], monitor: false });
    expect(callAt(mockFetch, 1).body).toEqual({ title_ids: [3, 9], monitor: false });
  });
});
