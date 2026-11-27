import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ok, err, READ, UPDATE } from "../holyarrs/format.js";
import type { HolyArrsClient } from "../holyarrs/client.js";

interface Section {
  path: string;
  name: string;
  label: string;
  fields: string;
  replaces?: boolean;
  readOnly?: string[];
  returns?: string;
}

const sections: Section[] = [
  {
    path: "naming",
    name: "naming",
    returns:
      " Returns {naming, words, example, example_folder, example_episodes, example_music}: the settings, the words a pattern may use and example names made from them.",
    label:
      "file and folder naming (patterns, colon and illegal-character rules, season folders, music folders)",
    fields:
      'Movies: file_pattern, folder_pattern (such as "{title} ({year}) {quality}"; the words allowed in braces come back as `words` from get_naming_settings), colon (smart|dash|space_dash|space_dash_space|remove), illegal (replace|remove), rename_on_import, group_by_genre, group_by_letter. Shows: show_folder_pattern, season_folders, season_folder_pattern, specials_folder, episode_pattern, daily_pattern, anime_pattern, multi_episode_style (range|short_range|each|each_dash), air_date_style (dash|dot|space), absolute_digits (2 to 4), show_group_by_letter, show_rename_on_import, show_colon, show_illegal. Music: artist_folder_pattern, album_folder_pattern, track_pattern, multi_disc_track_pattern, disc_folders, disc_folder_pattern, music_rename_on_import, music_colon, music_illegal, music_read_tags. Also adopt_scan_limit and music_adopt_scan_limit (10 to 100000), title_language. Files already on disk are only renamed by a rename run; use preview_naming to try patterns first.',
  },
  {
    path: "files",
    name: "files",
    label: "where files go (holding replaced files, free-space rules)",
    fields:
      "holding_days (0 to 3650; days a replaced file is held before it is removed, 0 keeps it), min_free_mb (100 to 1048576; imports stop below this much free space), skip_free_space_check, unkeep_deleted_movies, unkeep_deleted_episodes (turn Keep up to date off for a title whose file a rescan finds gone).",
  },
  {
    path: "title-defaults",
    name: "title_defaults",
    label:
      "Movies and TV defaults (what a newly added movie or show gets when the add does not say)",
    fields:
      '{"movie": {...}, "show": {...}}, each with library_folder_id (0 for the built-in choice), pick_rules_id (0 for the built-in choice), keep_up_to_date, search_on_add. Send only the fields to change: a field or kind you leave out stays unsaved, so adds keep their own default for it.',
  },
  {
    path: "release-gate",
    name: "release_gate",
    label: "Release gate defaults for new movies (when searching for a movie may start)",
    fields:
      "release_gate (announced|in_cinemas|released), gate_delay_days (0 to 365 extra days of waiting), bulk_search_respects_gate.",
    replaces: true,
  },
  {
    path: "search",
    name: "search",
    label:
      "search (feed checks, missing searches, season packs, early and tiny releases, import size floors)",
    fields:
      "feed_check_minutes (0 for off, or 10 to 120), missing_search_count (0 for off to 500), missing_search_better, missing_search_shows, missing_search_music, try_next_downloader, season_pack_upgrade (all|any), season_pack_prefer (rank|always), multi_season_packs, music_discography_packs, album_track_tolerance (-1 for off, or 0 to 50), album_extra_files (0 to 20), artist_search_cap (1 to 2000), refuse_early_releases, early_release_grace_hours (0 to 720), refuse_tiny_releases, import_min_video_mb (0 to 10000), import_min_track_kb (0 to 100000), import_size_floors, hold_unknown_releases, episode_default_minutes (1 to 240).",
  },
  {
    path: "shows",
    name: "show",
    label: "show defaults (which seasons to keep, episode order, details source)",
    fields:
      "season_choice (all|future|latest|none), new_seasons (all|none), episode_order (aired|daily|absolute), details_source (tmdb|tvmaze|tvdb), keep_specials, episode_wait_minutes (0 to 10080; wait after air time before an episode is wanted).",
  },
  {
    path: "music",
    name: "music",
    label: "music defaults (which albums and pressings to keep, MusicBrainz)",
    fields:
      "album_choice (all|future|missing|latest|first|none), new_albums (all|new|none), album_types (list of album, ep, single, broadcast, other), secondary_types (list such as studio, compilation, soundtrack, live, remix), release_statuses (list of official, promotion, bootleg, pseudo-release), pressing_rule (common|most_tracks|earliest), musicbrainz_url (empty for musicbrainz.org), musicbrainz_allow_local_network, cache_hours (1 to 720). A list you send replaces the old list.",
  },
  {
    path: "subtitles",
    name: "subtitle",
    label:
      "subtitles (default languages, pass marks, search and upgrade timing, cleaning, frame-rate sync)",
    fields:
      'languages (default language codes), pass_mark_movie, pass_mark_episode, use_built_in, ignore_picture_tracks, hi_suffix, search_hours, better, better_hours, better_days, batch, adaptive, sync_from_fps, sync_to_fps, sync_step_ms, clean (per language code or "*": {ads, hi, tags, emoji, ocr, caps, spacing, overlap}; a clean map you send replaces the old one whole).',
  },
  {
    path: "downloaders",
    name: "downloader",
    label:
      "Downloader behaviour (stalled and failed downloads, grab spacing, Remove dialog defaults)",
    fields:
      "stalled_after_hours (1 to 168), stalled_act_hours (at least stalled_after_hours, up to 720), remove_failed, fail_dangerous, replace_vanished, grab_spacing_seconds (0 to 60), try_next_downloader, remove_delete_files, remove_turn_down, remove_search_again (the three start values of the Remove dialog), downloads_sab_outside, downloads_auto_add, dead_metadata_minutes (0 for off, or 5 to 1440), crawl_kbps (0 for off, up to 100000), crawl_hours (0 for off, or 1 to 168).",
    replaces: true,
    readOnly: ["downloads_sync"],
  },
  {
    path: "asks",
    name: "request",
    label:
      "Requests (weekly limits, where approved requests go, quality lines, Plex watchlists, streaming services)",
    fields:
      "movies_per_week, shows_per_week, music_per_week (0 for no limit), library_folder_id and pick_rules_id (movies), show_library_folder_id and show_pick_rules_id, music_library_folder_id and music_pick_rules_id (0 for the built-in choice), four_k_library_folder_id, four_k_pick_rules_id, show_four_k_library_folder_id, show_four_k_pick_rules_id, anime_library_folder_id, show_anime_library_folder_id, search_on_approve, owner_auto_approve, pick_many, plex_watchlists, plex_watchlists_everyone, plex_friends, streaming_region, streaming_services, skip_on_services, qualities (the lines people can ask for; only name and hidden are kept).",
  },
  {
    path: "health",
    name: "health",
    label: "health checks (how often they run, flap guard, low-space warning, update check)",
    fields:
      "every_minutes (1 to 1440), flap_guard (1 to 20 runs a new result must hold before an Alert), low_space_mb (warn below this free space), update_check_url (http or https address of a release feed, empty for the default), update_check_local, update_prerelease, update_check_every_days (1, 3, 7, 14 or 30).",
    replaces: true,
    readOnly: ["update_check_default"],
  },
  {
    path: "side-files",
    name: "side_files",
    label: "side files (subtitles and other files that travel with a video on import)",
    fields:
      'on, types (1 to 10 file extensions of 1 to 8 letters or digits, such as ["srt", "ass"]; a list you send replaces the old one).',
    replaces: true,
  },
];

const settingsBody = z
  .record(z.string(), z.unknown())
  .describe("Settings to change, as a JSON object of field names and values");

export function registerSettingsTools(server: McpServer, client: HolyArrsClient) {
  for (const section of sections) {
    const route = `/api/v1/settings/${section.path}`;

    server.tool(
      `get_${section.name}_settings`,
      `Get the ${section.label} settings.${section.returns ?? ""}`,
      {},
      READ,
      async () => {
        try {
          return ok(await client.get(route));
        } catch (e) {
          return err(e);
        }
      },
    );

    server.tool(
      `update_${section.name}_settings`,
      `Change the ${section.label} settings. ${
        section.replaces
          ? "The server replaces the whole section, so this reads the current settings and merges the fields you send over them."
          : "The server changes only the fields you send."
      } Send a settings object with any of: ${section.fields} Returns the saved settings.`,
      { settings: settingsBody },
      UPDATE,
      async ({ settings }) => {
        try {
          if (!section.replaces) return ok(await client.put(route, settings));
          const merged = {
            ...((await client.get(route)) as Record<string, unknown>),
            ...settings,
          };
          for (const key of section.readOnly ?? []) delete merged[key];
          return ok(await client.put(route, merged));
        } catch (e) {
          return err(e);
        }
      },
    );
  }

  server.tool(
    "get_settings_status",
    "Get what needs attention in Settings: items (group, page, text and severity info, warning or error), the pages not set up yet per group (unset), the pages whose status is known, and whether the metadata server answers. Start here to see what to configure.",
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
    "Preview the names that naming settings would give, without saving anything: example movie file and folder, episodes (single, multi-episode, daily, anime, special), show folder and music paths. Send only the naming fields to try (see update_naming_settings); fields left out use the saved value, so sending nothing shows the examples of the saved settings. A pattern the server refuses comes back as an error saying why.",
    {
      settings: settingsBody
        .optional()
        .describe(
          "Unsaved naming fields to try, such as {file_pattern, folder_pattern, colon, illegal, episode_pattern, multi_episode_style}; leave out for the saved settings",
        ),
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
