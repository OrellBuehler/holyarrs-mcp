#!/usr/bin/env node
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { startMock } from "./parity/mock.mjs";
import { Rpc } from "./parity/rpc.mjs";
import { cases } from "./parity/cases.mjs";
import { REPLIES, argSets, badValues } from "./parity/gen.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};

if (flag("--help")) {
  console.log(`usage: node scripts/parity.mjs [--rust <binary>] [--node <dist/index.js>] [--only <substring>] [--verbose] [--skip-slow]`);
  process.exit(0);
}

const rustBinary =
  option("--rust") ??
  ["target/release/holyarrs-mcp", "target/debug/holyarrs-mcp"].map((p) => join(root, p)).find(existsSync);
const nodeEntry = option("--node") ?? join(root, "dist/index.js");
const only = option("--only");
const verbose = flag("--verbose");

if (!rustBinary || !existsSync(rustBinary)) {
  console.error("Rust binary not found: run `cargo build --release` or pass --rust");
  process.exit(2);
}
if (!existsSync(nodeEntry)) {
  console.error("dist/index.js not found: run `npm run build` first");
  process.exit(2);
}

const API_KEY = "parity-key";
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const firstDiff = (a, b, path = "") => {
  if (JSON.stringify(a) === JSON.stringify(b)) return null;
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (JSON.stringify(ka) !== JSON.stringify(kb) && ka.slice().sort().join() === kb.slice().sort().join())
      return `${path || "/"}: key order node=${JSON.stringify(ka)} rust=${JSON.stringify(kb)}`;
    for (const k of new Set([...ka, ...kb])) {
      const d = firstDiff(a[k], b[k], `${path}/${k}`);
      if (d) return d;
    }
  }
  return `${path || "/"}: node=${JSON.stringify(a)} rust=${JSON.stringify(b)}`;
};

function spawnSide(kind, env) {
  return kind === "node" ? new Rpc(process.execPath, [nodeEntry], env) : new Rpc(rustBinary, [], env);
}

async function startSide(kind) {
  const mock = await startMock();
  const rpc = spawnSide(kind, { PATH: process.env.PATH, HOLYARRS_URL: mock.origin, HOLYARRS_API_KEY: API_KEY });
  const init = await rpc.initialize();
  const listed = await rpc.request("tools/list");
  return { kind, mock, rpc, init, tools: listed.result?.tools ?? [], listed };
}

async function stopSide(side) {
  await side.rpc.close();
  await side.mock.close();
}

async function call(side, tool, toolArgs, routes = [], otherwise) {
  side.mock.setCase(routes, otherwise);
  const message = await side.rpc.request("tools/call", { name: tool, arguments: toolArgs });
  const log = side.mock.take();
  return { message, log };
}

const strip = ({ id, jsonrpc, ...rest }) => rest;
const textOf = (message) => message.result?.content?.[0]?.text;

function compareCalls(a, b) {
  const problems = [];
  if (!same(strip(a.message), strip(b.message))) {
    const ta = textOf(a.message);
    const tb = textOf(b.message);
    if (ta !== undefined && tb !== undefined && same({ ...strip(a.message), result: { ...a.message.result, content: 0 } }, { ...strip(b.message), result: { ...b.message.result, content: 0 } }))
      problems.push(`text differs: node=${JSON.stringify(ta)} rust=${JSON.stringify(tb)}`);
    else problems.push(`response: node=${JSON.stringify(strip(a.message))} rust=${JSON.stringify(strip(b.message))}`);
  }
  if (!same(a.log, b.log)) problems.push(`upstream requests: ${firstDiff(a.log, b.log)}`);
  return problems;
}

function badArguments(schema) {
  const out = [{ label: "empty", value: {} }];
  for (const [name, prop] of Object.entries(schema.properties ?? {}))
    for (const [label, value] of badValues(prop)) out.push({ label: `${name}:${label}`, value: { [name]: value } });
  const names = Object.keys(schema.properties ?? {});
  if (names.length >= 2) {
    const mixed = {};
    for (const n of names) mixed[n] = { bad: true };
    out.push({ label: "all-wrong-types", value: mixed });
  }
  out.push({ label: "extra-keys", value: { __unknown: 1 } });
  return out;
}

const failures = [];
const fail = (where, detail) => failures.push({ where, detail });
const pad = (s, n) => String(s).padEnd(n);

async function protocolChecks(node, rust) {
  const checks = [
    ["unknown tool", "tools/call", { name: "nonexistent", arguments: {} }],
    ["unknown tool no args", "tools/call", { name: "nonexistent" }],
    ["known tool no arguments", "tools/call", { name: "list_collections" }],
    ["known tool null arguments", "tools/call", { name: "list_collections", arguments: null }],
    ["known tool string arguments", "tools/call", { name: "list_collections", arguments: "x" }],
    ["known tool array arguments", "tools/call", { name: "list_collections", arguments: [] }],
    ["required args missing arguments", "tools/call", { name: "get_title" }],
    ["missing name", "tools/call", {}],
    ["numeric name", "tools/call", { name: 5 }],
    ["unknown method", "resources/list", {}],
    ["prompts list", "prompts/list", {}],
    ["ping", "ping", undefined],
    ["tools/list cursor", "tools/list", { cursor: "x" }],
    ["completely unknown", "foo/bar", {}],
  ];
  for (const [label, method, params] of checks) {
    node.mock.setCase([]);
    rust.mock.setCase([]);
    const a = await node.rpc.request(method, params);
    const b = await rust.rpc.request(method, params);
    node.mock.take();
    rust.mock.take();
    const clean = (m) => ({ ...m, result: m.result?.tools ? { ...m.result, tools: m.result.tools.map(({ execution, ...t }) => t) } : m.result });
    const diff = firstDiff(strip(clean(a)), strip(clean(b)));
    if (diff) fail(`protocol: ${label}`, diff);
  }
}

async function startupChecks() {
  const results = [];
  const run = async (label, env, probe = true) => {
    const outcome = {};
    for (const kind of ["node", "rust"]) {
      const mock = await startMock();
      const full = { PATH: process.env.PATH, ...Object.fromEntries(Object.entries(env).map(([k, v]) => [k, v === "$MOCK" ? mock.origin : v])) };
      const rpc = spawnSide(kind, full);
      if (probe) {
        await rpc.initialize();
        mock.setCase([], { body: [] });
        await rpc.request("tools/call", { name: "list_collections", arguments: {} });
        const log = mock.take();
        await rpc.close();
        outcome[kind] = { stderr: rpc.stderr, code: (await rpc.exit).code, log: log.map((l) => ({ url: l.url, apiKey: l.apiKey })) };
      } else {
        outcome[kind] = { code: (await rpc.exit).code, stderr: rpc.stderr };
        rpc.proc.stdin.end();
      }
      await mock.close();
    }
    const ok = same(outcome.node, outcome.rust);
    results.push({ label, ok });
    if (!ok) fail(`startup: ${label}`, `node=${JSON.stringify(outcome.node)} rust=${JSON.stringify(outcome.rust)}`);
  };
  await run("no env", {}, false);
  await run("url without key", { HOLYARRS_URL: "http://x" }, false);
  await run("key without url", { HOLYARRS_API_KEY: "k" }, false);
  await run("blank url, server alias set", { HOLYARRS_URL: "   ", HOLYARRS_SERVER: "$MOCK", HOLYARRS_API_KEY: "k" }, false);
  await run("blank key", { HOLYARRS_URL: "$MOCK", HOLYARRS_API_KEY: "  " }, false);
  await run("HOLYARRS_SERVER alias", { HOLYARRS_SERVER: "$MOCK", HOLYARRS_API_KEY: "k" });
  await run("trailing slashes and whitespace", { HOLYARRS_URL: "  $MOCK///\n", HOLYARRS_API_KEY: " key\t" });
  await run("empty url falls back to alias", { HOLYARRS_URL: "", HOLYARRS_SERVER: "$MOCK", HOLYARRS_API_KEY: "k" });
  await run("URL base path", { HOLYARRS_URL: "$MOCK/holyarrs/", HOLYARRS_API_KEY: "k" });
  await run("URL with /api/v1", { HOLYARRS_URL: "$MOCK/api/v1/", HOLYARRS_API_KEY: "k" });
  await run("URL with /api", { HOLYARRS_URL: "$MOCK/api", HOLYARRS_API_KEY: "k" });
  await run("URL with base and upper case /API/V1", { HOLYARRS_URL: "$MOCK/sub/API/V1//", HOLYARRS_API_KEY: "k" });
  await run("URL with /api/v1/api", { HOLYARRS_URL: "$MOCK/api/v1/api", HOLYARRS_API_KEY: "k" });
  await run("URL with double slash before api", { HOLYARRS_URL: "$MOCK//api/v1", HOLYARRS_API_KEY: "k" });
  await run("uppercase scheme", { HOLYARRS_URL: "HTTP://127.0.0.1:1/", HOLYARRS_API_KEY: "k" });
  await run("unreachable host", { HOLYARRS_URL: "http://127.0.0.1:1", HOLYARRS_API_KEY: "k" });
  await run("scheme-less host", { HOLYARRS_URL: "127.0.0.1:1", HOLYARRS_API_KEY: "k" });
  await run("invalid url", { HOLYARRS_URL: "http://exa mple", HOLYARRS_API_KEY: "k" });
  await run("https scheme to plain port", { HOLYARRS_URL: "https://127.0.0.1:1", HOLYARRS_API_KEY: "k" });
  return results;
}

async function slowChecks(node, rust) {
  node.mock.setCase([], { hang: true });
  rust.mock.setCase([], { hang: true });
  const started = Date.now();
  const [a, b] = await Promise.all([
    node.rpc.request("tools/call", { name: "list_collections", arguments: {} }, 90000),
    rust.rpc.request("tools/call", { name: "list_collections", arguments: {} }, 90000),
  ]);
  node.mock.take();
  rust.mock.take();
  const elapsed = Date.now() - started;
  if (!same(strip(a), strip(b))) fail("timeout", `node=${JSON.stringify(strip(a))} rust=${JSON.stringify(strip(b))}`);
  return { text: textOf(a), elapsed };
}

async function main() {
  const node = await startSide("node");
  const rust = await startSide("rust");

  const stripVersion = (r) => ({ ...r, serverInfo: { ...r.serverInfo, version: "<ignored>" } });
  const initSame = same(stripVersion(node.init.result), stripVersion(rust.init.result));
  if (!initSame) fail("initialize", firstDiff(stripVersion(node.init.result), stripVersion(rust.init.result)));

  const stripExec = (tool) => {
    const { execution, ...rest } = tool;
    return rest;
  };
  const rows = new Map();
  const row = (name) => {
    if (!rows.has(name)) rows.set(name, { name });
    return rows.get(name);
  };

  const nodeNames = node.tools.map((t) => t.name);
  const rustNames = rust.tools.map((t) => t.name);
  const rustSet = new Set(rustNames);
  const nodeSet = new Set(nodeNames);
  for (const name of rustNames) if (!nodeSet.has(name)) fail("tools/list", `extra in Rust: ${name}`);
  if (JSON.stringify(nodeNames.filter((n) => rustSet.has(n))) !== JSON.stringify(rustNames.filter((n) => nodeSet.has(n))))
    fail("tools/list", "tool order differs");
  const listSame = same(node.listed.result.tools.map(stripExec), rust.listed.result.tools.map(stripExec));
  const listBytes = JSON.stringify(node.listed.result.tools.map(stripExec)) === JSON.stringify(rust.listed.result.tools.map(stripExec));

  for (const tool of node.tools) {
    const r = row(tool.name);
    const other = rust.tools.find((x) => x.name === tool.name);
    r.rust = Boolean(other);
    if (!other) continue;
    const a = stripExec(tool);
    const b = stripExec(other);
    r.desc = a.description === b.description;
    r.annotations = same(a.annotations, b.annotations);
    r.schema = same(a.inputSchema, b.inputSchema);
    if (!r.desc) fail(`${tool.name} description`, firstDiff(a.description, b.description));
    if (!r.annotations) fail(`${tool.name} annotations`, firstDiff(a.annotations, b.annotations));
    if (!r.schema) fail(`${tool.name} schema`, firstDiff(a.inputSchema, b.inputSchema));
    if (!same(a, b) && r.desc && r.annotations && r.schema) fail(`${tool.name} fields`, firstDiff(a, b));
  }

  const selected = (name, file = "") => !only || name.includes(only) || file.includes(only);

  for (const t of node.tools) {
    if (!selected(t.name) || !rustSet.has(t.name)) continue;
    const r = row(t.name);
    let ok = 0;
    let total = 0;
    for (const bad of badArguments(t.inputSchema)) {
      total++;
      const a = await call(node, t.name, bad.value);
      const b = await call(rust, t.name, bad.value);
      const problems = compareCalls(a, b);
      if (!problems.length) ok++;
      else fail(`${t.name} validation [${bad.label}]`, problems.join("; "));
    }
    r.validation = `${ok}/${total}`;
  }

  const runCase = async (item, label, counter) => {
    const r = row(item.tool);
    r[counter] ??= { ok: 0, total: 0 };
    r[counter].total++;
    const a = await call(node, item.tool, item.args, item.routes, item.otherwise);
    const b = await call(rust, item.tool, item.args, item.routes, item.otherwise);
    const problems = compareCalls(a, b);
    if (!problems.length) r[counter].ok++;
    else fail(label, problems.join("; "));
  };

  let handCount = 0;
  for (const item of cases) {
    if (!selected(item.tool)) continue;
    if (!nodeSet.has(item.tool)) {
      fail(`${item.tool} call`, "tool is not listed by the original");
      continue;
    }
    handCount++;
    await runCase(item, `${item.tool} (${item.label ?? JSON.stringify(item.args).slice(0, 80)}) call #${handCount}`, "calls");
  }

  let autoCount = 0;
  for (const t of node.tools) {
    if (!selected(t.name)) continue;
    for (const [setName, toolArgs] of argSets(t)) {
      for (const [replyName, reply] of Object.entries(REPLIES)) {
        autoCount++;
        await runCase({ tool: t.name, args: toolArgs, otherwise: reply }, `${t.name} auto [${setName} / ${replyName}]`, "auto");
      }
    }
  }

  await protocolChecks(node, rust);

  const slow = flag("--skip-slow") ? undefined : await slowChecks(node, rust);

  await stopSide(node);
  await stopSide(rust);

  const startup = await startupChecks();

  report({ rows, initSame, listSame, listBytes, nodeCount: nodeNames.length, rustCount: rustNames.length, handCount, autoCount, startup, slow });
}

function report({ rows, initSame, listSame, listBytes, nodeCount, rustCount, handCount, autoCount, startup, slow }) {
  const mark = (v) => (v === undefined ? "-" : v ? "ok" : "DIFF");
  const list = [...rows.values()];
  console.log("\n" + [pad("tool", 34), pad("rust", 8), pad("schema", 7), pad("descr", 6), pad("annot", 6), pad("valid", 8), pad("calls", 8), "auto"].join(" "));
  const ratio = (c) => (c ? `${c.ok}/${c.total}` : "-");
  for (const r of list)
    console.log([pad(r.name, 34), pad(r.rust ? "listed" : "MISSING", 8), pad(mark(r.schema), 7), pad(mark(r.desc), 6), pad(mark(r.annotations), 6), pad(r.validation ?? "-", 8), pad(ratio(r.calls), 8), ratio(r.auto)].join(" "));
  const sum = (key, field) => list.reduce((n, r) => n + (r[key]?.[field] ?? 0), 0);
  const validation = list.reduce((acc, r) => {
    const [ok, total] = (r.validation ?? "0/0").split("/").map(Number);
    return [acc[0] + ok, acc[1] + total];
  }, [0, 0]);
  console.log(`\ntools/list: original ${nodeCount}, rust ${rustCount}; byte-identical (minus execution field): ${listBytes ? "yes" : "NO"}; deep-equal: ${listSame ? "yes" : "NO"}`);
  console.log(`initialize (serverInfo.version ignored): ${mark(initSame)}`);
  for (const s of startup) console.log(`startup, ${s.label}: ${mark(s.ok)}`);
  if (slow) console.log(`timeout case: ${slow.text} (${slow.elapsed} ms)`);
  console.log(`validation cases: ${validation[0]}/${validation[1]}; handwritten calls: ${sum("calls", "ok")}/${sum("calls", "total")}; generated calls: ${sum("auto", "ok")}/${sum("auto", "total")}`);
  if (failures.length) {
    console.log(`\n${failures.length} difference(s):`);
    const limit = verbose ? failures.length : 60;
    for (const f of failures.slice(0, limit)) console.log(`  - ${f.where}: ${verbose ? f.detail : String(f.detail).slice(0, 500)}`);
    if (failures.length > limit) console.log(`  ... ${failures.length - limit} more (use --verbose)`);
  } else console.log("\nno differences");
  process.exit(failures.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
