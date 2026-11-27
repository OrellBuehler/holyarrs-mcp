import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { buildQS, ok, err, pick, summarizeIn, READ, UPDATE, WRITE } from "../holyarrs/format.js";
import type { HolyArrsClient } from "../holyarrs/client.js";

const detailedParam = z.boolean().optional().describe("Raw payload");

const dateOrTime = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2}))?$/;

function summarizeCheck(c: Record<string, unknown>) {
  return pick(c, ["key", "kind", "subject", "state", "message", "since", "checked_at"]);
}

export function registerSystemTools(server: McpServer, client: HolyArrsClient) {
  server.tool(
    "get_about",
    "Get this HolyArrs's version, Go and SQLite versions, OS, container flag, schema number, config folder, uptime and start time.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/app/about"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_health",
    "Quick health: ok, version, schema, uptime, state of every source and downloader, URL base and database write timings. list_health_checks says what is wrong.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/health"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_health_checks",
    "List the health checks from their last run, worst first (library folders, disk space, sources, downloaders, backups, update) with state (ok, warning, error), message and since. Does not run them; use run_health_checks for fresh results.",
    { detailed: detailedParam },
    READ,
    async ({ detailed }) => {
      try {
        return ok(
          summarizeIn(
            await client.get("/api/v1/health/checks"),
            "checks",
            summarizeCheck,
            detailed,
          ),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "run_health_checks",
    "Run the health checks now and return fresh results like list_health_checks, all or one group. State changes that hold past the flap guard also send Alerts.",
    {
      only: z
        .enum(["backups", "library_folder", "source", "downloader"])
        .optional()
        .describe("Only this group (default all)"),
      detailed: detailedParam,
    },
    WRITE,
    async ({ only, detailed }) => {
      try {
        const data = await client.post(`/api/v1/health/checks/run${buildQS({ only })}`);
        return ok(summarizeIn(data, "checks", summarizeCheck, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_health_states",
    "Get the running state of every background stage, part and linked app, plus safe mode. Look for a state other than running, a reason, stuck: true or many restarts.",
    { detailed: detailedParam },
    READ,
    async ({ detailed }) => {
      try {
        return ok(
          summarizeIn(
            await client.get("/api/v1/health/states"),
            "states",
            (s) =>
              pick(s, [
                "key",
                "kind",
                "name",
                "state",
                "reason",
                "since",
                "stuck",
                "restarts",
                "last_pass",
              ]),
            detailed,
          ),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_disk_space",
    "Get free and total bytes (-1 is unknown) for every library folder.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/health/disks"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_metadata_health",
    "Check whether the metadata server answers: up: true, or up: false with a message.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/metadata/health"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_update_status",
    "Get the update check's last answer: newest version, whether it is newer than the running one, release link, notes and any problem. Never asks the feed itself and never installs anything.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/app/update"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_logs",
    "Read the app log, newest first. Needs an API key with the admin scope (403 otherwise). Secrets are masked. Returns lines (at, level, text), the total and the offset and limit used; 503 when this install keeps no log file.",
    {
      level: z
        .enum(["info", "warning", "error"])
        .optional()
        .describe("Lowest level to show (default all)"),
      q: z.string().max(200).optional().describe("Only lines containing this text, any case"),
      from: z
        .string()
        .regex(dateOrTime)
        .optional()
        .describe("Start day (2026-10-01) or RFC 3339 time"),
      to: z.string().regex(dateOrTime).optional().describe("End day (included) or RFC 3339 time"),
      offset: z.number().int().min(0).optional().describe("Lines to skip"),
      limit: z.number().int().min(1).max(200).optional().describe("Lines to return (default 50)"),
    },
    READ,
    async ({ level, q, from, to, offset, limit }) => {
      try {
        const qs = buildQS({ level, q, from, to, offset, limit: limit ?? 50 });
        return ok(await client.get(`/api/v1/logs${qs}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_parts",
    "List the app's parts (movies, shows, music, subtitles, requests, sources) with on/off, running state, why one is not running, and whether safe mode is active. Read only; detailed adds the screen-to-part map and stages.",
    { detailed: detailedParam },
    READ,
    async ({ detailed }) => {
      try {
        const data = await client.get("/api/v1/parts");
        if (detailed) return ok(data);
        const { parts, safe_mode } = data as Record<string, unknown>;
        return ok({ safe_mode, parts });
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_messages",
    "List the in-app messages of this key's user, newest first, with the unread count. Approvers also get how many requests wait; library managers how many reports are open.",
    {
      limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .optional()
        .describe("Messages to return (default 30)"),
    },
    READ,
    async ({ limit }) => {
      try {
        return ok(await client.get(`/api/v1/messages${buildQS({ limit })}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "mark_messages_read",
    "Mark every in-app message of this key's user as read; single messages cannot be picked.",
    {},
    UPDATE,
    async () => {
      try {
        return ok(await client.post("/api/v1/messages/read"));
      } catch (e) {
        return err(e);
      }
    },
  );
}
