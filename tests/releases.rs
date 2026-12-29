mod common;
use common::*;
use holyarrs_mcp::registry::Ann;
use holyarrs_mcp::tools::releases::register;
use serde_json::{json, Value};

fn raw_release() -> Value {
    json!({
        "id": 41,
        "name": "The.Movie.2020.1080p.BluRay.x264-GRP",
        "size": 8_000_000_000_i64,
        "seeders": 12,
        "peers": 3,
        "protocol": "torrent",
        "state": "refused",
        "found_by": "hand_search",
        "source_id": 2,
        "source_name": "Tracker A",
        "info_url": "https://tracker.example/torrent/41",
        "title_id": 9,
        "title_name": "The Movie",
        "version": "1080p",
        "slot_id": 77,
        "published_at": "2001-01-08T00:00:00Z",
        "outcome": "refused",
        "passed": false,
        "rank": 3,
        "points": -20,
        "good_enough": false,
        "needs_force": true,
        "gate_skipped": true,
        "read": {"resolution": 1080, "source": "bluray", "codec": "h264", "group": "GRP"},
        "reasons": [
            {"code": "hard.size", "effect": "fail", "text": "too big for the Pick rules"},
            {"code": "points.language", "effect": "subtract", "text": "no German audio (-20 points)"},
            {"code": "hard.gate_skipped", "effect": "warn", "text": "the Release gate was skipped"},
            {"code": "hard.language_wait", "effect": "hold", "text": "waiting for a German release"},
            {"code": "points.total", "effect": "rank", "text": "Total: -20"}
        ],
        "verdict": {"outcome": "refused", "reasons": []},
        "created_at": "2001-01-09T00:00:00Z"
    })
}

fn hints(e: &Env, name: &str) -> Value {
    serde_json::to_value(e.registry.entry(name).unwrap().ann.to_tool()).unwrap()
}

fn description(e: &Env, name: &str) -> String {
    e.registry.entry(name).unwrap().description.clone()
}

fn parse_ok(e: &Env, name: &str, input: Value) -> bool {
    e.registry
        .entry(name)
        .unwrap()
        .schema
        .parse(Some(&input))
        .is_ok()
}

#[tokio::test]
async fn search_title_posts_the_chosen_slot_and_choose_flag_to_the_title() {
    let e = env(register).await;
    e.script(vec![ok(json!({"job_ids": [5], "imports_again": 0}))])
        .await;
    let res = e
        .call(
            "search_title",
            json!({"id": 9, "slot_id": 77, "choose": false}),
        )
        .await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/titles/9/search");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"slot_id": 77, "choose": false})
    );
    assert_eq!(parsed(&res), json!({"job_ids": [5], "imports_again": 0}));
}

#[tokio::test]
async fn search_title_sends_the_show_and_artist_narrowing_fields() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"job_ids": []})),
        ok(json!({"job_ids": []})),
        ok(json!({"job_ids": []})),
    ])
    .await;
    e.call("search_title", json!({"id": 4, "season": 0})).await;
    assert_eq!(e.body(0).await.unwrap(), json!({"season": 0}));
    e.call("search_title", json!({"id": 4, "album_id": 6}))
        .await;
    assert_eq!(e.body(1).await.unwrap(), json!({"album_id": 6}));
    e.call("search_title", json!({"id": 4, "item_id": 31}))
        .await;
    assert_eq!(e.body(2).await.unwrap(), json!({"item_id": 31}));
}

#[tokio::test]
async fn search_title_sends_an_empty_body_when_nothing_narrows_the_search() {
    let e = env(register).await;
    e.script(vec![ok(json!({"job_ids": [1]}))]).await;
    e.call("search_title", json!({"id": 9})).await;
    assert_eq!(e.requests().await[0].body, b"{}");
    assert_eq!(e.body(0).await.unwrap(), json!({}));
}

#[tokio::test]
async fn search_title_explains_choose_and_the_two_modes() {
    let e = env(register).await;
    let text = description(&e, "search_title");
    assert!(text.contains("unless choose is false"));
    assert!(text.contains("only judges and stores"));
    assert!(text.contains("list_releases"));
    assert!(text.contains("choose_release"));
}

#[tokio::test]
async fn search_title_reports_a_missing_source_as_an_error() {
    let e = env(register).await;
    e.script(vec![error(409, r#"{"error":"No Source to search."}"#)])
        .await;
    let res = e.call("search_title", json!({"id": 9})).await;
    assert!(res.is_error);
    assert!(res.text.contains("409"));
    assert!(res.text.contains("No Source to search."));
}

fn envelope() -> Value {
    json!({
        "releases": [raw_release()],
        "total": 1,
        "limit": 100,
        "offset": 0,
        "running_job_ids": [12],
        "rules_changed": false
    })
}

#[tokio::test]
async fn list_releases_forwards_every_filter_and_the_paging() {
    let e = env(register).await;
    e.script(vec![ok(envelope())]).await;
    e.call(
        "list_releases",
        json!({"id": 9, "slot_id": 1, "item_id": 2, "season": 3, "album_id": 5, "limit": 20}),
    )
    .await;
    assert_eq!(e.method(0).await, "GET");
    assert_eq!(
        e.url(0).await,
        "/api/v1/titles/9/releases?slot_id=1&item_id=2&season=3&album_id=5&limit=20"
    );
}

#[tokio::test]
async fn list_releases_has_no_query_string_without_filters() {
    let e = env(register).await;
    e.script(vec![ok(envelope())]).await;
    e.call("list_releases", json!({"id": 9})).await;
    assert_eq!(e.url(0).await, "/api/v1/titles/9/releases");
}

#[tokio::test]
async fn list_releases_summarizes_releases_and_keeps_the_envelope() {
    let e = env(register).await;
    e.script(vec![ok(envelope())]).await;
    let data = parsed(&e.call("list_releases", json!({"id": 9})).await);
    assert_eq!(data["total"], 1);
    assert_eq!(data["limit"], 100);
    assert_eq!(data["offset"], 0);
    assert_eq!(data["running_job_ids"], json!([12]));
    assert_eq!(data["rules_changed"], false);
    let r = &data["releases"][0];
    assert_eq!(r["id"], 41);
    assert_eq!(r["name"], "The.Movie.2020.1080p.BluRay.x264-GRP");
    assert_eq!(r["source_name"], "Tracker A");
    assert_eq!(r["protocol"], "torrent");
    assert_eq!(r["size"], 8_000_000_000_i64);
    assert_eq!(r["seeders"], 12);
    let age = r["age_days"].as_f64().unwrap();
    assert!(age > 9000.0 && age < 1_000_000.0);
    assert!((age * 10.0 - (age * 10.0).round()).abs() < 1e-6);
    assert_eq!(r["outcome"], "refused");
    assert_eq!(r["passed"], false);
    assert_eq!(r["rank"], 3);
    assert_eq!(r["points"], -20);
    assert_eq!(r["needs_force"], true);
    assert_eq!(
        r["read"],
        json!({"resolution": 1080, "source": "bluray", "codec": "h264", "group": "GRP"})
    );
    assert_eq!(r["refusal_reasons"], json!(["too big for the Pick rules"]));
    assert_eq!(
        r["warnings"],
        json!([
            "the Release gate was skipped",
            "waiting for a German release"
        ])
    );
    assert!(r.get("verdict").is_none());
    assert!(r.get("reasons").is_none());
    assert!(r.get("info_url").is_none());
}

#[tokio::test]
async fn list_releases_leaves_out_empty_reason_lists_and_an_unknown_age() {
    let e = env(register).await;
    e.script(vec![ok(
        json!({"releases": [{"id": 1, "name": "x", "reasons": [], "outcome": "chosen"}], "total": 1}),
    )])
    .await;
    let data = parsed(&e.call("list_releases", json!({"id": 9})).await);
    assert_eq!(
        data["releases"][0],
        json!({"id": 1, "name": "x", "outcome": "chosen"})
    );
}

#[tokio::test]
async fn list_releases_returns_the_raw_payload_when_detailed() {
    let e = env(register).await;
    e.script(vec![ok(envelope())]).await;
    let data = parsed(
        &e.call("list_releases", json!({"id": 9, "detailed": true}))
            .await,
    );
    assert_eq!(data["releases"][0], raw_release());
}

#[tokio::test]
async fn list_releases_passes_through_a_payload_without_releases() {
    let e = env(register).await;
    let body = json!({"releases": [], "total": 0, "last_search": {"found": 0}});
    e.script(vec![ok(body.clone())]).await;
    let data = parsed(&e.call("list_releases", json!({"id": 9})).await);
    assert_eq!(data, body);
}

#[tokio::test]
async fn get_search_outcome_reads_the_outcome_of_the_title() {
    let e = env(register).await;
    e.script(vec![ok(json!({"empty": true, "refused": true}))])
        .await;
    let res = e.call("get_search_outcome", json!({"id": 9})).await;
    assert_eq!(e.method(0).await, "GET");
    assert_eq!(e.url(0).await, "/api/v1/titles/9/search-outcome");
    assert_eq!(parsed(&res), json!({"empty": true, "refused": true}));
}

#[tokio::test]
async fn choose_release_posts_force_and_slot_id() {
    let e = env(register).await;
    e.script(vec![ok(
        json!({"release_id": 41, "slot_id": 77, "forced": true}),
    )])
    .await;
    e.call(
        "choose_release",
        json!({"id": 41, "force": true, "slot_id": 77}),
    )
    .await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/releases/41/choose");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"force": true, "slot_id": 77})
    );
}

#[tokio::test]
async fn choose_release_does_not_force_by_default() {
    let e = env(register).await;
    e.script(vec![ok(json!({"release_id": 41}))]).await;
    e.call("choose_release", json!({"id": 41})).await;
    assert_eq!(e.body(0).await.unwrap(), json!({}));
}

#[tokio::test]
async fn choose_release_surfaces_the_needs_force_reasons_from_a_409() {
    let e = env(register).await;
    e.script(vec![error(
        409,
        r#"{"error":"this Release failed the Pick rules (too big)","needs_force":true,"reasons":["too big"]}"#,
    )])
    .await;
    let res = e.call("choose_release", json!({"id": 41})).await;
    assert!(res.is_error);
    assert!(res.text.contains("409"));
    assert!(res.text.contains("failed the Pick rules"));
    assert!(res.text.contains(r#""needs_force":true"#));
    assert!(res.text.contains(r#""reasons":["too big"]"#));
}

#[tokio::test]
async fn choose_release_explains_the_needs_force_case() {
    let e = env(register).await;
    let text = description(&e, "choose_release");
    assert!(text.contains("409"));
    assert!(text.contains("needs_force"));
    assert!(text.contains("retry with force true only if they accept"));
}

#[tokio::test]
async fn turn_down_release_posts_the_reason() {
    let e = env(register).await;
    e.script(vec![ok(json!({"id": 41, "state": "turned_down"}))])
        .await;
    e.call(
        "turn_down_release",
        json!({"id": 41, "reason": "fake files"}),
    )
    .await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/releases/41/turn-down");
    assert_eq!(e.body(0).await.unwrap(), json!({"reason": "fake files"}));
}

#[tokio::test]
async fn turn_down_release_sends_only_what_was_given() {
    let e = env(register).await;
    e.script(vec![ok(json!({"id": 41}))]).await;
    e.call("turn_down_release", json!({"id": 41})).await;
    assert_eq!(e.body(0).await.unwrap(), json!({}));
}

#[tokio::test]
async fn turn_down_release_does_not_edit_the_shared_pick_rules() {
    let e = env(register).await;
    let schema = e
        .registry
        .entry("turn_down_release")
        .unwrap()
        .schema
        .input_schema();
    assert!(schema["properties"].get("block_group").is_none());
}

fn check() -> Value {
    json!({
        "name": "The.Movie.2020.1080p.BluRay.x264-GRP",
        "parsed": {
            "original": "The.Movie.2020.1080p.BluRay.x264-GRP",
            "year": {"value": 2020, "conf": "sure"}
        },
        "read": {"resolution": 1080, "source": "bluray", "codec": "h264", "group": "GRP"},
        "title": {
            "id": 9,
            "name": "The Movie",
            "kind": "movie",
            "year": 2020,
            "sure": true,
            "detail": "name and year"
        },
        "copies": [
            {
                "version": "1080p",
                "pick_rules": "HD",
                "outcome": "refused",
                "passed": false,
                "points": -5,
                "step": "hard",
                "good_enough": false,
                "has_file": true,
                "reasons": [
                    {"code": "hard.size", "effect": "fail", "text": "too big"},
                    {"code": "points.total", "effect": "rank", "text": "Total: -5"}
                ]
            }
        ]
    })
}

#[tokio::test]
async fn check_release_name_posts_the_name_and_options_and_reads_without_side_effects() {
    let e = env(register).await;
    e.script(vec![ok(check())]).await;
    let name = check()["name"].clone();
    e.call("check_release_name", json!({"name": name, "title_id": 9}))
        .await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/releases/name-check");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"name": name, "title_id": 9})
    );
    assert_eq!(
        hints(&e, "check_release_name"),
        json!({"readOnlyHint": true})
    );
    assert!(description(&e, "check_release_name").contains("Nothing is stored"));
}

#[tokio::test]
async fn check_release_name_summarizes_the_copies_and_drops_the_parse() {
    let e = env(register).await;
    e.script(vec![ok(check())]).await;
    let name = check()["name"].clone();
    let data = parsed(&e.call("check_release_name", json!({"name": name})).await);
    assert!(data.get("parsed").is_none());
    assert_eq!(data["read"], check()["read"]);
    assert_eq!(data["title"], check()["title"]);
    assert_eq!(
        data["copies"],
        json!([
            {
                "version": "1080p",
                "pick_rules": "HD",
                "outcome": "refused",
                "passed": false,
                "points": -5,
                "step": "hard",
                "good_enough": false,
                "has_file": true,
                "refusal_reasons": ["too big"]
            }
        ])
    );
}

#[tokio::test]
async fn check_release_name_keeps_the_note_and_a_null_title() {
    let e = env(register).await;
    e.script(vec![ok(
        json!({"name": "x", "parsed": {}, "title": null, "copies": [], "note": "no_title"}),
    )])
    .await;
    let data = parsed(&e.call("check_release_name", json!({"name": "x"})).await);
    assert_eq!(
        data,
        json!({"name": "x", "title": null, "copies": [], "note": "no_title"})
    );
}

#[tokio::test]
async fn check_release_name_returns_the_full_parse_when_detailed() {
    let e = env(register).await;
    e.script(vec![ok(check())]).await;
    let name = check()["name"].clone();
    let data = parsed(
        &e.call(
            "check_release_name",
            json!({"name": name, "detailed": true}),
        )
        .await,
    );
    assert_eq!(data, check());
}

#[tokio::test]
async fn check_release_name_needs_a_name() {
    let e = env(register).await;
    assert!(!parse_ok(&e, "check_release_name", json!({})));
    assert!(parse_ok(&e, "check_release_name", json!({"name": "x"})));
}

async fn bulk_posts_the_kind(name: &str, path: &str) {
    let e = env(register).await;
    e.script(vec![ok(json!({"job_ids": [3]}))]).await;
    let res = e
        .call(name, json!({"kind": "show", "library_folder_id": 1}))
        .await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, path);
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"kind": "show", "library_folder_id": 1})
    );
    assert_eq!(parsed(&res), json!({"job_ids": [3]}));
}

async fn bulk_searches_every_kind_by_default(name: &str) {
    let e = env(register).await;
    e.script(vec![ok(json!({"job_ids": [3]}))]).await;
    e.call(name, json!({})).await;
    assert_eq!(e.body(0).await.unwrap(), json!({}));
}

async fn bulk_only_accepts_the_three_kinds(name: &str) {
    let e = env(register).await;
    for kind in ["movie", "show", "artist"] {
        assert!(parse_ok(&e, name, json!({"kind": kind})));
    }
    assert!(!parse_ok(&e, name, json!({"kind": "book"})));
}

#[tokio::test]
async fn bulk_searches_search_missing_posts_the_kind() {
    bulk_posts_the_kind("search_missing", "/api/v1/search/missing").await;
}

#[tokio::test]
async fn bulk_searches_search_better_posts_the_kind() {
    bulk_posts_the_kind("search_better", "/api/v1/search/better").await;
}

#[tokio::test]
async fn bulk_searches_search_missing_searches_every_kind_by_default() {
    bulk_searches_every_kind_by_default("search_missing").await;
}

#[tokio::test]
async fn bulk_searches_search_better_searches_every_kind_by_default() {
    bulk_searches_every_kind_by_default("search_better").await;
}

#[tokio::test]
async fn bulk_searches_search_missing_only_accepts_the_three_kinds() {
    bulk_only_accepts_the_three_kinds("search_missing").await;
}

#[tokio::test]
async fn bulk_searches_search_better_only_accepts_the_three_kinds() {
    bulk_only_accepts_the_three_kinds("search_better").await;
}

#[tokio::test]
async fn bulk_searches_run_feed_check_posts_without_a_body() {
    let e = env(register).await;
    e.script(vec![ok(json!({"job_ids": [8]}))]).await;
    let res = e.call("run_feed_check", json!({})).await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/search/feed-check");
    assert!(e.body(0).await.is_none());
    assert_eq!(parsed(&res), json!({"job_ids": [8]}));
}

#[tokio::test]
async fn list_searches_passes_the_limit_and_returns_the_two_lists() {
    let e = env(register).await;
    let body = json!({
        "running": [{"job_id": 1, "state": "running"}],
        "recent": [{"job_id": 2, "outcome": "none"}]
    });
    e.script(vec![ok(body.clone())]).await;
    let res = e.call("list_searches", json!({"limit": 25})).await;
    assert_eq!(e.url(0).await, "/api/v1/searches?limit=25");
    assert_eq!(parsed(&res), body);
}

fn held() -> Value {
    let mut release = raw_release();
    release["id"] = json!(50);
    release["state"] = json!("held");
    release["outcome"] = json!("held");
    release["passed"] = json!(true);
    release["hold_until"] = json!("2026-01-12T00:00:00Z");
    release["reasons"] = json!([
        {"code": "hard.language_wait", "effect": "hold", "text": "waiting for a German release"}
    ]);
    release
}

#[tokio::test]
async fn held_and_turned_down_lists_list_held_releases_pages_and_summarizes() {
    let e = env(register).await;
    e.script(vec![ok(
        json!({"releases": [held()], "total": 1, "limit": 10, "offset": 5}),
    )])
    .await;
    let data = parsed(&e.call("list_held_releases", json!({"limit": 10})).await);
    assert_eq!(e.url(0).await, "/api/v1/held?limit=10");
    assert_eq!(data["total"], 1);
    assert_eq!(data["limit"], 10);
    assert_eq!(data["offset"], 5);
    let r = &data["releases"][0];
    assert_eq!(r["id"], 50);
    assert_eq!(r["outcome"], "held");
    assert_eq!(r["hold_until"], "2026-01-12T00:00:00Z");
    assert_eq!(r["warnings"], json!(["waiting for a German release"]));
    assert!(r.get("verdict").is_none());
}

#[tokio::test]
async fn held_and_turned_down_lists_list_turned_down_summarizes_and_shows_the_reason() {
    let e = env(register).await;
    let mut turned = raw_release();
    turned["id"] = json!(51);
    turned["state"] = json!("turned_down");
    turned["reasons"] = json!([
        {"code": "turned_down.reason", "effect": "fail", "text": "turned down: fake files"}
    ]);
    turned["turned_down_for"] = json!("S01E02");
    e.script(vec![ok(
        json!({"releases": [turned], "total": 1, "limit": 50, "offset": 0}),
    )])
    .await;
    let data = parsed(&e.call("list_turned_down", json!({})).await);
    assert_eq!(e.url(0).await, "/api/v1/turned-down");
    let r = &data["releases"][0];
    assert_eq!(r["id"], 51);
    assert_eq!(r["turned_down_for"], "S01E02");
    assert_eq!(r["refusal_reasons"], json!(["turned down: fake files"]));
}

async fn list_returns_raw_releases_when_detailed(name: &str) {
    let e = env(register).await;
    e.script(vec![ok(json!({"releases": [held()], "total": 1}))])
        .await;
    let data = parsed(&e.call(name, json!({"detailed": true})).await);
    assert_eq!(data["releases"][0], held());
}

#[tokio::test]
async fn held_and_turned_down_lists_list_held_releases_returns_raw_releases_when_detailed() {
    list_returns_raw_releases_when_detailed("list_held_releases").await;
}

#[tokio::test]
async fn held_and_turned_down_lists_list_turned_down_returns_raw_releases_when_detailed() {
    list_returns_raw_releases_when_detailed("list_turned_down").await;
}

async fn remove_sends_a_delete(name: &str, path: &str, args: Value, answer: Value) {
    let e = env(register).await;
    e.script(vec![ok(answer.clone())]).await;
    let res = e.call(name, args).await;
    assert_eq!(e.method(0).await, "DELETE");
    assert_eq!(e.url(0).await, path);
    assert!(e.body(0).await.is_none());
    assert_eq!(parsed(&res), answer);
}

#[tokio::test]
async fn held_and_turned_down_lists_remove_held_release_sends_a_delete() {
    remove_sends_a_delete(
        "remove_held_release",
        "/api/v1/held/50",
        json!({"id": 50}),
        json!({"removed": 1}),
    )
    .await;
}

#[tokio::test]
async fn held_and_turned_down_lists_remove_turned_down_sends_a_delete() {
    remove_sends_a_delete(
        "remove_turned_down",
        "/api/v1/turned-down/51",
        json!({"id": 51}),
        json!({"removed": 1}),
    )
    .await;
}

#[tokio::test]
async fn held_and_turned_down_lists_report_a_release_that_is_not_on_the_list() {
    let e = env(register).await;
    e.script(vec![error(
        404,
        r#"{"error":"the Release is not in that list"}"#,
    )])
    .await;
    let res = e.call("remove_held_release", json!({"id": 99})).await;
    assert!(res.is_error);
    assert!(res.text.contains("the Release is not in that list"));
}

fn item() -> Value {
    json!({
        "slot_id": 77,
        "title_id": 9,
        "title": "The Show",
        "year": 2019,
        "version": "1080p",
        "versions": 1,
        "kind": "show",
        "why": "conflict",
        "reason": "Nothing could be placed.",
        "release_id": 41,
        "release_name": "The.Show.S01.1080p",
        "has_copy": false,
        "since": "2026-01-09T00:00:00Z",
        "download_id": 12,
        "episode": {
            "slot_id": 77,
            "season": 1,
            "episode": 2,
            "label": "S01E02",
            "name": "The Mill",
            "state": "needs_a_decision"
        },
        "pack_slot_ids": [77, 78],
        "pack": [
            {"slot_id": 77, "label": "S01E02"},
            {"slot_id": 78, "label": "S01E03"},
            {"slot_id": 79, "label": "S01E04"}
        ],
        "import_folder": "/downloads/The.Show.S01",
        "reading": false
    })
}

#[tokio::test]
async fn needs_decision_list_needs_decision_summarizes_the_items() {
    let e = env(register).await;
    e.script(vec![ok(json!({"items": [item()], "count": 1}))])
        .await;
    let data = parsed(&e.call("list_needs_decision", json!({})).await);
    assert_eq!(e.method(0).await, "GET");
    assert_eq!(e.url(0).await, "/api/v1/needs-decision");
    assert_eq!(data["count"], 1);
    assert_eq!(
        data["items"][0],
        json!({
            "slot_id": 77,
            "title_id": 9,
            "title": "The Show",
            "year": 2019,
            "version": "1080p",
            "versions": 1,
            "kind": "show",
            "why": "conflict",
            "reason": "Nothing could be placed.",
            "release_id": 41,
            "release_name": "The.Show.S01.1080p",
            "has_copy": false,
            "since": "2026-01-09T00:00:00Z",
            "download_id": 12,
            "pack_slot_ids": [77, 78],
            "import_folder": "/downloads/The.Show.S01",
            "reading": false,
            "episode": "S01E02",
            "episode_name": "The Mill",
            "pack_episodes": 3
        })
    );
}

#[tokio::test]
async fn needs_decision_list_needs_decision_returns_the_raw_items_when_detailed() {
    let e = env(register).await;
    e.script(vec![ok(json!({"items": [item()], "count": 1}))])
        .await;
    let data = parsed(
        &e.call("list_needs_decision", json!({"detailed": true}))
            .await,
    );
    assert_eq!(data["items"][0], item());
}

async fn decide_posts_to_the_slot(action: &str) {
    let e = env(register).await;
    e.script(vec![ok(json!({"action": action}))]).await;
    e.call("decide_needs_decision", json!({"id": 77, "action": action}))
        .await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/needs-decision/77/decide");
    assert_eq!(e.body(0).await.unwrap(), json!({"action": action}));
}

#[tokio::test]
async fn needs_decision_decide_needs_decision_posts_search_to_the_slot() {
    decide_posts_to_the_slot("search").await;
}

#[tokio::test]
async fn needs_decision_decide_needs_decision_posts_turn_down_to_the_slot() {
    decide_posts_to_the_slot("turn_down").await;
}

#[tokio::test]
async fn needs_decision_decide_needs_decision_posts_stop_to_the_slot() {
    decide_posts_to_the_slot("stop").await;
}

#[tokio::test]
async fn needs_decision_decide_needs_decision_posts_import_to_the_slot() {
    decide_posts_to_the_slot("import").await;
}

#[tokio::test]
async fn needs_decision_decide_needs_decision_sends_pack_and_replace() {
    let e = env(register).await;
    e.script(vec![ok(json!({"action": "import"}))]).await;
    e.call(
        "decide_needs_decision",
        json!({"id": 77, "action": "import", "pack": false, "replace": true}),
    )
    .await;
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"action": "import", "pack": false, "replace": true})
    );
}

#[tokio::test]
async fn needs_decision_decide_needs_decision_only_accepts_the_four_actions() {
    let e = env(register).await;
    for action in ["search", "turn_down", "stop", "import"] {
        assert!(parse_ok(
            &e,
            "decide_needs_decision",
            json!({"id": 1, "action": action})
        ));
    }
    assert!(!parse_ok(
        &e,
        "decide_needs_decision",
        json!({"id": 1, "action": "delete"})
    ));
    assert!(!parse_ok(&e, "decide_needs_decision", json!({"id": 1})));
}

#[tokio::test]
async fn needs_decision_says_that_the_id_is_a_slot_id() {
    let e = env(register).await;
    let schema = e
        .registry
        .entry("decide_needs_decision")
        .unwrap()
        .schema
        .input_schema();
    let text = schema["properties"]["id"]["description"].as_str().unwrap();
    assert!(text.contains("slot_id"));
    assert!(text.contains("not a download id"));
}

#[tokio::test]
async fn annotates_each_tool_by_what_it_does() {
    let e = env(register).await;
    let read = [
        "list_releases",
        "get_search_outcome",
        "list_release_files",
        "check_release_name",
        "get_release_check",
        "list_release_check_files",
        "list_searches",
        "list_held_releases",
        "list_turned_down",
        "list_needs_decision",
    ];
    let write = [
        "search_title",
        "choose_release",
        "turn_down_release",
        "run_release_check",
        "search_missing",
        "search_better",
        "run_feed_check",
        "decide_needs_decision",
    ];
    let delete = ["remove_held_release", "remove_turned_down"];
    for name in read {
        assert_eq!(e.registry.entry(name).unwrap().ann, Ann::Read, "{name}");
        assert_eq!(hints(&e, name), json!({"readOnlyHint": true}), "{name}");
    }
    for name in write {
        assert_eq!(e.registry.entry(name).unwrap().ann, Ann::Write, "{name}");
        assert_eq!(
            hints(&e, name),
            json!({"readOnlyHint": false, "destructiveHint": false}),
            "{name}"
        );
    }
    for name in delete {
        assert_eq!(e.registry.entry(name).unwrap().ann, Ann::Delete, "{name}");
        assert_eq!(
            hints(&e, name),
            json!({"readOnlyHint": false, "destructiveHint": true, "idempotentHint": true}),
            "{name}"
        );
    }
    assert_eq!(
        e.registry.names().len(),
        read.len() + write.len() + delete.len()
    );
    for name in ["clear_held_releases", "clear_turned_down"] {
        assert!(e.registry.entry(name).is_none(), "{name}");
    }
}

#[tokio::test]
async fn search_title_sends_words_only_for_a_list_only_search() {
    let e = env(register).await;
    e.script(vec![ok(json!({"job_ids": [1]}))]).await;
    e.call(
        "search_title",
        json!({"id": 7, "choose": false, "words": "Dune 2021 2160p"}),
    )
    .await;
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"choose": false, "words": "Dune 2021 2160p"})
    );

    let res = e
        .call("search_title", json!({"id": 7, "words": "Dune 2021"}))
        .await;
    assert!(res.is_error);
    assert!(res.text.contains("choose false"));
    assert_eq!(e.requests().await.len(), 1);

    assert!(!parse_ok(
        &e,
        "search_title",
        json!({"id": 7, "choose": false, "words": "ab"})
    ));
}

#[tokio::test]
async fn list_release_files_reads_the_file_list_of_a_release() {
    let e = env(register).await;
    let files = json!({"files": [{"path": "Dune/Dune.mkv", "size": 123}], "total": 1});
    e.script(vec![ok(files.clone())]).await;
    let res = e.call("list_release_files", json!({"id": 88})).await;
    assert_eq!(e.url(0).await, "/api/v1/release-files/88");
    assert_eq!(e.method(0).await, "GET");
    assert_eq!(parsed(&res), files);
}

#[tokio::test]
async fn run_release_check_posts_the_movie_and_the_pick_rules() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"job_ids": [31]})),
        ok(json!({"job_ids": [32]})),
    ])
    .await;
    let res = e
        .call(
            "run_release_check",
            json!({"tmdb": 603, "name": "The Matrix", "pick_rules_id": 2}),
        )
        .await;
    assert_eq!(e.url(0).await, "/api/v1/releases/check");
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"tmdb": 603, "name": "The Matrix", "pick_rules_id": 2})
    );
    assert_eq!(parsed(&res), json!({"job_ids": [31]}));
    let full = json!({
        "tmdb": 129,
        "name": "Spirited Away",
        "pick_rules_id": 2,
        "year": 2001,
        "imdb": "tt0245429",
        "original_name": "千と千尋の神隠し",
        "original_language": "ja"
    });
    e.call("run_release_check", full.clone()).await;
    assert_eq!(e.body(1).await.unwrap(), full);
    assert!(!parse_ok(
        &e,
        "run_release_check",
        json!({"tmdb": 603, "name": "The Matrix"})
    ));
    assert!(!parse_ok(
        &e,
        "run_release_check",
        json!({"tmdb": 0, "name": "The Matrix", "pick_rules_id": 2})
    ));
}

#[tokio::test]
async fn get_release_check_summarizes_the_releases_and_keeps_the_envelope() {
    let e = env(register).await;
    let raw = json!({"releases": [raw_release()], "total": 1, "limit": 1, "offset": 0, "running_job_ids": []});
    let empty = json!({"releases": [], "total": 0, "limit": 0, "offset": 0, "running_job_ids": [], "last_search": {"failed": false, "dropped": 4}});
    e.script(vec![ok(raw.clone()), ok(raw.clone()), ok(empty.clone())])
        .await;
    let res = parsed(&e.call("get_release_check", json!({"id": 31})).await);
    assert_eq!(e.url(0).await, "/api/v1/releases/check/31");
    assert_eq!(e.method(0).await, "GET");
    assert_eq!(res["total"], 1);
    assert_eq!(res["releases"][0]["id"], 41);
    assert_eq!(
        res["releases"][0]["refusal_reasons"],
        json!(["too big for the Pick rules"])
    );
    assert!(res["releases"][0].get("verdict").is_none());
    let detailed = e
        .call("get_release_check", json!({"id": 31, "detailed": true}))
        .await;
    assert_eq!(parsed(&detailed), raw);
    let none = e.call("get_release_check", json!({"id": 32})).await;
    assert_eq!(parsed(&none), empty);
}

#[tokio::test]
async fn list_release_check_files_reads_the_file_list_of_a_checked_release() {
    let e = env(register).await;
    let files = json!({"files": [{"path": "Matrix/Matrix.mkv", "size": 123}], "total": 1});
    e.script(vec![
        ok(files.clone()),
        error(410, r#"{"error":"these results are no longer kept"}"#),
    ])
    .await;
    let args = json!({"id": 31, "release_id": 4});
    let res = e.call("list_release_check_files", args.clone()).await;
    assert_eq!(e.url(0).await, "/api/v1/releases/check/31/files/4");
    assert_eq!(e.method(0).await, "GET");
    assert_eq!(parsed(&res), files);
    let gone = e.call("list_release_check_files", args).await;
    assert!(gone.is_error);
    assert!(gone.text.contains("410"));
}

#[tokio::test]
async fn search_title_refuses_words_unless_choose_is_exactly_false() {
    let e = env(register).await;
    e.script(vec![ok(json!({}))]).await;
    for args in [
        json!({"id": 1, "words": "abc"}),
        json!({"id": 1, "words": "abc", "choose": true}),
    ] {
        let res = e.call("search_title", args).await;
        assert!(res.is_error);
        assert_eq!(res.text, "Error: words need choose false");
    }
    assert!(e.requests().await.is_empty());
    e.call(
        "search_title",
        json!({"id": 1, "choose": false, "season": 0, "album_id": 2.5, "item_id": 3, "slot_id": 4}),
    )
    .await;
    assert_eq!(
        e.requests().await[0].body,
        br#"{"slot_id":4,"item_id":3,"season":0,"album_id":2.5,"choose":false}"#
    );
}

#[tokio::test]
async fn list_releases_renders_odd_numbers_in_the_query_like_javascript() {
    let e = env(register).await;
    e.script(vec![ok(json!({})), ok(json!({})), ok(json!({}))])
        .await;
    e.call(
        "list_releases",
        json!({"id": 9, "limit": 1e21, "season": -1.5, "slot_id": 1e-7}),
    )
    .await;
    assert_eq!(
        e.url(0).await,
        "/api/v1/titles/9/releases?slot_id=1e-7&season=-1.5&limit=1e%2B21"
    );
    e.call("list_searches", json!({"limit": 2.5e-7})).await;
    assert_eq!(e.url(1).await, "/api/v1/searches?limit=2.5e-7");
    e.call("list_searches", json!({"limit": -0.0})).await;
    assert_eq!(e.url(2).await, "/api/v1/searches?limit=0");
}

#[tokio::test]
async fn list_releases_gives_an_age_only_for_dates_javascript_can_parse() {
    let e = env(register).await;
    let dates = [
        json!("1970-01-01"),
        json!("1970-01-01T00:00:00Z"),
        json!("1970-01-01T00:00:00.123456789+01:00"),
        json!("1970-01-01T24:00:00Z"),
        json!("1970-01-01T01:00:00+0100"),
        json!("Thu, 01 Jan 1970 00:00:00 GMT"),
        json!("Jan 1 1970 00:00 UTC"),
        json!("1970-02-31"),
        json!("+001970-01-01T00:00:00Z"),
        json!("-000001-01-01T00:00:00Z"),
    ];
    let invalid = [
        json!("nonsense"),
        json!(""),
        json!("1970-13-01"),
        json!("1970-01-32"),
        json!("1970-01-01T25:00:00Z"),
        json!("1970-01-01T24:00:01Z"),
        json!("1970-01-01T00:60:00Z"),
        json!("1970-01-01T00:00:00+24:00"),
        json!("+275761-01-01T00:00:00Z"),
        json!("-000000-01-01T00:00:00Z"),
        json!(5),
        json!(null),
        json!(true),
        json!(["1970-01-01"]),
        json!({"a": 1}),
    ];
    let mut releases: Vec<Value> = dates
        .iter()
        .chain(invalid.iter())
        .map(|d| json!({"published_at": d}))
        .collect();
    releases.push(json!({"id": 1}));
    e.script(vec![ok(json!({"releases": releases}))]).await;
    let data = parsed(&e.call("list_releases", json!({"id": 9})).await);
    let out = data["releases"].as_array().unwrap();
    for (i, date) in dates.iter().enumerate() {
        let age = out[i]["age_days"].as_f64();
        assert!(age.is_some_and(|a| a > 19000.0), "{date}");
        assert_eq!(out[i]["published_at"], *date);
    }
    for (i, date) in invalid.iter().enumerate() {
        assert!(out[dates.len() + i].get("age_days").is_none(), "{date}");
    }
    assert_eq!(out[dates.len() + invalid.len()], json!({"id": 1}));
}

#[tokio::test]
async fn list_releases_reads_reason_lists_like_javascript_does() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"releases": [null]})),
        ok(json!({"releases": [5, "x", [], true, {}]})),
        ok(json!({"releases": [{"reasons": [
            null,
            {"effect": "fail"},
            {"effect": "fail", "text": null},
            {"effect": 5, "text": "a"},
            "x",
            {"effect": "warn", "text": "w"},
            {"effect": null, "text": "z"},
            {"effect": "hold", "text": {"k": 1}},
            {"effect": "fail", "text": 0}
        ]}]})),
        ok(json!({"releases": [
            {"reasons": "abc"},
            {"reasons": {"effect": "fail", "text": "x"}},
            {"reasons": []},
            {"published_at": null},
            {"published_at": 5},
            {"published_at": "nonsense"},
            {"published_at": ""}
        ]})),
        ok(json!({"releases": [{
            "id": 1,
            "age_days": 5,
            "warnings": "w",
            "refusal_reasons": "r",
            "reasons": [{"effect": "fail", "text": "t"}]
        }]})),
    ])
    .await;
    let res = e.call("list_releases", json!({"id": 9})).await;
    assert!(res.is_error);
    assert_eq!(
        res.text,
        "TypeError: Cannot read properties of null (reading 'published_at')"
    );
    let res = e.call("list_releases", json!({"id": 9})).await;
    assert_eq!(res.text, r#"{"releases":[{},{},{},{},{}]}"#);
    let res = e.call("list_releases", json!({"id": 9})).await;
    assert_eq!(
        res.text,
        r#"{"releases":[{"refusal_reasons":[null,null,0],"warnings":["w",{"k":1}]}]}"#
    );
    let res = e.call("list_releases", json!({"id": 9})).await;
    assert_eq!(
        res.text,
        r#"{"releases":[{},{},{},{"published_at":null},{"published_at":5},{"published_at":"nonsense"},{"published_at":""}]}"#
    );
    let res = e.call("list_releases", json!({"id": 9})).await;
    assert_eq!(
        res.text,
        r#"{"releases":[{"id":1,"refusal_reasons":["t"]}]}"#
    );
}

#[tokio::test]
async fn list_releases_passes_odd_payloads_through() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"releases": [null]})),
        ok(json!(null)),
        ok(json!({"releases": "x"})),
    ])
    .await;
    let res = e
        .call("list_releases", json!({"id": 9, "detailed": true}))
        .await;
    assert_eq!(res.text, r#"{"releases":[null]}"#);
    let res = e.call("list_releases", json!({"id": 9})).await;
    assert_eq!(res.text, "null");
    let res = e.call("list_releases", json!({"id": 9})).await;
    assert_eq!(res.text, r#"{"releases":"x"}"#);
}

#[tokio::test]
async fn check_release_name_handles_odd_answers_like_javascript_does() {
    let e = env(register).await;
    e.script(vec![
        ok(json!([1, 2])),
        ok(json!("str")),
        ok(json!(5)),
        ok(json!(null)),
        ok(json!(true)),
        ok(json!({"copies": null, "name": null, "note": 1, "parsed": {}})),
        ok(json!({"copies": "x"})),
        ok(json!({"copies": {"a": 1}})),
        ok(json!({"copies": [null]})),
        ok(json!({"copies": [
            1,
            "s",
            [],
            {},
            {"reasons": [{"effect": "warn", "text": "w"}], "version": "v", "x": 1}
        ]})),
        ok(json!({"copies": [null]})),
    ])
    .await;
    let texts = [
        "{}",
        "str",
        "5",
        "null",
        "true",
        r#"{"name":null,"note":1,"copies":null}"#,
        r#"{"copies":"x"}"#,
        r#"{"copies":{"a":1}}"#,
        "TypeError: Cannot read properties of null (reading 'reasons')",
        r#"{"copies":[{},{},{},{},{"version":"v","warnings":["w"]}]}"#,
    ];
    for expected in texts {
        let res = e.call("check_release_name", json!({"name": "n"})).await;
        assert_eq!(res.text, expected);
    }
    let res = e
        .call("check_release_name", json!({"name": "n", "detailed": true}))
        .await;
    assert_eq!(res.text, r#"{"copies":[null]}"#);
}

#[tokio::test]
async fn list_needs_decision_reads_episodes_and_packs_like_javascript_does() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"items": [null]})),
        ok(json!({"items": [
            1,
            "x",
            [],
            {"episode": null},
            {"episode": "str", "pack": "s"},
            {"episode": {"label": null, "name": 5}, "pack": []},
            {"episode": [1], "pack": {"length": 3}},
            {"episode": 0},
            {"episode": {"label": "L"}, "pack": [1, 2], "download_id": 5, "junk": true}
        ]})),
        ok(json!({"items": [null]})),
        ok(json!([{"episode": {"label": "x"}}])),
    ])
    .await;
    let res = e.call("list_needs_decision", json!({})).await;
    assert!(res.is_error);
    assert_eq!(
        res.text,
        "TypeError: Cannot read properties of null (reading 'episode')"
    );
    let res = e.call("list_needs_decision", json!({})).await;
    assert_eq!(
        res.text,
        r#"{"items":[{},{},{},{},{},{"episode":null,"episode_name":5,"pack_episodes":0},{},{},{"download_id":5,"episode":"L","pack_episodes":2}]}"#
    );
    let res = e
        .call("list_needs_decision", json!({"detailed": true}))
        .await;
    assert_eq!(res.text, r#"{"items":[null]}"#);
    let res = e.call("list_needs_decision", json!({})).await;
    assert_eq!(res.text, r#"[{"episode":{"label":"x"}}]"#);
}

#[tokio::test]
async fn bodies_keep_false_empty_and_zero_values() {
    let e = env(register).await;
    e.script(vec![ok(json!({})), ok(json!({})), ok(json!({}))])
        .await;
    e.call("turn_down_release", json!({"id": 3, "reason": ""}))
        .await;
    assert_eq!(e.body(0).await.unwrap(), json!({"reason": ""}));
    e.call(
        "choose_release",
        json!({"id": 3, "force": false, "slot_id": 0}),
    )
    .await;
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"force": false, "slot_id": 0})
    );
    e.call(
        "decide_needs_decision",
        json!({"id": 3, "action": "stop", "pack": false, "replace": false}),
    )
    .await;
    assert_eq!(
        e.body(2).await.unwrap(),
        json!({"action": "stop", "pack": false, "replace": false})
    );
}
