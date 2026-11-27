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

const pageSize = (max: number) => z.number().int().min(1).max(max);

export function registerReleaseTools(server: McpServer, client: HolyArrsClient) {
  server.tool(
    "search_title",
    "Search the Sources for releases of a title right now (movie, show or artist). It queues background search jobs and returns their job_ids; follow them with list_searches, then read the result with list_releases. With choose true (the default) HolyArrs judges every release against the title's Pick rules and sends the best passing one to a Downloader by itself. With choose false it only judges and stores the releases, so you can read them with list_releases and send one yourself with choose_release (a show needs an episode or season for that, an artist needs album_id). Movie: searches every Slot that is looking, or only slot_id. Show: slot_id (one episode Slot), item_id (one episode in every Version), season (0 is specials) or none of them for every season that is looking; version_id narrows to one Version. Artist: album_id (one album) or none for every album that is looking. A hand search skips the protocol wait and a closed Release gate (said in each verdict). A finished download that failed to import is imported again instead of searched (imports_again counts them). Fails with 409 when no Source is on to search.",
    {
      id: id.describe("Title id"),
      slot_id: id.optional().describe("Search only this Slot (a movie Version, or one episode)"),
      item_id: id
        .optional()
        .describe("Shows: search this episode in every Version. Artists: the album of this track"),
      season: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("Shows: search this season (0 is specials)"),
      album_id: id.optional().describe("Artists: search this album"),
      version_id: id.optional().describe("Shows and artists: only this Version"),
      choose: z
        .boolean()
        .optional()
        .describe(
          "Default true: HolyArrs picks the best release and sends it. False: only judge and store the releases for list_releases and choose_release",
        ),
    },
    WRITE,
    async ({ id, slot_id, item_id, season, album_id, version_id, choose }) => {
      try {
        const body = pruneUndefined({ slot_id, item_id, season, album_id, version_id, choose });
        return ok(await client.post(`/api/v1/titles/${id}/search`, body));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_releases",
    "List the releases found by the newest search of each Slot of a title, best first: chosen, held, judged, passed over, refused. Summarized by default: id (use it with choose_release or turn_down_release), name, source_name, protocol, size in bytes, seeders, age_days, state, outcome (chosen, held, passed_over or refused), passed, rank, points (the score), good_enough, needs_force, read (resolution, source, codec, group...), the episode or album it holds, refusal_reasons and warnings. detailed returns the raw payload with the whole verdict and every reason. The answer also has total, limit, offset, running_job_ids (searches of this title still going) and rules_changed (true when the Pick rules changed since the search, so search again); with nothing found it adds last_search. For a show filter by slot_id, item_id, season or version_id, for an artist by album_id.",
    {
      id: id.describe("Title id"),
      slot_id: id.optional().describe("Only the releases of this Slot"),
      item_id: id.optional().describe("Shows: only the releases of this episode"),
      season: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("Shows: only this season (0 is specials)"),
      version_id: id.optional().describe("Only this Version"),
      album_id: id.optional().describe("Artists: only this album"),
      limit: pageSize(500).optional().describe("Page size (1 to 500, default 100)"),
      offset: z.number().int().min(0).optional().describe("How many releases to skip"),
      detailed: z.boolean().optional().describe("Return the raw releases with their full verdicts"),
    },
    READ,
    async ({ id, slot_id, item_id, season, version_id, album_id, limit, offset, detailed }) => {
      try {
        const qs = buildQS({ slot_id, item_id, season, version_id, album_id, limit, offset });
        const data = await client.get(`/api/v1/titles/${id}/releases${qs}`);
        return ok(summarizeIn(data, "releases", summarizeRelease, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_search_outcome",
    "Say why a title's newest search found nothing. The answer is { empty: false } when the title was never searched or the last search chose a release. Otherwise empty is true, with at (when) and refused: true when releases were found but every one failed the Pick rules (read the reasons with list_releases). Callers with settings permission also get sources (Sources that were paused or failed) and note. Use it after search_title when list_releases comes back empty.",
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
    "Send a release you read with list_releases to its Slot now; HolyArrs queues it for a Downloader and the answer says which Slots it went to (slot_id, slot_ids), any warnings and whether it was forced. A season pack or multi-episode release chosen without slot_id is sent once for every Slot it fills that can take it, as one download. Pass slot_id to pick the Slot yourself; it can be needed when the release matched no Slot (the answer is then a 400 saying so). A release that failed the Pick rules, was turned down or was judged for another Slot is NOT sent: the answer is a 409 error with needs_force true and the reasons. Show those reasons to the person and only retry with force true when they accept them (force never overrides a protected copy; a busy Slot or a Slot that needs a decision also answers 409). A title that is not out yet, or a Version that already has a good enough copy, is allowed with a warning and the new copy replaces the old one on import.",
    {
      id: id.describe("Release id from list_releases"),
      force: z
        .boolean()
        .optional()
        .describe(
          "Send it although it failed the Pick rules, was turned down or was judged for another Slot (default false; only after the person accepted the reasons)",
        ),
      slot_id: id
        .optional()
        .describe(
          "Send it to this Slot (an episode, or a movie Version) instead of the matched ones",
        ),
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
    "Put a release on the Turned down list, so it is never picked again for its Slots. With slot_id it is turned down for that Slot (episode) only and is still judged for the others. A held release leaves its Slots, which go back to looking. Returns the release. This does not touch a download that already runs: for that use remove_download with turn_down, or mark_download_failed. Undo with remove_turned_down. With block_group true the release's group is also added to the blocked groups of the Pick rules its Slots use; that edits Pick rules shared by every title that uses them, and fails with 400 when the name shows no group (nothing is turned down then).",
    {
      id: id.describe("Release id from list_releases"),
      reason: z
        .string()
        .max(500)
        .optional()
        .describe("Why (at most 500 characters; default 'turned down by hand')"),
      slot_id: id.optional().describe("Turn it down for this Slot (episode) only"),
      block_group: z
        .boolean()
        .optional()
        .describe(
          "Also block the release group in the Pick rules of the Slots involved (default false; edits shared Pick rules)",
        ),
    },
    WRITE,
    async ({ id, reason, slot_id, block_group }) => {
      try {
        const body = pruneUndefined({ reason, slot_id, block_group });
        return ok(await client.post(`/api/v1/releases/${id}/turn-down`, body));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "check_release_name",
    "Dry run: show how HolyArrs reads a release name, which Library title it matches and how each copy's Pick rules would judge it (outcome, points, refusal_reasons, warnings). Nothing is stored and nothing is sent to a Downloader; it is a POST only because it takes a body. Only name is needed. title_id limits the match to one Library title, and pick_rules_id judges the name against those Pick rules as if it were the title it names, ignoring the Library. Size limits are judged only when size is given. note says why nothing was judged (no_title or no_album). Summarized by default; detailed adds the full parse with how sure each part is.",
    {
      name: z.string().min(1).max(1000).describe("The release name to check"),
      title_id: id.optional().describe("Only match against this Library title"),
      pick_rules_id: id
        .optional()
        .describe("Judge with these Pick rules instead of the title's copies"),
      size: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("Release size in bytes; size limits are judged only when given"),
      detailed: z.boolean().optional().describe("Return the raw answer including the full parse"),
    },
    READ,
    async ({ name, title_id, pick_rules_id, size, detailed }) => {
      try {
        const body = pruneUndefined({ name, title_id, pick_rules_id, size });
        const data = await client.post("/api/v1/releases/name-check", body);
        return ok(summarizeNameCheck(data, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "search_missing",
    "Queue one background job that searches for every Slot still missing a copy, oldest searched first, up to the bulk search cap per run (default 500), spaced a little apart. It picks and sends releases by itself, so it can start many downloads. Slots not out yet and busy Slots are skipped, and bulk searches respect the Release gate. kind limits it to movies, shows or artists (its own job). Returns job_ids; follow them with list_searches.",
    {
      kind: z
        .enum(["movie", "show", "artist"])
        .optional()
        .describe("Only this kind of title (default: all kinds)"),
    },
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
    "Queue one background job that searches for a better copy of every title that already has a copy but wants an upgrade (the Better copy list). It picks and sends releases by itself. kind limits it to movies, shows or artists (its own job). Returns job_ids; follow them with list_searches.",
    {
      kind: z
        .enum(["movie", "show", "artist"])
        .optional()
        .describe("Only this kind of title (default: all kinds)"),
    },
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
    "Check the Sources' feeds for new releases now, instead of waiting for the next scheduled check (the interval is in the search settings). New releases that match a wanted Slot are judged and sent when they pass. Returns job_ids.",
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
    "List the searches that are queued or running (running) and the newest finished ones (recent) with what each found. Each has job_id, kind (search_slot, search_season, search_album, search_missing or feed_check), state, by_hand, only_show (a search that only stores releases), the title, version and episode or album, progress, found and refused counts, outcome (chosen, held, shown, none, episodes, album or failed), the picked release name and any error. Use it to follow the job_ids that search_title, search_missing, search_better and run_feed_check return.",
    {
      limit: pageSize(500)
        .optional()
        .describe("How many finished searches to return (1 to 500, default 10)"),
    },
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
    "List the Held releases: releases that passed the Pick rules but are held back for now (hold_until says until when, warnings say why, for example a protocol or language wait). HolyArrs sends one when its hold ends. Newest wait end first. Summarized like list_releases; detailed returns the raw payload. The answer has total, limit and offset. Use remove_held_release to stop waiting for one.",
    {
      limit: pageSize(500).optional().describe("Page size (1 to 500, default 50)"),
      offset: z.number().int().min(0).optional().describe("How many releases to skip"),
      detailed: z.boolean().optional().describe("Return the raw releases with their full verdicts"),
    },
    READ,
    async ({ limit, offset, detailed }) => {
      try {
        const data = await client.get(`/api/v1/held${buildQS({ limit, offset })}`);
        return ok(summarizeIn(data, "releases", summarizeRelease, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "remove_held_release",
    "Stop waiting for one Held release: it is passed over (not picked later) and the Slots that were holding it go back to looking. Fails with 404 when the release is not held. Returns { removed: 1 }. Use clear_held_releases for all of them.",
    { id: id.describe("Release id from list_held_releases") },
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
    "clear_held_releases",
    "Stop waiting for every Held release at once: each is passed over (not picked later) and its Slots go back to looking. Returns { removed: n }. Use remove_held_release for just one.",
    {},
    DELETE,
    async () => {
      try {
        return ok(await client.delete("/api/v1/held"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_turned_down",
    "List the Turned down releases (the blocklist): releases that were turned down by hand, by a failed download or by Needs a decision, and are never picked again for their Slots. Newest first. Summarized like list_releases (the reason is in refusal_reasons, turned_down_for names the episodes when it was turned down per episode); detailed returns the raw payload. The answer has total, limit and offset. Use remove_turned_down to let one be picked again.",
    {
      limit: pageSize(500).optional().describe("Page size (1 to 500, default 50)"),
      offset: z.number().int().min(0).optional().describe("How many releases to skip"),
      detailed: z.boolean().optional().describe("Return the raw releases with their full verdicts"),
    },
    READ,
    async ({ limit, offset, detailed }) => {
      try {
        const data = await client.get(`/api/v1/turned-down${buildQS({ limit, offset })}`);
        return ok(summarizeIn(data, "releases", summarizeRelease, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "remove_turned_down",
    "Take one release off the Turned down list so it can be picked again. A release that has a download or send attempt stays on record as passed over or refused; the others are deleted. Fails with 404 when it is not turned down. Returns { removed: 1 }. Use clear_turned_down for all of them.",
    { id: id.describe("Release id from list_turned_down") },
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
    "clear_turned_down",
    "Empty the whole Turned down list: every release on it can be picked again, including ones that were turned down because their download was bad. Releases that a download or send attempt already used stay on record (as refused when the Pick rules or dangerous files refused them, else as passed over); the others are deleted. Returns { removed: n }. Use remove_turned_down for just one.",
    {},
    DELETE,
    async () => {
      try {
        return ok(await client.delete("/api/v1/turned-down"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_needs_decision",
    "List what is waiting for a person on Needs a decision: movies, episodes and tracks whose automatic flow stopped. Each item has slot_id (the id decide_needs_decision takes), the title, version, kind, why (ran_out: no release passed, conflict: the import could not finish, not_replaced: a failed download was not replaced because of a setting, not_sent: no Downloader takes the title's tags, link_refused, taken), reason in words, the last release and download, has_copy, since and retry_at when HolyArrs tries again by itself. For a show or album, episode is the episode or track label, and pack_slot_ids lists the other Slots of the same download that wait too. import_file is set when a movie's download holds one video that can be imported. Summarized by default; detailed returns the raw items.",
    { detailed: z.boolean().optional().describe("Return the raw items with the whole pack") },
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
    "Answer one Needs a decision item. id is its slot_id from list_needs_decision (not a download id). action: search queues a hand search for the Slot again (returns job_ids); turn_down turns down the release of its last download (for an episode only for that episode, with pack for everything it holds) and then searches again, failing with 409 when there is no release to turn down; stop stops looking for it (a movie: Keep up to date turns off for that Version; an episode or track: off for that item) and the Slot goes back to wanted, which lasts until someone turns Keep up to date on again; import imports the one video of a movie's finished download into that movie, and needs replace true when the movie already has a file (the old file goes to the Recently deleted holding folder); it does not work for shows, packs or downloads with more than one video, which are imported with import_files_by_hand. pack true acts on every episode or track of the same download that also waits, and fails with 400 when the item did not come in a pack.",
    {
      id: id.describe("Slot id (slot_id of an item from list_needs_decision)"),
      action: z
        .enum(["search", "turn_down", "stop", "import"])
        .describe(
          "What to do: search again, turn the release down and search again, stop looking, or import the downloaded video",
        ),
      pack: z
        .boolean()
        .optional()
        .describe("Act on every episode or track of the same download that also needs a decision"),
      replace: z
        .boolean()
        .optional()
        .describe("import only: replace the movie's existing file (default false)"),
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
