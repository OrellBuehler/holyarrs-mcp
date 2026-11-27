import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { HolyArrsClient } from "../holyarrs/client.js";
import { mockError, mockJson, mockText } from "./helpers.js";

describe("HolyArrsClient", () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn();
    vi.stubGlobal("fetch", mockFetch);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sends the API key as a header and strips trailing slashes from the base URL", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ version: "1.3.6" }));
    const client = new HolyArrsClient("http://holyarrs.local:6262/", "secret");
    expect(await client.get("/api/v1/app/about")).toEqual({ version: "1.3.6" });
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("http://holyarrs.local:6262/api/v1/app/about");
    expect(init.headers["X-Api-Key"]).toBe("secret");
    expect(init.headers["Content-Type"]).toBeUndefined();
  });

  it("sends JSON bodies with a content type", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ id: 1 }));
    const client = new HolyArrsClient("http://holyarrs.local:6262", "secret");
    await client.post("/api/v1/titles", { id: "tmdb:1" });
    const [, init] = mockFetch.mock.calls[0];
    expect(init.method).toBe("POST");
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(init.body).toBe('{"id":"tmdb:1"}');
  });

  it("posts without a body when none is given", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({}));
    const client = new HolyArrsClient("http://holyarrs.local:6262", "secret");
    await client.post("/api/v1/titles/1/refresh");
    const [, init] = mockFetch.mock.calls[0];
    expect(init.body).toBeUndefined();
    expect(init.headers["Content-Type"]).toBeUndefined();
  });

  it("turns HolyArrs error envelopes into readable messages", async () => {
    mockFetch.mockResolvedValueOnce(mockError(404, '{"error":"no such title"}'));
    const client = new HolyArrsClient("http://holyarrs.local:6262", "secret");
    await expect(client.get("/api/v1/titles/9")).rejects.toThrow("404 Bad Request: no such title");
  });

  it("keeps extra error fields and never echoes the API key", async () => {
    mockFetch.mockResolvedValueOnce(
      mockError(409, '{"error":"needs force for secret","needs_force":true}'),
    );
    const client = new HolyArrsClient("http://holyarrs.local:6262", "secret");
    await expect(client.post("/api/v1/releases/1/choose")).rejects.toThrow(
      '409 Bad Request: needs force for [redacted] {"needs_force":true}',
    );
  });

  it("passes plain-text errors through", async () => {
    mockFetch.mockResolvedValueOnce(mockError(404, "404 page not found"));
    const client = new HolyArrsClient("http://holyarrs.local:6262", "secret");
    await expect(client.get("/api/v1/nope")).rejects.toThrow("404 Bad Request: 404 page not found");
  });

  it("reports timeouts with the configured budget", async () => {
    mockFetch.mockRejectedValueOnce(new DOMException("timed out", "TimeoutError"));
    const client = new HolyArrsClient("http://holyarrs.local:6262", "secret", 1234);
    await expect(client.get("/api/v1/titles")).rejects.toThrow(
      "HolyArrs request timed out after 1234ms",
    );
  });

  it("refuses to follow redirects so the API key stays on the configured host", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({}));
    const client = new HolyArrsClient("http://holyarrs.local:6262", "secret");
    await client.fetch("/api/v1/titles", { redirect: "follow" });
    expect(mockFetch.mock.calls[0][1].redirect).toBe("error");

    mockFetch.mockRejectedValueOnce(
      new TypeError("fetch failed", { cause: new Error("unexpected redirect") }),
    );
    await expect(client.get("/api/v1/titles")).rejects.toThrow(/redirect, which is not followed/);
  });

  it("returns a success marker for 204 and empty bodies, and text for non-JSON", async () => {
    const client = new HolyArrsClient("http://holyarrs.local:6262", "secret");
    mockFetch.mockResolvedValueOnce({ ...mockText(""), status: 204 });
    expect(await client.delete("/api/v1/tags/1")).toEqual({ success: true });
    mockFetch.mockResolvedValueOnce(mockText(""));
    expect(await client.post("/api/v1/x")).toEqual({ success: true });
    mockFetch.mockResolvedValueOnce(mockText("line one\nline two"));
    expect(await client.get("/api/v1/logs/download")).toBe("line one\nline two");
  });
});
