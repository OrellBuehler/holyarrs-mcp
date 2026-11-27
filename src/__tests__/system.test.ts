import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { z } from "zod";
import { registerSystemTools } from "../tools/system.js";
import { collectTools, mockJson, mockError, stubFetch, callAt, payload } from "./helpers.js";

const { tools, schemas, descriptions, annotations } = collectTools(registerSystemTools);

const BASE = "http://holyarrs:6262";

const CHECKS = {
  checks: [
    {
      id: 4,
      key: "downloader:3",
      kind: "downloader",
      subject: "qBittorrent",
      state: "error",
      message: "Cannot reach qBittorrent",
      since: "2026-11-27T20:00:00Z",
      checked_at: "2026-11-27T20:05:00Z",
      confirmed: "error",
    },
  ],
  sync: [],
  worst: "error",
};

describe("system tools", () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = stubFetch();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ["get_about", "/api/v1/app/about", { version: "1.2.3", uptime_s: 5 }],
    ["get_health", "/api/v1/health", { ok: true, version: "1.2.3", sources: [] }],
    ["get_disk_space", "/api/v1/health/disks", { disks: [{ path: "/movies", free_bytes: 10 }] }],
    ["get_metadata_health", "/api/v1/metadata/health", { up: true }],
    ["get_update_status", "/api/v1/app/update", { on: true, newer: false, version: "1.2.3" }],
  ])("%s reads %s as it comes", async (name, path, body) => {
    mockFetch.mockResolvedValueOnce(mockJson(body));
    const res = await tools.get(name)!({});
    const call = callAt(mockFetch);
    expect(call.method).toBe("GET");
    expect(call.url).toBe(`${BASE}${path}`);
    expect(payload(res)).toEqual(body);
    expect(annotations.get(name)).toEqual({ readOnlyHint: true });
  });

  it("list_health_checks summarizes checks and keeps the worst state", async () => {
    mockFetch.mockResolvedValueOnce(mockJson(CHECKS));
    const body = payload(await tools.get("list_health_checks")!({}));
    expect(callAt(mockFetch).url).toBe(`${BASE}/api/v1/health/checks`);
    expect(body.worst).toBe("error");
    expect(body.sync).toEqual([]);
    expect(body.checks[0]).toEqual({
      key: "downloader:3",
      kind: "downloader",
      subject: "qBittorrent",
      state: "error",
      message: "Cannot reach qBittorrent",
      since: "2026-11-27T20:00:00Z",
      checked_at: "2026-11-27T20:05:00Z",
    });
  });

  it("list_health_checks detailed returns the raw checks", async () => {
    mockFetch.mockResolvedValueOnce(mockJson(CHECKS));
    const body = payload(await tools.get("list_health_checks")!({ detailed: true }));
    expect(body.checks[0].confirmed).toBe("error");
  });

  it("run_health_checks posts without a body and summarizes", async () => {
    mockFetch.mockResolvedValueOnce(mockJson(CHECKS));
    const body = payload(await tools.get("run_health_checks")!({}));
    const call = callAt(mockFetch);
    expect(call.method).toBe("POST");
    expect(call.url).toBe(`${BASE}/api/v1/health/checks/run`);
    expect(call.body).toBeUndefined();
    expect(body.checks[0].confirmed).toBeUndefined();
    expect(body.checks[0].state).toBe("error");
  });

  it("run_health_checks can run one group", async () => {
    mockFetch.mockResolvedValueOnce(mockJson(CHECKS));
    await tools.get("run_health_checks")!({ only: "downloader", detailed: true });
    expect(callAt(mockFetch).url).toBe(`${BASE}/api/v1/health/checks/run?only=downloader`);
  });

  it("run_health_checks only accepts the groups the server knows", () => {
    const schema = z.object(schemas.get("run_health_checks") as z.ZodRawShape);
    for (const only of ["backups", "library_folder", "source", "downloader"]) {
      expect(schema.safeParse({ only }).success).toBe(true);
    }
    for (const only of ["all", "../x", "downloader&x=1"]) {
      expect(schema.safeParse({ only }).success).toBe(false);
    }
    expect(annotations.get("run_health_checks")).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
    });
  });

  it("get_health_states trims every state to what matters", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        safe_mode: false,
        states: [
          {
            key: "stage:backups",
            kind: "stage",
            name: "Backups",
            state: "running",
            reason: "",
            since: "2026-11-27T20:00:00Z",
            stuck: false,
            restarts: 0,
            every_s: 600,
            last_pass: "2026-11-27T20:06:00Z",
            next_pass: "2026-11-27T20:16:00Z",
          },
        ],
      }),
    );
    const body = payload(await tools.get("get_health_states")!({}));
    expect(callAt(mockFetch).url).toBe(`${BASE}/api/v1/health/states`);
    expect(body.safe_mode).toBe(false);
    expect(body.states[0]).toMatchObject({ key: "stage:backups", state: "running", stuck: false });
    expect(body.states[0].every_s).toBeUndefined();
    expect(body.states[0].next_pass).toBeUndefined();

    mockFetch.mockResolvedValueOnce(
      mockJson({ safe_mode: false, states: [{ key: "a", every_s: 600 }] }),
    );
    const raw = payload(await tools.get("get_health_states")!({ detailed: true }));
    expect(raw.states[0].every_s).toBe(600);
  });

  it("get_logs caps the default limit and sends the filters", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ lines: [], total: 0, offset: 0, limit: 50 }));
    await tools.get("get_logs")!({});
    expect(callAt(mockFetch).url).toBe(`${BASE}/api/v1/logs?limit=50`);

    mockFetch.mockResolvedValueOnce(mockJson({ lines: [], total: 0, offset: 20, limit: 10 }));
    await tools.get("get_logs")!({
      level: "error",
      q: "disk full",
      from: "2026-11-01",
      to: "2026-11-27T12:00:00Z",
      offset: 20,
      limit: 10,
    });
    expect(callAt(mockFetch, 1).url).toBe(
      `${BASE}/api/v1/logs?level=error&q=disk+full&from=2026-11-01&to=2026-11-27T12%3A00%3A00Z&offset=20&limit=10`,
    );
  });

  it("get_logs returns the lines and explains the admin scope", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        lines: [{ at: "2026-11-27T20:00:00Z", level: "error", text: "boom" }],
        total: 1,
        offset: 0,
        limit: 50,
      }),
    );
    const body = payload(await tools.get("get_logs")!({}));
    expect(body.lines[0]).toEqual({ at: "2026-11-27T20:00:00Z", level: "error", text: "boom" });
    expect(descriptions.get("get_logs")).toContain("admin scope");
  });

  it("get_logs surfaces the 403 for a key without the admin scope", async () => {
    mockFetch.mockResolvedValueOnce(
      mockError(
        403,
        '{"error":"this API key\'s scope does not cover this route; make a key with the admin scope"}',
      ),
    );
    const res = await tools.get("get_logs")!({});
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("403");
    expect(res.content[0].text).toContain("admin scope");
  });

  it("get_logs validates its filters", () => {
    const schema = z.object(schemas.get("get_logs") as z.ZodRawShape);
    expect(schema.safeParse({ level: "warning", limit: 200 }).success).toBe(true);
    expect(schema.safeParse({ from: "2026-11-01T10:00:00.5+02:00" }).success).toBe(true);
    expect(schema.safeParse({ level: "debug" }).success).toBe(false);
    expect(schema.safeParse({ limit: 201 }).success).toBe(false);
    expect(schema.safeParse({ limit: 0 }).success).toBe(false);
    expect(schema.safeParse({ offset: -1 }).success).toBe(false);
    expect(schema.safeParse({ from: "yesterday" }).success).toBe(false);
    expect(schema.safeParse({ q: "x".repeat(201) }).success).toBe(false);
  });

  it("list_parts drops the screen map and stage list unless detailed", async () => {
    const data = {
      parts: [{ part: "movies", name: "Movies", on: true, state: "running" }],
      screens: { "/library": "media" },
      safe_mode: false,
      safe_screens: [],
      stages: ["backups"],
    };
    mockFetch.mockResolvedValueOnce(mockJson(data));
    const body = payload(await tools.get("list_parts")!({}));
    expect(callAt(mockFetch).url).toBe(`${BASE}/api/v1/parts`);
    expect(body).toEqual({ safe_mode: false, parts: data.parts });

    mockFetch.mockResolvedValueOnce(mockJson(data));
    expect(payload(await tools.get("list_parts")!({ detailed: true }))).toEqual(data);
  });

  it("list_messages passes the limit", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({ messages: [{ id: 1, kind: "ready", text: "Alien is ready" }], unread: 1 }),
    );
    const body = payload(await tools.get("list_messages")!({ limit: 5 }));
    expect(callAt(mockFetch).url).toBe(`${BASE}/api/v1/messages?limit=5`);
    expect(body.unread).toBe(1);

    mockFetch.mockResolvedValueOnce(mockJson({ messages: [], unread: 0 }));
    await tools.get("list_messages")!({});
    expect(callAt(mockFetch, 1).url).toBe(`${BASE}/api/v1/messages`);
  });

  it("mark_messages_read posts without a body and treats 204 as success", async () => {
    mockFetch.mockResolvedValueOnce({
      ...mockJson({}),
      status: 204,
      text: () => Promise.resolve(""),
    });
    const res = await tools.get("mark_messages_read")!({});
    const call = callAt(mockFetch);
    expect(call.method).toBe("POST");
    expect(call.url).toBe(`${BASE}/api/v1/messages/read`);
    expect(call.body).toBeUndefined();
    expect(payload(res)).toEqual({ success: true });
    expect(annotations.get("mark_messages_read")).toMatchObject({ destructiveHint: false });
  });

  it("offers no control over the app, its parts or updates", () => {
    expect([...tools.keys()].sort()).toEqual([
      "get_about",
      "get_disk_space",
      "get_health",
      "get_health_states",
      "get_logs",
      "get_metadata_health",
      "get_update_status",
      "list_health_checks",
      "list_messages",
      "list_parts",
      "mark_messages_read",
      "run_health_checks",
    ]);
  });
});
