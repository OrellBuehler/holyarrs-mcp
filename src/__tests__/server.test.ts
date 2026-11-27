import { describe, it, expect } from "vitest";
import { createServer } from "../server.js";
import { HolyArrsClient } from "../holyarrs/client.js";

function registered() {
  const server = createServer(new HolyArrsClient("http://holyarrs:6262", "k")) as any;
  return Object.entries(server._registeredTools ?? {}) as [string, any][];
}

describe("createServer", () => {
  it("registers every tool group without name collisions", () => {
    const tools = registered();
    const names = new Set(tools.map(([name]) => name));
    expect(names.size).toBe(tools.length);
    expect(names.size).toBeGreaterThan(80);
    for (const expected of [
      "list_titles",
      "add_movie",
      "add_show",
      "get_calendar",
      "list_downloads",
      "search_title",
      "list_requests",
      "list_sources",
      "get_health",
    ]) {
      expect(names.has(expected), expected).toBe(true);
    }
  });

  it("gives every tool annotations that match what it does", () => {
    for (const [name, tool] of registered()) {
      expect(typeof tool.annotations?.readOnlyHint, name).toBe("boolean");
      const { readOnlyHint, destructiveHint } = tool.annotations;
      if (!readOnlyHint) expect(typeof destructiveHint, name).toBe("boolean");
      if (/^(list|get|lookup|find|preview)_/.test(name)) expect(readOnlyHint, name).toBe(true);
      if (/^(delete|remove|clear)_/.test(name)) {
        expect(readOnlyHint, name).toBe(false);
        expect(destructiveHint, name).toBe(true);
      }
      if (
        /^(add|create|update|set|test|refresh|rescan|search|sync|pause|resume|approve|run)_/.test(
          name,
        )
      ) {
        expect(readOnlyHint, name).toBe(false);
        expect(destructiveHint, name).toBe(false);
      }
    }
  });

  it("only accepts positive integers for ids that end up in a URL path", () => {
    let checked = 0;
    for (const [name, tool] of registered()) {
      const id = tool.inputSchema?.shape?.id;
      if (!id) continue;
      checked++;
      for (const bad of ["../host/1", "1", 0, -3, 2.5]) {
        expect(id.safeParse(bad).success, name).toBe(false);
      }
    }
    expect(checked).toBeGreaterThan(30);
  });

  it("describes every tool and every parameter", () => {
    for (const [name, tool] of registered()) {
      expect(tool.description?.length ?? 0, name).toBeGreaterThan(20);
      for (const [param, schema] of Object.entries(tool.inputSchema?.shape ?? {}) as [
        string,
        any,
      ][]) {
        expect(schema.description, `${name}.${param}`).toBeTruthy();
      }
    }
  });
});
