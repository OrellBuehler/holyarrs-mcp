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
  "slot_state",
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

const viewNoise = ["outside_rest", "revs", "boot", "next_cursor"];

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

function shapeView(data: unknown, detailed?: boolean) {
  if (!data || typeof data !== "object") return data;
  const all = data as Record<string, unknown>;
  const base = detailed
    ? all
    : Object.fromEntries(Object.entries(all).filter(([k]) => !viewNoise.includes(k)));
  const rows = Array.isArray(base.downloads) ? (base.downloads as Record<string, unknown>[]) : [];
  const kept = rows.filter((r) => !r.outside && !r.client_item);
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

const ref = z.number();

const downloadId = id.describe("Download id from list_downloads");

const importItem = z.object({
  path: z.string().describe("Absolute path of the file"),
  slot_id: ref.describe("Slot to fill (a movie Version, an episode or a track)"),
  replace: z.boolean().optional().describe("Replace the Slot's existing file (default false)"),
});

export function registerDownloadTools(server: McpServer, client: HolyArrsClient) {
  server.tool(
    "list_downloads",
    "List the Downloads screen: what HolyArrs sent to its Downloaders and where each stands (phase, progress, speed, eta, text). The id works with the other download tools.",
    {
      limit: ref.optional().describe("How many downloads (default 100)"),
      detailed: z.boolean().optional().describe("Raw rows (large)"),
    },
    READ,
    async ({ limit, detailed }) => {
      try {
        const qs = buildQS({ limit });
        const data = await client.get(`/api/v1/downloads/view${qs}`);
        return ok(shapeView(data, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_download_clients",
    "List each Downloader with its state: kind, protocol, whether HolyArrs can control it, paused, speeds, limits, free space or an error.",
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
    "control_download",
    "Control one active download: pause, resume, top (first in the queue), recheck (re-hash files) or reannounce (ask trackers again); the last two are torrent-only. cancel_removal drops a removal still waiting on the Downloader, so the download stays there. 409 when not active or the Downloader is read-only or lacks that control.",
    {
      id: downloadId,
      action: z
        .enum(["pause", "resume", "top", "recheck", "reannounce", "cancel_removal"])
        .describe("What to do"),
    },
    UPDATE,
    async ({ id, action }) => {
      try {
        return ok(await client.post(`/api/v1/downloads/${id}/${action.replace("_", "-")}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "set_downloads_paused",
    "Pause or resume everything in every Downloader HolyArrs may change (read-only ones are skipped).",
    { paused: z.boolean().describe("true pauses, false resumes") },
    UPDATE,
    async ({ paused }) => {
      try {
        return ok(await client.post(`/api/v1/downloads/${paused ? "pause-all" : "resume-all"}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "remove_download",
    "Remove a download from its Downloader, active or finished. Files are deleted only when delete_files is true (this tool sends false, whatever the server setting). turn_down also puts the release on the Turned down list. Never undoes an import. 409 while it is being imported or when the Downloader is read-only.",
    {
      id: downloadId,
      delete_files: z.boolean().optional().describe("Also delete the files (default false)"),
      turn_down: z.boolean().optional().describe("Also turn the release down (default false)"),
    },
    DELETE,
    async ({ id, delete_files, turn_down }) => {
      try {
        const body = {
          delete_files: delete_files ?? false,
          turn_down: turn_down ?? false,
          search_again: false,
        };
        return ok(await client.post(`/api/v1/downloads/${id}/remove`, body));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "mark_download_failed",
    "Fail an active download by hand. This cannot be undone: the release is turned down for its Slots, HolyArrs searches for the next release at once, and with the remove_failed setting on (the default) the download and its files are deleted. remove_download leaves the release alone.",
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
    "Import a finished download again when its import has not happened or failed (can_import true). Runs in the background; check list_downloads afterwards.",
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
    "List the newest imports (files placed into the library): download_id, from_path, state, files, outcomes and the first errors. detailed gives the result of every file.",
    {
      limit: ref.optional().describe("How many imports (default 20)"),
      detailed: z.boolean().optional().describe("Raw records (large)"),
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
    "List the Confirm match list: torrents HolyArrs did not send and could not match to a Library title for sure, with candidates and scores. Answer with answer_download_match.",
    { detailed: z.boolean().optional().describe("Raw matches with posters (large)") },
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
    "Answer one Confirm match entry. A candidate id adds the title to the Library (not searched, not kept up to date) and links the torrent to it. Nothing is downloaded or deleted.",
    {
      id: id.describe("Match id from list_download_matches"),
      answer: z
        .string()
        .describe("A candidate id from the entry (e.g. tmdb:603), not_media or skip"),
    },
    WRITE,
    async ({ id, answer }) => {
      try {
        const body =
          answer === "not_media"
            ? { not_media: true }
            : answer === "skip"
              ? { skip: true }
              : { candidate: answer };
        return ok(await client.post(`/api/v1/downloads/matches/${id}/pick`, body));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "run_download_matching",
    "Make every unmatched torrent due for matching again, failed lookups included. Runs in the background; read the result with list_download_matches.",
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
    "Record the edition (such as Director's Cut) of a finished movie download after you checked its files really are that edition, so an import stopped on it can go on. confirm must be true.",
    {
      id: downloadId,
      edition: z.string().min(1).describe("Edition label"),
      confirm: z.boolean().describe("true once you checked the edition"),
    },
    UPDATE,
    async ({ id, edition, confirm }) => {
      try {
        const body = { edition, confirm };
        return ok(await client.put(`/api/v1/downloads/${id}/edition`, body));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "clear_waiting_downloads",
    "Try now to clear imported usenet downloads still waiting to be cleared from their Downloader, instead of at the next retry. Returns { left: n }, how many still wait.",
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
    "Scan a folder or file for video and music files to import by hand, guessing the movie, episode or track (guess.slot_id). Read only; the path must be in a Library, Downloader or import folder.",
    {
      path: z.string().describe("Absolute path of a folder or file"),
      detailed: z.boolean().optional().describe("Raw scan (large)"),
    },
    READ,
    async ({ path, detailed }) => {
      try {
        const data = await client.post("/api/v1/manual-import/scan", { path });
        return ok(shapeScan(data, 200, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "import_files_by_hand",
    "Import chosen files into their Slots (1 to 500), from scan_manual_import. A Slot that already has a file refuses unless replace is true (the old file goes to Recently deleted). Each file gets its own result; the others still go.",
    { items: z.array(importItem).min(1).max(500).describe("The files to import") },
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
