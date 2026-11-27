import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { buildQS, ok, err, pick, summarizeIn, READ, UPDATE, WRITE } from "../holyarrs/format.js";
import type { HolyArrsClient } from "../holyarrs/client.js";

const detailedParam = z
  .boolean()
  .optional()
  .describe("Return the full server payload instead of the summary (default false)");

const dateOrTime = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2}))?$/;

function summarizeCheck(c: Record<string, unknown>) {
  return pick(c, ["key", "kind", "subject", "state", "message", "since", "checked_at"]);
}

export function registerSystemTools(server: McpServer, client: HolyArrsClient) {
  server.tool(
    "get_about",
    "Get what this HolyArrs is: version, Go and SQLite versions, OS, whether it runs in a container, schema (migration) number, config folder, start folder, uptime and start time.",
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
    "Get the program's quick health: ok, version, schema, uptime, the state of every source and downloader, live-screen clients, URL base and database write timings. Use list_health_checks for what is wrong and why.",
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
    "List the health checks from their last run, worst first: library folders, free disk space, sources, downloaders, backups, update and more, each with a state (ok, warning or error), a plain-words message and since when. Also returns the overall worst state and any download clients whose background reads fail (sync). Does not run the checks; use run_health_checks for fresh results.",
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
    "Run the health checks now and return the fresh results in the same shape as list_health_checks. Run all of them, or only one group right after fixing something (backups, library_folder, source or downloader). An unhealthy or recovered state that holds past the flap guard also sends the Alerts that listen for it.",
    {
      only: z
        .enum(["backups", "library_folder", "source", "downloader"])
        .optional()
        .describe("Run only this group of checks (default: all of them)"),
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
    "Get the running state of every background stage (downloads sync, backups, schedules, health checks and so on), every part (movies, shows, music, subtitles, requests, sources) and every linked app (sources, downloaders, subtitle sites, media servers), plus whether the app runs in safe mode. Look for a state other than running, a reason, stuck: true or many restarts.",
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
    "Get free and total space in bytes for every library folder (-1 means unknown), with its path, kind and label.",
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
    "Check whether the metadata server answers. Returns up: true, or up: false with a message explaining why.",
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
    "Get the update check's last answer: whether the check is on, the feed it asks, when it last asked, the newest version, whether it is newer than the running one (newer), a link to the release, short notes and any problem. Never asks the feed itself and never installs anything.",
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
    "Read the app log, newest first. Needs an API key with the admin scope; other keys get a 403. Secrets are masked by the server. Filter by level (info shows everything, warning shows warnings and errors, error only errors), by text, or by a day or time range. Returns the lines (at, level, text), the total number of matches and the offset and limit used; page with offset. Fails with 503 when this install keeps no log file.",
    {
      level: z
        .enum(["info", "warning", "error"])
        .optional()
        .describe("Least serious level to show (default: all levels)"),
      q: z
        .string()
        .max(200)
        .optional()
        .describe("Only lines that contain this text, any case (up to 200 characters)"),
      from: z
        .string()
        .regex(dateOrTime)
        .optional()
        .describe("Start: a day like 2026-10-01 or a full RFC 3339 time"),
      to: z
        .string()
        .regex(dateOrTime)
        .optional()
        .describe(
          "End: a day like 2026-10-31 (that whole day is included) or a full RFC 3339 time",
        ),
      offset: z.number().int().min(0).optional().describe("Lines to skip (default 0)"),
      limit: z
        .number()
        .int()
        .min(1)
        .max(200)
        .optional()
        .describe("Lines to return (1 to 200, default 50)"),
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
    "List the app's parts (movies, shows, music, subtitles, requests, sources) with whether each is switched on, its running state and why it is not running, plus whether safe mode is active. Read only: turning parts on, off or restarting them is not offered. detailed adds the screen-to-part map and the stage list.",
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
    "List the in-app messages of the user this key belongs to, newest first (approved, turned_down, ready or fixed, with the request or title they are about and when they were read), plus the unread count. People who approve requests also get how many are waiting, and people who manage the library how many reports are open.",
    {
      limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .optional()
        .describe("Messages to return (1 to 500, default 30 on the server)"),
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
    "Mark every in-app message of the user this key belongs to as read. There is no way to pick single messages.",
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
