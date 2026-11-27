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
  UPDATE,
  DELETE,
  DESTRUCTIVE,
} from "../holyarrs/format.js";
import type { HolyArrsClient } from "../holyarrs/client.js";

const downloadKeys = [
  "id",
  "title",
  "title_id",
  "kind",
  "year",
  "version",
  "album",
  "covers",
  "name",
  "phase",
  "state",
  "text",
  "progress",
  "speed",
  "up_speed",
  "eta",
  "size",
  "downloader",
  "downloader_id",
  "protocol",
  "seeds",
  "peers",
  "ratio",
  "can_act",
  "can_import",
  "refused_why",
  "replaced",
  "client_hint",
  "tracker_problem",
  "client_locked",
  "downloader_gone",
  "cleanup_wait",
  "clear_waiting",
  "source_name",
  "hash",
  "category",
  "outside",
  "client_item",
  "slot_state",
];

const recordKeys = [
  "id",
  "downloader_id",
  "release_id",
  "slot_ids",
  "external_id",
  "state",
  "state_reason",
  "progress",
  "confirmed_edition",
  "started_at",
  "finished_at",
  "updated_at",
];

const importKeys = ["id", "download_id", "from_path", "kind", "mode", "state", "created_at"];

const matchKeys = [
  "id",
  "downloader_id",
  "hash",
  "name",
  "state",
  "title_id",
  "covers",
  "how",
  "matched_at",
];

const candidateKeys = ["id", "kind", "name", "year", "score"];

const scanFileKeys = ["path", "name", "size", "kind", "quality", "in_library", "note"];

const guessKeys = [
  "title_id",
  "title_name",
  "title_kind",
  "year",
  "version_id",
  "season",
  "episode",
  "slot_id",
  "has_file",
  "confidence",
  "detail",
  "album_id",
  "album_name",
  "disc",
  "track",
  "track_name",
  "reason",
];

const viewNoise = ["outside_rest", "revs", "boot"];

function snakeKeys(item: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(item).map(([k, v]) => [
      k
        .replace(/IDs$/, "Ids")
        .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
        .toLowerCase(),
      v,
    ]),
  );
}

function summarizeDownload(d: Record<string, unknown>) {
  return pick(d, downloadKeys);
}

function summarizeRecord(d: Record<string, unknown>) {
  return pick(snakeKeys(d), recordKeys);
}

function summarizeImport(raw: Record<string, unknown>) {
  const i = snakeKeys(raw);
  const results = Array.isArray(i.result) ? (i.result as Record<string, unknown>[]) : [];
  const outcomes: Record<string, number> = {};
  for (const r of results) {
    const outcome = String(r?.outcome ?? "unknown");
    outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
  }
  const errors = results.map((r) => r?.error).filter(Boolean);
  return pruneUndefined({
    ...pick(i, importKeys),
    files: Array.isArray(i.plan) ? i.plan.length : undefined,
    outcomes: results.length ? outcomes : undefined,
    errors: errors.length ? errors.slice(0, 5) : undefined,
  });
}

function summarizeMatch(m: Record<string, unknown>) {
  const candidates = Array.isArray(m.candidates)
    ? m.candidates.map((c) => pick(c, candidateKeys))
    : undefined;
  return pruneUndefined({ ...pick(m, matchKeys), candidates });
}

function summarizeScanFile(f: Record<string, unknown>) {
  return pruneUndefined({ ...pick(f, scanFileKeys), guess: pick(f.guess, guessKeys) });
}

function shapeView(data: unknown, includeOutside?: boolean, detailed?: boolean) {
  if (!data || typeof data !== "object") return data;
  const all = data as Record<string, unknown>;
  const base = detailed
    ? all
    : Object.fromEntries(Object.entries(all).filter(([k]) => !viewNoise.includes(k)));
  const rows = Array.isArray(base.downloads) ? (base.downloads as Record<string, unknown>[]) : [];
  const kept = includeOutside ? rows : rows.filter((r) => !r.outside && !r.client_item);
  return summarizeIn({ ...base, downloads: kept }, "downloads", summarizeDownload, detailed);
}

function shapeScan(data: unknown, limit: number, detailed?: boolean) {
  if (detailed || !data || typeof data !== "object") return data;
  const scan = data as Record<string, unknown>;
  const files = Array.isArray(scan.files) ? (scan.files as Record<string, unknown>[]) : [];
  return {
    ...pick(scan, ["path", "more"]),
    total: files.length,
    shown: Math.min(files.length, limit),
    files: files.slice(0, limit).map(summarizeScanFile),
  };
}

const pageSize = (max: number) => z.number().int().min(1).max(max);

const downloadId = id.describe(
  "HolyArrs download id from list_downloads (not a torrent hash; rows with outside true have none)",
);

const importItem = z.object({
  path: z
    .string()
    .min(1)
    .describe("Absolute path of the file, inside a place import by hand may read"),
  slot_id: id.optional().describe("Slot to fill (a movie Version, an episode or a track)"),
  title_id: id.optional().describe("Instead of slot_id: the Library title the file is"),
  version_id: id
    .optional()
    .describe("With title_id: the Version to fill (default: the main Version)"),
  season: z.number().int().min(0).optional().describe("With title_id, for a show: the season"),
  episode: z.number().int().min(0).optional().describe("With title_id, for a show: the episode"),
  mode: z
    .enum(["copy", "move"])
    .optional()
    .describe("copy (default; a hardlink on the same disk) or move (the original is removed)"),
  replace: z
    .boolean()
    .optional()
    .describe(
      "Replace the file the Slot already has (default false; the old one goes to Recently deleted)",
    ),
});

export function registerDownloadTools(server: McpServer, client: HolyArrsClient) {
  server.tool(
    "list_downloads",
    "List the Downloads screen: what HolyArrs sent to its Downloaders and where each stands. Summarized by default: id (use it with the other download tools), title (and version, album, covers for the episodes or tracks), name, phase (waiting, downloading, stalled, paused, failed, vanished, waiting_to_import, importing, needs_a_decision, import_refused, done), state, progress 0 to 1, speed and up_speed in bytes per second, eta in seconds, size in bytes, downloader, protocol, can_act (it can be removed or marked failed), can_import (a finished download waits for its import), text (what is going on in words, also a refusal or warning), replaced (a failed copy was already replaced) and clear_waiting. The answer also has totals (speeds), clients (each Downloader's health), outside_total and next_cursor. Torrents in the clients that HolyArrs did not send (outside rows, no id) are left out unless include_outside is true; the other download tools cannot act on them. Newest first. detailed returns the raw payload.",
    {
      limit: pageSize(500)
        .optional()
        .describe("How many of HolyArrs' own downloads to return (1 to 500, default 100)"),
      downloader_id: id.optional().describe("Only this Downloader's downloads"),
      include_outside: z
        .boolean()
        .optional()
        .describe("Also list torrents in the clients that HolyArrs did not send (default false)"),
      outside_limit: pageSize(5000)
        .optional()
        .describe("With include_outside: how many outside rows per page (1 to 5000, default 200)"),
      cursor: z
        .string()
        .regex(/^\d+$/)
        .optional()
        .describe(
          "With include_outside: next_cursor of the previous answer for the next page of outside rows",
        ),
      detailed: z.boolean().optional().describe("Return the raw rows with every field"),
    },
    READ,
    async ({ limit, downloader_id, include_outside, outside_limit, cursor, detailed }) => {
      try {
        const qs = buildQS({
          limit,
          client: downloader_id,
          outside_limit: include_outside ? outside_limit : undefined,
          cursor: include_outside ? cursor : undefined,
        });
        const data = await client.get(`/api/v1/downloads/view${qs}`);
        return ok(shapeView(data, include_outside, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_download_records",
    "List the newest Download records as HolyArrs stores them (not the Downloads screen; use list_downloads for what is going on). Removed and vanished downloads are left out. Summarized by default: id, downloader_id, release_id, slot_ids, external_id (the client's own id, usually a torrent hash), state (sent, queued, downloading, stalled, paused, finished, seeding, failed), state_reason, progress and the dates. detailed returns the raw records.",
    {
      limit: pageSize(500).optional().describe("How many records to return (1 to 500, default 50)"),
      detailed: z.boolean().optional().describe("Return the raw records"),
    },
    READ,
    async ({ limit, detailed }) => {
      try {
        const data = await client.get(`/api/v1/downloads${buildQS({ limit })}`);
        return ok(summarizeIn(data, "downloads", summarizeRecord, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_download_clients",
    "List each Downloader (download client) with what it says about itself right now: kind, protocol, whether HolyArrs can control it (controls, torrent_controls), and a status with paused, speed and up_speed in bytes per second, the speed limits, free space, connection and slow mode where the client reports them, or an error when it did not answer.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/downloads/clients"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "pause_download",
    "Pause one active download in its Downloader. Fails with 409 when the download is not active, its Downloader is read-only or does not offer pausing. Undo with resume_download.",
    { id: downloadId },
    UPDATE,
    async ({ id }) => {
      try {
        return ok(await client.post(`/api/v1/downloads/${id}/pause`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "resume_download",
    "Resume one paused download in its Downloader. Fails with 409 when the download is not active, its Downloader is read-only or does not offer it.",
    { id: downloadId },
    UPDATE,
    async ({ id }) => {
      try {
        return ok(await client.post(`/api/v1/downloads/${id}/resume`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "move_download_to_top",
    "Move one active download to the top of its Downloader's queue so it goes first. Fails with 409 when the download is not active or its Downloader does not offer queue control.",
    { id: downloadId },
    UPDATE,
    async ({ id }) => {
      try {
        return ok(await client.post(`/api/v1/downloads/${id}/top`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "recheck_download",
    "Torrents only: ask the client to check the torrent's data on disk again (it re-hashes the files; this can take a while and uses disk). Useful when a download sits at a wrong progress or reports errors. Fails with 409 for a usenet download or when the download is not active.",
    { id: downloadId },
    WRITE,
    async ({ id }) => {
      try {
        return ok(await client.post(`/api/v1/downloads/${id}/recheck`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "reannounce_download",
    "Torrents only: ask the torrent's trackers again for peers. Useful for a stalled torrent with no seeds. Fails with 409 for a usenet download or when the download is not active.",
    { id: downloadId },
    WRITE,
    async ({ id }) => {
      try {
        return ok(await client.post(`/api/v1/downloads/${id}/reannounce`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "pause_all_downloads",
    "Pause everything in every Downloader HolyArrs may change (read-only Downloaders are skipped). Returns each Downloader with whether it could be paused and any error. Undo with resume_all_downloads.",
    {},
    UPDATE,
    async () => {
      try {
        return ok(await client.post("/api/v1/downloads/pause-all"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "resume_all_downloads",
    "Resume everything in every Downloader HolyArrs may change (read-only Downloaders are skipped). Returns each Downloader with whether it could be resumed and any error.",
    {},
    UPDATE,
    async () => {
      try {
        return ok(await client.post("/api/v1/downloads/resume-all"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "remove_download",
    "Remove a download by hand: an active one, or a finished or seeding one on a Downloader HolyArrs may change. It is taken out of the Downloader; its files are deleted only when delete_files is true (this tool sends false unless you say otherwise, because the server's own default comes from Settings > Downloaders and may be to delete). A finished download's files in or around a Library folder are kept even with delete_files, and the answer says so. turn_down also puts the release on the Turned down list, so it is not picked again. search_again only has an effect together with turn_down: HolyArrs then searches for another release; without it the Slots just go back to wanted. Removing an imported download never undoes the import (turn_down and search_again are ignored for it). Fails with 409 while HolyArrs is putting its files in the library, when the Downloader is read-only or when the download already ended.",
    {
      id: downloadId,
      delete_files: z
        .boolean()
        .optional()
        .describe("Also delete the downloaded files from the Downloader (default false)"),
      turn_down: z
        .boolean()
        .optional()
        .describe("Also put the release on the Turned down list (default false)"),
      search_again: z
        .boolean()
        .optional()
        .describe("With turn_down: search for another release right away (default false)"),
    },
    DELETE,
    async ({ id, delete_files, turn_down, search_again }) => {
      try {
        const body = {
          delete_files: delete_files ?? false,
          turn_down: turn_down ?? false,
          search_again: search_again ?? false,
        };
        return ok(await client.post(`/api/v1/downloads/${id}/remove`, body));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "mark_download_failed",
    "Fail an active download by hand, as if it had failed on its own, with your name as the reason. This cannot be undone: the release is turned down (never picked again for those Slots), the Slots are marked failed and HolyArrs searches for the next release at once (they go to Needs a decision when nothing else passes), and when the Downloader setting remove_failed is on, which is the default, the download is removed from the Downloader and its downloaded files are deleted. Use it for a download that is dead, fake or wrong. To take a download away without condemning its release use remove_download instead. Fails with 409 when the download is not active any more.",
    { id: downloadId },
    DESTRUCTIVE,
    async ({ id }) => {
      try {
        return ok(await client.post(`/api/v1/downloads/${id}/mark-failed`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "import_download",
    "Ask HolyArrs to import a finished download again when its import has not happened or failed (can_import is true, phase waiting_to_import in list_downloads). It reads the download's files again and places them in the library. Fails with 409 when the download does not wait for an import. Returns { success: true } at once; the import runs in the background, so check list_downloads or list_needs_decision afterwards.",
    { id: downloadId },
    WRITE,
    async ({ id }) => {
      try {
        return ok(await client.post(`/api/v1/downloads/${id}/import`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_imports",
    "List the newest imports (HolyArrs placing downloaded or hand-picked files into the library). Summarized by default: id, download_id, from_path, kind, mode (auto, dry_run or by_hand), state, created_at, files (planned files), outcomes (a count per outcome such as placed, refused or failed) and the first errors. detailed returns the raw records with the plan and result of every file.",
    {
      limit: pageSize(500).optional().describe("How many imports to return (1 to 500, default 20)"),
      detailed: z.boolean().optional().describe("Return the raw records with plan and result"),
    },
    READ,
    async ({ limit, detailed }) => {
      try {
        const data = await client.get(`/api/v1/imports${buildQS({ limit })}`);
        return ok(summarizeIn(data, "imports", summarizeImport, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_download_matches",
    "List the Confirm match list: torrents in the Downloaders that HolyArrs did not send and could not match to a Library title for sure. Each has an id (use it with answer_download_match), the torrent name, covers and candidates (id like 'tmdb:603', kind, name, year, score 0 to 100). The answer also has counts per state (linked, unsure, not_media, skipped) and pending (torrents still waiting to be matched). Summarized by default; detailed returns the raw payload with posters.",
    { detailed: z.boolean().optional().describe("Return the raw matches") },
    READ,
    async ({ detailed }) => {
      try {
        const data = await client.get("/api/v1/downloads/matches");
        return ok(summarizeIn(data, "matches", summarizeMatch, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "answer_download_match",
    "Answer one Confirm match entry with exactly one of: candidate (an id from its candidates, e.g. 'tmdb:603'; the title is added to the Library without searching and without keeping up to date when it is missing, and the torrent is linked to it by info hash), not_media (the torrent is not a movie or show), or skip (leave it). Nothing is downloaded or deleted. Fails with 400 when the candidate is not in the entry's list and with 409 when no Library folder is set for the added title. Returns the entry.",
    {
      id: id.describe("Match id from list_download_matches"),
      candidate: z
        .string()
        .min(1)
        .optional()
        .describe("Candidate id from the entry, e.g. 'tmdb:603' or 'tvmaze:82'"),
      not_media: z.boolean().optional().describe("Mark the torrent as not media (send true)"),
      skip: z.boolean().optional().describe("Skip the torrent (send true)"),
    },
    WRITE,
    async ({ id, candidate, not_media, skip }) => {
      try {
        const answers = [candidate !== undefined, not_media === true, skip === true];
        if (answers.filter(Boolean).length !== 1) {
          return err("send exactly one of candidate, not_media or skip");
        }
        const body = pruneUndefined({
          candidate,
          not_media: not_media === true ? true : undefined,
          skip: skip === true ? true : undefined,
        });
        return ok(await client.post(`/api/v1/downloads/matches/${id}/pick`, body));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "run_download_matching",
    "Match now: make every unmatched torrent in the Downloaders due for matching again, failed lookups included. The matching runs in the background; read the result with list_download_matches. Returns ok and how many torrents were checked.",
    {},
    WRITE,
    async () => {
      try {
        return ok(await client.post("/api/v1/downloads/matches/run"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "confirm_download_edition",
    "Record the edition of a finished movie download (for example 'Director's Cut') after you checked that its files really are that edition, so the import can go on when it stopped on an unsettled edition. Only for a movie download that is finished or seeding. confirm must be true, which means you checked. With retry true the waiting import is retried at once (returns job_id). Returns download_id, edition and confirmed.",
    {
      id: downloadId,
      edition: z
        .string()
        .min(1)
        .max(40)
        .describe("Plain edition label of at most 40 characters, without { or }"),
      confirm: z.boolean().describe("true once you checked the download is this edition"),
      retry: z.boolean().optional().describe("Also retry the waiting import now (default false)"),
    },
    UPDATE,
    async ({ id, edition, confirm, retry }) => {
      try {
        const body = pruneUndefined({ edition, confirm, retry });
        return ok(await client.put(`/api/v1/downloads/${id}/edition`, body));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "clear_waiting_downloads",
    "Try now to clear every imported usenet download that still waits to be cleared from its Downloader (the job and, inside a path pair or the save folder, its files; never in or around a Library folder), instead of at the next scheduled retry. Only usenet Downloaders with Clear finished jobs on are affected, and only downloads whose import is done. Returns { left: n }, how many still wait.",
    {},
    DELETE,
    async () => {
      try {
        return ok(await client.post("/api/v1/downloads/clear-now"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "scan_manual_import",
    "Scan a folder (or one file) for video and music files to import by hand, with HolyArrs's guess of which movie, episode or track each one is. Read only: nothing is imported. The path must be inside a place import by hand may read (the Library folders, the Downloaders' folders and the extra import folders) or the answer is 400. Summarized by default: path, name, size, kind, quality, in_library (already a Library file), note and a guess (title_id, title_name, version_id, season, episode, slot_id, has_file, confidence, detail; for music the album and track), at most limit files; total says how many were found, and more is true when the folder held more than the server lists. Pass the guesses to import_files_by_hand. detailed returns the raw scan.",
    {
      path: z.string().min(1).describe("Absolute path of the folder or file to scan"),
      limit: pageSize(2000)
        .optional()
        .describe(
          "How many files to show (1 to 2000, default 200); scan a subfolder to see others",
        ),
      detailed: z.boolean().optional().describe("Return the raw scan of every file"),
    },
    READ,
    async ({ path, limit, detailed }) => {
      try {
        const data = await client.post("/api/v1/manual-import/scan", { path });
        return ok(shapeScan(data, limit ?? 200, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "import_files_by_hand",
    "Import files you chose into their Slots (1 to 500 per call). Each item names a file and either its slot_id or the title_id (with season and episode for a show, and optionally version_id); take them from scan_manual_import. The file is named by the naming settings and recorded. mode copy (the default) leaves the original in place (a hardlink on the same disk); mode move removes the original once the Library copy is in place. A Slot that already has a file refuses unless replace is true, which moves the old file to the Recently deleted holding folder. Each file gets its own result (placed, refused or failed, with the target or the reason) and the others still go; placed counts the successes. Only movies, episodes and tracks; a file outside the allowed places or already in the Library is refused.",
    {
      items: z.array(importItem).min(1).max(500).describe("The files to import"),
    },
    WRITE,
    async ({ items }) => {
      try {
        return ok(await client.post("/api/v1/manual-import", { items }));
      } catch (e) {
        return err(e);
      }
    },
  );
}
