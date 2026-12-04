import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { z } from "zod";
import { registerCleanupTools } from "../tools/cleanup.js";
import { collectTools, mockJson, mockError, stubFetch, callAt, payload } from "./helpers.js";

const { tools, schemas, annotations } = collectTools(registerCleanupTools);

const BASE = "http://holyarrs:6262/api/v1";

const RULE = {
  id: 3,
  name: "Watched movies",
  kind: "movie",
  library_folder_id: null,
  conditions: { last_watched_days: 90 },
  grace_days: 14,
  never_add: false,
  plex_label: true,
  state: "preview",
  previewed_at: "2026-12-04T10:00:00Z",
};

describe("clean-up tools", () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = stubFetch();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("list_cleanup_rules returns the rules, people and watch history flag", async () => {
    const data = { rules: [RULE], watch_history: true, people: [{ key: "1:7", name: "Ana" }] };
    mockFetch.mockResolvedValueOnce(mockJson(data));
    const res = await tools.get("list_cleanup_rules")!({});
    expect(callAt(mockFetch).url).toBe(`${BASE}/library/cleanup-rules`);
    expect(payload(res)).toEqual(data);
  });

  it("create_cleanup_rule posts the rule without a state", async () => {
    mockFetch.mockResolvedValueOnce(mockJson(RULE, 201));
    await tools.get("create_cleanup_rule")!({
      name: "Watched movies",
      kind: "movie",
      conditions: { last_watched_days: 90 },
      grace_days: 14,
    });
    const call = callAt(mockFetch);
    expect(call.method).toBe("POST");
    expect(call.url).toBe(`${BASE}/library/cleanup-rules`);
    expect(call.body).toEqual({
      name: "Watched movies",
      kind: "movie",
      conditions: { last_watched_days: 90 },
      grace_days: 14,
    });
    expect(Object.keys(schemas.get("create_cleanup_rule") as object)).not.toContain("state");
  });

  it("update_cleanup_rule reads the rule and puts it back whole with the changes", async () => {
    mockFetch
      .mockResolvedValueOnce(mockJson({ rules: [{ ...RULE, id: 2 }, RULE] }))
      .mockResolvedValueOnce(mockJson({ ...RULE, state: "on" }));
    const res = await tools.get("update_cleanup_rule")!({ id: 3, state: "on", grace_days: 7 });
    expect(callAt(mockFetch, 0).method).toBe("GET");
    const put = callAt(mockFetch, 1);
    expect(put.method).toBe("PUT");
    expect(put.url).toBe(`${BASE}/library/cleanup-rules/3`);
    expect(put.body).toEqual({
      name: "Watched movies",
      kind: "movie",
      library_folder_id: null,
      conditions: { last_watched_days: 90 },
      grace_days: 7,
      never_add: false,
      plex_label: true,
      state: "on",
    });
    expect(payload(res).state).toBe("on");
  });

  it("update_cleanup_rule stops at an unknown rule and passes on a refusal", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ rules: [] }));
    const missing = await tools.get("update_cleanup_rule")!({ id: 3, state: "off" });
    expect(missing.isError).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    mockFetch
      .mockResolvedValueOnce(mockJson({ rules: [RULE] }))
      .mockResolvedValueOnce(mockError(409, '{"error":"preview the rule first"}'));
    const refused = await tools.get("update_cleanup_rule")!({ id: 3, state: "on" });
    expect(refused.isError).toBe(true);
    expect(refused.content[0].text).toContain("preview the rule first");
  });

  it("delete_cleanup_rule deletes by id", async () => {
    mockFetch.mockResolvedValueOnce({
      ...mockJson({}),
      status: 204,
      text: () => Promise.resolve(""),
    });
    const res = await tools.get("delete_cleanup_rule")!({ id: 3 });
    expect(callAt(mockFetch).method).toBe("DELETE");
    expect(callAt(mockFetch).url).toBe(`${BASE}/library/cleanup-rules/3`);
    expect(payload(res)).toEqual({ success: true });
  });

  it("preview_cleanup_rule previews a saved rule and drops the delete plans", async () => {
    const preview = {
      matches: [{ title_id: 7, name: "Dune", bytes: 9, why: ["watched"], plan: { files: [1] } }],
      skipped: [{ title_id: 8, name: "Heat", skip: "marked Keep", plan: { files: [2] } }],
      bytes: 9,
      folder_titles: 40,
      too_wide: false,
      watch_history: true,
    };
    mockFetch.mockResolvedValue(mockJson(preview));
    const body = payload(await tools.get("preview_cleanup_rule")!({ id: 3 }));
    expect(callAt(mockFetch).method).toBe("GET");
    expect(callAt(mockFetch).url).toBe(`${BASE}/library/cleanup-rules/3/preview`);
    expect(body.matches[0]).toEqual({ title_id: 7, name: "Dune", bytes: 9, why: ["watched"] });
    expect(body.skipped[0].plan).toBeUndefined();
    expect(body.folder_titles).toBe(40);

    const full = payload(await tools.get("preview_cleanup_rule")!({ id: 3, detailed: true }));
    expect(full.matches[0].plan).toEqual({ files: [1] });
  });

  it("preview_cleanup_rule posts an unsaved rule and needs exactly one of id and rule", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ matches: [], skipped: [] }));
    const rule = { name: "Old", kind: "show", conditions: { added_unwatched_days: 365 } };
    await tools.get("preview_cleanup_rule")!({ rule });
    expect(callAt(mockFetch).method).toBe("POST");
    expect(callAt(mockFetch).url).toBe(`${BASE}/library/cleanup-rules/preview`);
    expect(callAt(mockFetch).body).toEqual(rule);

    for (const args of [{}, { id: 3, rule }]) {
      expect((await tools.get("preview_cleanup_rule")!(args)).isError).toBe(true);
    }
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("list_leaving_soon and the Keep mark use their routes", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ titles: [{ id: 7, leaves_at: "2026-12-20" }] }));
    await tools.get("list_leaving_soon")!({});
    expect(callAt(mockFetch, 0).url).toBe(`${BASE}/library/leaving-soon`);

    mockFetch.mockResolvedValueOnce(mockJson({ keep: false, leaves_at: null }));
    await tools.get("get_title_keep")!({ id: 7 });
    expect(callAt(mockFetch, 1).url).toBe(`${BASE}/titles/7/keep`);
    expect(callAt(mockFetch, 1).method).toBe("GET");

    mockFetch.mockResolvedValueOnce(mockJson({ keep: true }));
    const res = await tools.get("set_title_keep")!({ id: 7, keep: true });
    expect(callAt(mockFetch, 2).method).toBe("PUT");
    expect(callAt(mockFetch, 2).body).toEqual({ keep: true });
    expect(payload(res)).toEqual({ keep: true });
  });

  it("validates rules like the server and annotates by prefix", () => {
    const parse = (name: string, input: unknown) =>
      z.object(schemas.get(name) as z.ZodRawShape).safeParse(input).success;
    const rule = { name: "r", kind: "movie", conditions: { last_watched_days: 30 } };
    expect(parse("create_cleanup_rule", rule)).toBe(true);
    expect(parse("create_cleanup_rule", { ...rule, kind: "artist" })).toBe(false);
    expect(parse("create_cleanup_rule", { ...rule, grace_days: 366 })).toBe(false);
    expect(parse("create_cleanup_rule", { ...rule, conditions: { last_watched_days: 3651 } })).toBe(
      false,
    );
    expect(parse("update_cleanup_rule", { id: 3 })).toBe(true);
    expect(parse("update_cleanup_rule", { id: 3, state: "running" })).toBe(false);
    expect(parse("set_title_keep", { id: 7 })).toBe(false);
    for (const name of ["list_cleanup_rules", "preview_cleanup_rule", "list_leaving_soon"]) {
      expect(annotations.get(name)).toEqual({ readOnlyHint: true });
    }
    expect(annotations.get("delete_cleanup_rule")).toMatchObject({ destructiveHint: true });
    expect(annotations.get("set_title_keep")).toMatchObject({ destructiveHint: false });
  });
});
