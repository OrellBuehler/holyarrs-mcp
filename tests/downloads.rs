mod common;
use common::*;
use holyarrs_mcp::registry::Ann;
use holyarrs_mcp::tools::downloads::register;
use serde_json::{json, Value};

fn own_row() -> Value {
    json!({
        "id": 12,
        "state": "downloading",
        "label": "Downloading",
        "text": "",
        "progress": 0.42,
        "speed": 5_000_000,
        "up_speed": 100,
        "seeds": 14,
        "peers": 2,
        "eta": 900,
        "active": true,
        "phase": "downloading",
        "name": "The.Show.S01.1080p",
        "title_id": 9,
        "title": "The Show",
        "year": 2019,
        "version": "1080p",
        "downloader": "qBittorrent",
        "path": "/downloads/The.Show.S01",
        "downloader_kind": "qbittorrent",
        "protocol": "torrent",
        "size": 30_000_000_000_i64,
        "started_at": "2026-01-09T00:00:00Z",
        "updated_at": "2026-01-09T01:00:00Z",
        "slot_state": "downloading",
        "can_act": true,
        "kind": "show",
        "episodes": [
            {"slot_id": 1, "season": 1, "episode": 1, "label": "S01E01", "state": "downloading"},
            {"slot_id": 2, "season": 1, "episode": 2, "label": "S01E02", "state": "downloading"}
        ],
        "covers": "S01E01-E02, 2 episodes",
        "downloader_id": 3,
        "hash": "abc123",
        "live_key": "3:abc123",
        "source_name": "Tracker A"
    })
}

fn outside_row() -> Value {
    json!({
        "id": 0,
        "state": "seeding",
        "phase": "done",
        "name": "Some.Linux.ISO",
        "size": 4_000_000_000_i64,
        "progress": 1,
        "downloader": "qBittorrent",
        "downloader_id": 3,
        "hash": "def456",
        "can_act": true,
        "client_item": true,
        "outside": true
    })
}

fn view() -> Value {
    json!({
        "downloads": [own_row(), outside_row()],
        "totals": {"speed": 5_000_000, "up_speed": 100},
        "clients": [{"id": 3, "name": "qBittorrent", "health": "ok"}],
        "outside_total": 1,
        "next_cursor": "",
        "outside_rest": {"3": {"protocol": "torrent", "stages": {"done": 1}}},
        "revs": {"3": 17},
        "boot": "48e453f725a9"
    })
}

fn hints(e: &Env, name: &str) -> Value {
    serde_json::to_value(e.registry.entry(name).unwrap().ann.to_tool()).unwrap()
}

fn description(e: &Env, name: &str) -> String {
    e.registry.entry(name).unwrap().description.clone()
}

fn accepts(e: &Env, name: &str, args: Value) -> bool {
    e.registry
        .entry(name)
        .unwrap()
        .schema
        .parse(Some(&args))
        .is_ok()
}

#[tokio::test]
async fn list_downloads_reads_the_view_without_a_query_by_default() {
    let e = env(register).await;
    e.script(vec![ok(view())]).await;
    e.call("list_downloads", json!({})).await;
    assert_eq!(e.method(0).await, "GET");
    assert_eq!(e.url(0).await, "/api/v1/downloads/view");
}

#[tokio::test]
async fn list_downloads_summarizes_holyarrs_own_rows_and_leaves_out_the_outside_ones() {
    let e = env(register).await;
    e.script(vec![ok(view())]).await;
    let data = parsed(&e.call("list_downloads", json!({})).await);
    assert_eq!(
        data["downloads"],
        json!([{
            "id": 12,
            "title": "The Show",
            "title_id": 9,
            "kind": "show",
            "year": 2019,
            "version": "1080p",
            "covers": "S01E01-E02, 2 episodes",
            "name": "The.Show.S01.1080p",
            "phase": "downloading",
            "state": "downloading",
            "text": "",
            "progress": 0.42,
            "speed": 5_000_000,
            "up_speed": 100,
            "eta": 900,
            "size": 30_000_000_000_i64,
            "downloader": "qBittorrent",
            "downloader_id": 3,
            "protocol": "torrent",
            "seeds": 14,
            "peers": 2,
            "can_act": true,
            "source_name": "Tracker A",
            "hash": "abc123",
            "slot_state": "downloading"
        }])
    );
    assert_eq!(data["totals"], json!({"speed": 5_000_000, "up_speed": 100}));
    assert_eq!(
        data["clients"],
        json!([{"id": 3, "name": "qBittorrent", "health": "ok"}])
    );
    assert_eq!(data["outside_total"], 1);
    for noise in ["outside_rest", "revs", "boot", "next_cursor"] {
        assert!(data.get(noise).is_none(), "{noise}");
    }
}

#[tokio::test]
async fn list_downloads_passes_the_limit_on() {
    let e = env(register).await;
    e.script(vec![ok(view())]).await;
    e.call("list_downloads", json!({"limit": 50})).await;
    assert_eq!(e.url(0).await, "/api/v1/downloads/view?limit=50");
}

#[tokio::test]
async fn list_downloads_returns_the_raw_rows_when_detailed_still_hiding_outside_rows() {
    let e = env(register).await;
    e.script(vec![ok(view())]).await;
    let data = parsed(&e.call("list_downloads", json!({"detailed": true})).await);
    assert_eq!(data["downloads"], json!([own_row()]));
    assert_eq!(data["boot"], "48e453f725a9");
}

#[tokio::test]
async fn list_download_clients_returns_each_downloaders_state() {
    let body = json!({
        "clients": [{
            "id": 3,
            "name": "qBittorrent",
            "kind": "qbittorrent",
            "protocol": "torrent",
            "controls": true,
            "torrent_controls": true,
            "status": {"paused": false, "speed": 10, "up_speed": 5, "free_space": 1000}
        }]
    });
    let e = env(register).await;
    e.script(vec![ok(body.clone())]).await;
    let res = e.call("list_download_clients", json!({})).await;
    assert_eq!(e.method(0).await, "GET");
    assert_eq!(e.url(0).await, "/api/v1/downloads/clients");
    assert_eq!(parsed(&res), body);
}

#[tokio::test]
async fn control_download_posts_each_action_to_downloads_id_action_without_a_body() {
    let actions = ["pause", "resume", "top", "recheck", "reannounce"];
    let e = env(register).await;
    e.script(actions.iter().map(|_| ok(json!({"ok": true}))).collect())
        .await;
    for (i, action) in actions.iter().enumerate() {
        let res = e
            .call("control_download", json!({"id": 12, "action": action}))
            .await;
        assert_eq!(e.method(i).await, "POST");
        assert_eq!(e.url(i).await, format!("/api/v1/downloads/12/{action}"));
        assert!(e.body(i).await.is_none());
        assert_eq!(parsed(&res), json!({"ok": true}));
    }
}

#[tokio::test]
async fn control_download_only_accepts_its_six_actions_and_cannot_reach_other_routes() {
    let e = env(register).await;
    for action in [
        "pause",
        "resume",
        "top",
        "recheck",
        "reannounce",
        "cancel_removal",
    ] {
        assert!(
            accepts(&e, "control_download", json!({"id": 1, "action": action})),
            "{action}"
        );
    }
    for action in ["remove", "../mark-failed", "pause-all", ""] {
        assert!(
            !accepts(&e, "control_download", json!({"id": 1, "action": action})),
            "{action}"
        );
    }
    assert!(!accepts(&e, "control_download", json!({"id": 1})));
}

#[tokio::test]
async fn control_download_cancel_removal_posts_to_cancel_removal() {
    let e = env(register).await;
    e.script(vec![ok(json!({"cancelled": true}))]).await;
    let res = e
        .call(
            "control_download",
            json!({"id": 12, "action": "cancel_removal"}),
        )
        .await;
    assert_eq!(e.url(0).await, "/api/v1/downloads/12/cancel-removal");
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(parsed(&res), json!({"cancelled": true}));
}

#[tokio::test]
async fn control_download_says_recheck_and_reannounce_are_torrent_only() {
    let e = env(register).await;
    assert!(description(&e, "control_download").contains("torrent-only"));
}

#[tokio::test]
async fn reports_a_downloader_that_does_not_offer_the_control() {
    let e = env(register).await;
    e.script(vec![error(
        409,
        &json!({"error": "this Downloader does not offer that control"}).to_string(),
    )])
    .await;
    let res = e
        .call("control_download", json!({"id": 12, "action": "recheck"}))
        .await;
    assert!(res.is_error);
    assert!(res.text.contains("does not offer that control"));
}

#[tokio::test]
async fn set_downloads_paused_posts_to_pause_all_or_resume_all() {
    let body = json!({"clients": [{"id": 3, "name": "qBittorrent", "controls": true}]});
    let e = env(register).await;
    e.script(vec![ok(body.clone()), ok(body.clone())]).await;
    for (i, (paused, path)) in [(true, "pause-all"), (false, "resume-all")]
        .into_iter()
        .enumerate()
    {
        let res = e
            .call("set_downloads_paused", json!({"paused": paused}))
            .await;
        assert_eq!(e.method(i).await, "POST");
        assert_eq!(e.url(i).await, format!("/api/v1/downloads/{path}"));
        assert!(e.body(i).await.is_none());
        assert_eq!(parsed(&res), body);
    }
}

#[tokio::test]
async fn set_downloads_paused_needs_the_paused_flag() {
    let e = env(register).await;
    assert!(!accepts(&e, "set_downloads_paused", json!({})));
    assert!(!accepts(
        &e,
        "set_downloads_paused",
        json!({"paused": "yes"})
    ));
    assert!(accepts(
        &e,
        "set_downloads_paused",
        json!({"paused": false})
    ));
}

#[tokio::test]
async fn remove_download_never_deletes_files_turns_down_or_searches_unless_asked() {
    let e = env(register).await;
    e.script(vec![ok(json!({"id": 12, "state": "cleaned"}))])
        .await;
    e.call("remove_download", json!({"id": 12})).await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/downloads/12/remove");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"delete_files": false, "turn_down": false, "search_again": false})
    );
}

#[tokio::test]
async fn remove_download_sends_the_choices_it_was_given() {
    let e = env(register).await;
    e.script(vec![ok(json!({"id": 12, "state": "cleaned"}))])
        .await;
    e.call(
        "remove_download",
        json!({"id": 12, "delete_files": true, "turn_down": true}),
    )
    .await;
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"delete_files": true, "turn_down": true, "search_again": false})
    );
}

#[tokio::test]
async fn remove_download_tells_the_agent_that_the_server_defaults_are_not_used() {
    let e = env(register).await;
    let text = description(&e, "remove_download");
    assert!(text.contains("delete_files"));
    assert!(text.contains("this tool sends false"));
}

#[tokio::test]
async fn remove_download_reports_a_download_that_is_being_imported() {
    let e = env(register).await;
    e.script(vec![error(
        409,
        &json!({"error": "HolyArrs is putting this download's files in the library"}).to_string(),
    )])
    .await;
    let res = e.call("remove_download", json!({"id": 12})).await;
    assert!(res.is_error);
    assert!(res.text.contains("409"));
}

#[tokio::test]
async fn mark_download_failed_posts_without_a_body() {
    let e = env(register).await;
    e.script(vec![ok(json!({"id": 12, "state": "failed"}))])
        .await;
    let res = e.call("mark_download_failed", json!({"id": 12})).await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/downloads/12/mark-failed");
    assert!(e.body(0).await.is_none());
    assert_eq!(parsed(&res)["state"], "failed");
}

#[tokio::test]
async fn mark_download_failed_is_destructive_and_says_what_follows() {
    let e = env(register).await;
    assert_eq!(
        hints(&e, "mark_download_failed"),
        json!({"readOnlyHint": false, "destructiveHint": true})
    );
    let text = description(&e, "mark_download_failed");
    assert!(text.contains("cannot be undone"));
    assert!(text.contains("turned down"));
    assert!(text.contains("searches for the next release"));
    assert!(text.contains("files are deleted"));
}

#[tokio::test]
async fn import_download_asks_for_the_import_again() {
    let e = env(register).await;
    e.script(vec![text("")]).await;
    let res = e.call("import_download", json!({"id": 12})).await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/downloads/12/import");
    assert!(e.body(0).await.is_none());
    assert_eq!(parsed(&res), json!({"success": true}));
}

fn import_record() -> Value {
    json!({
        "ID": 4,
        "CreatedAt": "2026-01-09T00:00:00Z",
        "DownloadID": 12,
        "FromPath": "/downloads/The.Show.S01",
        "Kind": "show",
        "Plan": [{"source_file": "a.mkv"}, {"source_file": "b.mkv"}, {"source_file": "c.mkv"}],
        "Mode": "auto",
        "Result": [
            {"source_file": "a.mkv", "outcome": "placed"},
            {"source_file": "b.mkv", "outcome": "placed"},
            {"source_file": "c.mkv", "outcome": "failed", "error": "disk full"}
        ],
        "State": "done"
    })
}

#[tokio::test]
async fn list_imports_reads_the_newest_imports_and_summarizes_them() {
    let e = env(register).await;
    e.script(vec![ok(json!({"imports": [import_record()]}))])
        .await;
    let data = parsed(&e.call("list_imports", json!({"limit": 10})).await);
    assert_eq!(e.url(0).await, "/api/v1/imports?limit=10");
    assert_eq!(
        data["imports"],
        json!([{
            "id": 4,
            "download_id": 12,
            "from_path": "/downloads/The.Show.S01",
            "kind": "show",
            "mode": "auto",
            "state": "done",
            "created_at": "2026-01-09T00:00:00Z",
            "files": 3,
            "outcomes": {"placed": 2, "failed": 1},
            "errors": ["disk full"]
        }])
    );
}

#[tokio::test]
async fn list_imports_handles_an_import_without_plan_or_result() {
    let e = env(register).await;
    e.script(vec![ok(
        json!({"imports": [{"ID": 5, "State": "dry_run"}]}),
    )])
    .await;
    let data = parsed(&e.call("list_imports", json!({})).await);
    assert_eq!(e.url(0).await, "/api/v1/imports");
    assert_eq!(data["imports"], json!([{"id": 5, "state": "dry_run"}]));
}

#[tokio::test]
async fn list_imports_returns_the_raw_records_when_detailed() {
    let e = env(register).await;
    e.script(vec![ok(json!({"imports": [import_record()]}))])
        .await;
    let data = parsed(&e.call("list_imports", json!({"detailed": true})).await);
    assert_eq!(data["imports"][0], import_record());
}

fn download_match() -> Value {
    json!({
        "id": 5,
        "downloader_id": 3,
        "hash": "def456",
        "name": "Some.Movie.2020.1080p",
        "state": "unsure",
        "covers": "",
        "how": "title lookup",
        "candidates": [
            {"id": "tmdb:603", "kind": "movie", "name": "Some Movie", "year": 2020, "poster": "/p.jpg", "score": 88},
            {"id": "tmdb:604", "kind": "movie", "name": "Some Movie 2", "year": 2021, "poster": "/q.jpg", "score": 60}
        ],
        "matched_at": "2026-01-09T00:00:00Z"
    })
}

fn match_list() -> Value {
    json!({
        "matches": [download_match()],
        "counts": {"linked": 4, "unsure": 1, "not_media": 0, "skipped": 0},
        "pending": 2
    })
}

#[tokio::test]
async fn list_download_matches_summarizes_candidates_without_posters() {
    let e = env(register).await;
    e.script(vec![ok(match_list())]).await;
    let data = parsed(&e.call("list_download_matches", json!({})).await);
    assert_eq!(e.method(0).await, "GET");
    assert_eq!(e.url(0).await, "/api/v1/downloads/matches");
    assert_eq!(data["counts"], match_list()["counts"]);
    assert_eq!(data["pending"], 2);
    assert_eq!(
        data["matches"][0]["candidates"],
        json!([
            {"id": "tmdb:603", "kind": "movie", "name": "Some Movie", "year": 2020, "score": 88},
            {"id": "tmdb:604", "kind": "movie", "name": "Some Movie 2", "year": 2021, "score": 60}
        ])
    );
    assert_eq!(data["matches"][0]["id"], 5);
    assert_eq!(data["matches"][0]["name"], "Some.Movie.2020.1080p");
    assert_eq!(data["matches"][0]["state"], "unsure");
}

#[tokio::test]
async fn list_download_matches_returns_the_raw_matches_when_detailed() {
    let e = env(register).await;
    e.script(vec![ok(match_list())]).await;
    let data = parsed(
        &e.call("list_download_matches", json!({"detailed": true}))
            .await,
    );
    assert_eq!(data["matches"][0], download_match());
}

#[tokio::test]
async fn answer_download_match_sends_the_answer_in_the_right_shape() {
    let cases = [
        ("tmdb:603", json!({"candidate": "tmdb:603"})),
        ("not_media", json!({"not_media": true})),
        ("skip", json!({"skip": true})),
    ];
    let e = env(register).await;
    e.script(
        cases
            .iter()
            .map(|_| ok(json!({"id": 5, "state": "linked"})))
            .collect(),
    )
    .await;
    for (i, (answer, body)) in cases.iter().enumerate() {
        let res = e
            .call("answer_download_match", json!({"id": 5, "answer": answer}))
            .await;
        assert_eq!(e.method(i).await, "POST");
        assert_eq!(e.url(i).await, "/api/v1/downloads/matches/5/pick");
        assert_eq!(&e.body(i).await.unwrap(), body);
        assert_eq!(parsed(&res), json!({"id": 5, "state": "linked"}));
    }
}

#[tokio::test]
async fn run_download_matching_posts_to_the_matcher() {
    let e = env(register).await;
    e.script(vec![ok(json!({"ok": true, "checked": 7}))]).await;
    let res = e.call("run_download_matching", json!({})).await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/downloads/matches/run");
    assert!(e.body(0).await.is_none());
    assert_eq!(parsed(&res), json!({"ok": true, "checked": 7}));
}

#[tokio::test]
async fn confirm_download_edition_puts_the_edition_with_confirm() {
    let e = env(register).await;
    e.script(vec![ok(
        json!({"download_id": 12, "edition": "Director's Cut", "confirmed": true}),
    )])
    .await;
    let res = e
        .call(
            "confirm_download_edition",
            json!({"id": 12, "edition": "Director's Cut", "confirm": true}),
        )
        .await;
    assert_eq!(e.method(0).await, "PUT");
    assert_eq!(e.url(0).await, "/api/v1/downloads/12/edition");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"edition": "Director's Cut", "confirm": true})
    );
    assert_eq!(parsed(&res)["confirmed"], true);
}

#[tokio::test]
async fn confirm_download_edition_needs_an_edition_and_the_confirm_flag() {
    let e = env(register).await;
    assert!(accepts(
        &e,
        "confirm_download_edition",
        json!({"id": 1, "edition": "Extended", "confirm": true})
    ));
    assert!(!accepts(
        &e,
        "confirm_download_edition",
        json!({"id": 1, "edition": "", "confirm": true})
    ));
    assert!(!accepts(
        &e,
        "confirm_download_edition",
        json!({"id": 1, "edition": "Extended"})
    ));
}

#[tokio::test]
async fn clear_waiting_downloads_clears_and_reports_how_many_still_wait() {
    let e = env(register).await;
    e.script(vec![ok(json!({"left": 2}))]).await;
    let res = e.call("clear_waiting_downloads", json!({})).await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/downloads/clear-now");
    assert!(e.body(0).await.is_none());
    assert_eq!(parsed(&res), json!({"left": 2}));
    assert!(description(&e, "clear_waiting_downloads").contains("usenet"));
}

fn scan_file(n: usize) -> Value {
    json!({
        "path": format!("/downloads/The.Show.S01/e{n}.mkv"),
        "name": format!("e{n}.mkv"),
        "size": 1_000_000_000,
        "kind": "video",
        "quality": "1080p",
        "guess": {
            "title_id": 9,
            "title_name": "The Show",
            "title_kind": "show",
            "year": 2019,
            "version_id": 2,
            "season": 1,
            "episode": n,
            "slot_id": 100 + n,
            "has_file": false,
            "confidence": 0.9,
            "detail": "name and season"
        },
        "in_library": false
    })
}

#[tokio::test]
async fn scan_manual_import_posts_the_path_and_summarizes_the_files() {
    let e = env(register).await;
    e.script(vec![ok(
        json!({"path": "/downloads/The.Show.S01", "files": [scan_file(1), scan_file(2)], "more": false}),
    )])
    .await;
    let data = parsed(
        &e.call(
            "scan_manual_import",
            json!({"path": "/downloads/The.Show.S01"}),
        )
        .await,
    );
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/manual-import/scan");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"path": "/downloads/The.Show.S01"})
    );
    assert_eq!(data["path"], "/downloads/The.Show.S01");
    assert_eq!(data["more"], false);
    assert_eq!(data["total"], 2);
    assert_eq!(data["shown"], 2);
    assert_eq!(
        data["files"][0],
        json!({
            "path": "/downloads/The.Show.S01/e1.mkv",
            "name": "e1.mkv",
            "size": 1_000_000_000,
            "kind": "video",
            "quality": "1080p",
            "in_library": false,
            "guess": {
                "title_id": 9,
                "title_name": "The Show",
                "title_kind": "show",
                "year": 2019,
                "version_id": 2,
                "season": 1,
                "episode": 1,
                "slot_id": 101,
                "has_file": false,
                "confidence": 0.9,
                "detail": "name and season"
            }
        })
    );
}

#[tokio::test]
async fn scan_manual_import_shows_at_most_200_files_and_says_how_many_there_are() {
    let many: Vec<Value> = (0..250).map(scan_file).collect();
    let e = env(register).await;
    e.script(vec![ok(json!({"path": "/d", "files": many, "more": true}))])
        .await;
    let data = parsed(&e.call("scan_manual_import", json!({"path": "/d"})).await);
    assert_eq!(data["total"], 250);
    assert_eq!(data["shown"], 200);
    assert_eq!(data["more"], true);
    assert_eq!(data["files"].as_array().unwrap().len(), 200);
}

#[tokio::test]
async fn scan_manual_import_returns_the_raw_scan_when_detailed() {
    let raw = json!({"path": "/d", "files": [scan_file(1)], "more": false});
    let e = env(register).await;
    e.script(vec![ok(raw.clone())]).await;
    let data = parsed(
        &e.call(
            "scan_manual_import",
            json!({"path": "/d", "detailed": true}),
        )
        .await,
    );
    assert_eq!(data, raw);
}

#[tokio::test]
async fn scan_manual_import_reports_a_path_outside_the_allowed_places() {
    let e = env(register).await;
    e.script(vec![error(
        400,
        &json!({"error": "give the full path of a folder or file the server can read"}).to_string(),
    )])
    .await;
    let res = e.call("scan_manual_import", json!({"path": "/etc"})).await;
    assert!(res.is_error);
    assert!(res.text.contains("400"));
}

#[tokio::test]
async fn import_files_by_hand_posts_the_items_as_given() {
    let items = json!([
        {"path": "/downloads/a.mkv", "slot_id": 101},
        {"path": "/downloads/b.mkv", "slot_id": 102, "replace": true}
    ]);
    let answer = json!({
        "results": [
            {"path": "/downloads/a.mkv", "outcome": "placed", "target": "/library/a.mkv"},
            {"path": "/downloads/b.mkv", "outcome": "refused", "error": "this already has a file"}
        ],
        "placed": 1
    });
    let e = env(register).await;
    e.script(vec![ok(answer.clone())]).await;
    let res = e
        .call("import_files_by_hand", json!({"items": items.clone()}))
        .await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/manual-import");
    assert_eq!(e.body(0).await.unwrap(), json!({"items": items}));
    assert_eq!(parsed(&res), answer);
}

#[tokio::test]
async fn import_files_by_hand_takes_1_to_500_items_that_each_name_a_file_and_a_slot() {
    let e = env(register).await;
    let item = json!({"path": "/a.mkv", "slot_id": 1});
    assert!(accepts(
        &e,
        "import_files_by_hand",
        json!({"items": [item.clone()]})
    ));
    assert!(!accepts(&e, "import_files_by_hand", json!({"items": []})));
    assert!(!accepts(
        &e,
        "import_files_by_hand",
        json!({"items": vec![item.clone(); 501]})
    ));
    assert!(accepts(
        &e,
        "import_files_by_hand",
        json!({"items": vec![item; 500]})
    ));
    assert!(!accepts(
        &e,
        "import_files_by_hand",
        json!({"items": [{"slot_id": 1}]})
    ));
    assert!(!accepts(
        &e,
        "import_files_by_hand",
        json!({"items": [{"path": "/a.mkv"}]})
    ));
}

#[tokio::test]
async fn says_that_replace_moves_the_old_file_to_recently_deleted() {
    let e = env(register).await;
    assert!(description(&e, "import_files_by_hand").contains("replace is true"));
}

#[tokio::test]
async fn annotates_each_tool_by_what_it_does() {
    let e = env(register).await;
    let read = [
        "list_downloads",
        "list_download_clients",
        "list_imports",
        "list_download_matches",
        "scan_manual_import",
    ];
    let update = [
        "control_download",
        "set_downloads_paused",
        "confirm_download_edition",
    ];
    let write = [
        "import_download",
        "answer_download_match",
        "run_download_matching",
        "import_files_by_hand",
    ];
    let del = ["remove_download", "clear_waiting_downloads"];
    for name in read {
        assert_eq!(hints(&e, name), json!({"readOnlyHint": true}), "{name}");
    }
    for name in update {
        assert_eq!(
            hints(&e, name),
            json!({"readOnlyHint": false, "destructiveHint": false, "idempotentHint": true}),
            "{name}"
        );
    }
    for name in write {
        assert_eq!(
            hints(&e, name),
            json!({"readOnlyHint": false, "destructiveHint": false}),
            "{name}"
        );
    }
    for name in del {
        assert_eq!(
            hints(&e, name),
            json!({"readOnlyHint": false, "destructiveHint": true, "idempotentHint": true}),
            "{name}"
        );
    }
    assert_eq!(
        e.registry.entry("mark_download_failed").unwrap().ann,
        Ann::Destructive
    );
    assert_eq!(
        e.registry.entries().len(),
        read.len() + update.len() + write.len() + del.len() + 1
    );
}

#[tokio::test]
async fn no_longer_has_the_per_action_control_tools_or_the_raw_record_list() {
    let e = env(register).await;
    for name in [
        "pause_download",
        "resume_download",
        "move_download_to_top",
        "recheck_download",
        "reannounce_download",
        "pause_all_downloads",
        "resume_all_downloads",
        "list_download_records",
    ] {
        assert!(e.registry.entry(name).is_none(), "{name}");
    }
}

#[tokio::test]
async fn takes_only_positive_integers_as_download_ids() {
    let e = env(register).await;
    for (name, rest) in [
        ("control_download", json!({"action": "pause"})),
        ("remove_download", json!({})),
        ("mark_download_failed", json!({})),
        ("import_download", json!({})),
        (
            "confirm_download_edition",
            json!({"edition": "Extended", "confirm": true}),
        ),
        ("answer_download_match", json!({"answer": "skip"})),
    ] {
        let with_id = |id: Value| {
            let mut args = rest.clone();
            args["id"] = id;
            args
        };
        for bad in [json!("../x"), json!("1"), json!(0), json!(-3), json!(2.5)] {
            let err = e
                .registry
                .entry(name)
                .unwrap()
                .schema
                .parse(Some(&with_id(bad.clone())))
                .unwrap_err();
            assert!(err.ends_with(" at id"), "{name} {bad}: {err}");
        }
        assert!(accepts(&e, name, with_id(json!(12))), "{name}");
    }
}

#[tokio::test]
async fn list_imports_turns_keys_into_snake_case_like_the_javascript_regexes_do() {
    let e = env(register).await;
    e.script(vec![ok(json!({"imports": [
        {"DownloadID": 12, "FromPath": "/a", "CreatedAt": "t", "KIND": "k", "downloadIDs": 5},
        {"aBC": 1, "Kind": "k", "SoMeState": 2, "state": "s", "fromPATH": "p", "from_Path": "q", "from_path": "r"},
        {"ID": 1, "id": 2},
        {"DOWNLOADIDs": 7, "Mode": "m"}
    ]}))])
    .await;
    let res = e.call("list_imports", json!({})).await;
    assert_eq!(
        res.text,
        r#"{"imports":[{"download_id":12,"from_path":"/a","kind":"k","created_at":"t"},{"from_path":"r","kind":"k","state":"s"},{"id":2},{"mode":"m"}]}"#
    );
}

#[tokio::test]
async fn list_imports_counts_outcomes_and_keeps_the_first_five_errors_like_javascript() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"imports": [{"Result": [
            {"outcome": "a"}, null, 5, {}, {"outcome": null}, {"outcome": ["x", 1]},
            {"outcome": {}}, {"outcome": 1.5}, {"outcome": 7}, {"outcome": "a"}
        ]}]})),
        ok(json!({"imports": [{"Result": [
            {"error": "e1"}, {"error": ""}, {"error": 0}, {"error": 7}, {"error": [1]},
            {"error": "e2"}, {"error": "e3"}, {"error": "e4"}
        ]}]})),
    ])
    .await;
    let res = e.call("list_imports", json!({})).await;
    assert_eq!(
        res.text,
        r#"{"imports":[{"outcomes":{"7":1,"a":2,"unknown":4,"x,1":1,"[object Object]":1,"1.5":1}}]}"#
    );
    let res = e.call("list_imports", json!({})).await;
    assert_eq!(
        res.text,
        r#"{"imports":[{"outcomes":{"unknown":8},"errors":["e1",7,[1],"e2","e3"]}]}"#
    );
}

#[tokio::test]
async fn list_imports_counts_outcomes_named_like_object_prototype_members_the_way_javascript_does()
{
    let e = env(register).await;
    e.script(vec![ok(json!({"imports": [{"result": [
        {"outcome": "__proto__"},
        {"outcome": "toString"},
        {"outcome": "toString"},
        {"outcome": "constructor"},
        {"outcome": "placed"}
    ]}]}))])
    .await;
    let res = e.call("list_imports", json!({})).await;
    assert_eq!(
        res.text,
        r#"{"imports":[{"outcomes":{"toString":"function toString() { [native code] }11","constructor":"function Object() { [native code] }1","placed":1}}]}"#
    );
}

#[tokio::test]
async fn list_imports_and_list_download_matches_fail_on_a_null_entry_like_javascript() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"imports": [1, "x", [1, 2], true, {"state": "s"}]})),
        ok(json!({"imports": [{"state": "s"}, null]})),
        ok(json!({"matches": [null]})),
        ok(json!({"matches": [1, "a", [], {"candidates": [null, 3, {"id": "x", "poster": "p"}]}, {"candidates": "no"}]})),
    ])
    .await;
    let res = e.call("list_imports", json!({})).await;
    assert_eq!(res.text, r#"{"imports":[{},{},{},{},{"state":"s"}]}"#);
    let res = e.call("list_imports", json!({})).await;
    assert!(res.is_error);
    assert_eq!(
        res.text,
        "TypeError: Cannot convert undefined or null to object"
    );
    let res = e.call("list_download_matches", json!({})).await;
    assert!(res.is_error);
    assert_eq!(
        res.text,
        "TypeError: Cannot read properties of null (reading 'candidates')"
    );
    let res = e.call("list_download_matches", json!({})).await;
    assert_eq!(
        res.text,
        r#"{"matches":[{},{},{},{"candidates":[{},{},{"id":"x"}]},{}]}"#
    );
}

#[tokio::test]
async fn scan_manual_import_survives_odd_replies_the_way_javascript_does() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"files": [null]})),
        ok(json!({"files": [1, "a", {"guess": null}, {"guess": 4}]})),
        ok(json!(["a", "b"])),
        text("plain"),
    ])
    .await;
    let res = e.call("scan_manual_import", json!({"path": "/d"})).await;
    assert!(res.is_error);
    assert_eq!(
        res.text,
        "TypeError: Cannot read properties of null (reading 'guess')"
    );
    let res = e.call("scan_manual_import", json!({"path": "/d"})).await;
    assert_eq!(
        res.text,
        r#"{"total":4,"shown":4,"files":[{"guess":{}},{"guess":{}},{"guess":{}},{"guess":{}}]}"#
    );
    let res = e.call("scan_manual_import", json!({"path": "/d"})).await;
    assert_eq!(res.text, r#"{"total":0,"shown":0,"files":[]}"#);
    let res = e.call("scan_manual_import", json!({"path": "/d"})).await;
    assert_eq!(res.text, "plain");
}

#[tokio::test]
async fn list_downloads_survives_odd_replies_the_way_javascript_does() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"downloads": [null]})),
        ok(json!({
            "downloads": [1, "a", [], {"outside": 0, "id": 3}, {"outside": 1}, {"client_item": "x"}, {"outside": "", "client_item": false, "id": 4}],
            "revs": 1, "boot": 2, "z": 3
        })),
        ok(json!({"downloads": "x", "next_cursor": "c"})),
        ok(json!(["a", "b"])),
        text("plain"),
        ok(json!({"a": 1})),
    ])
    .await;
    let res = e.call("list_downloads", json!({})).await;
    assert!(res.is_error);
    assert_eq!(
        res.text,
        "TypeError: Cannot read properties of null (reading 'outside')"
    );
    let res = e.call("list_downloads", json!({})).await;
    assert_eq!(
        res.text,
        r#"{"downloads":[{},{},{},{"id":3},{"id":4}],"z":3}"#
    );
    let res = e.call("list_downloads", json!({})).await;
    assert_eq!(res.text, r#"{"downloads":[]}"#);
    let res = e.call("list_downloads", json!({"detailed": true})).await;
    assert_eq!(res.text, r#"{"0":"a","1":"b","downloads":[]}"#);
    let res = e.call("list_downloads", json!({})).await;
    assert_eq!(res.text, "plain");
    let res = e.call("list_downloads", json!({})).await;
    assert_eq!(res.text, r#"{"a":1,"downloads":[]}"#);
}
