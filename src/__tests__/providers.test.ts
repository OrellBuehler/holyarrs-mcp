import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { z } from "zod";
import { registerProviderTools } from "../tools/providers.js";
import { collectTools, mockJson, mockError, stubFetch, callAt, payload } from "./helpers.js";

const { tools, schemas, annotations } = collectTools(registerProviderTools);
const BASE = "http://holyarrs:6262/api/v1";

describe("provider tools", () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = stubFetch();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("registers the planned tools and no create, update or delete for credentialed things", () => {
    for (const name of [
      "list_sources",
      "get_source_stats",
      "test_source",
      "set_source_paused",
      "retry_source",
      "test_source_search",
      "list_source_sites",
      "list_bridges",
      "check_bridge",
      "list_downloaders",
      "test_downloader",
      "set_downloader_paused",
      "set_downloader_speed_limit",
      "list_media_servers",
      "test_media_server",
      "get_watch_links",
      "list_library_folders",
      "scan_library_folder",
      "check_library_folder",
      "preview_tidy_library_folder",
      "tidy_library_folder",
      "undo_tidy_library_folder",
      "list_pick_rules",
      "get_pick_rules",
      "create_pick_rules",
      "update_pick_rules",
      "delete_pick_rules",
      "list_own_traits",
      "create_own_trait",
      "update_own_trait",
      "delete_own_trait",
      "list_outside_lists",
      "sync_outside_list",
      "list_alerts",
      "test_alert",
    ]) {
      expect(tools.has(name), name).toBe(true);
    }
    for (const name of ["pause_source", "resume_source", "pause_downloader", "resume_downloader"]) {
      expect(tools.has(name), name).toBe(false);
    }
    for (const name of tools.keys()) {
      expect(name, name).not.toMatch(
        /^(add|create|update|delete|remove)_(source|bridge|downloader|media_server|alert)$/,
      );
    }
  });

  it("annotates by what the tool does", () => {
    for (const name of ["set_source_paused", "set_downloader_paused"]) {
      expect(annotations.get(name), name).toEqual({
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
      });
    }
    expect(annotations.get("set_downloader_speed_limit")?.idempotentHint).toBe(true);
    expect(annotations.get("delete_pick_rules")?.destructiveHint).toBe(true);
    expect(annotations.get("delete_own_trait")?.destructiveHint).toBe(true);
    expect(annotations.get("preview_tidy_library_folder")?.readOnlyHint).toBe(true);
    expect(annotations.get("tidy_library_folder")?.destructiveHint).toBe(false);
  });

  describe("sources", () => {
    const source = {
      id: 3,
      name: "Knaben",
      format: "site",
      site: "knaben",
      protocol: "torrent",
      url: "https://api.knaben.org",
      api_key: "••••••••",
      priority: 10,
      state: "enabled",
      kinds: ["movie", "tv"],
      use_for: { feed: true, auto_search: true, hand_search: true },
      categories: { movie: [2000] },
      limits: { per_hour: 100 },
      tags: ["public"],
      health: { state: "working", text: "Working." },
      summary: { calls_24h: 12, failures_24h: 1 },
    };

    it("list_sources summarizes by default", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ sources: [source] }));
      const res = await tools.get("list_sources")!({});
      expect(callAt(mockFetch).url).toBe(`${BASE}/sources`);
      expect(payload(res).sources[0]).toEqual({
        id: 3,
        name: "Knaben",
        format: "site",
        site: "knaben",
        protocol: "torrent",
        priority: 10,
        state: "enabled",
        kinds: ["movie", "tv"],
        use_for: { feed: true, auto_search: true, hand_search: true },
        tags: ["public"],
        health: { state: "working", text: "Working." },
        summary: { calls_24h: 12, failures_24h: 1 },
      });
    });

    it("list_sources returns the raw payload when detailed", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ sources: [source] }));
      const res = await tools.get("list_sources")!({ detailed: true });
      expect(payload(res).sources[0]).toEqual(source);
    });

    it("get_source_stats sends days only when given", async () => {
      mockFetch.mockResolvedValue(mockJson({ source: {}, days: [], recent: [] }));
      await tools.get("get_source_stats")!({ id: 3 });
      await tools.get("get_source_stats")!({ id: 3, days: 30 });
      expect(callAt(mockFetch, 0).url).toBe(`${BASE}/sources/3/stats`);
      expect(callAt(mockFetch, 1).url).toBe(`${BASE}/sources/3/stats?days=30`);
      const shape = z.object(schemas.get("get_source_stats") as z.ZodRawShape);
      expect(shape.safeParse({ id: 3, days: 0 }).success).toBe(false);
      expect(shape.safeParse({ id: 3, days: 91 }).success).toBe(false);
      expect(shape.safeParse({ id: 3, days: 90 }).success).toBe(true);
    });

    it("test_source_search posts the query and kind, or an empty object", async () => {
      mockFetch.mockResolvedValue(mockJson({ query: "Dune", kind: "show", sources: [] }));
      await tools.get("test_source_search")!({ query: "Dune", kind: "show" });
      await tools.get("test_source_search")!({});
      const first = callAt(mockFetch, 0);
      expect(first.method).toBe("POST");
      expect(first.url).toBe(`${BASE}/sources/check`);
      expect(first.body).toEqual({ query: "Dune", kind: "show" });
      expect(callAt(mockFetch, 1).body).toEqual({});
      const shape = z.object(schemas.get("test_source_search") as z.ZodRawShape);
      expect(shape.safeParse({ kind: "book" }).success).toBe(false);
      expect(shape.safeParse({ query: "x".repeat(201) }).success).toBe(false);
    });

    it("list_source_sites reads the built-in sites", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ sites: [{ id: "yts" }] }));
      const res = await tools.get("list_source_sites")!({});
      expect(callAt(mockFetch).url).toBe(`${BASE}/sources/sites`);
      expect(payload(res).sites[0].id).toBe("yts");
    });
  });

  describe("id-only actions", () => {
    const actions: [string, string, string, string][] = [
      ["test_source", "POST", "sources", "test"],
      ["retry_source", "POST", "sources", "try"],
      ["check_bridge", "POST", "bridges", "check"],
      ["test_downloader", "POST", "downloaders", "test"],
      ["test_media_server", "POST", "media-servers", "test"],
      ["check_library_folder", "POST", "library-folders", "check"],
      ["undo_tidy_library_folder", "POST", "library-folders", "tidy/undo"],
      ["sync_outside_list", "POST", "outside-lists", "sync"],
      ["test_alert", "POST", "alerts", "test"],
    ];

    it.each(actions)(
      "%s posts to the right route without a body",
      async (name, method, route, action) => {
        mockFetch.mockResolvedValueOnce(mockJson({ ok: true }));
        const res = await tools.get(name)!({ id: 7 });
        const call = callAt(mockFetch);
        expect(call.method).toBe(method);
        expect(call.url).toBe(`${BASE}/${route}/7/${action}`);
        expect(call.body).toBeUndefined();
        expect(payload(res)).toEqual({ ok: true });
      },
    );

    it.each([
      ["set_source_paused", "sources", true, "pause"],
      ["set_source_paused", "sources", false, "resume"],
      ["set_downloader_paused", "downloaders", true, "pause"],
      ["set_downloader_paused", "downloaders", false, "resume"],
    ])(
      "%s posts to the %s route to pause or resume by the paused flag",
      async (name, route, paused, action) => {
        mockFetch.mockResolvedValueOnce(mockJson({ id: 7 }));
        const res = await tools.get(name)!({ id: 7, paused });
        const call = callAt(mockFetch);
        expect(call.method).toBe("POST");
        expect(call.url).toBe(`${BASE}/${route}/7/${action}`);
        expect(call.body).toBeUndefined();
        expect(payload(res)).toEqual({ id: 7 });
      },
    );

    it("set_source_paused and set_downloader_paused require a boolean paused flag", () => {
      for (const name of ["set_source_paused", "set_downloader_paused"]) {
        const shape = z.object(schemas.get(name) as z.ZodRawShape);
        expect(shape.safeParse({ id: 1, paused: true }).success, name).toBe(true);
        expect(shape.safeParse({ id: 1, paused: false }).success, name).toBe(true);
        expect(shape.safeParse({ id: 1 }).success, name).toBe(false);
        expect(shape.safeParse({ id: 1, paused: "yes" }).success, name).toBe(false);
      }
    });

    it("surfaces the server's error text", async () => {
      mockFetch.mockResolvedValueOnce(mockError(404, JSON.stringify({ error: "no such Source" })));
      const res = await tools.get("test_source")!({ id: 99 });
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toBe("Error: 404 Bad Request: no such Source");
    });
  });

  describe("bridges, downloaders, media servers", () => {
    it("list_bridges, list_media_servers, list_library_folders and list_outside_lists read their routes", async () => {
      for (const [name, route] of [
        ["list_bridges", "bridges"],
        ["list_media_servers", "media-servers"],
        ["list_library_folders", "library-folders"],
        ["list_outside_lists", "outside-lists"],
      ]) {
        mockFetch.mockResolvedValueOnce(mockJson({ [route.replace("-", "_")]: [] }));
        await tools.get(name)!({});
        const call = callAt(mockFetch, mockFetch.mock.calls.length - 1);
        expect(call.method, name).toBe("GET");
        expect(call.url, name).toBe(`${BASE}/${route}`);
      }
    });

    it("list_downloaders summarizes by default and keeps the raw payload when detailed", async () => {
      const downloader = {
        id: 2,
        name: "qbit",
        kind: "qbittorrent",
        protocol: "torrent",
        url: "http://qbit:8080",
        username: "admin",
        secret: "••••••••",
        category: "holyarrs",
        priority: 1,
        path_map: [{ theirs: "/dl", ours: "/data" }],
        writable: true,
        own_only: false,
        tags: [],
        active_downloads: 4,
        health: { state: "working", label: "Working", text: "ok" },
        checked_at: "2026-01-01T00:00:00Z",
      };
      mockFetch.mockResolvedValue(mockJson({ downloaders: [downloader] }));
      const summary = payload(await tools.get("list_downloaders")!({})).downloaders[0];
      expect(summary.active_downloads).toBe(4);
      expect(summary.health.state).toBe("working");
      expect(summary.secret).toBeUndefined();
      expect(summary.path_map).toBeUndefined();
      expect(summary.username).toBeUndefined();
      const raw = payload(await tools.get("list_downloaders")!({ detailed: true }));
      expect(raw.downloaders[0]).toEqual(downloader);
    });

    it("set_downloader_speed_limit puts both limits in bytes per second", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ ok: true }));
      await tools.get("set_downloader_speed_limit")!({ id: 2, down: 1048576, up: 0 });
      const call = callAt(mockFetch);
      expect(call.method).toBe("PUT");
      expect(call.url).toBe(`${BASE}/downloaders/2/speed-limit`);
      expect(call.body).toEqual({ down: 1048576, up: 0 });
      const shape = z.object(schemas.get("set_downloader_speed_limit") as z.ZodRawShape);
      expect(shape.safeParse({ id: 2, down: -1, up: 0 }).success).toBe(false);
      expect(shape.safeParse({ id: 2, down: 5 }).success).toBe(false);
    });

    it("get_watch_links sends the title id as the title query", async () => {
      mockFetch.mockResolvedValueOnce(
        mockJson({ links: [{ server: "Jellyfin", kind: "jellyfin", url: "u" }] }),
      );
      const res = await tools.get("get_watch_links")!({ title_id: 12 });
      expect(callAt(mockFetch).url).toBe(`${BASE}/media-servers/watch-links?title=12`);
      expect(payload(res).links).toHaveLength(1);
    });
  });

  describe("library folders", () => {
    it("scan_library_folder sends after only when given", async () => {
      mockFetch.mockResolvedValue(mockJson({ job_id: 5, dry_run: true }));
      await tools.get("scan_library_folder")!({ id: 1 });
      await tools.get("scan_library_folder")!({ id: 1, after: "Dune (2021)" });
      expect(callAt(mockFetch, 0).url).toBe(`${BASE}/library-folders/1/scan`);
      expect(callAt(mockFetch, 0).body).toBeUndefined();
      expect(callAt(mockFetch, 1).body).toEqual({ after: "Dune (2021)" });
    });

    it("preview_tidy_library_folder reads the plan and tidy_library_folder applies its hash", async () => {
      const hash = "a".repeat(64);
      mockFetch
        .mockResolvedValueOnce(
          mockJson({
            library_folder_id: 1,
            moves: [],
            blocked: [],
            unmatched: [],
            hash,
            undo_files: 0,
          }),
        )
        .mockResolvedValueOnce(mockJson({ moved: 2, failed: [] }));
      const preview = await tools.get("preview_tidy_library_folder")!({ id: 1 });
      expect(callAt(mockFetch, 0).method).toBe("GET");
      expect(callAt(mockFetch, 0).url).toBe(`${BASE}/library-folders/1/tidy`);
      const applied = await tools.get("tidy_library_folder")!({
        id: 1,
        hash: payload(preview).hash,
      });
      const call = callAt(mockFetch, 1);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/library-folders/1/tidy`);
      expect(call.body).toEqual({ hash });
      expect(payload(applied).moved).toBe(2);
    });

    it("tidy_library_folder only accepts a 64-character hex hash", () => {
      const shape = z.object(schemas.get("tidy_library_folder") as z.ZodRawShape);
      expect(shape.safeParse({ id: 1, hash: "a".repeat(64) }).success).toBe(true);
      for (const hash of ["", "abc", "A".repeat(64), "g".repeat(64), `${"a".repeat(63)}/`]) {
        expect(shape.safeParse({ id: 1, hash }).success, hash).toBe(false);
      }
    });
  });

  describe("pick rules", () => {
    const body = {
      steps: [{ quality: "1080p_web", allowed: true }],
      good_enough_at: "1080p_web",
      traits: [{ trait: "hevc", points: 10 }],
      must_have: [],
      never: ["sample"],
      min_points: 0,
      size_limits: {},
      protocol: { prefer: "either" },
      language: { wanted: [], original_ok: true },
      order: "quality_then_points",
      upgrade_min_points: 10,
      proper_policy: { mode: "take_any" },
    };
    const stored = {
      id: 4,
      name: "Mine",
      kinds: ["movie"],
      preset: false,
      revision: 2,
      body,
      in_use: {},
    };

    it("list_pick_rules and get_pick_rules read their routes", async () => {
      mockFetch
        .mockResolvedValueOnce(mockJson({ pick_rules: [{ id: 1, name: "Standard" }] }))
        .mockResolvedValueOnce(mockJson(stored));
      await tools.get("list_pick_rules")!({});
      const res = await tools.get("get_pick_rules")!({ id: 4 });
      expect(callAt(mockFetch, 0).url).toBe(`${BASE}/pick-rules`);
      expect(callAt(mockFetch, 1).url).toBe(`${BASE}/pick-rules/4`);
      expect(payload(res).body.good_enough_at).toBe("1080p_web");
    });

    it("create_pick_rules posts a complete body as given", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(stored));
      await tools.get("create_pick_rules")!({ name: "Mine", kinds: ["movie"], body });
      expect(mockFetch).toHaveBeenCalledTimes(1);
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/pick-rules`);
      expect(call.body).toEqual({ name: "Mine", kinds: ["movie"], body });
    });

    it("create_pick_rules with base_id starts from that body, overrides keys and drops the sync marker", async () => {
      mockFetch
        .mockResolvedValueOnce(
          mockJson({ ...stored, body: { ...body, synced: { from: "trash", name: "HD" } } }),
        )
        .mockResolvedValueOnce(mockJson({ ...stored, id: 9 }));
      await tools.get("create_pick_rules")!({
        name: "Copy",
        kinds: ["show"],
        base_id: 4,
        body: { min_points: 5 },
      });
      expect(callAt(mockFetch, 0).url).toBe(`${BASE}/pick-rules/4`);
      expect(callAt(mockFetch, 0).method).toBe("GET");
      const post = callAt(mockFetch, 1);
      expect(post.method).toBe("POST");
      expect(post.body).toEqual({
        name: "Copy",
        kinds: ["show"],
        body: { ...body, min_points: 5 },
      });
      expect(post.body.body.synced).toBeUndefined();
    });

    it("create_pick_rules without body and base_id sends nothing", async () => {
      const res = await tools.get("create_pick_rules")!({ name: "Empty", kinds: ["movie"] });
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain("body");
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it("update_pick_rules reads the set, merges top-level body keys and puts the whole set", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(stored)).mockResolvedValueOnce(mockJson(stored));
      await tools.get("update_pick_rules")!({
        id: 4,
        name: "Renamed",
        body: { upgrade_min_points: 20, traits: [{ trait: "av1", points: 5 }] },
      });
      expect(callAt(mockFetch, 0).method).toBe("GET");
      expect(callAt(mockFetch, 0).url).toBe(`${BASE}/pick-rules/4`);
      const put = callAt(mockFetch, 1);
      expect(put.method).toBe("PUT");
      expect(put.url).toBe(`${BASE}/pick-rules/4`);
      expect(put.body).toEqual({
        name: "Renamed",
        kinds: ["movie"],
        body: { ...body, upgrade_min_points: 20, traits: [{ trait: "av1", points: 5 }] },
      });
    });

    it("update_pick_rules with only kinds keeps the name and body", async () => {
      mockFetch.mockResolvedValueOnce(mockJson(stored)).mockResolvedValueOnce(mockJson(stored));
      await tools.get("update_pick_rules")!({ id: 4, kinds: ["movie", "show"] });
      expect(callAt(mockFetch, 1).body).toEqual({ name: "Mine", kinds: ["movie", "show"], body });
    });

    it("update_pick_rules does not put when the read fails", async () => {
      mockFetch.mockResolvedValueOnce(
        mockError(404, JSON.stringify({ error: "no such Pick rules" })),
      );
      const res = await tools.get("update_pick_rules")!({ id: 40, name: "x" });
      expect(res.isError).toBe(true);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it("delete_pick_rules sends a DELETE", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ success: true }));
      await tools.get("delete_pick_rules")!({ id: 4 });
      const call = callAt(mockFetch);
      expect(call.method).toBe("DELETE");
      expect(call.url).toBe(`${BASE}/pick-rules/4`);
    });

    it("validates kinds", () => {
      const shape = z.object(schemas.get("create_pick_rules") as z.ZodRawShape);
      expect(shape.safeParse({ name: "a", kinds: ["movie", "show"] }).success).toBe(true);
      expect(shape.safeParse({ name: "a", kinds: [] }).success).toBe(false);
      expect(shape.safeParse({ name: "a", kinds: ["book"] }).success).toBe(false);
    });
  });

  describe("own traits", () => {
    const traits = [
      { id: 1, key: "own:1", name: "Groups", match: "group", terms: ["FOO"] },
      {
        id: 2,
        key: "own:2",
        name: "Synced",
        match: "name",
        terms: [],
        source: "trash",
        specs: [{ name: "a" }, { name: "b" }, { name: "c" }],
      },
    ];

    it("list_own_traits counts synced tests by default and keeps them when detailed", async () => {
      mockFetch.mockResolvedValue(mockJson({ own_traits: traits }));
      const summary = payload(await tools.get("list_own_traits")!({})).own_traits;
      expect(callAt(mockFetch).url).toBe(`${BASE}/own-traits`);
      expect(summary[0]).toEqual(traits[0]);
      expect(summary[1].specs).toBeUndefined();
      expect(summary[1].spec_count).toBe(3);
      const raw = payload(await tools.get("list_own_traits")!({ detailed: true })).own_traits;
      expect(raw[1].specs).toHaveLength(3);
    });

    it("create_own_trait posts name, match and terms", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ id: 3 }));
      await tools.get("create_own_trait")!({ name: "Big", match: "size", terms: ["60-"] });
      const call = callAt(mockFetch);
      expect(call.method).toBe("POST");
      expect(call.url).toBe(`${BASE}/own-traits`);
      expect(call.body).toEqual({ name: "Big", match: "size", terms: ["60-"] });
      const shape = z.object(schemas.get("create_own_trait") as z.ZodRawShape);
      expect(shape.safeParse({ name: "x", match: "year", terms: ["a"] }).success).toBe(false);
      expect(shape.safeParse({ name: "x", match: "name", terms: [] }).success).toBe(false);
    });

    it("update_own_trait reads the list, merges the given fields and puts all three", async () => {
      mockFetch
        .mockResolvedValueOnce(mockJson({ own_traits: traits }))
        .mockResolvedValueOnce(mockJson({}));
      await tools.get("update_own_trait")!({ id: 1, terms: ["BAR", "/baz/"] });
      expect(callAt(mockFetch, 0).url).toBe(`${BASE}/own-traits`);
      const put = callAt(mockFetch, 1);
      expect(put.method).toBe("PUT");
      expect(put.url).toBe(`${BASE}/own-traits/1`);
      expect(put.body).toEqual({ name: "Groups", match: "group", terms: ["BAR", "/baz/"] });
    });

    it("update_own_trait fails without a request when the trait does not exist", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ own_traits: traits }));
      const res = await tools.get("update_own_trait")!({ id: 9, name: "x" });
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain("No own trait with id 9");
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it("delete_own_trait reports how many Pick rules changed", async () => {
      mockFetch.mockResolvedValueOnce(mockJson({ pick_rules_changed: 2 }));
      const res = await tools.get("delete_own_trait")!({ id: 1 });
      const call = callAt(mockFetch);
      expect(call.method).toBe("DELETE");
      expect(call.url).toBe(`${BASE}/own-traits/1`);
      expect(payload(res).pick_rules_changed).toBe(2);
    });
  });

  describe("alerts", () => {
    it("list_alerts hides ntfy topics and Pushover user keys but keeps the rest", async () => {
      mockFetch.mockResolvedValueOnce(
        mockJson({
          alerts: [
            {
              id: 1,
              name: "Phone",
              kind: "ntfy",
              topic: "secret-topic",
              server_url: "https://ntfy.sh",
              app_token: "••••••••",
            },
            { id: 2, name: "Push", kind: "pushover", user_key: "u123", app_token: "••••••••" },
            {
              id: 3,
              name: "Chat",
              kind: "discord",
              url: "••••••••",
              enabled: true,
              moments: ["grab"],
            },
          ],
          moments: ["grab", "import"],
        }),
      );
      const res = await tools.get("list_alerts")!({});
      expect(callAt(mockFetch).url).toBe(`${BASE}/alerts`);
      expect(res.content[0].text).not.toContain("secret-topic");
      expect(res.content[0].text).not.toContain("u123");
      const body = payload(res);
      expect(body.alerts[0]).toMatchObject({
        topic: "[hidden]",
        server_url: "https://ntfy.sh",
        app_token: "••••••••",
      });
      expect(body.alerts[1].user_key).toBe("[hidden]");
      expect(body.alerts[2]).toEqual({
        id: 3,
        name: "Chat",
        kind: "discord",
        url: "••••••••",
        enabled: true,
        moments: ["grab"],
      });
      expect(body.moments).toEqual(["grab", "import"]);
    });
  });

  it("only accepts positive integers for ids", () => {
    for (const [name, schema] of schemas) {
      const shape = schema as Record<string, z.ZodType>;
      if (!shape.id) continue;
      for (const bad of ["../x", 0, -1, 1.5]) {
        expect(shape.id.safeParse(bad).success, `${name} ${bad}`).toBe(false);
      }
    }
  });
});
