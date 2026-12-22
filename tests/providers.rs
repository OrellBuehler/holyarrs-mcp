mod common;
use common::*;
use holyarrs_mcp::tools::providers::register;
use serde_json::{json, Value};

fn accepts(e: &Env, tool: &str, args: Value) -> bool {
    e.registry
        .entry(tool)
        .unwrap()
        .schema
        .parse(Some(&args))
        .is_ok()
}

fn hints(e: &Env, tool: &str) -> Value {
    serde_json::to_value(e.registry.entry(tool).unwrap().ann.to_tool()).unwrap()
}

fn source() -> Value {
    json!({
        "id": 3,
        "name": "Knaben",
        "format": "site",
        "site": "knaben",
        "protocol": "torrent",
        "url": "https://api.knaben.org",
        "api_key": "••••••••",
        "priority": 10,
        "state": "enabled",
        "kinds": ["movie", "tv"],
        "use_for": {"feed": true, "auto_search": true, "hand_search": true},
        "categories": {"movie": [2000]},
        "limits": {"per_hour": 100},
        "tags": ["public"],
        "health": {"state": "working", "text": "Working."},
        "summary": {"calls_24h": 12, "failures_24h": 1}
    })
}

fn pick_rules_body() -> Value {
    json!({
        "steps": [{"quality": "1080p_web", "allowed": true}],
        "good_enough_at": "1080p_web",
        "traits": [{"trait": "hevc", "points": 10}],
        "must_have": [],
        "never": ["sample"],
        "min_points": 0,
        "size_limits": {},
        "protocol": {"prefer": "either"},
        "language": {"wanted": [], "original_ok": true},
        "order": "quality_then_points",
        "upgrade_min_points": 10,
        "proper_policy": {"mode": "take_any"}
    })
}

fn stored_pick_rules() -> Value {
    json!({
        "id": 4,
        "name": "Mine",
        "kinds": ["movie"],
        "preset": false,
        "revision": 2,
        "body": pick_rules_body(),
        "in_use": {}
    })
}

fn own_traits() -> Value {
    json!([
        {"id": 1, "key": "own:1", "name": "Groups", "match": "group", "terms": ["FOO"]},
        {
            "id": 2,
            "key": "own:2",
            "name": "Synced",
            "match": "name",
            "terms": [],
            "source": "trash",
            "specs": [{"name": "a"}, {"name": "b"}, {"name": "c"}]
        }
    ])
}

#[tokio::test]
async fn registers_the_planned_tools_and_no_create_update_or_delete_for_credentialed_things() {
    let e = env(register).await;
    let names = e.registry.names();
    for name in [
        "list_sources",
        "get_source_stats",
        "test_source",
        "set_source_paused",
        "retry_source",
        "test_source_search",
        "list_source_sites",
        "list_bridges",
        "check_bridge",
        "list_downloaders",
        "test_downloader",
        "set_downloader_paused",
        "set_downloader_speed_limit",
        "list_media_servers",
        "test_media_server",
        "get_watch_links",
        "list_library_folders",
        "scan_library_folder",
        "adopt_library_folder",
        "check_library_folder",
        "preview_tidy_library_folder",
        "tidy_library_folder",
        "undo_tidy_library_folder",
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
        "sync_outside_list",
        "list_alerts",
        "test_alert",
    ] {
        assert!(names.contains(&name), "{name}");
    }
    assert_eq!(names.len(), 36);
    for name in [
        "pause_source",
        "resume_source",
        "pause_downloader",
        "resume_downloader",
    ] {
        assert!(!names.contains(&name), "{name}");
    }
    for name in &names {
        for verb in ["add", "create", "update", "delete", "remove"] {
            for thing in ["source", "bridge", "downloader", "media_server", "alert"] {
                assert_ne!(*name, format!("{verb}_{thing}"), "{name}");
            }
        }
    }
}

#[tokio::test]
async fn annotates_by_what_the_tool_does() {
    let e = env(register).await;
    for name in ["set_source_paused", "set_downloader_paused"] {
        assert_eq!(
            hints(&e, name),
            json!({"readOnlyHint": false, "destructiveHint": false, "idempotentHint": true}),
            "{name}"
        );
    }
    assert_eq!(
        hints(&e, "set_downloader_speed_limit")["idempotentHint"],
        true
    );
    assert_eq!(hints(&e, "delete_pick_rules")["destructiveHint"], true);
    assert_eq!(hints(&e, "delete_own_trait")["destructiveHint"], true);
    assert_eq!(
        hints(&e, "preview_tidy_library_folder")["readOnlyHint"],
        true
    );
    assert_eq!(hints(&e, "tidy_library_folder")["destructiveHint"], false);
}

#[tokio::test]
async fn list_sources_summarizes_by_default() {
    let e = env(register).await;
    e.script(vec![ok(json!({"sources": [source()]}))]).await;
    let res = e.call("list_sources", json!({})).await;
    assert_eq!(e.url(0).await, "/api/v1/sources");
    assert_eq!(
        parsed(&res)["sources"][0],
        json!({
            "id": 3,
            "name": "Knaben",
            "format": "site",
            "site": "knaben",
            "protocol": "torrent",
            "priority": 10,
            "state": "enabled",
            "kinds": ["movie", "tv"],
            "use_for": {"feed": true, "auto_search": true, "hand_search": true},
            "tags": ["public"],
            "health": {"state": "working", "text": "Working."},
            "summary": {"calls_24h": 12, "failures_24h": 1}
        })
    );
}

#[tokio::test]
async fn list_sources_returns_the_raw_payload_when_detailed() {
    let e = env(register).await;
    e.script(vec![ok(json!({"sources": [source()]}))]).await;
    let res = e.call("list_sources", json!({"detailed": true})).await;
    assert_eq!(parsed(&res)["sources"][0], source());
}

#[tokio::test]
async fn get_source_stats_sends_days_only_when_given() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"source": {}, "days": [], "recent": []})),
        ok(json!({"source": {}, "days": [], "recent": []})),
    ])
    .await;
    e.call("get_source_stats", json!({"id": 3})).await;
    e.call("get_source_stats", json!({"id": 3, "days": 30}))
        .await;
    assert_eq!(e.url(0).await, "/api/v1/sources/3/stats");
    assert_eq!(e.url(1).await, "/api/v1/sources/3/stats?days=30");
    assert!(!accepts(
        &e,
        "get_source_stats",
        json!({"id": 3, "days": 0})
    ));
    assert!(!accepts(
        &e,
        "get_source_stats",
        json!({"id": 3, "days": 91})
    ));
    assert!(accepts(
        &e,
        "get_source_stats",
        json!({"id": 3, "days": 90})
    ));
}

#[tokio::test]
async fn test_source_search_posts_the_query_and_kind_or_an_empty_object() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"query": "Dune", "kind": "show", "sources": []})),
        ok(json!({"query": "Dune", "kind": "show", "sources": []})),
    ])
    .await;
    e.call(
        "test_source_search",
        json!({"query": "Dune", "kind": "show"}),
    )
    .await;
    e.call("test_source_search", json!({})).await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/sources/check");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"query": "Dune", "kind": "show"})
    );
    assert_eq!(e.body(1).await.unwrap(), json!({}));
    assert!(!accepts(&e, "test_source_search", json!({"kind": "book"})));
    assert!(!accepts(
        &e,
        "test_source_search",
        json!({"query": "x".repeat(201)})
    ));
}

#[tokio::test]
async fn list_source_sites_reads_the_built_in_sites() {
    let e = env(register).await;
    e.script(vec![ok(json!({"sites": [{"id": "yts"}]}))]).await;
    let res = e.call("list_source_sites", json!({})).await;
    assert_eq!(e.url(0).await, "/api/v1/sources/sites");
    assert_eq!(parsed(&res)["sites"][0]["id"], "yts");
}

async fn action_posts_to_the_right_route_without_a_body(
    name: &str,
    method: &str,
    route: &str,
    action: &str,
) {
    let e = env(register).await;
    e.script(vec![ok(json!({"ok": true}))]).await;
    let res = e.call(name, json!({"id": 7})).await;
    assert_eq!(e.method(0).await, method);
    assert_eq!(e.url(0).await, format!("/api/v1/{route}/7/{action}"));
    assert!(e.body(0).await.is_none());
    assert_eq!(parsed(&res), json!({"ok": true}));
}

#[tokio::test]
async fn test_source_posts_to_the_right_route_without_a_body() {
    action_posts_to_the_right_route_without_a_body("test_source", "POST", "sources", "test").await;
}

#[tokio::test]
async fn retry_source_posts_to_the_right_route_without_a_body() {
    action_posts_to_the_right_route_without_a_body("retry_source", "POST", "sources", "try").await;
}

#[tokio::test]
async fn check_bridge_posts_to_the_right_route_without_a_body() {
    action_posts_to_the_right_route_without_a_body("check_bridge", "POST", "bridges", "check")
        .await;
}

#[tokio::test]
async fn test_downloader_posts_to_the_right_route_without_a_body() {
    action_posts_to_the_right_route_without_a_body(
        "test_downloader",
        "POST",
        "downloaders",
        "test",
    )
    .await;
}

#[tokio::test]
async fn test_media_server_posts_to_the_right_route_without_a_body() {
    action_posts_to_the_right_route_without_a_body(
        "test_media_server",
        "POST",
        "media-servers",
        "test",
    )
    .await;
}

#[tokio::test]
async fn check_library_folder_posts_to_the_right_route_without_a_body() {
    action_posts_to_the_right_route_without_a_body(
        "check_library_folder",
        "POST",
        "library-folders",
        "check",
    )
    .await;
}

#[tokio::test]
async fn undo_tidy_library_folder_posts_to_the_right_route_without_a_body() {
    action_posts_to_the_right_route_without_a_body(
        "undo_tidy_library_folder",
        "POST",
        "library-folders",
        "tidy/undo",
    )
    .await;
}

#[tokio::test]
async fn sync_outside_list_posts_to_the_right_route_without_a_body() {
    action_posts_to_the_right_route_without_a_body(
        "sync_outside_list",
        "POST",
        "outside-lists",
        "sync",
    )
    .await;
}

#[tokio::test]
async fn test_alert_posts_to_the_right_route_without_a_body() {
    action_posts_to_the_right_route_without_a_body("test_alert", "POST", "alerts", "test").await;
}

async fn pause_tool_posts_to_the_route_by_the_paused_flag(
    name: &str,
    route: &str,
    paused: bool,
    action: &str,
) {
    let e = env(register).await;
    e.script(vec![ok(json!({"id": 7}))]).await;
    let res = e.call(name, json!({"id": 7, "paused": paused})).await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, format!("/api/v1/{route}/7/{action}"));
    assert!(e.body(0).await.is_none());
    assert_eq!(parsed(&res), json!({"id": 7}));
}

#[tokio::test]
async fn set_source_paused_posts_to_the_sources_route_to_pause() {
    pause_tool_posts_to_the_route_by_the_paused_flag("set_source_paused", "sources", true, "pause")
        .await;
}

#[tokio::test]
async fn set_source_paused_posts_to_the_sources_route_to_resume() {
    pause_tool_posts_to_the_route_by_the_paused_flag(
        "set_source_paused",
        "sources",
        false,
        "resume",
    )
    .await;
}

#[tokio::test]
async fn set_downloader_paused_posts_to_the_downloaders_route_to_pause() {
    pause_tool_posts_to_the_route_by_the_paused_flag(
        "set_downloader_paused",
        "downloaders",
        true,
        "pause",
    )
    .await;
}

#[tokio::test]
async fn set_downloader_paused_posts_to_the_downloaders_route_to_resume() {
    pause_tool_posts_to_the_route_by_the_paused_flag(
        "set_downloader_paused",
        "downloaders",
        false,
        "resume",
    )
    .await;
}

#[tokio::test]
async fn set_source_paused_and_set_downloader_paused_require_a_boolean_paused_flag() {
    let e = env(register).await;
    for name in ["set_source_paused", "set_downloader_paused"] {
        assert!(
            accepts(&e, name, json!({"id": 1, "paused": true})),
            "{name}"
        );
        assert!(
            accepts(&e, name, json!({"id": 1, "paused": false})),
            "{name}"
        );
        assert!(!accepts(&e, name, json!({"id": 1})), "{name}");
        assert!(
            !accepts(&e, name, json!({"id": 1, "paused": "yes"})),
            "{name}"
        );
    }
}

#[tokio::test]
async fn surfaces_the_servers_error_text() {
    let e = env(register).await;
    e.script(vec![error(404, r#"{"error":"no such Source"}"#)])
        .await;
    let res = e.call("test_source", json!({"id": 99})).await;
    assert!(res.is_error);
    assert_eq!(res.text, "Error: 404 Not Found: no such Source");
}

#[tokio::test]
async fn list_bridges_list_media_servers_list_library_folders_and_list_outside_lists_read_their_routes(
) {
    let e = env(register).await;
    let routes = [
        ("list_bridges", "bridges"),
        ("list_media_servers", "media-servers"),
        ("list_library_folders", "library-folders"),
        ("list_outside_lists", "outside-lists"),
    ];
    e.script(routes.iter().map(|_| ok(json!({"x": []}))).collect())
        .await;
    for (i, (name, route)) in routes.iter().enumerate() {
        e.call(name, json!({})).await;
        assert_eq!(e.method(i).await, "GET", "{name}");
        assert_eq!(e.url(i).await, format!("/api/v1/{route}"), "{name}");
    }
}

#[tokio::test]
async fn list_downloaders_summarizes_by_default_and_keeps_the_raw_payload_when_detailed() {
    let downloader = json!({
        "id": 2,
        "name": "qbit",
        "kind": "qbittorrent",
        "protocol": "torrent",
        "url": "http://qbit:8080",
        "username": "admin",
        "secret": "••••••••",
        "category": "holyarrs",
        "priority": 1,
        "path_map": [{"theirs": "/dl", "ours": "/data"}],
        "writable": true,
        "own_only": false,
        "tags": [],
        "active_downloads": 4,
        "health": {"state": "working", "label": "Working", "text": "ok"},
        "checked_at": "2026-01-01T00:00:00Z"
    });
    let e = env(register).await;
    e.script(vec![
        ok(json!({"downloaders": [downloader.clone()]})),
        ok(json!({"downloaders": [downloader.clone()]})),
    ])
    .await;
    let summary = parsed(&e.call("list_downloaders", json!({})).await)["downloaders"][0].clone();
    assert_eq!(summary["active_downloads"], 4);
    assert_eq!(summary["health"]["state"], "working");
    assert!(summary.get("secret").is_none());
    assert!(summary.get("path_map").is_none());
    assert!(summary.get("username").is_none());
    let raw = parsed(&e.call("list_downloaders", json!({"detailed": true})).await);
    assert_eq!(raw["downloaders"][0], downloader);
}

#[tokio::test]
async fn set_downloader_speed_limit_puts_both_limits_in_bytes_per_second() {
    let e = env(register).await;
    e.script(vec![ok(json!({"ok": true}))]).await;
    e.call(
        "set_downloader_speed_limit",
        json!({"id": 2, "down": 1048576, "up": 0}),
    )
    .await;
    assert_eq!(e.method(0).await, "PUT");
    assert_eq!(e.url(0).await, "/api/v1/downloaders/2/speed-limit");
    assert_eq!(e.body(0).await.unwrap(), json!({"down": 1048576, "up": 0}));
    assert!(!accepts(
        &e,
        "set_downloader_speed_limit",
        json!({"id": 2, "down": -1, "up": 0})
    ));
    assert!(!accepts(
        &e,
        "set_downloader_speed_limit",
        json!({"id": 2, "down": 5})
    ));
}

#[tokio::test]
async fn get_watch_links_sends_the_title_id_as_the_title_query() {
    let e = env(register).await;
    e.script(vec![ok(
        json!({"links": [{"server": "Jellyfin", "kind": "jellyfin", "url": "u"}]}),
    )])
    .await;
    let res = e.call("get_watch_links", json!({"title_id": 12})).await;
    assert_eq!(e.url(0).await, "/api/v1/media-servers/watch-links?title=12");
    assert_eq!(parsed(&res)["links"].as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn scan_library_folder_sends_after_only_when_given() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"job_id": 5, "dry_run": true})),
        ok(json!({"job_id": 5, "dry_run": true})),
        ok(json!({"job_id": 5, "dry_run": true})),
    ])
    .await;
    e.call("scan_library_folder", json!({"id": 1})).await;
    e.call(
        "scan_library_folder",
        json!({"id": 1, "after": "Dune (2021)"}),
    )
    .await;
    e.call("scan_library_folder", json!({"id": 1, "after": ""}))
        .await;
    assert_eq!(e.url(0).await, "/api/v1/library-folders/1/scan");
    assert!(e.body(0).await.is_none());
    assert_eq!(e.body(1).await.unwrap(), json!({"after": "Dune (2021)"}));
    assert!(e.body(2).await.is_none());
}

fn accepted(body: Value) -> Reply {
    Reply {
        status: 202,
        body: body.to_string(),
        content_type: Some("application/json"),
    }
}

fn scan_job(folder_id: u64, kind: &str) -> Value {
    json!({
        "ID": 9,
        "Kind": "scan_library_folder",
        "State": "done",
        "Result": {"dry_run": true, "plan": {
            "kind": kind,
            "library_folder_id": folder_id,
            "folders": [
                {"folder": "Dune (2021)", "status": "matched", "match": {"tmdb_id": "438631", "name": "Dune", "year": 2021, "score": 1}},
                {"folder": "Severance", "status": "matched", "match": {"id": "tvdb:371980", "tmdb_id": "95396", "name": "Severance", "year": 2022, "score": 1}},
                {"folder": "Heat (1995)", "status": "in_library", "title_id": 4},
                {"folder": "After (2023)", "status": "unsure", "match": {"tmdb_id": "1", "name": "After", "year": 2023, "score": 1}},
                {"folder": "Nothing", "status": "no_video", "match": {"tmdb_id": "2", "name": "Nothing", "year": 2000, "score": 1}}
            ]
        }}
    })
}

#[tokio::test]
async fn adopt_library_folder_adopts_the_matched_folders_of_a_scan() {
    let e = env(register).await;
    e.script(vec![
        ok(scan_job(2, "movie")),
        accepted(json!({"job_id": 10})),
    ])
    .await;
    let res = e
        .call("adopt_library_folder", json!({"id": 2, "scan_job_id": 9}))
        .await;
    assert_eq!(e.url(0).await, "/api/v1/jobs/9");
    assert_eq!(e.method(1).await, "POST");
    assert_eq!(e.url(1).await, "/api/v1/library-folders/2/adopt");
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"folders": [
            {"folder": "Dune (2021)", "tmdb_id": "438631"},
            {"folder": "Severance", "id": "tvdb:371980"}
        ]})
    );
    assert_eq!(parsed(&res), json!({"job_id": 10, "folders": 2}));
}

#[tokio::test]
async fn adopt_library_folder_adds_chosen_folders_and_the_show_season_choice() {
    let e = env(register).await;
    e.script(vec![
        ok(scan_job(1, "show")),
        accepted(json!({"job_id": 10})),
    ])
    .await;
    e.call(
        "adopt_library_folder",
        json!({
            "id": 1,
            "scan_job_id": 9,
            "seasons": "future",
            "follow": false,
            "folders": [
                {"folder": "Dune (2021)", "tmdb_id": "999"},
                {"folder": "After (2023)", "tmdb_id": "1"}
            ]
        }),
    )
    .await;
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"folders": [
            {"folder": "Severance", "id": "tvdb:371980", "seasons": "future"},
            {"folder": "Dune (2021)", "tmdb_id": "999"},
            {"folder": "After (2023)", "tmdb_id": "1"}
        ], "follow": false})
    );
}

fn big_scan_job(n: usize, name: &str) -> Value {
    let folders: Vec<Value> = (0..n)
        .map(|i| json!({"folder": format!("{name} {i} (2000)"), "status": "matched", "match": {"tmdb_id": i.to_string()}}))
        .collect();
    json!({"ID": 9, "State": "done", "Result": {"plan": {"kind": "movie", "library_folder_id": 2, "folders": folders}}})
}

#[tokio::test]
async fn adopt_library_folder_sends_a_big_scan_in_parts() {
    let e = env(register).await;
    e.script(vec![
        ok(big_scan_job(260, "Movie")),
        accepted(json!({"job_id": 10})),
        accepted(json!({"job_id": 11})),
        ok(big_scan_job(200, &"x".repeat(200))),
        accepted(json!({"job_id": 12})),
        error(413, r#"{"error":"request body too large"}"#),
    ])
    .await;
    let res = e
        .call(
            "adopt_library_folder",
            json!({"id": 2, "scan_job_id": 9, "follow": false}),
        )
        .await;
    assert_eq!(parsed(&res), json!({"job_ids": [10, 11], "folders": 260}));
    let first = e.body(1).await.unwrap();
    assert_eq!(first["folders"].as_array().unwrap().len(), 250);
    assert_eq!(first["follow"], json!(false));
    assert_eq!(
        e.body(2).await.unwrap()["folders"][9],
        json!({"folder": "Movie 259 (2000)", "tmdb_id": "259"})
    );
    let res = e
        .call("adopt_library_folder", json!({"id": 2, "scan_job_id": 9}))
        .await;
    assert!(res.is_error);
    let sent = e.body(4).await.unwrap()["folders"]
        .as_array()
        .unwrap()
        .len();
    assert!(sent < 200 && e.body(4).await.unwrap().to_string().len() <= 32 * 1024);
    assert!(res.text.contains(&format!(
        "after {sent} of 200 folders were queued in jobs [12]"
    )));
}

#[tokio::test]
async fn adopt_library_folder_refuses_a_scan_of_another_folder_or_nothing_to_adopt() {
    let e = env(register).await;
    e.script(vec![
        ok(scan_job(1, "movie")),
        ok(json!({"ID": 9, "Kind": "scan_library_folder", "State": "running"})),
    ])
    .await;
    let res = e
        .call("adopt_library_folder", json!({"id": 2, "scan_job_id": 9}))
        .await;
    assert!(res.is_error);
    assert!(res.text.contains("another Library folder"));
    let res = e
        .call("adopt_library_folder", json!({"id": 2, "scan_job_id": 9}))
        .await;
    assert!(res.is_error);
    assert!(res.text.contains("no scan plan"));
    let res = e.call("adopt_library_folder", json!({"id": 2})).await;
    assert!(res.is_error);
    assert!(res.text.contains("nothing to adopt"));
}

#[tokio::test]
async fn preview_tidy_library_folder_reads_the_plan_and_tidy_library_folder_applies_its_hash() {
    let hash = "a".repeat(64);
    let e = env(register).await;
    e.script(vec![
        ok(json!({
            "library_folder_id": 1,
            "moves": [],
            "blocked": [],
            "unmatched": [],
            "hash": hash,
            "undo_files": 0
        })),
        ok(json!({"moved": 2, "failed": []})),
    ])
    .await;
    let preview = e
        .call("preview_tidy_library_folder", json!({"id": 1}))
        .await;
    assert_eq!(e.method(0).await, "GET");
    assert_eq!(e.url(0).await, "/api/v1/library-folders/1/tidy");
    let applied = e
        .call(
            "tidy_library_folder",
            json!({"id": 1, "hash": parsed(&preview)["hash"]}),
        )
        .await;
    assert_eq!(e.method(1).await, "POST");
    assert_eq!(e.url(1).await, "/api/v1/library-folders/1/tidy");
    assert_eq!(e.body(1).await.unwrap(), json!({"hash": hash}));
    assert_eq!(parsed(&applied)["moved"], 2);
}

#[tokio::test]
async fn tidy_library_folder_only_accepts_a_64_character_hex_hash() {
    let e = env(register).await;
    assert!(accepts(
        &e,
        "tidy_library_folder",
        json!({"id": 1, "hash": "a".repeat(64)})
    ));
    assert!(accepts(
        &e,
        "tidy_library_folder",
        json!({"id": 1, "hash": "0123456789abcdef".repeat(4)})
    ));
    for hash in [
        String::new(),
        "abc".to_string(),
        "A".repeat(64),
        "g".repeat(64),
        format!("{}/", "a".repeat(63)),
        format!("{}\n", "a".repeat(64)),
        format!("\n{}", "a".repeat(63)),
        "a".repeat(65),
        format!("{}é", "a".repeat(63)),
    ] {
        assert!(
            !accepts(&e, "tidy_library_folder", json!({"id": 1, "hash": hash})),
            "{hash:?}"
        );
    }
    let schema = Value::Object(
        e.registry
            .entry("tidy_library_folder")
            .unwrap()
            .schema
            .input_schema(),
    );
    assert_eq!(schema["properties"]["hash"]["pattern"], "^[0-9a-f]{64}$");
}

#[tokio::test]
async fn list_pick_rules_and_get_pick_rules_read_their_routes() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"pick_rules": [{
            "id": 1,
            "name": "Standard",
            "allowed": ["720p_web", "1080p_web"],
            "stops_at": "1080p_web",
            "steps_edited": false
        }]})),
        ok(stored_pick_rules()),
    ])
    .await;
    let list = e.call("list_pick_rules", json!({})).await;
    let res = e.call("get_pick_rules", json!({"id": 4})).await;
    let row = &parsed(&list)["pick_rules"][0];
    assert_eq!(row["allowed"], json!(["720p_web", "1080p_web"]));
    assert_eq!(row["stops_at"], "1080p_web");
    assert_eq!(row["steps_edited"], false);
    assert_eq!(e.url(0).await, "/api/v1/pick-rules");
    assert_eq!(e.url(1).await, "/api/v1/pick-rules/4");
    assert_eq!(parsed(&res)["body"]["good_enough_at"], "1080p_web");
}

#[tokio::test]
async fn create_pick_rules_posts_a_complete_body_as_given() {
    let e = env(register).await;
    e.script(vec![ok(stored_pick_rules())]).await;
    e.call(
        "create_pick_rules",
        json!({"name": "Mine", "kinds": ["movie"], "body": pick_rules_body()}),
    )
    .await;
    assert_eq!(e.requests().await.len(), 1);
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/pick-rules");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"name": "Mine", "kinds": ["movie"], "body": pick_rules_body()})
    );
}

#[tokio::test]
async fn create_pick_rules_with_base_id_starts_from_that_body_overrides_keys_and_drops_the_sync_marker(
) {
    let mut base = stored_pick_rules();
    base["body"]["synced"] = json!({"from": "trash", "name": "HD"});
    let mut created = stored_pick_rules();
    created["id"] = json!(9);
    let e = env(register).await;
    e.script(vec![ok(base), ok(created)]).await;
    e.call(
        "create_pick_rules",
        json!({"name": "Copy", "kinds": ["show"], "base_id": 4, "body": {"min_points": 5}}),
    )
    .await;
    assert_eq!(e.url(0).await, "/api/v1/pick-rules/4");
    assert_eq!(e.method(0).await, "GET");
    assert_eq!(e.method(1).await, "POST");
    let mut expected = pick_rules_body();
    expected["min_points"] = json!(5);
    let post = e.body(1).await.unwrap();
    assert_eq!(
        post,
        json!({"name": "Copy", "kinds": ["show"], "body": expected})
    );
    assert!(post["body"].get("synced").is_none());
}

#[tokio::test]
async fn create_pick_rules_without_body_and_base_id_sends_nothing() {
    let e = env(register).await;
    let res = e
        .call(
            "create_pick_rules",
            json!({"name": "Empty", "kinds": ["movie"]}),
        )
        .await;
    assert!(res.is_error);
    assert!(res.text.contains("body"));
    assert_eq!(res.text, "Error: Send body, or base_id to start from");
    assert!(e.requests().await.is_empty());
}

#[tokio::test]
async fn update_pick_rules_reads_the_set_merges_top_level_body_keys_and_puts_the_whole_set() {
    let e = env(register).await;
    e.script(vec![ok(stored_pick_rules()), ok(stored_pick_rules())])
        .await;
    e.call(
        "update_pick_rules",
        json!({
            "id": 4,
            "name": "Renamed",
            "body": {"upgrade_min_points": 20, "traits": [{"trait": "av1", "points": 5}]}
        }),
    )
    .await;
    assert_eq!(e.method(0).await, "GET");
    assert_eq!(e.url(0).await, "/api/v1/pick-rules/4");
    assert_eq!(e.method(1).await, "PUT");
    assert_eq!(e.url(1).await, "/api/v1/pick-rules/4");
    let mut body = pick_rules_body();
    body["upgrade_min_points"] = json!(20);
    body["traits"] = json!([{"trait": "av1", "points": 5}]);
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"name": "Renamed", "kinds": ["movie"], "body": body})
    );
}

#[tokio::test]
async fn update_pick_rules_with_only_kinds_keeps_the_name_and_body() {
    let e = env(register).await;
    e.script(vec![ok(stored_pick_rules()), ok(stored_pick_rules())])
        .await;
    e.call(
        "update_pick_rules",
        json!({"id": 4, "kinds": ["movie", "show"]}),
    )
    .await;
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"name": "Mine", "kinds": ["movie", "show"], "body": pick_rules_body()})
    );
}

#[tokio::test]
async fn update_pick_rules_does_not_put_when_the_read_fails() {
    let e = env(register).await;
    e.script(vec![error(404, r#"{"error":"no such Pick rules"}"#)])
        .await;
    let res = e
        .call("update_pick_rules", json!({"id": 40, "name": "x"}))
        .await;
    assert!(res.is_error);
    assert_eq!(e.requests().await.len(), 1);
}

#[tokio::test]
async fn delete_pick_rules_sends_a_delete() {
    let e = env(register).await;
    e.script(vec![ok(json!({"success": true}))]).await;
    e.call("delete_pick_rules", json!({"id": 4})).await;
    assert_eq!(e.method(0).await, "DELETE");
    assert_eq!(e.url(0).await, "/api/v1/pick-rules/4");
}

#[tokio::test]
async fn validates_kinds() {
    let e = env(register).await;
    assert!(accepts(
        &e,
        "create_pick_rules",
        json!({"name": "a", "kinds": ["movie", "show"]})
    ));
    assert!(!accepts(
        &e,
        "create_pick_rules",
        json!({"name": "a", "kinds": []})
    ));
    assert!(!accepts(
        &e,
        "create_pick_rules",
        json!({"name": "a", "kinds": ["book"]})
    ));
}

#[tokio::test]
async fn list_own_traits_counts_synced_tests_by_default_and_keeps_them_when_detailed() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"own_traits": own_traits()})),
        ok(json!({"own_traits": own_traits()})),
    ])
    .await;
    let summary = parsed(&e.call("list_own_traits", json!({})).await)["own_traits"].clone();
    assert_eq!(e.url(0).await, "/api/v1/own-traits");
    assert_eq!(summary[0], own_traits()[0]);
    assert!(summary[1].get("specs").is_none());
    assert_eq!(summary[1]["spec_count"], 3);
    let raw =
        parsed(&e.call("list_own_traits", json!({"detailed": true})).await)["own_traits"].clone();
    assert_eq!(raw[1]["specs"].as_array().unwrap().len(), 3);
}

#[tokio::test]
async fn create_own_trait_posts_name_match_and_terms() {
    let e = env(register).await;
    e.script(vec![ok(json!({"id": 3}))]).await;
    e.call(
        "create_own_trait",
        json!({"name": "Big", "match": "size", "terms": ["60-"]}),
    )
    .await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/own-traits");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"name": "Big", "match": "size", "terms": ["60-"]})
    );
    assert!(!accepts(
        &e,
        "create_own_trait",
        json!({"name": "x", "match": "year", "terms": ["a"]})
    ));
    assert!(!accepts(
        &e,
        "create_own_trait",
        json!({"name": "x", "match": "name", "terms": []})
    ));
}

#[tokio::test]
async fn update_own_trait_reads_the_list_merges_the_given_fields_and_puts_all_three() {
    let e = env(register).await;
    e.script(vec![ok(json!({"own_traits": own_traits()})), ok(json!({}))])
        .await;
    e.call(
        "update_own_trait",
        json!({"id": 1, "terms": ["BAR", "/baz/"]}),
    )
    .await;
    assert_eq!(e.url(0).await, "/api/v1/own-traits");
    assert_eq!(e.method(1).await, "PUT");
    assert_eq!(e.url(1).await, "/api/v1/own-traits/1");
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"name": "Groups", "match": "group", "terms": ["BAR", "/baz/"]})
    );
}

#[tokio::test]
async fn update_own_trait_fails_without_a_request_when_the_trait_does_not_exist() {
    let e = env(register).await;
    e.script(vec![ok(json!({"own_traits": own_traits()}))])
        .await;
    let res = e
        .call("update_own_trait", json!({"id": 9, "name": "x"}))
        .await;
    assert!(res.is_error);
    assert!(res.text.contains("No own trait with id 9"));
    assert_eq!(e.requests().await.len(), 1);
}

#[tokio::test]
async fn delete_own_trait_reports_how_many_pick_rules_changed() {
    let e = env(register).await;
    e.script(vec![ok(json!({"pick_rules_changed": 2}))]).await;
    let res = e.call("delete_own_trait", json!({"id": 1})).await;
    assert_eq!(e.method(0).await, "DELETE");
    assert_eq!(e.url(0).await, "/api/v1/own-traits/1");
    assert_eq!(parsed(&res)["pick_rules_changed"], 2);
}

#[tokio::test]
async fn list_alerts_hides_ntfy_topics_and_pushover_user_keys_but_keeps_the_rest() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "alerts": [
            {
                "id": 1,
                "name": "Phone",
                "kind": "ntfy",
                "topic": "secret-topic",
                "server_url": "https://ntfy.sh",
                "app_token": "••••••••"
            },
            {"id": 2, "name": "Push", "kind": "pushover", "user_key": "u123", "app_token": "••••••••"},
            {
                "id": 3,
                "name": "Chat",
                "kind": "discord",
                "url": "••••••••",
                "enabled": true,
                "moments": ["grab"]
            }
        ],
        "moments": ["grab", "import"]
    }))])
    .await;
    let res = e.call("list_alerts", json!({})).await;
    assert_eq!(e.url(0).await, "/api/v1/alerts");
    assert!(!res.text.contains("secret-topic"));
    assert!(!res.text.contains("u123"));
    let body = parsed(&res);
    assert_eq!(body["alerts"][0]["topic"], "[hidden]");
    assert_eq!(body["alerts"][0]["server_url"], "https://ntfy.sh");
    assert_eq!(body["alerts"][0]["app_token"], "••••••••");
    assert_eq!(body["alerts"][1]["user_key"], "[hidden]");
    assert_eq!(
        body["alerts"][2],
        json!({
            "id": 3,
            "name": "Chat",
            "kind": "discord",
            "url": "••••••••",
            "enabled": true,
            "moments": ["grab"]
        })
    );
    assert_eq!(body["moments"], json!(["grab", "import"]));
}

#[tokio::test]
async fn only_accepts_positive_integers_for_ids() {
    let e = env(register).await;
    let mut checked = 0;
    for entry in e.registry.entries() {
        let schema = Value::Object(entry.schema.input_schema());
        if schema["properties"].get("id").is_none() {
            continue;
        }
        checked += 1;
        for bad in [json!("../x"), json!(0), json!(-1), json!(1.5)] {
            let err = entry.schema.parse(Some(&json!({"id": bad}))).unwrap_err();
            assert!(
                err.lines().any(|l| l.ends_with(" at id")),
                "{} {bad}: {err}",
                entry.name
            );
        }
    }
    assert!(checked > 20);
    assert!(e.requests().await.is_empty());
}

#[tokio::test]
async fn keeps_the_tools_in_the_original_order() {
    let e = env(register).await;
    let names = e.registry.names();
    assert_eq!(names[0], "list_sources");
    assert_eq!(names[24], "list_alerts");
    assert_eq!(
        names[25..],
        [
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
            "test_alert"
        ]
    );
}

#[tokio::test]
async fn gives_every_action_and_pause_tool_a_labelled_id_and_the_right_annotations() {
    let e = env(register).await;
    for (name, label) in [
        ("test_source", "Source id"),
        ("retry_source", "Source id"),
        ("check_bridge", "Bridge id"),
        ("test_downloader", "Downloader id"),
        ("test_media_server", "Media server id"),
        ("check_library_folder", "Library folder id"),
        ("undo_tidy_library_folder", "Library folder id"),
        ("sync_outside_list", "Outside list id"),
        ("test_alert", "Alert id"),
        ("set_source_paused", "Source id"),
        ("set_downloader_paused", "Downloader id"),
    ] {
        let schema = Value::Object(e.registry.entry(name).unwrap().schema.input_schema());
        assert_eq!(schema["properties"]["id"]["description"], label, "{name}");
    }
    for name in [
        "test_source",
        "retry_source",
        "check_bridge",
        "test_downloader",
        "test_media_server",
        "check_library_folder",
        "undo_tidy_library_folder",
        "sync_outside_list",
        "test_alert",
    ] {
        assert_eq!(
            hints(&e, name),
            json!({"readOnlyHint": false, "destructiveHint": false}),
            "{name}"
        );
    }
}

#[tokio::test]
async fn create_pick_rules_describes_the_body_keys_after_a_newline() {
    let e = env(register).await;
    let description = &e.registry.entry("create_pick_rules").unwrap().description;
    assert!(description.contains("Music rules cannot share kinds with movie or show.\nBody keys (get_pick_rules shows an example):\nsteps [{quality, allowed}]"));
    assert!(description
        .ends_with("Optional: blocked_groups, tags, devices, replace_under_min, equal_steps."));
}

#[tokio::test]
async fn create_pick_rules_reports_a_base_without_a_body_like_javascript() {
    let e = env(register).await;
    let args = json!({"name": "Copy", "kinds": ["show"], "base_id": 4});
    e.script(vec![
        ok(json!({"id": 4})),
        ok(json!({"id": 4, "body": null})),
        ok(json!(null)),
        ok(json!({"id": 4, "body": 5})),
        ok(json!({"id": 9})),
        ok(json!({"id": 4, "body": "ab"})),
        ok(json!({"id": 9})),
    ])
    .await;
    let res = e.call("create_pick_rules", args.clone()).await;
    assert!(res.is_error);
    assert_eq!(
        res.text,
        "TypeError: Cannot destructure property 'synced' of 'base.body' as it is undefined."
    );
    let res = e.call("create_pick_rules", args.clone()).await;
    assert_eq!(
        res.text,
        "TypeError: Cannot destructure property 'synced' of 'base.body' as it is null."
    );
    let res = e.call("create_pick_rules", args.clone()).await;
    assert_eq!(
        res.text,
        "TypeError: Cannot read properties of null (reading 'body')"
    );
    e.call("create_pick_rules", args.clone()).await;
    assert_eq!(
        e.body(4).await.unwrap(),
        json!({"name": "Copy", "kinds": ["show"], "body": {}})
    );
    e.call("create_pick_rules", args).await;
    assert_eq!(
        e.body(6).await.unwrap(),
        json!({"name": "Copy", "kinds": ["show"], "body": {"0": "a", "1": "b"}})
    );
    assert_eq!(e.requests().await.len(), 7);
}

#[tokio::test]
async fn update_pick_rules_keeps_missing_and_null_fields_like_javascript() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({})),
        ok(json!({"ok": 1})),
        ok(json!({"name": null, "kinds": null, "body": null})),
        ok(json!({"ok": 1})),
        ok(json!(null)),
        ok(json!(null)),
    ])
    .await;
    e.call("update_pick_rules", json!({"id": 4})).await;
    assert_eq!(e.body(1).await.unwrap(), json!({"body": {}}));
    e.call("update_pick_rules", json!({"id": 4})).await;
    assert_eq!(
        e.body(3).await.unwrap(),
        json!({"name": null, "kinds": null, "body": {}})
    );
    let res = e.call("update_pick_rules", json!({"id": 4})).await;
    assert_eq!(
        res.text,
        "TypeError: Cannot read properties of null (reading 'name')"
    );
    let res = e
        .call(
            "update_pick_rules",
            json!({"id": 4, "name": "x", "kinds": ["movie"]}),
        )
        .await;
    assert_eq!(
        res.text,
        "TypeError: Cannot read properties of null (reading 'body')"
    );
    assert_eq!(e.requests().await.len(), 6);
}

#[tokio::test]
async fn update_own_trait_reports_odd_lists_like_javascript() {
    let e = env(register).await;
    e.script(vec![
        ok(json!(null)),
        ok(json!({"own_traits": null})),
        ok(json!({"own_traits": "x"})),
        ok(json!({"own_traits": [{"id": 2}, null]})),
        ok(json!({"own_traits": [null, {"id": 1}]})),
        ok(json!({"own_traits": [1, "a", {"id": 1}]})),
        ok(json!({"ok": 1})),
    ])
    .await;
    let call = |name: &'static str| e.call("update_own_trait", json!({"id": 1, "name": name}));
    assert_eq!(
        call("a").await.text,
        "TypeError: Cannot read properties of null (reading 'own_traits')"
    );
    assert_eq!(call("a").await.text, "Error: No own trait with id 1");
    assert_eq!(
        call("a").await.text,
        "TypeError: data.own_traits?.find is not a function"
    );
    assert_eq!(
        call("a").await.text,
        "TypeError: Cannot read properties of null (reading 'id')"
    );
    assert_eq!(
        call("a").await.text,
        "TypeError: Cannot read properties of null (reading 'id')"
    );
    assert_eq!(call("a").await.text, r#"{"ok":1}"#);
    assert_eq!(e.body(6).await.unwrap(), json!({"name": "a"}));
    assert_eq!(e.requests().await.len(), 7);
}

#[tokio::test]
async fn list_summaries_report_odd_rows_like_javascript() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"sources": [null, 1, "a", [], {"id": 1, "zzz": 2}], "total": 5})),
        ok(json!({"own_traits": [{"id": 1, "specs": []}, null]})),
        ok(json!({"own_traits": [1, "x", {"id": 2, "specs": "no"}]})),
        ok(json!({"alerts": [null]})),
        ok(json!({"alerts": [1, "ab", {"topic": "t", "user_key": ""}]})),
        ok(json!({"alerts": "x"})),
        ok(json!([1])),
        ok(json!({"downloaders": null})),
    ])
    .await;
    let res = e.call("list_sources", json!({})).await;
    assert_eq!(res.text, r#"{"sources":[{},{},{},{},{"id":1}],"total":5}"#);
    let res = e.call("list_own_traits", json!({})).await;
    assert_eq!(
        res.text,
        "TypeError: Cannot read properties of null (reading 'specs')"
    );
    let res = e.call("list_own_traits", json!({})).await;
    assert_eq!(res.text, r#"{"own_traits":[{},{},{"id":2}]}"#);
    let res = e.call("list_alerts", json!({})).await;
    assert_eq!(
        res.text,
        "TypeError: Cannot read properties of null (reading 'topic')"
    );
    let res = e.call("list_alerts", json!({})).await;
    assert_eq!(
        res.text,
        r#"{"alerts":[{},{"0":"a","1":"b"},{"topic":"[hidden]","user_key":""}]}"#
    );
    assert_eq!(
        e.call("list_alerts", json!({})).await.text,
        r#"{"alerts":"x"}"#
    );
    assert_eq!(e.call("list_alerts", json!({})).await.text, "[1]");
    assert_eq!(
        e.call("list_downloaders", json!({})).await.text,
        r#"{"downloaders":null}"#
    );
}

#[tokio::test]
async fn test_source_search_keeps_an_empty_query() {
    let e = env(register).await;
    e.script(vec![ok(json!({}))]).await;
    e.call("test_source_search", json!({"query": ""})).await;
    assert_eq!(e.body(0).await.unwrap(), json!({"query": ""}));
}
