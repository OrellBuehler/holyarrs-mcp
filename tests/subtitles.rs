mod common;
use common::*;
use holyarrs_mcp::registry::Ann;
use holyarrs_mcp::tools::subtitles::register;
use serde_json::{json, Value};

fn subtitle() -> Value {
    json!({
        "ID": 41,
        "CreatedAt": "2026-11-01T10:00:00Z",
        "CreatedBy": {"kind": "job"},
        "file_id": 7,
        "language": "de",
        "forced": false,
        "hearing_impaired": false,
        "place": "beside",
        "relative_path": "Movies/Alien/Alien.de.srt",
        "site": "OpenSubtitles",
        "site_key": "abc",
        "score": 88,
        "score_parts": [{"name": "title", "points": 40, "matched": true}],
        "origin": "fetched",
        "state": "present",
        "tries": 1,
        "sync": {}
    })
}

fn empty(status: u16) -> Reply {
    Reply {
        status,
        body: String::new(),
        content_type: Some("application/json"),
    }
}

#[tokio::test]
async fn list_title_subtitles_summarizes_wishes_files_and_subtitle_rows() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "wishes": [{
            "ID": 3,
            "CreatedAt": "x",
            "title_id": 5,
            "languages": [{"language": "de", "hearing_impaired": "normal", "forced": false}]
        }],
        "files": [{
            "file_id": 7,
            "item_id": 9,
            "version_id": 2,
            "version_label": "Main",
            "relative_path": "Movies/Alien/Alien.mkv",
            "wish": {"from": "title", "languages": [{"language": "de"}]},
            "subtitles": [subtitle()]
        }]
    }))])
    .await;
    let res = e.call("list_title_subtitles", json!({"id": 5})).await;
    assert_eq!(e.url(0).await, "/api/v1/titles/5/subtitles");
    let body = parsed(&res);
    assert_eq!(
        body["wishes"][0],
        json!({
            "id": 3,
            "title_id": 5,
            "languages": [{"language": "de", "hearing_impaired": "normal", "forced": false}]
        })
    );
    let file = &body["files"][0];
    assert_eq!(file["file_id"], 7);
    assert_eq!(file["version_label"], "Main");
    assert_eq!(file["wish"]["from"], "title");
    assert_eq!(
        file["subtitles"][0],
        json!({
            "id": 41,
            "language": "de",
            "forced": false,
            "hearing_impaired": false,
            "place": "beside",
            "state": "present",
            "origin": "fetched",
            "site": "OpenSubtitles",
            "relative_path": "Movies/Alien/Alien.de.srt",
            "score": 88,
            "tries": 1
        })
    );
    assert_eq!(
        serde_json::to_string(&file["subtitles"][0]).unwrap(),
        r#"{"id":41,"language":"de","forced":false,"hearing_impaired":false,"place":"beside","state":"present","origin":"fetched","site":"OpenSubtitles","relative_path":"Movies/Alien/Alien.de.srt","score":88,"tries":1}"#
    );
}

#[tokio::test]
async fn list_title_subtitles_narrows_to_one_episode() {
    let e = env(register).await;
    e.script(vec![ok(json!({"wishes": [], "files": []}))]).await;
    let res = e
        .call("list_title_subtitles", json!({"id": 5, "item_id": 9}))
        .await;
    assert_eq!(e.url(0).await, "/api/v1/titles/5/subtitles?item_id=9");
    assert_eq!(parsed(&res), json!({"wishes": [], "files": []}));
}

#[tokio::test]
async fn list_title_subtitles_surfaces_the_music_refusal() {
    let e = env(register).await;
    e.script(vec![error(409, r#"{"error":"music has no subtitles"}"#)])
        .await;
    let res = e.call("list_title_subtitles", json!({"id": 5})).await;
    assert!(res.is_error);
    assert!(res.text.contains("music has no subtitles"));
}

#[tokio::test]
async fn list_missing_subtitles_sends_filters_under_the_servers_names_and_summarizes() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "missing": [{
            "file_id": 7,
            "item_id": 9,
            "title_id": 5,
            "title": "Severance",
            "kind": "episode",
            "season": 1,
            "episode": 2,
            "language": "de",
            "forced": false,
            "hearing_impaired": false,
            "state": "wanted",
            "tries": 3,
            "next_try_at": "2026-12-01T00:00:00Z",
            "extra": "dropped"
        }],
        "total": 41,
        "titles": [{"id": 5, "name": "Severance", "kind": "show", "count": 12}]
    }))])
    .await;
    let res = e
        .call(
            "list_missing_subtitles",
            json!({"title_id": 5, "limit": 20, "offset": 40}),
        )
        .await;
    assert_eq!(
        e.url(0).await,
        "/api/v1/subtitles/missing?title=5&limit=20&offset=40"
    );
    let body = parsed(&res);
    assert_eq!(body["total"], 41);
    assert!(body.get("titles").is_none());
    assert_eq!(body["missing"][0]["title"], "Severance");
    assert_eq!(body["missing"][0]["season"], 1);
    assert_eq!(body["missing"][0]["state"], "wanted");
    assert!(body["missing"][0].get("extra").is_none());
}

#[tokio::test]
async fn list_missing_subtitles_can_answer_title_ids_only() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"title_ids": [5, 8]})),
        ok(json!({"missing": [], "total": 0, "titles": []})),
    ])
    .await;
    let res = e
        .call(
            "list_missing_subtitles",
            json!({"title_id": 5, "ids_only": true}),
        )
        .await;
    assert_eq!(
        e.url(0).await,
        "/api/v1/subtitles/missing?title=5&ids_only=1"
    );
    assert_eq!(parsed(&res), json!({"title_ids": [5, 8]}));
    let res = e
        .call("list_missing_subtitles", json!({"ids_only": false}))
        .await;
    assert_eq!(e.url(1).await, "/api/v1/subtitles/missing");
    assert_eq!(parsed(&res), json!({"missing": [], "total": 0}));
}

#[tokio::test]
async fn search_subtitles_posts_the_title_or_file_id() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"queued": 1, "file_ids": [7], "job_ids": [100]})),
        ok(json!({"queued": 1, "file_ids": [7], "job_ids": []})),
    ])
    .await;
    let res = e.call("search_subtitles", json!({"title_id": 5})).await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/subtitles/search");
    assert_eq!(e.body(0).await.unwrap(), json!({"title_id": 5}));
    assert_eq!(parsed(&res)["queued"], 1);

    e.call("search_subtitles", json!({"file_id": 7})).await;
    assert_eq!(e.body(1).await.unwrap(), json!({"file_id": 7}));
}

#[tokio::test]
async fn search_subtitles_needs_a_title_or_a_file() {
    let e = env(register).await;
    let res = e.call("search_subtitles", json!({})).await;
    assert!(res.is_error);
    assert_eq!(res.text, "Send title_id or file_id");
    assert!(e.requests().await.is_empty());
}

#[tokio::test]
async fn search_missing_subtitles_posts_only_the_given_filter() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"queued": 2, "file_ids": [1, 2], "job_ids": []})),
        ok(json!({"queued": 0, "file_ids": [], "job_ids": []})),
    ])
    .await;
    e.call("search_missing_subtitles", json!({"title_id": 5}))
        .await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/subtitles/missing/search");
    assert_eq!(e.body(0).await.unwrap(), json!({"title_id": 5}));

    e.call("search_missing_subtitles", json!({})).await;
    assert_eq!(e.body(1).await.unwrap(), json!({}));
}

#[tokio::test]
async fn set_subtitle_wish_puts_the_full_language_list_for_the_title() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "wishes": [{"ID": 8, "CreatedAt": "x", "title_id": 5, "languages": [{"language": "en"}]}]
    }))])
    .await;
    let languages = json!([
        {"language": "en", "hearing_impaired": "either", "forced": false},
        {"language": "de", "forced": true, "audio": "missing"}
    ]);
    let res = e
        .call(
            "set_subtitle_wish",
            json!({"id": 5, "languages": languages}),
        )
        .await;
    assert_eq!(e.method(0).await, "PUT");
    assert_eq!(e.url(0).await, "/api/v1/titles/5/subtitle-wish");
    assert_eq!(e.body(0).await.unwrap(), json!({"languages": languages}));
    assert_eq!(
        parsed(&res)["wishes"][0],
        json!({"id": 8, "title_id": 5, "languages": [{"language": "en"}]})
    );
}

#[tokio::test]
async fn set_subtitle_wish_accepts_an_empty_wish() {
    let e = env(register).await;
    e.script(vec![ok(json!({"wishes": []}))]).await;
    e.call("set_subtitle_wish", json!({"id": 5, "languages": []}))
        .await;
    assert_eq!(e.body(0).await.unwrap(), json!({"languages": []}));
}

#[tokio::test]
async fn set_subtitle_wish_inherit_sends_no_languages() {
    let e = env(register).await;
    e.script(vec![ok(json!({"wishes": []}))]).await;
    e.call(
        "set_subtitle_wish",
        json!({"id": 5, "inherit": true, "languages": [{"language": "en"}]}),
    )
    .await;
    assert_eq!(e.body(0).await.unwrap(), json!({"inherit": true}));
}

#[tokio::test]
async fn set_subtitle_wish_refuses_to_guess_when_neither_languages_nor_inherit_is_given() {
    let e = env(register).await;
    let res = e.call("set_subtitle_wish", json!({"id": 5})).await;
    assert!(res.is_error);
    assert_eq!(
        res.text,
        "Send languages (use [] for no subtitles) or inherit: true"
    );
    assert!(e.requests().await.is_empty());
}

#[tokio::test]
async fn set_subtitle_wish_validates_languages_and_hearing_impaired() {
    let e = env(register).await;
    let schema = &e.registry.entry("set_subtitle_wish").unwrap().schema;
    assert!(schema
        .parse(Some(&json!({"id": 5, "languages": [{"language": "en"}]})))
        .is_ok());
    assert!(schema
        .parse(Some(
            &json!({"id": 5, "languages": [{"language": "en", "hearing_impaired": "loud"}]})
        ))
        .is_err());
    assert!(schema
        .parse(Some(&json!({"id": 5, "languages": [{"language": "e"}]})))
        .is_err());
    let eleven: Vec<Value> = (0..11).map(|_| json!({"language": "en"})).collect();
    assert!(schema
        .parse(Some(&json!({"id": 5, "languages": eleven})))
        .is_err());
}

#[tokio::test]
async fn sync_subtitle_posts_the_timing_fix_and_returns_the_new_row() {
    let e = env(register).await;
    let mut row = subtitle();
    row["ID"] = json!(55);
    row["sync"] = json!({"offset_ms": 1500, "from_fps": 0, "to_fps": 0, "from_subtitle_id": 41});
    e.script(vec![ok(row)]).await;
    let res = e
        .call("sync_subtitle", json!({"id": 41, "offset_ms": 1500}))
        .await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/subtitles/41/sync");
    assert_eq!(e.body(0).await.unwrap(), json!({"offset_ms": 1500}));
    let body = parsed(&res);
    assert_eq!(body["id"], 55);
    assert_eq!(body["sync"]["from_subtitle_id"], 41);
    assert!(body.get("ID").is_none());
}

#[tokio::test]
async fn sync_subtitle_limits_the_offset_like_the_server() {
    let e = env(register).await;
    let schema = &e.registry.entry("sync_subtitle").unwrap().schema;
    let valid = |v: Value| schema.parse(Some(&v)).is_ok();
    assert!(valid(json!({"id": 1, "offset_ms": -600000})));
    assert!(!valid(json!({"id": 1, "offset_ms": 600001})));
    assert!(!valid(json!({"id": 1, "offset_ms": 1.5})));
    assert!(!valid(json!({"id": 1, "from_fps": 0.5, "to_fps": 25})));
    assert!(!valid(
        json!({"id": 1, "breaks": [{"from_ms": 600000, "offset_ms": 3600001}]})
    ));
    assert!(!valid(json!({"id": 1, "breaks": []})));
}

#[tokio::test]
async fn sync_subtitle_sends_breaks_and_a_frame_rate_change_as_given() {
    let e = env(register).await;
    e.script(vec![ok(subtitle()), ok(subtitle())]).await;
    let breaks = json!([{"from_ms": 600000, "offset_ms": 4500}]);
    e.call(
        "sync_subtitle",
        json!({"id": 41, "offset_ms": 1500, "breaks": breaks}),
    )
    .await;
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"offset_ms": 1500, "breaks": breaks})
    );
    e.call(
        "sync_subtitle",
        json!({"id": 41, "from_fps": 25, "to_fps": 23.976}),
    )
    .await;
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"from_fps": 25, "to_fps": 23.976})
    );
}

#[tokio::test]
async fn sync_subtitle_refuses_an_empty_fix_or_half_a_frame_rate_change() {
    let e = env(register).await;
    let res = e.call("sync_subtitle", json!({"id": 41})).await;
    assert!(res.is_error);
    assert_eq!(
        res.text,
        "Error: send offset_ms, breaks and/or from_fps with to_fps"
    );
    let res = e
        .call("sync_subtitle", json!({"id": 41, "from_fps": 25}))
        .await;
    assert!(res.is_error);
    assert_eq!(res.text, "Error: from_fps and to_fps go together");
    assert!(e.requests().await.is_empty());
}

#[tokio::test]
async fn run_subtitle_clean_picks_the_route_by_its_one_target() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"changed": 1})),
        ok(json!({"changed": 1})),
        ok(json!({"changed": 1})),
    ])
    .await;
    e.call("run_subtitle_clean", json!({"subtitle_id": 41}))
        .await;
    e.call("run_subtitle_clean", json!({"title_id": 7, "found": true}))
        .await;
    e.call("run_subtitle_clean", json!({"all": true})).await;
    assert_eq!(e.url(0).await, "/api/v1/subtitles/41/clean");
    assert_eq!(
        e.url(1).await,
        "/api/v1/titles/7/subtitles/clean?found=true"
    );
    assert_eq!(e.url(2).await, "/api/v1/subtitles/clean");
    assert_eq!(e.method(2).await, "POST");
    assert!(e.body(0).await.is_none());
}

#[tokio::test]
async fn run_subtitle_clean_needs_exactly_one_target() {
    let e = env(register).await;
    for args in [
        json!({}),
        json!({"all": false}),
        json!({"subtitle_id": 41, "title_id": 7}),
        json!({"found": true}),
    ] {
        let res = e.call("run_subtitle_clean", args).await;
        assert!(res.is_error);
        assert_eq!(
            res.text,
            "Error: send exactly one of subtitle_id, title_id and all: true"
        );
    }
    assert!(e.requests().await.is_empty());
}

#[tokio::test]
async fn sync_subtitle_surfaces_a_refusal_for_a_file_that_was_already_there() {
    let e = env(register).await;
    e.script(vec![error(
        409,
        r#"{"error":"a subtitle file HolyArrs did not save is at that name; it is left alone"}"#,
    )])
    .await;
    let res = e
        .call("sync_subtitle", json!({"id": 41, "offset_ms": 100}))
        .await;
    assert!(res.is_error);
    assert!(res.text.contains("409"));
    assert!(res.text.contains("left alone"));
}

#[tokio::test]
async fn turn_down_subtitle_posts_an_empty_body_and_is_marked_destructive() {
    let e = env(register).await;
    e.script(vec![empty(204)]).await;
    let res = e.call("turn_down_subtitle", json!({"id": 41})).await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/subtitles/41/turn-down");
    assert_eq!(e.body(0).await.unwrap(), json!({}));
    assert_eq!(parsed(&res), json!({"success": true}));
    let entry = e.registry.entry("turn_down_subtitle").unwrap();
    assert_eq!(entry.ann, Ann::Destructive);
    assert!(entry.description.contains("holding folder"));
}

#[tokio::test]
async fn list_subtitle_languages_returns_the_languages_as_they_come() {
    let e = env(register).await;
    e.script(vec![ok(
        json!({"languages": [{"code": "en", "name": "English"}]}),
    )])
    .await;
    let body = parsed(&e.call("list_subtitle_languages", json!({})).await);
    assert_eq!(e.url(0).await, "/api/v1/subtitles/languages");
    assert_eq!(
        body["languages"][0],
        json!({"code": "en", "name": "English"})
    );
}

#[tokio::test]
async fn list_subtitle_sites_summarizes_and_never_carries_account_details() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "sites": [{
            "ID": 2,
            "CreatedAt": "x",
            "name": "Podnapisi",
            "kind": "podnapisi",
            "url": "https://www.podnapisi.net",
            "state": "paused",
            "pause_reason": "rate_limited",
            "paused_until": "2026-11-27T21:00:00Z",
            "failures": 2,
            "limits": {"gap_ms": 1000, "per_window": 60, "window_seconds": 3600, "downloads_per_day": 0},
            "downloads_today": 4,
            "downloads_reset_at": "2026-11-28T00:00:00Z",
            "allow_local_network": false,
            "priority": 25,
            "machine_made": false,
            "has_account": true
        }]
    }))])
    .await;
    let body = parsed(&e.call("list_subtitle_sites", json!({})).await);
    assert_eq!(e.url(0).await, "/api/v1/subtitle-sites");
    let site = &body["sites"][0];
    assert_eq!(site["id"], 2);
    assert_eq!(site["name"], "Podnapisi");
    assert_eq!(site["state"], "paused");
    assert_eq!(site["pause_reason"], "rate_limited");
    assert_eq!(site["has_account"], true);
    assert!(site.get("ID").is_none());
    assert!(site.get("CreatedAt").is_none());
    assert!(site.get("downloads_reset_at").is_none());
}

#[tokio::test]
async fn test_subtitle_site_posts_to_the_sites_test_route() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "ok": true,
        "message": "The site answered: 12 subtitles for a test title.",
        "found": 12
    }))])
    .await;
    let res = e.call("test_subtitle_site", json!({"id": 2})).await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/subtitle-sites/2/test");
    assert!(e.body(0).await.is_none());
    let body = parsed(&res);
    assert_eq!(body["ok"], true);
    assert_eq!(body["found"], 12);
}

#[tokio::test]
async fn offers_no_tool_that_creates_changes_or_removes_a_subtitle_site() {
    let e = env(register).await;
    let mut names = e.registry.names();
    names.sort();
    assert_eq!(
        names,
        vec![
            "list_missing_subtitles",
            "list_subtitle_languages",
            "list_subtitle_sites",
            "list_title_subtitles",
            "run_subtitle_clean",
            "search_missing_subtitles",
            "search_subtitles",
            "set_subtitle_wish",
            "sync_subtitle",
            "test_subtitle_site",
            "turn_down_subtitle",
        ]
    );
}

#[tokio::test]
async fn path_ids_reject_anything_but_positive_integers() {
    let e = env(register).await;
    for name in [
        "list_title_subtitles",
        "set_subtitle_wish",
        "sync_subtitle",
        "turn_down_subtitle",
        "test_subtitle_site",
    ] {
        let schema = &e.registry.entry(name).unwrap().schema;
        for bad in [json!("../1"), json!("1/2"), json!(0), json!(-1), json!(1.5)] {
            let err = schema.parse(Some(&json!({"id": bad}))).unwrap_err();
            assert!(err.contains("at id"), "{name} {bad}: {err}");
        }
    }
}

#[tokio::test]
async fn odd_upstream_replies_follow_javascript() {
    let cases: Vec<(&str, Value, Value, &str, bool)> = vec![
        (
            "list_title_subtitles",
            json!({"id": 5}),
            json!({"files": [null]}),
            "TypeError: Cannot read properties of null (reading 'subtitles')",
            true,
        ),
        (
            "list_title_subtitles",
            json!({"id": 5}),
            json!({"files": [{"subtitles": [null]}]}),
            "TypeError: Cannot read properties of null (reading 'sync')",
            true,
        ),
        (
            "list_title_subtitles",
            json!({"id": 5}),
            json!({"wishes": [null]}),
            "TypeError: Cannot read properties of null (reading 'ID')",
            true,
        ),
        (
            "list_title_subtitles",
            json!({"id": 5}),
            json!({"files": [{"subtitles": [{"ID": null, "id": 4, "sync": "ab", "tries": 0, "language": "de"}]}, "x", 1]}),
            r#"{"files":[{"subtitles":[{"id":4,"language":"de","tries":0,"sync":"ab"}]},{"subtitles":[]},{"subtitles":[]}]}"#,
            false,
        ),
        (
            "list_title_subtitles",
            json!({"id": 5}),
            json!(null),
            "null",
            false,
        ),
        (
            "list_missing_subtitles",
            json!({}),
            json!("abc"),
            r#"{"0":"a","1":"b","2":"c"}"#,
            false,
        ),
        (
            "list_missing_subtitles",
            json!({}),
            json!({"missing": [null, 5, {"file_id": 1, "x": 2}], "titles": [1], "total": 3}),
            r#"{"missing":[{},{},{"file_id":1}],"total":3}"#,
            false,
        ),
        (
            "list_subtitle_sites",
            json!({}),
            json!({"sites": [null]}),
            "TypeError: Cannot read properties of null (reading 'ID')",
            true,
        ),
        (
            "list_subtitle_sites",
            json!({}),
            json!({"sites": [{"ID": null, "id": null, "name": "n"}, {"ID": 3, "limits": null}]}),
            r#"{"sites":[{"id":null,"name":"n"},{"id":3,"limits":null}]}"#,
            false,
        ),
        (
            "sync_subtitle",
            json!({"id": 1, "offset_ms": 5}),
            json!(null),
            "TypeError: Cannot read properties of null (reading 'sync')",
            true,
        ),
        (
            "sync_subtitle",
            json!({"id": 1, "offset_ms": 5}),
            json!({"ID": null, "id": 7, "sync": 5, "score": 1.5}),
            r#"{"id":7,"score":1.5}"#,
            false,
        ),
        (
            "sync_subtitle",
            json!({"id": 1, "offset_ms": 5}),
            json!("text"),
            "{}",
            false,
        ),
        (
            "sync_subtitle",
            json!({"id": 1, "offset_ms": 5}),
            json!({"sync": [1], "forced": null}),
            r#"{"forced":null,"sync":[1]}"#,
            false,
        ),
        (
            "set_subtitle_wish",
            json!({"id": 5, "languages": []}),
            json!({"wishes": [{"ID": 1, "title_id": 2, "zzz": 1}]}),
            r#"{"wishes":[{"id":1,"title_id":2}]}"#,
            false,
        ),
        (
            "set_subtitle_wish",
            json!({"id": 5, "languages": []}),
            json!({"wishes": [null]}),
            "TypeError: Cannot read properties of null (reading 'ID')",
            true,
        ),
        ("list_subtitle_sites", json!({}), json!([]), "[]", false),
    ];
    for (tool, args, reply, text, is_error) in cases {
        let e = env(register).await;
        e.script(vec![ok(reply.clone())]).await;
        let res = e.call(tool, args).await;
        assert_eq!(res.text, text, "{tool} {reply}");
        assert_eq!(res.is_error, is_error, "{tool} {reply}");
    }
}
