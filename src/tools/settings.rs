use crate::prelude::*;
use crate::tools::shared::*;

const NAMES: [&str; 12] = [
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
];

struct Section {
    path: &'static str,
    merge: bool,
    drop: &'static [&'static str],
}

fn section(name: &str) -> Section {
    let (path, merge, drop): (&'static str, bool, &'static [&'static str]) = match name {
        "naming" => ("naming", false, &[]),
        "files" => ("files", false, &[]),
        "title_defaults" => ("title-defaults", false, &[]),
        "release_gate" => ("release-gate", true, &[]),
        "search" => ("search", false, &[]),
        "show" => ("shows", false, &[]),
        "music" => ("music", false, &[]),
        "subtitle" => ("subtitles", false, &[]),
        "downloader" => ("downloaders", true, &["downloads_sync"]),
        "request" => ("asks", false, &[]),
        "health" => ("health", true, &["update_check_default"]),
        _ => ("side-files", true, &[]),
    };
    Section { path, merge, drop }
}

fn settings_arg(a: &Args) -> Map<String, Value> {
    let mut settings = a.record("settings");
    settings.shift_remove("__proto__");
    settings
}

fn section_param() -> S {
    string_enum(&NAMES).describe("Settings section")
}

const UPDATE_SETTINGS: &str = "Change fields of one settings section; others keep their value, a list or map you send replaces the old one. Call get_settings first for current values and field names. Main fields:\n\
naming: file_pattern, folder_pattern, colon, illegal, rename_on_import, show_folder_pattern, season_folder_pattern, episode_pattern, daily_pattern, anime_pattern, multi_episode_style, track_pattern, letter_keep_articles\n\
files: holding_days, min_free_mb, skip_free_space_check, unkeep_deleted_movies, unkeep_deleted_episodes, unkeep_deleted_tracks, look_again_deleted_movies, look_again_deleted_episodes, look_again_deleted_tracks, id_files, delete_at_once\n\
title_defaults: {movie, show}, each library_folder_id, pick_rules_id, keep_up_to_date, search_on_add\n\
release_gate: release_gate, gate_delay_days, bulk_search_respects_gate\n\
search: feed_check_minutes, missing_search_count, missing_search_better, try_next_downloader, season_pack_upgrade, refuse_early_releases, refuse_tiny_releases, name_shows_audio, import_min_video_mb\n\
show: season_choice, new_seasons, episode_order, details_source, episode_wait_minutes\n\
music: album_choice, new_albums, album_types, pressing_rule, musicbrainz_url\n\
subtitle: languages, search_movies, search_shows, pass_mark_movie, pass_mark_episode, search_hours, better, clean\n\
downloader: stalled_after_hours, stalled_act_hours, remove_failed, fail_dangerous, replace_vanished, grab_spacing_seconds, dead_metadata_minutes, crawl_kbps, remove_stalled, auto_downloads, pack_episodes\n\
request: movies_per_week, shows_per_week, music_per_week, library_folder_id, pick_rules_id, search_on_approve, owner_auto_approve, plex_watchlists, streaming_region\n\
health: every_minutes, flap_guard, low_space_mb, update_check_url, update_prerelease\n\
side_files: on, types";

pub fn register(r: &mut Registry) {
    r.tool(
        "get_settings",
        "Get one settings section with its current values. naming also returns {words, example...}.",
        object(vec![("section", section_param())]),
        Ann::Read,
        |c, a| async move {
            c.client
                .get(&format!(
                    "/api/v1/settings/{}",
                    section(a.req("section")).path
                ))
                .await
        },
    );

    r.tool(
        "update_settings",
        UPDATE_SETTINGS,
        object(vec![
            ("section", section_param()),
            (
                "settings",
                record().describe("Fields to change, as {field: value}"),
            ),
        ]),
        Ann::Update,
        |c, a| async move {
            let s = section(a.req("section"));
            let route = format!("/api/v1/settings/{}", s.path);
            let settings = settings_arg(&a);
            if !s.merge {
                return c.client.put(&route, Some(&Value::Object(settings))).await;
            }
            let current = c.client.get(&route).await?;
            let mut merged = spread(&current);
            for (k, v) in settings {
                merged.insert(k, v);
            }
            for key in s.drop {
                merged.shift_remove(*key);
            }
            c.client.put(&route, Some(&Value::Object(merged))).await
        },
    );

    r.tool(
        "sync_music_settings",
        "Apply the saved music settings (album kinds and choices) to artists already in the Library, all or title_ids. Returns {artists: n}.",
        object(vec![
            (
                "title_ids",
                array(id()).min(1).optional().describe("Only these artists (default all)"),
            ),
            (
                "monitor",
                boolean()
                    .optional()
                    .describe("false only includes albums the new kinds bring in; default also wants them"),
            ),
        ]),
        Ann::Write,
        |c, a| async move {
            let body = Value::Object(a.without(&[]));
            c.client
                .post("/api/v1/settings/music/apply", Some(&body))
                .await
        },
    );

    r.tool(
        "get_settings_status",
        "Get what needs attention in Settings: items with severity, the pages not set up yet, and whether metadata answers. Start here.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/settings/status").await },
    );

    r.tool(
        "preview_naming",
        "Preview the names naming settings would give (movie, episodes, show folder, music) without saving. Fields you leave out use the saved value; a bad pattern comes back as an error.",
        object(vec![(
            "settings",
            record()
                .optional()
                .describe("Unsaved naming fields to try (see update_settings, section naming)"),
        )]),
        Ann::Read,
        |c, a| async move {
            let body = Value::Object(settings_arg(&a));
            c.client
                .post("/api/v1/settings/naming/example", Some(&body))
                .await
        },
    );
}
