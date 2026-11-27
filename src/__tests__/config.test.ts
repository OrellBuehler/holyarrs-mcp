import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

describe("config", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("exits when the URL or the API key is missing", async () => {
    vi.stubEnv("HOLYARRS_URL", "");
    vi.stubEnv("HOLYARRS_SERVER", "");
    vi.stubEnv("HOLYARRS_API_KEY", "");
    const exit = vi.spyOn(process, "exit").mockImplementation((() => {
      throw new Error("exited");
    }) as never);
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(import("../config.js")).rejects.toThrow("exited");
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("accepts HOLYARRS_SERVER and adds a missing scheme", async () => {
    vi.stubEnv("HOLYARRS_URL", "");
    vi.stubEnv("HOLYARRS_SERVER", "holyarrs.local:6262/");
    vi.stubEnv("HOLYARRS_API_KEY", "hak_abc");
    const { config, client } = await import("../config.js");
    expect(config.baseUrl).toBe("http://holyarrs.local:6262");
    expect(client.apiKey).toBe("hak_abc");
  });

  it("keeps https and a URL base, and strips a trailing /api/v1", async () => {
    vi.stubEnv("HOLYARRS_URL", "https://media.example.com/holyarrs/api/v1/");
    vi.stubEnv("HOLYARRS_API_KEY", "hak_abc");
    const { config } = await import("../config.js");
    expect(config.baseUrl).toBe("https://media.example.com/holyarrs");
  });
});
