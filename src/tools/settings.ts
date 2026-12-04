import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ok, err, pruneUndefined, id, READ, UPDATE, WRITE } from "../holyarrs/format.js";
import type { HolyArrsClient } from "../holyarrs/client.js";

const names = [
  "naming",
  "files",
  "title_defaults",
  "release_gate",
  "search",
  "show",
  "music",
  "subtitle",
  "downloader",
  "request",
  "health",
  "side_files",
] as const;

interface Section {
  path: string;
  merge?: boolean;
  drop?: string[];
}

const sections: Record<(typeof names)[number], Section> = {
  naming: { path: "naming" },
  files: { path: "files" },
  title_defaults: { path: "title-defaults" },
  release_gate: { path: "release-gate", merge: true },
  search: { path: "search" },
  show: { path: "shows" },
  music: { path: "music" },
  subtitle: { path: "subtitles" },
  downloader: { path: "downloaders", merge: true, drop: ["downloads_sync"] },
  request: { path: "asks" },
  health: { path: "health", merge: true, drop: ["update_check_default"] },
  side_files: { path: "side-files", merge: true },
};

const section = z.enum(names).describe("Settings section");

export function registerSettingsTools(server: McpServer, client: HolyArrsClient) {
  server.tool(
    "get_settings",
    "Get one settings section with its current values. naming also returns {words, example...}.",
    { section },
    READ,
    async ({ section }) => {
      try {
        return ok(await client.get(`/api/v1/settings/${sections[section].path}`));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "update_settings",
    `Change fields of one settings section; others keep their value, a list or map you send replaces the old one. Call get_settings first for current values and field names. Main fields:
naming: file_pattern, folder_pattern, colon, illegal, rename_on_import, show_folder_pattern, season_folder_pattern, episode_pattern, daily_pattern, anime_pattern, multi_episode_style, track_pattern
files: holding_days, min_free_mb, skip_free_space_check, unkeep_deleted_movies, unkeep_deleted_episodes, id_files
title_defaults: {movie, show}, each library_folder_id, pick_rules_id, keep_up_to_date, search_on_add
release_gate: release_gate, gate_delay_days, bulk_search_respects_gate
search: feed_check_minutes, missing_search_count, missing_search_better, try_next_downloader, season_pack_upgrade, refuse_early_releases, refuse_tiny_releases, import_min_video_mb
show: season_choice, new_seasons, episode_order, details_source, episode_wait_minutes
music: album_choice, new_albums, album_types, pressing_rule, musicbrainz_url
subtitle: languages, pass_mark_movie, pass_mark_episode, search_hours, better, clean
downloader: stalled_after_hours, stalled_act_hours, remove_failed, fail_dangerous, replace_vanished, grab_spacing_seconds, dead_metadata_minutes, crawl_kbps
request: movies_per_week, shows_per_week, music_per_week, library_folder_id, pick_rules_id, search_on_approve, owner_auto_approve, plex_watchlists, streaming_region
health: every_minutes, flap_guard, low_space_mb, update_check_url, update_prerelease
side_files: on, types`,
    {
      section,
      settings: z.record(z.string(), z.unknown()).describe("Fields to change, as {field: value}"),
    },
    UPDATE,
    async ({ section, settings }) => {
      try {
        const { path, merge, drop } = sections[section];
        const route = `/api/v1/settings/${path}`;
        if (!merge) return ok(await client.put(route, settings));
        const merged = { ...((await client.get(route)) as Record<string, unknown>), ...settings };
        for (const key of drop ?? []) delete merged[key];
        return ok(await client.put(route, merged));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "sync_music_settings",
    "Apply the saved music settings (album kinds and choices) to artists already in the Library, all or title_ids. Returns {artists: n}.",
    {
      title_ids: z.array(id).min(1).optional().describe("Only these artists (default all)"),
      monitor: z
        .boolean()
        .optional()
        .describe("false only includes albums the new kinds bring in; default also wants them"),
    },
    WRITE,
    async ({ title_ids, monitor }) => {
      try {
        return ok(
          await client.post("/api/v1/settings/music/apply", pruneUndefined({ title_ids, monitor })),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_settings_status",
    "Get what needs attention in Settings: items with severity, the pages not set up yet, and whether metadata answers. Start here.",
    {},
    READ,
    async () => {
      try {
        return ok(await client.get("/api/v1/settings/status"));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "preview_naming",
    "Preview the names naming settings would give (movie, episodes, show folder, music) without saving. Fields you leave out use the saved value; a bad pattern comes back as an error.",
    {
      settings: z
        .record(z.string(), z.unknown())
        .optional()
        .describe("Unsaved naming fields to try (see update_settings, section naming)"),
    },
    READ,
    async ({ settings }) => {
      try {
        return ok(await client.post("/api/v1/settings/naming/example", settings ?? {}));
      } catch (e) {
        return err(e);
      }
    },
  );
}
