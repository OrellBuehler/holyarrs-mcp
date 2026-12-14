mod common;
use common::*;
use holyarrs_mcp::tools::requests::register;
use serde_json::{json, Value};

fn ask() -> Value {
    json!({
        "id": 7,
        "kind": "show",
        "tmdb_id": "1399",
        "ref": "tmdb:1399",
        "seasons": [1, 2],
        "season_words": "seasons 1 and 2",
        "episodes": [],
        "future_only": false,
        "four_k": false,
        "quality": "standard",
        "quality_name": "",
        "albums": [],
        "name": "Severance",
        "year": 2022,
        "poster": "/api/v1/artwork/x",
        "state": "turned_down",
        "state_label": "Turned down",
        "asked_by": {"id": 2, "name": "anna"},
        "asked_at": "2026-11-01T10:00:00Z",
        "people": [{"id": 2, "name": "anna", "asked_at": "2026-11-01T10:00:00Z"}],
        "decided_by": {"id": 1, "name": "owner", "display_name": "Boss"},
        "decided_at": "2026-11-02T10:00:00Z",
        "note": "Already on a service",
        "auto_approved": false,
        "mine": false
    })
}

fn created(body: Value) -> Reply {
    Reply {
        status: 201,
        body: body.to_string(),
        content_type: Some("application/json"),
    }
}

fn no_content() -> Reply {
    Reply {
        status: 204,
        body: String::new(),
        content_type: None,
    }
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

fn names_ask_as_a_word(text: &str) -> bool {
    text.match_indices("ask").any(|(i, _)| {
        text[..i]
            .chars()
            .next_back()
            .is_none_or(|c| !(c.is_ascii_alphanumeric() || c == '_'))
    })
}

#[tokio::test]
async fn list_requests_asks_for_the_default_page_and_summarizes_the_asks() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "asks": [ask()],
        "counts": {"pending": 1, "processing": 2, "done": 3, "failed": 0},
        "total": 6
    }))])
    .await;
    let res = e.call("list_requests", json!({})).await;
    assert_eq!(e.url(0).await, "/api/v1/asks");
    assert_eq!(e.method(0).await, "GET");
    let body = parsed(&res);
    assert_eq!(
        body["counts"],
        json!({"pending": 1, "processing": 2, "done": 3, "failed": 0})
    );
    assert_eq!(body["total"], 6);
    assert_eq!(
        body["asks"][0],
        json!({
            "id": 7,
            "kind": "show",
            "name": "Severance",
            "year": 2022,
            "ref": "tmdb:1399",
            "state": "turned_down",
            "state_label": "Turned down",
            "season_words": "seasons 1 and 2",
            "quality": "standard",
            "asked_by": "anna",
            "asked_at": "2026-11-01T10:00:00Z",
            "decided_by": "owner",
            "note": "Already on a service",
            "mine": false
        })
    );
}

#[tokio::test]
async fn list_requests_forwards_its_filters_and_paging() {
    let e = env(register).await;
    e.script(vec![ok(json!({"asks": [], "counts": {}, "total": 0}))])
        .await;
    e.call(
        "list_requests",
        json!({"state": "asked", "kind": "show", "limit": 20, "offset": 40}),
    )
    .await;
    assert_eq!(
        e.url(0).await,
        "/api/v1/asks?state=asked&kind=show&limit=20&offset=40"
    );
}

#[tokio::test]
async fn list_requests_keeps_albums_problems_and_the_title_id_of_an_artist_ask() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "asks": [{
            "id": 9,
            "kind": "artist",
            "name": "Portishead",
            "state": "approved",
            "state_label": "Approved",
            "album_words": "every album",
            "title_id": 31,
            "problem": "It was deleted from the Library after it was approved.",
            "asked_by": {"id": 3, "name": "ben"},
            "albums": []
        }],
        "counts": {},
        "total": 1
    }))])
    .await;
    let res = e.call("list_requests", json!({})).await;
    let ask = &parsed(&res)["asks"][0];
    assert_eq!(ask["album_words"], "every album");
    assert_eq!(ask["title_id"], 31);
    assert_eq!(
        ask["problem"],
        "It was deleted from the Library after it was approved."
    );
    assert_eq!(ask["asked_by"], "ben");
    assert!(ask.get("albums").is_none());
    assert!(ask.get("decided_by").is_none());
}

#[tokio::test]
async fn get_request_returns_the_full_ask() {
    let e = env(register).await;
    e.script(vec![ok(ask())]).await;
    let res = e.call("get_request", json!({"id": 7})).await;
    assert_eq!(e.url(0).await, "/api/v1/asks/7");
    assert_eq!(parsed(&res)["people"].as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn create_request_posts_a_movie_with_only_the_given_fields() {
    let e = env(register).await;
    e.script(vec![created(
        json!({"ask": ask(), "joined": false, "already": false}),
    )])
    .await;
    let res = e.call("create_request", json!({"id": "tmdb:693134"})).await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/asks");
    assert_eq!(e.body(0).await.unwrap(), json!({"id": "tmdb:693134"}));
    assert_eq!(parsed(&res)["ask"]["id"], 7);
}

#[tokio::test]
async fn create_request_passes_show_and_artist_choices_through() {
    let e = env(register).await;
    e.script(vec![
        created(json!({"ask": ask()})),
        created(json!({"ask": ask()})),
        created(json!({"ask": ask()})),
    ])
    .await;
    e.call(
        "create_request",
        json!({"id": "tvdb:81189", "kind": "show", "seasons": [1, 3], "four_k": true, "library_folder_id": 2}),
    )
    .await;
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"id": "tvdb:81189", "kind": "show", "seasons": [1, 3], "four_k": true, "library_folder_id": 2})
    );

    e.call(
        "create_request",
        json!({"id": "imdb:tt0903747", "kind": "show"}),
    )
    .await;
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"id": "imdb:tt0903747", "kind": "show"})
    );

    e.call(
        "create_request",
        json!({
            "id": "mbid:8f6bd1e4-fbe1-4f50-aa9b-94c450ec0f11",
            "kind": "artist",
            "albums": ["0b7a2e0e-5a45-4d0e-9d36-5d3e2d0b1e1a"]
        }),
    )
    .await;
    assert_eq!(
        e.body(2).await.unwrap(),
        json!({
            "id": "mbid:8f6bd1e4-fbe1-4f50-aa9b-94c450ec0f11",
            "kind": "artist",
            "albums": ["0b7a2e0e-5a45-4d0e-9d36-5d3e2d0b1e1a"]
        })
    );
}

#[tokio::test]
async fn create_request_reports_a_title_already_in_the_library_with_its_id() {
    let e = env(register).await;
    e.script(vec![error(
        409,
        &json!({"error": "already in the Library", "title_id": 12, "ready": true}).to_string(),
    )])
    .await;
    let res = e.call("create_request", json!({"id": "tmdb:603"})).await;
    assert!(res.is_error);
    assert!(res.text.contains("409"));
    assert!(res.text.contains("already in the Library"));
    assert!(res.text.contains(r#""title_id":12"#));
}

#[tokio::test]
async fn create_request_only_accepts_ids_shaped_source_value() {
    let e = env(register).await;
    assert!(accepts(&e, "create_request", json!({"id": "tmdb:603"})));
    assert!(accepts(
        &e,
        "create_request",
        json!({"id": "imdb:tt0903747", "kind": "show"})
    ));
    for bad in ["603", "tmdb:", "foo:1", "tmdb:1/../x", "tmdb:1 2", ""] {
        assert!(!accepts(&e, "create_request", json!({"id": bad})), "{bad}");
    }
    assert!(!accepts(
        &e,
        "create_request",
        json!({"id": "tmdb:1", "kind": "album"})
    ));
}

#[tokio::test]
async fn approve_request_with_no_choices_posts_an_empty_body() {
    let e = env(register).await;
    e.script(vec![ok(json!({"ask": ask()}))]).await;
    let res = e.call("approve_request", json!({"id": 7})).await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/asks/7/approve");
    assert_eq!(e.body(0).await.unwrap(), json!({}));
    assert_eq!(parsed(&res)["ask"]["id"], 7);
}

#[tokio::test]
async fn approve_request_sends_the_note_and_partial_picks() {
    let e = env(register).await;
    e.script(vec![ok(json!({"ask": ask()}))]).await;
    e.call(
        "approve_request",
        json!({
            "id": 7,
            "note": "Enjoy",
            "library_folder_id": 2,
            "pick_rules_id": 3,
            "seasons": [1],
            "albums": ["0b7a2e0e-5a45-4d0e-9d36-5d3e2d0b1e1a"]
        }),
    )
    .await;
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({
            "note": "Enjoy",
            "library_folder_id": 2,
            "pick_rules_id": 3,
            "seasons": [1],
            "albums": ["0b7a2e0e-5a45-4d0e-9d36-5d3e2d0b1e1a"]
        })
    );
}

#[tokio::test]
async fn approve_request_limits_the_note_to_500_characters() {
    let e = env(register).await;
    assert!(accepts(
        &e,
        "approve_request",
        json!({"id": 1, "note": "x".repeat(500)})
    ));
    assert!(!accepts(
        &e,
        "approve_request",
        json!({"id": 1, "note": "x".repeat(501)})
    ));
}

#[tokio::test]
async fn turn_down_request_posts_the_note_or_an_empty_body_without_one() {
    let e = env(register).await;
    e.script(vec![ok(json!({"ask": ask()})), ok(json!({"ask": ask()}))])
        .await;
    e.call(
        "turn_down_request",
        json!({"id": 7, "note": "Already on Netflix"}),
    )
    .await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/asks/7/turn-down");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"note": "Already on Netflix"})
    );

    e.call("turn_down_request", json!({"id": 8})).await;
    assert_eq!(e.body(1).await.unwrap(), json!({}));
}

#[tokio::test]
async fn delete_request_sends_delete_and_reports_success_on_204() {
    let e = env(register).await;
    e.script(vec![no_content()]).await;
    let res = e.call("delete_request", json!({"id": 7})).await;
    assert_eq!(e.method(0).await, "DELETE");
    assert_eq!(e.url(0).await, "/api/v1/asks/7");
    assert!(e.body(0).await.is_none());
    assert_eq!(parsed(&res), json!({"success": true}));
}

#[tokio::test]
async fn remove_requests_removes_exactly_the_ids_sent() {
    let e = env(register).await;
    e.script(vec![ok(json!({"removed": 2}))]).await;
    let res = e.call("remove_requests", json!({"ids": [4, 5]})).await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/asks/remove");
    assert_eq!(e.body(0).await.unwrap(), json!({"ids": [4, 5]}));
    assert_eq!(parsed(&res), json!({"removed": 2}));
}

#[tokio::test]
async fn remove_requests_passes_a_filter_alone_or_narrowed_by_ids() {
    let e = env(register).await;
    e.script(vec![ok(json!({"removed": 9})), ok(json!({"removed": 1}))])
        .await;
    e.call("remove_requests", json!({"filter": "finished"}))
        .await;
    assert_eq!(e.body(0).await.unwrap(), json!({"filter": "finished"}));

    e.call(
        "remove_requests",
        json!({"filter": "failed", "ids": [4, 5]}),
    )
    .await;
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"filter": "failed", "ids": [4, 5]})
    );
}

#[tokio::test]
async fn remove_requests_refuses_to_send_nothing() {
    let e = env(register).await;
    for args in [json!({}), json!({"ids": []})] {
        let res = e.call("remove_requests", args).await;
        assert!(res.is_error);
        assert_eq!(
            res.text,
            "Error: Send ids, or a filter (failed or finished)"
        );
    }
    assert!(e.requests().await.is_empty());
}

#[tokio::test]
async fn remove_requests_validates_its_ids_and_filter() {
    let e = env(register).await;
    assert!(accepts(
        &e,
        "remove_requests",
        json!({"ids": [1, 2], "filter": "failed"})
    ));
    assert!(!accepts(&e, "remove_requests", json!({"ids": [0]})));
    assert!(!accepts(&e, "remove_requests", json!({"ids": ["1"]})));
    assert!(!accepts(&e, "remove_requests", json!({"filter": "all"})));
}

#[tokio::test]
async fn describes_what_remove_requests_removes_and_what_it_leaves() {
    let e = env(register).await;
    let text = description(&e, "remove_requests");
    assert!(text.contains("DESTRUCTIVE"));
    assert!(text.contains("EVERY matching request"));
    assert!(text.contains("titles, files, downloads and follows stay"));
}

#[tokio::test]
async fn get_request_limits_returns_the_limits_as_they_are() {
    let limits = json!({"no_limit": false, "movies": {"per_week": 5, "used": 2, "left": 3}});
    let e = env(register).await;
    e.script(vec![ok(limits.clone())]).await;
    let res = e.call("get_request_limits", json!({})).await;
    assert_eq!(e.url(0).await, "/api/v1/asks/limit");
    assert_eq!(parsed(&res), limits);
}

#[tokio::test]
async fn get_asked_by_repeats_title_id_for_each_title() {
    let e = env(register).await;
    e.script(vec![ok(
        json!({"titles": {"12": {"askers": [{"id": 2, "name": "anna", "me": true}]}}}),
    )])
    .await;
    let res = e.call("get_asked_by", json!({"title_ids": [12, 30]})).await;
    assert_eq!(e.url(0).await, "/api/v1/asked-by?title_id=12&title_id=30");
    assert_eq!(parsed(&res)["titles"]["12"]["askers"][0]["name"], "anna");
}

#[tokio::test]
async fn get_asked_by_needs_at_least_one_positive_id_and_caps_the_list() {
    let e = env(register).await;
    assert!(!accepts(&e, "get_asked_by", json!({"title_ids": []})));
    assert!(!accepts(&e, "get_asked_by", json!({"title_ids": [0]})));
    let many: Vec<i32> = (1..=201).collect();
    assert!(!accepts(&e, "get_asked_by", json!({"title_ids": many})));
}

fn report() -> Value {
    json!({
        "id": 3,
        "created_at": "2026-11-05T08:00:00Z",
        "title_id": 12,
        "title_name": "Severance",
        "title_kind": "show",
        "year": 2022,
        "poster": "/api/v1/artwork/p",
        "season": 2,
        "episode": 3,
        "where": "S02E03",
        "kind": "subtitles",
        "kind_label": "Subtitles",
        "note": "Out of sync",
        "state": "fixed",
        "state_label": "Fixed",
        "made_by": {"id": 2, "name": "anna"},
        "closed_by": {"id": 1, "name": "owner"},
        "closed_at": "2026-11-06T08:00:00Z",
        "reply": "Replaced the file",
        "mine": true
    })
}

#[tokio::test]
async fn list_reports_summarizes_and_keeps_the_open_count() {
    let e = env(register).await;
    e.script(vec![ok(json!({"open": 4, "reports": [report()]}))])
        .await;
    let res = e.call("list_reports", json!({})).await;
    assert_eq!(e.url(0).await, "/api/v1/reports");
    let body = parsed(&res);
    assert_eq!(body["open"], 4);
    assert_eq!(
        body["reports"][0],
        json!({
            "id": 3,
            "created_at": "2026-11-05T08:00:00Z",
            "title_id": 12,
            "title_name": "Severance",
            "title_kind": "show",
            "year": 2022,
            "where": "S02E03",
            "kind": "subtitles",
            "note": "Out of sync",
            "state": "fixed",
            "closed_at": "2026-11-06T08:00:00Z",
            "reply": "Replaced the file",
            "mine": true,
            "made_by": "anna",
            "closed_by": "owner"
        })
    );
}

#[tokio::test]
async fn list_reports_forwards_its_filters() {
    let e = env(register).await;
    e.script(vec![ok(json!({"open": 1, "reports": [report()]}))])
        .await;
    let res = e
        .call(
            "list_reports",
            json!({"state": "open", "title_id": 12, "limit": 10}),
        )
        .await;
    assert_eq!(
        e.url(0).await,
        "/api/v1/reports?state=open&title_id=12&limit=10"
    );
    assert!(parsed(&res)["reports"][0].get("poster").is_none());
}

#[tokio::test]
async fn create_report_posts_only_the_given_fields() {
    let e = env(register).await;
    e.script(vec![
        created(json!({"report": report()})),
        created(json!({"report": report()})),
    ])
    .await;
    e.call(
        "create_report",
        json!({"title_id": 12, "kind": "wont_play"}),
    )
    .await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/reports");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"title_id": 12, "kind": "wont_play"})
    );

    e.call(
        "create_report",
        json!({"title_id": 12, "kind": "subtitles", "note": "Out of sync"}),
    )
    .await;
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"title_id": 12, "kind": "subtitles", "note": "Out of sync"})
    );
}

#[tokio::test]
async fn create_report_only_accepts_the_known_kinds() {
    let e = env(register).await;
    assert!(accepts(
        &e,
        "create_report",
        json!({"title_id": 1, "kind": "picture"})
    ));
    assert!(!accepts(
        &e,
        "create_report",
        json!({"title_id": 1, "kind": "audio"})
    ));
    assert!(!accepts(
        &e,
        "create_report",
        json!({"title_id": 1, "kind": "other", "note": "x".repeat(501)})
    ));
}

#[tokio::test]
async fn fix_report_posts_the_reply_or_an_empty_body() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"report": report()})),
        ok(json!({"report": report()})),
    ])
    .await;
    e.call("fix_report", json!({"id": 3, "reply": "Replaced the file"}))
        .await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/reports/3/fix");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"reply": "Replaced the file"})
    );

    e.call("fix_report", json!({"id": 4})).await;
    assert_eq!(e.body(1).await.unwrap(), json!({}));
}

#[tokio::test]
async fn reopen_report_posts_without_a_body() {
    let e = env(register).await;
    let mut reopened = report();
    reopened["state"] = json!("open");
    e.script(vec![ok(json!({"report": reopened}))]).await;
    let res = e.call("reopen_report", json!({"id": 3})).await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/reports/3/reopen");
    assert!(e.body(0).await.is_none());
    assert_eq!(parsed(&res)["report"]["state"], "open");
}

#[tokio::test]
async fn surfaces_a_refusal_as_an_error() {
    let e = env(register).await;
    e.script(vec![error(
        409,
        &json!({"error": "this report is already fixed"}).to_string(),
    )])
    .await;
    let res = e.call("fix_report", json!({"id": 3})).await;
    assert!(res.is_error);
    assert!(res.text.contains("409"));
    assert!(res.text.contains("already fixed"));
}

fn never_add_entry() -> Value {
    json!({
        "id": 2,
        "kind": "movie",
        "ids": {"tmdb": "603"},
        "name": "The Matrix",
        "reason": "seen it",
        "created_at": "2026-11-01T00:00:00Z"
    })
}

#[tokio::test]
async fn list_never_add_returns_the_list() {
    let e = env(register).await;
    e.script(vec![ok(json!({"never_add": [never_add_entry()]}))])
        .await;
    let res = e.call("list_never_add", json!({})).await;
    assert_eq!(e.url(0).await, "/api/v1/never-add");
    assert_eq!(parsed(&res)["never_add"][0]["name"], "The Matrix");
}

#[tokio::test]
async fn add_never_add_sends_the_tmdb_id_as_a_string() {
    let e = env(register).await;
    e.script(vec![created(never_add_entry()), created(never_add_entry())])
        .await;
    e.call(
        "add_never_add",
        json!({"tmdb_id": "603", "name": "The Matrix"}),
    )
    .await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/never-add");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"tmdb_id": "603", "name": "The Matrix"})
    );

    e.call(
        "add_never_add",
        json!({"tmdb_id": "1399", "name": "Game of Thrones", "kind": "show"}),
    )
    .await;
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"tmdb_id": "1399", "name": "Game of Thrones", "kind": "show"})
    );
}

#[tokio::test]
async fn add_never_add_rejects_ids_that_are_not_digits() {
    let e = env(register).await;
    assert!(accepts(
        &e,
        "add_never_add",
        json!({"tmdb_id": "603", "name": "x"})
    ));
    for bad in [
        json!(603),
        json!("tmdb:603"),
        json!("6 3"),
        json!(""),
        json!("1".repeat(13)),
    ] {
        assert!(
            !accepts(&e, "add_never_add", json!({"tmdb_id": bad, "name": "x"})),
            "{bad}"
        );
    }
    assert!(!accepts(
        &e,
        "add_never_add",
        json!({"tmdb_id": "603", "name": ""})
    ));
}

#[tokio::test]
async fn remove_never_add_deletes_the_entry() {
    let e = env(register).await;
    e.script(vec![no_content()]).await;
    let res = e.call("remove_never_add", json!({"id": 2})).await;
    assert_eq!(e.method(0).await, "DELETE");
    assert_eq!(e.url(0).await, "/api/v1/never-add/2");
    assert_eq!(parsed(&res), json!({"success": true}));
}

#[tokio::test]
async fn list_follows_summarizes_the_follows() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "follows": [
            {
                "title_id": 12,
                "kind": "show",
                "name": "Severance",
                "year": 2022,
                "followed_at": "2026-11-01T00:00:00Z",
                "unfollow": "/api/v1/titles/12/follow"
            },
            {
                "title_id": 0,
                "kind": "movie",
                "name": "",
                "followed_at": "2026-11-02T00:00:00Z",
                "tmdb_id": "603",
                "unfollow": "/api/v1/metadata/movie/603/follow"
            }
        ]
    }))])
    .await;
    let res = e.call("list_follows", json!({})).await;
    assert_eq!(e.url(0).await, "/api/v1/my/follows");
    let follows = &parsed(&res)["follows"];
    assert_eq!(
        follows[0],
        json!({
            "title_id": 12,
            "kind": "show",
            "name": "Severance",
            "year": 2022,
            "followed_at": "2026-11-01T00:00:00Z"
        })
    );
    assert_eq!(follows[1]["tmdb_id"], "603");
    assert!(follows[1].get("unfollow").is_none());
}

#[tokio::test]
async fn follow_title_and_unfollow_title_use_put_and_delete_on_the_follow_route() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"title_id": 12, "following": true})),
        ok(json!({"title_id": 12, "following": false})),
    ])
    .await;
    let on = e.call("follow_title", json!({"id": 12})).await;
    assert_eq!(e.method(0).await, "PUT");
    assert_eq!(e.url(0).await, "/api/v1/titles/12/follow");
    assert!(e.body(0).await.is_none());
    assert_eq!(parsed(&on)["following"], true);

    let off = e.call("unfollow_title", json!({"id": 12})).await;
    assert_eq!(e.method(1).await, "DELETE");
    assert_eq!(e.url(1).await, "/api/v1/titles/12/follow");
    assert_eq!(parsed(&off)["following"], false);
}

#[tokio::test]
async fn returns_api_errors_as_error_results() {
    let e = env(register).await;
    e.script(vec![error(
        404,
        &json!({"error": "no such ask"}).to_string(),
    )])
    .await;
    let res = e.call("approve_request", json!({"id": 99})).await;
    assert!(res.is_error);
    assert!(res.text.contains("404"));
    assert!(res.text.contains("no such ask"));
}

#[tokio::test]
async fn names_holyarrs_own_word_for_requests_in_the_descriptions() {
    let e = env(register).await;
    for name in [
        "list_requests",
        "get_request",
        "create_request",
        "approve_request",
    ] {
        assert!(names_ask_as_a_word(&description(&e, name)), "{name}");
    }
}

#[tokio::test]
async fn marks_what_is_destructive_and_what_is_only_a_write() {
    let e = env(register).await;
    let destructive = hints(&e, "remove_requests");
    assert_eq!(destructive["destructiveHint"], true);
    assert!(destructive.get("idempotentHint").is_none());
    for name in ["delete_request", "remove_never_add"] {
        let h = hints(&e, name);
        assert_eq!(h["destructiveHint"], true, "{name}");
        assert_eq!(h["idempotentHint"], true, "{name}");
    }
    for name in [
        "create_request",
        "approve_request",
        "turn_down_request",
        "create_report",
        "fix_report",
        "reopen_report",
        "add_never_add",
    ] {
        let h = hints(&e, name);
        assert_eq!(h["readOnlyHint"], false, "{name}");
        assert_eq!(h["destructiveHint"], false, "{name}");
    }
    for name in ["follow_title", "unfollow_title"] {
        let h = hints(&e, name);
        assert_eq!(h["readOnlyHint"], false, "{name}");
        assert_eq!(h["destructiveHint"], false, "{name}");
        assert_eq!(h["idempotentHint"], true, "{name}");
    }
    for name in [
        "list_requests",
        "get_request",
        "get_request_limits",
        "get_asked_by",
        "list_reports",
        "list_never_add",
        "list_follows",
    ] {
        assert_eq!(hints(&e, name), json!({"readOnlyHint": true}), "{name}");
    }
}

#[tokio::test]
async fn create_request_id_pattern_follows_the_javascript_regex_at_its_boundaries() {
    let e = env(register).await;
    let long_ok = format!("tmdb:{}", "a".repeat(40));
    let long_bad = format!("tmdb:{}", "a".repeat(41));
    for good in [
        "tmdb:693134",
        "tvdb:81189",
        "tvmaze:82",
        "imdb:tt0903747",
        "mbid:8f6bd1e4-fbe1-4f50-aa9b-94c450ec0f11",
        "musicbrainz:abc",
        "tmdb:a-b-",
        "tmdb:-",
        long_ok.as_str(),
    ] {
        assert!(accepts(&e, "create_request", json!({"id": good})), "{good}");
    }
    for bad in [
        "tmdb:",
        "tmdb:1\n",
        "\ntmdb:1",
        "tmdb\n:1",
        "tvdb:1\r",
        "TMDB:1",
        "tmdb:1:2",
        "tmdb:é",
        "tmdb:a_b",
        "tmdb: 1",
        "tmdb:1 ",
        " tmdb:1",
        "tmdb:١٢٣",
        "tmdb:ａ",
        "imdbx:1",
        "xtmdb:1",
        long_bad.as_str(),
    ] {
        assert!(
            !accepts(&e, "create_request", json!({"id": bad})),
            "{bad:?}"
        );
    }
    let err = e
        .registry
        .entry("create_request")
        .unwrap()
        .schema
        .parse(Some(&json!({"id": "tmdb:1\n"})))
        .unwrap_err();
    assert_eq!(
        err,
        "Invalid string: must match pattern /^(tmdb|tvdb|tvmaze|imdb|mbid|musicbrainz):[A-Za-z0-9-]{1,40}$/ at id"
    );
}

#[tokio::test]
async fn add_never_add_tmdb_id_pattern_follows_the_javascript_regex_at_its_boundaries() {
    let e = env(register).await;
    let twelve = "1".repeat(12);
    let thirteen = "1".repeat(13);
    for good in ["603", "1", "0603", twelve.as_str()] {
        assert!(
            accepts(&e, "add_never_add", json!({"tmdb_id": good, "name": "x"})),
            "{good}"
        );
    }
    for bad in [
        "",
        "603\n",
        "\n603",
        " 1",
        "1 ",
        "١٢٣",
        "6٠",
        "-1",
        "1.5",
        "1e5",
        "tmdb:603",
        thirteen.as_str(),
    ] {
        assert!(
            !accepts(&e, "add_never_add", json!({"tmdb_id": bad, "name": "x"})),
            "{bad:?}"
        );
    }
    let err = e
        .registry
        .entry("add_never_add")
        .unwrap()
        .schema
        .parse(Some(&json!({"tmdb_id": "603\n", "name": "x"})))
        .unwrap_err();
    assert_eq!(
        err,
        "Invalid string: must match pattern /^[0-9]{1,12}$/ at tmdb_id"
    );
}

#[tokio::test]
async fn emits_the_regex_sources_as_patterns() {
    let e = env(register).await;
    let schema = |name: &str| Value::Object(e.registry.entry(name).unwrap().schema.input_schema());
    assert_eq!(
        schema("create_request")["properties"]["id"]["pattern"],
        "^(tmdb|tvdb|tvmaze|imdb|mbid|musicbrainz):[A-Za-z0-9-]{1,40}$"
    );
    assert_eq!(
        schema("add_never_add")["properties"]["tmdb_id"]["pattern"],
        "^[0-9]{1,12}$"
    );
}

#[tokio::test]
async fn counts_note_lengths_in_code_points_like_zod() {
    let e = env(register).await;
    for (name, extra) in [
        ("approve_request", json!({"id": 1})),
        ("turn_down_request", json!({"id": 1})),
        ("fix_report", json!({"id": 1})),
    ] {
        let key = if name == "fix_report" {
            "reply"
        } else {
            "note"
        };
        let with = |text: String| {
            let mut args = extra.clone();
            args[key] = json!(text);
            args
        };
        assert!(accepts(&e, name, with("\u{1F600}".repeat(500))), "{name}");
        assert!(accepts(&e, name, with("a\u{1F600}".repeat(250))), "{name}");
        assert!(!accepts(&e, name, with("\u{1F600}".repeat(501))), "{name}");
        assert!(!accepts(&e, name, with("\u{e9}".repeat(501))), "{name}");
    }
}

#[tokio::test]
async fn summaries_read_people_and_empty_values_the_way_javascript_does() {
    let e = env(register).await;
    let people = [
        json!(null),
        json!(0),
        json!(""),
        json!("x"),
        json!(true),
        json!([]),
        json!([1]),
        json!({}),
        json!({"name": null}),
        json!({"name": ""}),
        json!({"name": 0}),
        json!({"name": false}),
        json!({"name": "n"}),
        json!({"name": {"a": 1}}),
        json!({"name": ["a", 1]}),
        json!({"id": 1}),
    ];
    let asks: Vec<Value> = people
        .iter()
        .map(|w| json!({"id": 1, "asked_by": w, "decided_by": w}))
        .collect();
    e.script(vec![
        ok(json!({"asks": asks})),
        ok(json!({"asks": [{
            "id": 9, "kind": "", "name": null, "year": 0, "ref": "", "mine": false,
            "note": 0, "asked_by": {"name": "a"}, "decided_by": null
        }]})),
        ok(json!({"reports": [{
            "id": 1, "made_by": {"name": "m"}, "closed_by": {"name": ""},
            "where": "", "reply": "", "year": 0
        }]})),
        ok(json!({"follows": [null, 1, "a", [], {"title_id": 0, "name": "", "year": null, "mbid": "m", "artist": false}]})),
    ])
    .await;
    let res = e.call("list_requests", json!({})).await;
    let empty = r#"{"id":1}"#;
    let expected = [
        empty,
        empty,
        empty,
        empty,
        empty,
        empty,
        empty,
        empty,
        empty,
        empty,
        r#"{"id":1,"asked_by":0,"decided_by":0}"#,
        r#"{"id":1,"asked_by":false,"decided_by":false}"#,
        r#"{"id":1,"asked_by":"n","decided_by":"n"}"#,
        r#"{"id":1,"asked_by":{"a":1},"decided_by":{"a":1}}"#,
        r#"{"id":1,"asked_by":["a",1],"decided_by":["a",1]}"#,
        empty,
    ];
    assert_eq!(res.text, format!(r#"{{"asks":[{}]}}"#, expected.join(",")));
    let res = e.call("list_requests", json!({})).await;
    assert_eq!(
        res.text,
        r#"{"asks":[{"id":9,"year":0,"note":0,"mine":false,"asked_by":"a"}]}"#
    );
    let res = e.call("list_reports", json!({})).await;
    assert_eq!(res.text, r#"{"reports":[{"id":1,"year":0,"made_by":"m"}]}"#);
    let res = e.call("list_follows", json!({})).await;
    assert_eq!(
        res.text,
        r#"{"follows":[{},{},{},{},{"title_id":0,"mbid":"m","artist":false}]}"#
    );
}

#[tokio::test]
async fn summaries_fail_on_a_null_row_and_pass_odd_envelopes_through_like_javascript() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"asks": [null]})),
        ok(json!({"asks": [{"id": 1}, null]})),
        ok(json!({"asks": [1, "a", [], [{"id": 1}]]})),
        ok(json!({"reports": [null]})),
        ok(json!({"reports": [1, "a", []]})),
        text("plain"),
        ok(json!(["a"])),
        ok(json!({"asks": {"a": 1}})),
        ok(json!(null)),
    ])
    .await;
    let res = e.call("list_requests", json!({})).await;
    assert!(res.is_error);
    assert_eq!(
        res.text,
        "TypeError: Cannot read properties of null (reading 'asked_by')"
    );
    let res = e.call("list_requests", json!({})).await;
    assert_eq!(
        res.text,
        "TypeError: Cannot read properties of null (reading 'asked_by')"
    );
    let res = e.call("list_requests", json!({})).await;
    assert_eq!(res.text, r#"{"asks":[{},{},{},{}]}"#);
    let res = e.call("list_reports", json!({})).await;
    assert!(res.is_error);
    assert_eq!(
        res.text,
        "TypeError: Cannot read properties of null (reading 'made_by')"
    );
    let res = e.call("list_reports", json!({})).await;
    assert_eq!(res.text, r#"{"reports":[{},{},{}]}"#);
    let res = e.call("list_requests", json!({})).await;
    assert_eq!(res.text, "plain");
    let res = e.call("list_requests", json!({})).await;
    assert_eq!(res.text, r#"["a"]"#);
    let res = e.call("list_requests", json!({})).await;
    assert_eq!(res.text, r#"{"asks":{"a":1}}"#);
    let res = e.call("list_requests", json!({})).await;
    assert_eq!(res.text, "null");
}
