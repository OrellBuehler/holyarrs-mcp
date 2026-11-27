import { describe, it, expect } from "vitest";
import { buildQS, ok, err, pick, pruneUndefined, summarizeIn, id } from "../holyarrs/format.js";

describe("format helpers", () => {
  it("buildQS skips empty values and repeats arrays", () => {
    expect(buildQS({})).toBe("");
    expect(buildQS({ a: undefined, b: null, c: 1, d: [2, 3], e: "x y" })).toBe(
      "?c=1&d=2&d=3&e=x+y",
    );
  });

  it("ok passes strings through and serializes everything else", () => {
    expect(ok("plain").content[0].text).toBe("plain");
    expect(ok({ a: 1 }).content[0].text).toBe('{"a":1}');
  });

  it("err marks the result as an error", () => {
    const res = err(new Error("boom"));
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toBe("Error: boom");
  });

  it("pick keeps only the named keys that are set", () => {
    expect(pick({ a: 1, b: undefined, c: 3 }, ["a", "b", "z"])).toEqual({ a: 1 });
    expect(pick(null, ["a"])).toEqual({});
    expect(pruneUndefined({ a: 1, b: undefined })).toEqual({ a: 1 });
  });

  it("summarizeIn maps the list under a key unless detailed", () => {
    const data = { titles: [{ id: 1, overview: "long" }], total: 1 };
    const fn = (t: Record<string, unknown>) => ({ id: t.id });
    expect(summarizeIn(data, "titles", fn)).toEqual({ titles: [{ id: 1 }], total: 1 });
    expect(summarizeIn(data, "titles", fn, true)).toBe(data);
    expect(summarizeIn({ other: 1 }, "titles", fn)).toEqual({ other: 1 });
  });

  it("id only accepts positive integers", () => {
    expect(id.safeParse(3).success).toBe(true);
    for (const bad of [0, -1, 1.5, "1", "../x"]) expect(id.safeParse(bad).success).toBe(false);
  });
});
