mod common;
use common::*;
use holyarrs_mcp::registry::{Ann, Registry};
use holyarrs_mcp::server::build_registry;
use serde_json::{json, Value};
use std::collections::HashSet;

const TOOL_NAMES: [&str; 187] = [
    "list_titles",
    "get_title",
    "lookup_movie",
    "lookup_show",
    "lookup_artist",
    "add_movie",
    "add_show",
    "add_artist",
    "update_title",
    "change_title_match",
    "delete_title",
    "move_title",
    "refresh_title",
    "refresh_titles",
    "rescan_title",
    "add_version",
    "update_version",
    "remove_version",
    "list_version_folders",
    "set_version_folder",
    "list_title_copies",
    "get_title_points",
    "list_collections",
    "get_collection",
    "list_tags",
    "list_seasons",
    "list_episodes",
    "set_season_kept_up_to_date",
    "set_season_search_names",
    "set_episode_kept_up_to_date",
    "list_episode_groups",
    "list_artist_albums",
    "get_album",
    "list_album_tracks",
    "update_album",
    "update_artist_choices",
    "search_title",
    "list_releases",
    "list_release_files",
    "get_search_outcome",
    "choose_release",
    "turn_down_release",
    "check_release_name",
    "run_release_check",
    "get_release_check",
    "list_release_check_files",
    "search_missing",
    "search_better",
    "run_feed_check",
    "list_searches",
    "list_held_releases",
    "remove_held_release",
    "list_turned_down",
    "remove_turned_down",
    "list_needs_decision",
    "decide_needs_decision",
    "list_downloads",
    "list_download_clients",
    "control_download",
    "set_downloads_paused",
    "remove_download",
    "mark_download_failed",
    "import_download",
    "list_imports",
    "list_download_matches",
    "answer_download_match",
    "run_download_matching",
    "confirm_download_edition",
    "clear_waiting_downloads",
    "scan_manual_import",
    "import_files_by_hand",
    "list_requests",
    "get_request",
    "create_request",
    "approve_request",
    "turn_down_request",
    "delete_request",
    "remove_requests",
    "get_request_limits",
    "get_asked_by",
    "list_reports",
    "create_report",
    "fix_report",
    "reopen_report",
    "list_never_add",
    "add_never_add",
    "remove_never_add",
    "list_follows",
    "follow_title",
    "unfollow_title",
    "get_calendar",
    "get_history",
    "list_jobs",
    "list_active_jobs",
    "get_job",
    "list_schedules",
    "update_schedule",
    "run_schedule",
    "preview_rename_library",
    "rename_library",
    "preview_rename_title",
    "rename_title",
    "list_holding",
    "restore_from_holding",
    "delete_from_holding",
    "list_title_subtitles",
    "list_missing_subtitles",
    "search_subtitles",
    "search_missing_subtitles",
    "set_subtitle_wish",
    "sync_subtitle",
    "run_subtitle_clean",
    "turn_down_subtitle",
    "list_subtitle_languages",
    "list_subtitle_sites",
    "test_subtitle_site",
    "list_sources",
    "get_source_stats",
    "test_source_search",
    "list_source_sites",
    "list_bridges",
    "list_downloaders",
    "set_downloader_speed_limit",
    "list_media_servers",
    "get_watch_links",
    "list_library_folders",
    "scan_library_folder",
    "adopt_library_folder",
    "preview_tidy_library_folder",
    "tidy_library_folder",
    "list_pick_rules",
    "get_pick_rules",
    "create_pick_rules",
    "update_pick_rules",
    "delete_pick_rules",
    "list_own_traits",
    "create_own_trait",
    "update_own_trait",
    "delete_own_trait",
    "list_outside_lists",
    "list_alerts",
    "set_source_paused",
    "set_downloader_paused",
    "test_source",
    "retry_source",
    "check_bridge",
    "test_downloader",
    "test_media_server",
    "check_library_folder",
    "undo_tidy_library_folder",
    "sync_outside_list",
    "test_alert",
    "get_settings",
    "update_settings",
    "sync_music_settings",
    "get_settings_status",
    "preview_naming",
    "get_about",
    "get_health",
    "list_health_checks",
    "run_health_checks",
    "get_health_states",
    "get_disk_space",
    "get_metadata_health",
    "get_update_status",
    "get_logs",
    "list_parts",
    "list_messages",
    "mark_messages_read",
    "find_titles",
    "get_search_suggestions",
    "get_title_details",
    "get_season_details",
    "find_people",
    "get_person",
    "list_watch_services",
    "get_trending",
    "get_new_releases",
    "get_similar_titles",
    "list_cleanup_rules",
    "create_cleanup_rule",
    "update_cleanup_rule",
    "delete_cleanup_rule",
    "preview_cleanup_rule",
    "list_leaving_soon",
    "get_title_keep",
    "set_title_keep",
];

async fn registry() -> (wiremock::MockServer, Registry) {
    let s = wiremock::MockServer::start().await;
    let r = build_registry(ctx_for(&s));
    (s, r)
}

fn starts(name: &str, prefixes: &[&str]) -> bool {
    prefixes.iter().any(|p| name.starts_with(&format!("{p}_")))
}

#[tokio::test]
async fn registers_every_tool_group_without_name_collisions() {
    let (_s, r) = registry().await;
    let names = r.names();
    let unique: HashSet<_> = names.iter().collect();
    assert_eq!(unique.len(), names.len());
    assert_eq!(names.len(), 187);
    for expected in [
        "list_titles",
        "add_movie",
        "add_show",
        "get_calendar",
        "list_downloads",
        "search_title",
        "list_requests",
        "list_sources",
        "get_health",
    ] {
        assert!(names.contains(&expected), "{expected}");
    }
}

#[tokio::test]
async fn registers_the_tools_in_the_documented_order() {
    let (_s, r) = registry().await;
    assert_eq!(r.names(), TOOL_NAMES.to_vec());
    log_tools(&TOOL_NAMES.map(String::from));
}

#[tokio::test]
async fn gives_every_tool_annotations_that_match_what_it_does() {
    let (_s, r) = registry().await;
    for e in r.entries() {
        let name = e.name.as_str();
        if starts(name, &["list", "get", "lookup", "find", "preview"]) {
            assert_eq!(e.ann, Ann::Read, "{name}");
        }
        if starts(name, &["delete", "remove", "clear"]) {
            assert!(matches!(e.ann, Ann::Delete | Ann::Destructive), "{name}");
        }
        if starts(
            name,
            &[
                "add", "create", "update", "set", "test", "refresh", "rescan", "search", "sync",
                "pause", "resume", "approve", "run",
            ],
        ) {
            assert!(matches!(e.ann, Ann::Write | Ann::Update), "{name}");
        }
    }
}

#[tokio::test]
async fn annotation_presets_serialize_like_the_original_hints() {
    let (_s, r) = registry().await;
    let hints = |name: &str| serde_json::to_value(r.entry(name).unwrap().ann.to_tool()).unwrap();
    assert_eq!(hints("list_titles"), json!({"readOnlyHint": true}));
    assert_eq!(
        hints("add_movie"),
        json!({"readOnlyHint": false, "destructiveHint": false})
    );
    assert_eq!(
        hints("update_title"),
        json!({"readOnlyHint": false, "destructiveHint": false, "idempotentHint": true})
    );
    assert_eq!(
        hints("remove_version"),
        json!({"readOnlyHint": false, "destructiveHint": true, "idempotentHint": true})
    );
    assert_eq!(
        hints("delete_title"),
        json!({"readOnlyHint": false, "destructiveHint": true})
    );
}

#[tokio::test]
async fn only_accepts_positive_integers_for_ids_that_end_up_in_a_url_path() {
    let (s, r) = registry().await;
    let mut checked = 0;
    for e in r.entries() {
        let schema = Value::Object(e.schema.input_schema());
        if schema["properties"].get("id").is_none() {
            continue;
        }
        checked += 1;
        for bad in [
            json!("../host/1"),
            json!("1"),
            json!(0),
            json!(-3),
            json!(2.5),
        ] {
            let out = r
                .call(&e.name, json!({"id": bad}).as_object().cloned())
                .await;
            assert!(out.is_error, "{} accepted {bad}", e.name);
            assert!(out.text.starts_with("MCP error -32602"), "{}", e.name);
            assert!(out.text.contains(" at id"), "{}: {}", e.name, out.text);
        }
    }
    assert!(checked > 30);
    assert!(s.received_requests().await.unwrap().is_empty());
}

#[tokio::test]
async fn describes_every_tool_and_every_parameter() {
    let (_s, r) = registry().await;
    for e in r.entries() {
        assert!(e.description.len() > 20, "{}", e.name);
        let schema = Value::Object(e.schema.input_schema());
        for (param, prop) in schema["properties"].as_object().into_iter().flatten() {
            let described = prop["description"].as_str().is_some_and(|d| !d.is_empty());
            assert!(described, "{}.{param}", e.name);
        }
    }
}

#[tokio::test]
async fn reports_unknown_tools_and_invalid_arguments_as_tool_errors() {
    let (_s, r) = registry().await;
    let out = r.call("nonexistent", None).await;
    assert!(out.is_error);
    assert_eq!(out.text, "MCP error -32602: Tool nonexistent not found");
    let out = r
        .call("get_title", json!({"id": "a"}).as_object().cloned())
        .await;
    assert_eq!(
        out.text,
        "MCP error -32602: Input validation error: Invalid arguments for tool get_title: Invalid input: expected number, received string at id"
    );
}
