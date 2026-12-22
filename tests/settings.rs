mod common;
use common::*;
use holyarrs_mcp::registry::Ann;
use holyarrs_mcp::tools::settings::register;
use serde_json::{json, Value};

const SECTION_NAMES: [&str; 12] = [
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

macro_rules! reads_section {
    ($test:ident, $name:expr, $path:expr) => {
        #[tokio::test]
        async fn $test() {
            let e = env(register).await;
            e.script(vec![ok(json!({"some": "value"}))]).await;
            let res = e.call("get_settings", json!({"section": $name})).await;
            assert_eq!(e.method(0).await, "GET");
            assert_eq!(e.url(0).await, format!("/api/v1/settings/{}", $path));
            assert_eq!(parsed(&res), json!({"some": "value"}));
        }
    };
}

macro_rules! puts_given_fields {
    ($test:ident, $name:expr, $path:expr) => {
        #[tokio::test]
        async fn $test() {
            let e = env(register).await;
            e.script(vec![ok(json!({"saved": true}))]).await;
            let res = e
                .call(
                    "update_settings",
                    json!({
                        "section": $name,
                        "settings": {"some_field": 5, "flag": false, "list": ["a"], "nested": {"x": 1}}
                    }),
                )
                .await;
            assert_eq!(e.requests().await.len(), 1);
            assert_eq!(e.method(0).await, "PUT");
            assert_eq!(e.url(0).await, format!("/api/v1/settings/{}", $path));
            assert_eq!(
                e.body(0).await.unwrap(),
                json!({"some_field": 5, "flag": false, "list": ["a"], "nested": {"x": 1}})
            );
            assert_eq!(parsed(&res), json!({"saved": true}));
        }
    };
}

fn body_text(body: &Value) -> String {
    serde_json::to_string(body).unwrap()
}

#[tokio::test]
async fn has_get_settings_update_settings_the_status_the_naming_preview_and_the_music_apply() {
    let e = env(register).await;
    let mut names = e.registry.names();
    names.sort();
    assert_eq!(
        names,
        vec![
            "get_settings",
            "get_settings_status",
            "preview_naming",
            "sync_music_settings",
            "update_settings",
        ]
    );
    assert_eq!(e.registry.entry("get_settings").unwrap().ann, Ann::Read);
    assert_eq!(
        e.registry.entry("update_settings").unwrap().ann,
        Ann::Update
    );
}

#[tokio::test]
async fn only_offers_the_twelve_sections_leaving_out_the_ones_that_hold_keys_tokens_or_switches() {
    let e = env(register).await;
    let schema = &e.registry.entry("get_settings").unwrap().schema;
    for name in SECTION_NAMES {
        assert!(
            schema.parse(Some(&json!({"section": name}))).is_ok(),
            "{name}"
        );
    }
    for name in [
        "ai",
        "metadata",
        "trakt_key",
        "mdblist_key",
        "proxy",
        "old_app_api",
        "url_base",
        "hands_off",
        "default_tracks",
        "plex_labels",
        "watch_history",
        "import_folders",
        "translator",
        "ui",
        "../x",
        "naming/example",
    ] {
        assert!(
            schema.parse(Some(&json!({"section": name}))).is_err(),
            "{name}"
        );
    }
}

reads_section!(get_settings_reads_settings_naming, "naming", "naming");
reads_section!(get_settings_reads_settings_files, "files", "files");
reads_section!(
    get_settings_reads_settings_title_defaults,
    "title_defaults",
    "title-defaults"
);
reads_section!(
    get_settings_reads_settings_release_gate,
    "release_gate",
    "release-gate"
);
reads_section!(get_settings_reads_settings_search, "search", "search");
reads_section!(get_settings_reads_settings_show, "show", "shows");
reads_section!(get_settings_reads_settings_music, "music", "music");
reads_section!(
    get_settings_reads_settings_subtitle,
    "subtitle",
    "subtitles"
);
reads_section!(
    get_settings_reads_settings_downloader,
    "downloader",
    "downloaders"
);
reads_section!(get_settings_reads_settings_request, "request", "asks");
reads_section!(get_settings_reads_settings_health, "health", "health");
reads_section!(
    get_settings_reads_settings_side_files,
    "side_files",
    "side-files"
);

puts_given_fields!(
    update_settings_naming_sends_the_given_fields_in_one_put_without_reading_first,
    "naming",
    "naming"
);
puts_given_fields!(
    update_settings_files_sends_the_given_fields_in_one_put_without_reading_first,
    "files",
    "files"
);
puts_given_fields!(
    update_settings_title_defaults_sends_the_given_fields_in_one_put_without_reading_first,
    "title_defaults",
    "title-defaults"
);
puts_given_fields!(
    update_settings_search_sends_the_given_fields_in_one_put_without_reading_first,
    "search",
    "search"
);
puts_given_fields!(
    update_settings_show_sends_the_given_fields_in_one_put_without_reading_first,
    "show",
    "shows"
);
puts_given_fields!(
    update_settings_music_sends_the_given_fields_in_one_put_without_reading_first,
    "music",
    "music"
);
puts_given_fields!(
    update_settings_subtitle_sends_the_given_fields_in_one_put_without_reading_first,
    "subtitle",
    "subtitles"
);
puts_given_fields!(
    update_settings_request_sends_the_given_fields_in_one_put_without_reading_first,
    "request",
    "asks"
);

#[tokio::test]
async fn update_settings_title_defaults_sends_only_the_nested_fields_given() {
    let e = env(register).await;
    e.script(vec![ok(json!({}))]).await;
    e.call(
        "update_settings",
        json!({"section": "title_defaults", "settings": {"movie": {"pick_rules_id": 2}}}),
    )
    .await;
    assert_eq!(e.requests().await.len(), 1);
    assert_eq!(e.url(0).await, "/api/v1/settings/title-defaults");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"movie": {"pick_rules_id": 2}})
    );
}

#[tokio::test]
async fn update_settings_subtitle_passes_a_clean_map_through_whole() {
    let e = env(register).await;
    e.script(vec![ok(json!({}))]).await;
    let clean = json!({"*": {"ads": true}, "de": {"hi": true, "caps": false}});
    e.call(
        "update_settings",
        json!({"section": "subtitle", "settings": {"languages": ["de"], "clean": clean}}),
    )
    .await;
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"languages": ["de"], "clean": clean})
    );
}

#[tokio::test]
async fn update_settings_naming_returns_the_servers_envelope() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "naming": {"file_pattern": "{title}"},
        "words": {"title": "name"},
        "example": "Dune.mkv"
    }))])
    .await;
    let res = e
        .call(
            "update_settings",
            json!({"section": "naming", "settings": {"file_pattern": "{title}"}}),
        )
        .await;
    assert_eq!(e.body(0).await.unwrap(), json!({"file_pattern": "{title}"}));
    assert_eq!(parsed(&res)["example"], "Dune.mkv");
}

fn current_release_gate() -> Value {
    json!({"release_gate": "released", "gate_delay_days": 0, "bulk_search_respects_gate": true})
}

#[tokio::test]
async fn release_gate_reads_merges_the_given_fields_and_puts_the_whole_section() {
    let e = env(register).await;
    e.script(vec![ok(current_release_gate()), ok(json!({}))])
        .await;
    e.call(
        "update_settings",
        json!({"section": "release_gate", "settings": {"gate_delay_days": 7}}),
    )
    .await;
    assert_eq!(e.method(0).await, "GET");
    assert_eq!(e.url(0).await, "/api/v1/settings/release-gate");
    assert_eq!(e.method(1).await, "PUT");
    assert_eq!(e.url(1).await, "/api/v1/settings/release-gate");
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"release_gate": "released", "gate_delay_days": 7, "bulk_search_respects_gate": true})
    );
}

#[tokio::test]
async fn release_gate_lets_a_false_flag_win_over_the_stored_true() {
    let e = env(register).await;
    e.script(vec![ok(current_release_gate()), ok(json!({}))])
        .await;
    e.call(
        "update_settings",
        json!({"section": "release_gate", "settings": {"bulk_search_respects_gate": false}}),
    )
    .await;
    let body = e.body(1).await.unwrap();
    assert_eq!(body["bulk_search_respects_gate"], false);
    assert_eq!(body["release_gate"], "released");
}

#[tokio::test]
async fn downloader_keeps_every_stored_field_and_drops_the_read_only_downloads_sync() {
    let e = env(register).await;
    let current = json!({
        "stalled_after_hours": 6,
        "stalled_act_hours": 24,
        "remove_failed": true,
        "fail_dangerous": true,
        "replace_vanished": true,
        "grab_spacing_seconds": 2,
        "try_next_downloader": true,
        "remove_delete_files": true,
        "remove_turn_down": false,
        "remove_search_again": true,
        "downloads_sync": "on",
        "downloads_sab_outside": true,
        "downloads_auto_add": false,
        "dead_metadata_minutes": 0,
        "crawl_kbps": 0,
        "crawl_hours": 0
    });
    e.script(vec![ok(current.clone()), ok(current.clone())])
        .await;
    e.call(
        "update_settings",
        json!({"section": "downloader", "settings": {"stalled_after_hours": 12, "downloads_sync": "off"}}),
    )
    .await;
    let mut expected = current.as_object().unwrap().clone();
    expected.shift_remove("downloads_sync");
    expected.insert("stalled_after_hours".into(), json!(12));
    assert_eq!(e.url(1).await, "/api/v1/settings/downloaders");
    assert_eq!(e.body(1).await.unwrap(), Value::Object(expected));
}

#[tokio::test]
async fn health_drops_the_read_only_update_check_default() {
    let e = env(register).await;
    let current = json!({
        "every_minutes": 5,
        "flap_guard": 2,
        "low_space_mb": 1024,
        "update_check_url": "",
        "update_check_local": false,
        "update_prerelease": false,
        "update_check_every_days": 1,
        "update_check_default": "https://api.example.test/releases/latest"
    });
    e.script(vec![ok(current.clone()), ok(current)]).await;
    e.call(
        "update_settings",
        json!({"section": "health", "settings": {"low_space_mb": 4096}}),
    )
    .await;
    let body = e.body(1).await.unwrap();
    assert_eq!(e.url(1).await, "/api/v1/settings/health");
    assert_eq!(
        body,
        json!({
            "every_minutes": 5,
            "flap_guard": 2,
            "low_space_mb": 4096,
            "update_check_url": "",
            "update_check_local": false,
            "update_prerelease": false,
            "update_check_every_days": 1
        })
    );
    assert!(body.get("update_check_default").is_none());
}

#[tokio::test]
async fn side_files_replaces_the_type_list_with_the_one_given() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"on": false, "types": ["srt"]})),
        ok(json!({"on": true, "types": ["srt", "ass"]})),
    ])
    .await;
    let res = e
        .call(
            "update_settings",
            json!({"section": "side_files", "settings": {"on": true, "types": ["srt", "ass"]}}),
        )
        .await;
    assert_eq!(e.url(1).await, "/api/v1/settings/side-files");
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"on": true, "types": ["srt", "ass"]})
    );
    assert_eq!(parsed(&res), json!({"on": true, "types": ["srt", "ass"]}));
}

#[tokio::test]
async fn does_not_put_when_the_read_fails() {
    let e = env(register).await;
    e.script(vec![error(500, &json!({"error": "broken"}).to_string())])
        .await;
    let res = e
        .call(
            "update_settings",
            json!({"section": "side_files", "settings": {"on": true}}),
        )
        .await;
    assert!(res.is_error);
    assert!(res.text.contains("broken"));
    assert_eq!(e.requests().await.len(), 1);
}

#[tokio::test]
async fn merging_keeps_the_stored_key_order_and_appends_new_keys() {
    let e = env(register).await;
    e.script(vec![ok(json!({"b": 1, "a": 2})), ok(json!({}))])
        .await;
    e.call(
        "update_settings",
        json!({"section": "health", "settings": {"c": 3, "a": 9}}),
    )
    .await;
    assert_eq!(
        body_text(&e.body(1).await.unwrap()),
        r#"{"b":1,"a":9,"c":3}"#
    );
}

#[tokio::test]
async fn merging_spreads_whatever_the_read_returned() {
    for (current, expected) in [
        (ok(json!(null)), r#"{"x":1}"#),
        (ok(json!(5)), r#"{"x":1}"#),
        (ok(json!(true)), r#"{"x":1}"#),
        (ok(json!("ab")), r#"{"0":"a","1":"b","x":1}"#),
        (ok(json!([7, 8])), r#"{"0":7,"1":8,"x":1}"#),
        (ok(json!([])), r#"{"x":1}"#),
        (text("hi"), r#"{"0":"h","1":"i","x":1}"#),
        (
            ok(json!({"downloads_sync": "on", "keep": 1})),
            r#"{"keep":1,"x":1}"#,
        ),
    ] {
        let e = env(register).await;
        e.script(vec![current, ok(json!({}))]).await;
        e.call(
            "update_settings",
            json!({"section": "downloader", "settings": {"x": 1}}),
        )
        .await;
        assert_eq!(body_text(&e.body(1).await.unwrap()), expected);
    }
}

#[tokio::test]
async fn merging_drops_the_read_only_keys_even_when_they_were_sent() {
    let e = env(register).await;
    e.script(vec![ok(json!({"a": 1})), ok(json!({}))]).await;
    e.call(
        "update_settings",
        json!({"section": "downloader", "settings": {"downloads_sync": "off", "b": 2}}),
    )
    .await;
    assert_eq!(body_text(&e.body(1).await.unwrap()), r#"{"a":1,"b":2}"#);
}

#[tokio::test]
async fn integer_like_keys_go_first_in_the_body() {
    let e = env(register).await;
    e.script(vec![ok(json!({}))]).await;
    e.call(
        "update_settings",
        json!({"section": "files", "settings": {"b": 1, "2": "x", "a": 2, "1": "y"}}),
    )
    .await;
    assert_eq!(
        body_text(&e.body(0).await.unwrap()),
        r#"{"1":"y","2":"x","b":1,"a":2}"#
    );
}

#[tokio::test]
async fn a_proto_key_in_the_settings_record_is_dropped() {
    let e = env(register).await;
    e.script(vec![ok(json!({})), ok(json!({})), ok(json!({}))])
        .await;
    let args = |section: &str| {
        let settings: Value = serde_json::from_str(r#"{"__proto__":{"a":1},"b":2}"#).unwrap();
        json!({"section": section, "settings": settings})
    };
    e.call("update_settings", args("files")).await;
    assert_eq!(body_text(&e.body(0).await.unwrap()), r#"{"b":2}"#);
    let settings: Value = serde_json::from_str(r#"{"__proto__":{"a":1},"b":2}"#).unwrap();
    e.call("preview_naming", json!({"settings": settings}))
        .await;
    assert_eq!(body_text(&e.body(1).await.unwrap()), r#"{"b":2}"#);
}

#[tokio::test]
async fn returns_the_servers_refusal_as_an_error() {
    let e = env(register).await;
    e.script(vec![error(
        400,
        &json!({"error": "feed_check_minutes is 0 (off) or 10 to 120"}).to_string(),
    )])
    .await;
    let res = e
        .call(
            "update_settings",
            json!({"section": "search", "settings": {"feed_check_minutes": 3}}),
        )
        .await;
    assert!(res.is_error);
    assert!(res
        .text
        .contains("feed_check_minutes is 0 (off) or 10 to 120"));
}

#[tokio::test]
async fn names_the_main_fields_of_every_section_in_the_update_settings_description() {
    let e = env(register).await;
    let expected: [(&str, Vec<&str>); 12] = [
        (
            "naming",
            vec!["file_pattern", "episode_pattern", "track_pattern"],
        ),
        (
            "files",
            vec!["holding_days", "min_free_mb", "look_again_deleted_tracks"],
        ),
        (
            "title_defaults",
            vec!["library_folder_id", "keep_up_to_date"],
        ),
        (
            "release_gate",
            vec![
                "release_gate",
                "gate_delay_days",
                "bulk_search_respects_gate",
            ],
        ),
        (
            "search",
            vec![
                "feed_check_minutes",
                "season_pack_upgrade",
                "name_shows_audio",
            ],
        ),
        ("show", vec!["season_choice", "episode_order"]),
        ("music", vec!["album_choice", "pressing_rule"]),
        ("subtitle", vec!["pass_mark_movie", "clean"]),
        (
            "downloader",
            vec![
                "stalled_after_hours",
                "dead_metadata_minutes",
                "pack_episodes",
            ],
        ),
        ("request", vec!["movies_per_week", "pick_rules_id"]),
        ("health", vec!["every_minutes", "flap_guard"]),
        ("side_files", vec!["on", "types"]),
    ];
    let text = &e.registry.entry("update_settings").unwrap().description;
    assert!(text.contains("get_settings"));
    for (name, fields) in expected {
        let line = text
            .split('\n')
            .find(|l| l.starts_with(&format!("{name}:")))
            .unwrap_or_else(|| panic!("{name}"));
        for field in fields {
            assert!(line.contains(field), "{name} {field}");
        }
    }
}

#[tokio::test]
async fn takes_a_section_and_a_settings_object() {
    let e = env(register).await;
    let entry = e.registry.entry("update_settings").unwrap();
    let keys = |schema: &holyarrs_mcp::schema::S| -> Vec<String> {
        schema.input_schema()["properties"]
            .as_object()
            .unwrap()
            .keys()
            .cloned()
            .collect()
    };
    assert_eq!(keys(&entry.schema), vec!["section", "settings"]);
    let schema = &entry.schema;
    let valid = |v: Value| schema.parse(Some(&v)).is_ok();
    assert!(valid(json!({"section": "files", "settings": {"a": 1}})));
    assert!(!valid(json!({"section": "files", "settings": "text"})));
    assert!(!valid(json!({"section": "files"})));
    assert!(!valid(json!({"settings": {"a": 1}})));
    assert!(!valid(json!({"section": "proxy", "settings": {"a": 1}})));
    assert_eq!(
        keys(&e.registry.entry("get_settings").unwrap().schema),
        vec!["section"]
    );
}

#[tokio::test]
async fn get_settings_status_reads_what_needs_attention() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "items": [{"group": "library", "page": "/settings/library-folders", "text": "x", "severity": "warning"}],
        "unset": {},
        "known": [],
        "metadata_up": true
    }))])
    .await;
    let res = e.call("get_settings_status", json!({})).await;
    assert_eq!(e.method(0).await, "GET");
    assert_eq!(e.url(0).await, "/api/v1/settings/status");
    assert_eq!(parsed(&res)["items"][0]["severity"], "warning");
}

#[tokio::test]
async fn preview_naming_posts_the_unsaved_settings_to_the_example_route() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "example": "Dune [2024].mkv",
        "example_folder": "Dune (2024)",
        "example_episodes": {},
        "example_music": {}
    }))])
    .await;
    let res = e
        .call(
            "preview_naming",
            json!({"settings": {"file_pattern": "{title} [{year}]", "colon": "dash"}}),
        )
        .await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/settings/naming/example");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"file_pattern": "{title} [{year}]", "colon": "dash"})
    );
    assert_eq!(parsed(&res)["example"], "Dune [2024].mkv");
}

#[tokio::test]
async fn preview_naming_posts_an_empty_object_when_no_settings_are_given() {
    let e = env(register).await;
    e.script(vec![ok(json!({"example": "Dune.mkv"}))]).await;
    e.call("preview_naming", json!({})).await;
    assert_eq!(e.body(0).await.unwrap(), json!({}));
}

#[tokio::test]
async fn preview_naming_is_read_only_and_returns_the_servers_refusal_of_a_bad_pattern() {
    let e = env(register).await;
    assert_eq!(e.registry.entry("preview_naming").unwrap().ann, Ann::Read);
    e.script(vec![error(
        400,
        &json!({"error": "the file pattern must hold {title} or {sort_title}"}).to_string(),
    )])
    .await;
    let res = e
        .call(
            "preview_naming",
            json!({"settings": {"file_pattern": "nothing"}}),
        )
        .await;
    assert!(res.is_error);
    assert!(res.text.contains("must hold {title}"));
}

#[tokio::test]
async fn sync_music_settings_posts_only_the_fields_given() {
    let e = env(register).await;
    e.script(vec![ok(json!({"artists": 4})), ok(json!({"artists": 4}))])
        .await;
    let res = e.call("sync_music_settings", json!({})).await;
    assert_eq!(e.url(0).await, "/api/v1/settings/music/apply");
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.body(0).await.unwrap(), json!({}));
    assert_eq!(parsed(&res), json!({"artists": 4}));

    e.call(
        "sync_music_settings",
        json!({"title_ids": [3, 9], "monitor": false}),
    )
    .await;
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"title_ids": [3, 9], "monitor": false})
    );
}
