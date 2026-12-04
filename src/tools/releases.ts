import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  buildQS,
  ok,
  err,
  pick,
  pruneUndefined,
  summarizeIn,
  id,
  READ,
  WRITE,
  DELETE,
} from "../holyarrs/format.js";
import type { HolyArrsClient } from "../holyarrs/client.js";

type Reason = { effect?: string; text?: string };

const releaseKeys = [
  "id",
  "name",
  "source_name",
  "source_id",
  "protocol",
  "size",
  "seeders",
  "peers",
  "files",
  "published_at",
  "state",
  "found_by",
  "outcome",
  "passed",
  "rank",
  "points",
  "step",
  "good_enough",
  "needs_force",
  "gate_skipped",
  "hold_until",
  "title_id",
  "title_name",
  "version",
  "episode",
  "album",
  "slot_id",
  "slot_ids",
  "turned_down_for",
  "read",
];

const copyKeys = [
  "version",
  "pick_rules",
  "episodes",
  "album",
  "outcome",
  "passed",
  "points",
  "step",
  "good_enough",
  "has_file",
];

const decisionKeys = [
  "slot_id",
  "title_id",
  "title",
  "year",
  "version",
  "versions",
  "kind",
  "why",
  "reason",
  "release_id",
  "release_name",
  "has_copy",
  "since",
  "retry_at",
  "album",
  "download_id",
  "pack_slot_ids",
  "import_file",
  "import_folder",
  "reading",
];

function reasonTexts(r: Record<string, unknown>, effects: string[]) {
  const list = Array.isArray(r.reasons) ? (r.reasons as Reason[]) : [];
  const texts = list.filter((x) => x && effects.includes(x.effect ?? "")).map((x) => x.text);
  return texts.length ? texts : undefined;
}

function ageDays(published: unknown) {
  const t = typeof published === "string" ? Date.parse(published) : NaN;
  return Number.isNaN(t) ? undefined : Math.round(((Date.now() - t) / 86_400_000) * 10) / 10;
}

function summarizeRelease(r: Record<string, unknown>) {
  return pruneUndefined({
    ...pick(r, releaseKeys),
    age_days: ageDays(r.published_at),
    refusal_reasons: reasonTexts(r, ["fail"]),
    warnings: reasonTexts(r, ["warn", "hold"]),
  });
}

function summarizeCopy(c: Record<string, unknown>) {
  return pruneUndefined({
    ...pick(c, copyKeys),
    refusal_reasons: reasonTexts(c, ["fail"]),
    warnings: reasonTexts(c, ["warn", "hold"]),
  });
}

function summarizeNameCheck(data: unknown, detailed?: boolean) {
  if (detailed || !data || typeof data !== "object") return data;
  const r = data as Record<string, unknown>;
  const copies = Array.isArray(r.copies)
    ? r.copies.map((c) => summarizeCopy(c as Record<string, unknown>))
    : r.copies;
  return pruneUndefined({ ...pick(r, ["name", "read", "title", "note"]), copies });
}

function summarizeDecision(d: Record<string, unknown>) {
  const episode = d.episode as { label?: string; name?: string } | undefined;
  return pruneUndefined({
    ...pick(d, decisionKeys),
    episode: episode?.label,
    episode_name: episode?.name,
    pack_episodes: Array.isArray(d.pack) ? d.pack.length : undefined,
  });
}

const releaseId = (from: string) => id.describe(`Release id from ${from}`);
const ref = z.number();
const limit = (dflt: number) => z.number().optional().describe(`Page size (default ${dflt})`);
const detailed = z.boolean().optional().describe("Raw releases (large)");
const kind = z.enum(["movie", "show", "artist"]).optional().describe("Only this kind");

export function registerReleaseTools(server: McpServer, client: HolyArrsClient) {
  server.tool(
    "search_title",
    "Search the Sources now for releases of a title; returns job_ids for list_searches. The best passing release is sent to a Downloader unless choose is false, which only judges and stores releases for list_releases and choose_release. slot_id, item_id, season or album_id narrow it, else every Slot that is looking is searched. words (movies and shows, choose false only) searches typed words instead of the title.",
    {
      id: id.describe("Title id"),
      slot_id: ref.optional().describe("Only this Slot"),
      item_id: ref.optional().describe("Shows: only this episode id (from list_episodes)"),
      season: z.number().optional().describe("Shows: only this season (0 is specials)"),
      album_id: ref.optional().describe("Artists: only this album"),
      choose: z.boolean().optional().describe("false: only judge and store (default true)"),
      words: z.string().min(3).max(120).optional().describe("Search these words instead"),
    },
    WRITE,
    async ({ id, slot_id, item_id, season, album_id, choose, words }) => {
      try {
        if (words !== undefined && choose !== false) {
          throw new Error("words need choose false");
        }
        const body = pruneUndefined({ slot_id, item_id, season, album_id, choose, words });
        return ok(await client.post(`/api/v1/titles/${id}/search`, body));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_releases",
    "List the releases found by a title's newest searches, best first: id (for choose_release or turn_down_release), name, source, size, seeders, age_days, outcome, points, refusal_reasons and warnings. Also total, running_job_ids and rules_changed (true: search again).",
    {
      id: id.describe("Title id"),
      slot_id: ref.optional().describe("Only this Slot"),
      item_id: ref.optional().describe("Shows: only this episode id"),
      season: z.number().optional().describe("Shows: only this season"),
      album_id: ref.optional().describe("Artists: only this album"),
      limit: limit(100),
      detailed,
    },
    READ,
    async ({ id, slot_id, item_id, season, album_id, limit, detailed }) => {
      try {
        const qs = buildQS({ slot_id, item_id, season, album_id, limit });
        const data = await client.get(`/api/v1/titles/${id}/releases${qs}`);
        return ok(summarizeIn(data, "releases", summarizeRelease, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_release_files",
    "List the files inside a torrent release before choosing it: path and size, biggest first (up to 500) and the total. With no list, reason says why (usenet, magnet, grab_limit, key_changed, unreadable, not_torrent). Reads the .torrent from its Source; skipped (grab_limit) where that would use up a grab.",
    { id: id.describe("Release id from list_releases") },
    READ,
    async ({ id }) => {
      try {
        return ok(await client.get(`/api/v1/release-files/${id}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_search_outcome",
    "Say why a title's newest search found nothing: empty false means never searched or a release was chosen; empty true with refused true means every release failed the Pick rules.",
    { id: id.describe("Title id") },
    READ,
    async ({ id }) => {
      try {
        return ok(await client.get(`/api/v1/titles/${id}/search-outcome`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "choose_release",
    "Send a release from list_releases to its Slot(s) now (a pack goes to every Slot it fills unless slot_id is given). A release that failed the Pick rules, was turned down or was judged for another Slot is refused with 409 and needs_force: show the reasons to the person and retry with force true only if they accept.",
    {
      id: releaseId("list_releases"),
      force: z.boolean().optional().describe("Send anyway (only after the person accepts)"),
      slot_id: ref.optional().describe("Send to this Slot instead"),
    },
    WRITE,
    async ({ id, force, slot_id }) => {
      try {
        const body = pruneUndefined({ force, slot_id });
        return ok(await client.post(`/api/v1/releases/${id}/choose`, body));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "turn_down_release",
    "Put a release on the Turned down list so it is never picked again for its Slots. Does not stop a running download (use remove_download with turn_down, or mark_download_failed). Undo with remove_turned_down.",
    {
      id: releaseId("list_releases"),
      reason: z.string().optional().describe("Why (default: by hand)"),
    },
    WRITE,
    async ({ id, reason }) => {
      try {
        const body = pruneUndefined({ reason });
        return ok(await client.post(`/api/v1/releases/${id}/turn-down`, body));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "check_release_name",
    "Dry run: show how a release name is read, which Library title it matches and how each copy's Pick rules judge it. Nothing is stored or sent.",
    {
      name: z.string().describe("Release name"),
      title_id: ref.optional().describe("Only match this Library title"),
      detailed: z.boolean().optional().describe("Raw answer with the parse"),
    },
    READ,
    async ({ name, title_id, detailed }) => {
      try {
        const body = pruneUndefined({ name, title_id });
        const data = await client.post("/api/v1/releases/name-check", body);
        return ok(summarizeNameCheck(data, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "search_missing",
    "Queue a background job that searches every Slot still missing a copy and sends passing releases itself (may start many downloads). Returns job_ids.",
    { kind },
    WRITE,
    async ({ kind }) => {
      try {
        return ok(await client.post("/api/v1/search/missing", pruneUndefined({ kind })));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "search_better",
    "Queue a background job that searches for a better copy of every title wanting an upgrade and sends releases itself. Returns job_ids.",
    { kind },
    WRITE,
    async ({ kind }) => {
      try {
        return ok(await client.post("/api/v1/search/better", pruneUndefined({ kind })));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "run_feed_check",
    "Check the Sources' feeds for new releases now instead of on schedule; matches for wanted Slots are sent when they pass.",
    {},
    WRITE,
    async () => {
      try {
        return ok(await client.post("/api/v1/search/feed-check"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_searches",
    "List running and recent searches with outcome, counts and the picked release. Use it to follow job_ids from the search tools.",
    { limit: limit(10) },
    READ,
    async ({ limit }) => {
      try {
        return ok(await client.get(`/api/v1/searches${buildQS({ limit })}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_held_releases",
    "List Held releases: they passed the Pick rules but wait (hold_until; warnings say why) and are sent when the hold ends.",
    { limit: limit(50), detailed },
    READ,
    async ({ limit, detailed }) => {
      try {
        const data = await client.get(`/api/v1/held${buildQS({ limit })}`);
        return ok(summarizeIn(data, "releases", summarizeRelease, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "remove_held_release",
    "Stop waiting for one Held release: it is passed over and its Slots go back to looking.",
    { id: releaseId("list_held_releases") },
    DELETE,
    async ({ id }) => {
      try {
        return ok(await client.delete(`/api/v1/held/${id}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_turned_down",
    "List the Turned down releases (blocklist), newest first; they are never picked again. The reason is in refusal_reasons.",
    { limit: limit(50), detailed },
    READ,
    async ({ limit, detailed }) => {
      try {
        const data = await client.get(`/api/v1/turned-down${buildQS({ limit })}`);
        return ok(summarizeIn(data, "releases", summarizeRelease, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "remove_turned_down",
    "Take a release off the Turned down list so it can be picked again.",
    { id: releaseId("list_turned_down") },
    DELETE,
    async ({ id }) => {
      try {
        return ok(await client.delete(`/api/v1/turned-down/${id}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_needs_decision",
    "List items waiting on Needs a decision, where the automatic flow stopped: slot_id (for decide_needs_decision), title, why, reason, last release and download, retry_at.",
    { detailed: z.boolean().optional().describe("Raw items (large)") },
    READ,
    async ({ detailed }) => {
      try {
        const data = await client.get("/api/v1/needs-decision");
        return ok(summarizeIn(data, "items", summarizeDecision, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "decide_needs_decision",
    "Answer one Needs a decision item. search: search again. turn_down: turn down the last download's release, then search again. stop: stop looking (Keep up to date turns off for it). import: import a movie's single finished video (replace true if it has a file); shows and packs use import_files_by_hand.",
    {
      id: id.describe("slot_id from list_needs_decision (not a download id)"),
      action: z.enum(["search", "turn_down", "stop", "import"]).describe("What to do"),
      pack: z.boolean().optional().describe("Act on every Slot of the same download"),
      replace: z.boolean().optional().describe("import: replace the existing file"),
    },
    WRITE,
    async ({ id, action, pack, replace }) => {
      try {
        const body = pruneUndefined({ action, pack, replace });
        return ok(await client.post(`/api/v1/needs-decision/${id}/decide`, body));
      } catch (e) {
        return err(e);
      }
    },
  );
}
