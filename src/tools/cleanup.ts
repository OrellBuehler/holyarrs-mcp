import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  ok,
  err,
  pruneUndefined,
  summarizeIn,
  id,
  DELETE,
  READ,
  UPDATE,
  WRITE,
} from "../holyarrs/format.js";
import type { HolyArrsClient } from "../holyarrs/client.js";

type Row = Record<string, unknown>;

const RULE_KEYS = [
  "name",
  "kind",
  "library_folder_id",
  "conditions",
  "grace_days",
  "never_add",
  "plex_label",
  "state",
];

const days = z.number().int().min(0).max(3650);

const conditions = z
  .object({
    finished_by: z
      .object({
        people: z.array(z.string()).describe("People keys from list_cleanup_rules; [] is everyone"),
        days: days.describe("Finished at least this many days ago"),
      })
      .optional()
      .describe("Every chosen person finished it"),
    last_watched_days: days.optional().describe("Last watched at least this many days ago"),
    added_unwatched_days: days.optional().describe("Added this long ago and never watched"),
    asked_by: z.array(id).optional().describe("User ids: one of them asked for it"),
  })
  .describe("All set conditions must hold; set at least one. Watch ones need watch history on");

const ruleFields = {
  name: z.string().min(1).max(100).describe("Rule name"),
  kind: z.enum(["movie", "show"]).describe("Titles it looks at"),
  conditions,
  library_folder_id: id.nullable().optional().describe("Only this Library folder (null: all)"),
  grace_days: z
    .number()
    .int()
    .min(0)
    .max(365)
    .optional()
    .describe("Days on Leaving soon before deletion (default 0)"),
  never_add: z.boolean().optional().describe("Also put deleted titles on Never-add"),
  plex_label: z.boolean().optional().describe("Label Leaving soon titles in Plex"),
};

function withoutPlan(m: Row): Row {
  return Object.fromEntries(Object.entries(m).filter(([k]) => k !== "plan"));
}

export function registerCleanupTools(server: McpServer, client: HolyArrsClient) {
  server.tool(
    "list_cleanup_rules",
    "List the clean-up rules (they pick movies and shows to leave the Library), whether watch history is on, and the people a finished_by condition can name. Needs the admin scope.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/library/cleanup-rules"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "create_cleanup_rule",
    "Add a clean-up rule. It starts in state preview and deletes nothing until preview_cleanup_rule was run and update_cleanup_rule turns it on. Never picks titles marked Keep, protected, downloading, asked for and not yet available, or added today.",
    ruleFields,
    WRITE,
    async (rule) => {
      try {
        return ok(await client.post("/api/v1/library/cleanup-rules", pruneUndefined(rule)));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "update_cleanup_rule",
    "Change a clean-up rule; fields left out keep their value, conditions are replaced whole. State on is refused (409) unless preview_cleanup_rule ran for it within a day, and changing kind, folder or conditions needs a new preview. Once on, the daily run puts picked titles on Leaving soon, then deletes them (files go to the holding folder).",
    {
      id: id.describe("Rule id from list_cleanup_rules"),
      ...Object.fromEntries(
        Object.entries(ruleFields).map(([k, v]) => [k, v.optional().describe(v.description ?? k)]),
      ),
      state: z.enum(["preview", "on", "off"]).optional().describe("on lets it delete"),
    },
    UPDATE,
    async ({ id, ...changes }) => {
      try {
        const data = (await client.get("/api/v1/library/cleanup-rules")) as Row | null;
        const list = Array.isArray(data?.rules) ? (data.rules as Row[]) : [];
        const old = list.find((r) => r.id === id);
        if (!old) throw new Error(`no clean-up rule ${id}`);
        const kept = Object.fromEntries(RULE_KEYS.filter((k) => k in old).map((k) => [k, old[k]]));
        return ok(
          await client.put(`/api/v1/library/cleanup-rules/${id}`, {
            ...kept,
            ...pruneUndefined(changes),
          }),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "delete_cleanup_rule",
    "Delete a clean-up rule. Titles it already put on Leaving soon are taken off at the next run unless another rule picks them.",
    { id: id.describe("Rule id from list_cleanup_rules") },
    DELETE,
    async ({ id }) => {
      try {
        return ok(await client.delete(`/api/v1/library/cleanup-rules/${id}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "preview_cleanup_rule",
    "Show what a clean-up rule would pick today: matches (with why), skipped (with the reason), bytes, and too_wide when it picks over a quarter of the titles, which a run refuses. Deletes nothing. With id it previews a saved rule and lets it be turned on for a day; else send rule to try an unsaved one.",
    {
      id: id.optional().describe("Saved rule id"),
      rule: z.object(ruleFields).optional().describe("An unsaved rule, as in create_cleanup_rule"),
      detailed: z.boolean().optional().describe("Keep each match's delete plan (large)"),
    },
    READ,
    async ({ id, rule, detailed }) => {
      try {
        if ((id === undefined) === (rule === undefined)) {
          throw new Error("send either id or rule");
        }
        const data =
          id !== undefined
            ? await client.get(`/api/v1/library/cleanup-rules/${id}/preview`)
            : await client.post("/api/v1/library/cleanup-rules/preview", pruneUndefined(rule!));
        return ok(
          summarizeIn(
            summarizeIn(data, "matches", withoutPlan, detailed),
            "skipped",
            withoutPlan,
            detailed,
          ),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_leaving_soon",
    "List the titles clean-up rules will delete, soonest first: id, kind, name, bytes, why and leaves_at. set_title_keep takes one off.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/library/leaving-soon"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_title_keep",
    "Get a title's Keep mark (clean-up rules never pick a kept title) and leaves_at when it is on Leaving soon.",
    { id: id.describe("Title id") },
    READ,
    async ({ id }) => {
      try {
        return ok(await client.get(`/api/v1/titles/${id}/keep`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "set_title_keep",
    "Set or clear a title's Keep mark. A kept title is never picked by clean-up rules and leaves the Leaving soon list at once.",
    { id: id.describe("Title id"), keep: z.boolean().describe("Keep it, or clear the mark") },
    UPDATE,
    async ({ id, keep }) => {
      try {
        return ok(await client.put(`/api/v1/titles/${id}/keep`, { keep }));
      } catch (e) {
        return err(e);
      }
    },
  );
}
