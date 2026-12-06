mod common;
use common::*;
use holyarrs_mcp::registry::Ann;
use holyarrs_mcp::tools::cleanup::register;
use serde_json::{json, Value};

fn rule() -> Value {
    json!({
        "id": 3,
        "name": "Watched movies",
        "kind": "movie",
        "library_folder_id": null,
        "conditions": {"last_watched_days": 90},
        "grace_days": 14,
        "never_add": false,
        "plex_label": true,
        "state": "preview",
        "previewed_at": "2026-12-04T10:00:00Z"
    })
}

fn no_content() -> Reply {
    Reply {
        status: 204,
        body: String::new(),
        content_type: None,
    }
}

fn parses(e: &Env, tool: &str, input: Value) -> bool {
    e.registry
        .entry(tool)
        .unwrap()
        .schema
        .parse(Some(&input))
        .is_ok()
}

async fn raw_body(e: &Env, index: usize) -> String {
    String::from_utf8(e.requests().await[index].body.clone()).unwrap()
}

#[tokio::test]
async fn list_cleanup_rules_returns_the_rules_people_and_watch_history_flag() {
    let e = env(register).await;
    let data = json!({
        "rules": [rule()],
        "watch_history": true,
        "people": [{"key": "1:7", "name": "Ana"}]
    });
    e.script(vec![ok(data.clone())]).await;
    let res = e.call("list_cleanup_rules", json!({})).await;
    assert_eq!(e.url(0).await, "/api/v1/library/cleanup-rules");
    assert_eq!(parsed(&res), data);
}

#[tokio::test]
async fn create_cleanup_rule_posts_the_rule_without_a_state() {
    let e = env(register).await;
    e.script(vec![Reply {
        status: 201,
        body: rule().to_string(),
        content_type: Some("application/json"),
    }])
    .await;
    e.call(
        "create_cleanup_rule",
        json!({
            "name": "Watched movies",
            "kind": "movie",
            "conditions": {"last_watched_days": 90},
            "grace_days": 14
        }),
    )
    .await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/library/cleanup-rules");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({
            "name": "Watched movies",
            "kind": "movie",
            "conditions": {"last_watched_days": 90},
            "grace_days": 14
        })
    );
    let schema = e
        .registry
        .entry("create_cleanup_rule")
        .unwrap()
        .schema
        .input_schema();
    assert!(!schema["properties"]
        .as_object()
        .unwrap()
        .contains_key("state"));
}

#[tokio::test]
async fn update_cleanup_rule_reads_the_rule_and_puts_it_back_whole_with_the_changes() {
    let e = env(register).await;
    let mut other = rule();
    other["id"] = json!(2);
    e.script(vec![
        ok(json!({"rules": [other, rule()]})),
        ok(json!({
            "id": 3,
            "name": "Watched movies",
            "kind": "movie",
            "library_folder_id": null,
            "conditions": {"last_watched_days": 90},
            "grace_days": 14,
            "never_add": false,
            "plex_label": true,
            "state": "on",
            "previewed_at": "2026-12-04T10:00:00Z"
        })),
    ])
    .await;
    let res = e
        .call(
            "update_cleanup_rule",
            json!({"id": 3, "state": "on", "grace_days": 7}),
        )
        .await;
    assert_eq!(e.method(0).await, "GET");
    assert_eq!(e.method(1).await, "PUT");
    assert_eq!(e.url(1).await, "/api/v1/library/cleanup-rules/3");
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({
            "name": "Watched movies",
            "kind": "movie",
            "library_folder_id": null,
            "conditions": {"last_watched_days": 90},
            "grace_days": 7,
            "never_add": false,
            "plex_label": true,
            "state": "on"
        })
    );
    assert_eq!(parsed(&res)["state"], "on");
}

#[tokio::test]
async fn update_cleanup_rule_stops_at_an_unknown_rule_and_passes_on_a_refusal() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"rules": []})),
        ok(json!({"rules": [rule()]})),
        error(409, r#"{"error":"preview the rule first"}"#),
    ])
    .await;
    let missing = e
        .call("update_cleanup_rule", json!({"id": 3, "state": "off"}))
        .await;
    assert!(missing.is_error);
    assert_eq!(missing.text, "Error: no clean-up rule 3");
    assert_eq!(e.requests().await.len(), 1);

    let refused = e
        .call("update_cleanup_rule", json!({"id": 3, "state": "on"}))
        .await;
    assert!(refused.is_error);
    assert!(refused.text.contains("preview the rule first"));
}

#[tokio::test]
async fn delete_cleanup_rule_deletes_by_id() {
    let e = env(register).await;
    e.script(vec![no_content()]).await;
    let res = e.call("delete_cleanup_rule", json!({"id": 3})).await;
    assert_eq!(e.method(0).await, "DELETE");
    assert_eq!(e.url(0).await, "/api/v1/library/cleanup-rules/3");
    assert_eq!(parsed(&res), json!({"success": true}));
}

#[tokio::test]
async fn preview_cleanup_rule_previews_a_saved_rule_and_drops_the_delete_plans() {
    let e = env(register).await;
    let preview = json!({
        "matches": [{"title_id": 7, "name": "Dune", "bytes": 9, "why": ["watched"], "plan": {"files": [1]}}],
        "skipped": [{"title_id": 8, "name": "Heat", "skip": "marked Keep", "plan": {"files": [2]}}],
        "bytes": 9,
        "folder_titles": 40,
        "too_wide": false,
        "watch_history": true
    });
    e.script(vec![ok(preview.clone()), ok(preview)]).await;
    let body = parsed(&e.call("preview_cleanup_rule", json!({"id": 3})).await);
    assert_eq!(e.method(0).await, "GET");
    assert_eq!(e.url(0).await, "/api/v1/library/cleanup-rules/3/preview");
    assert_eq!(
        body["matches"][0],
        json!({"title_id": 7, "name": "Dune", "bytes": 9, "why": ["watched"]})
    );
    assert!(body["skipped"][0].get("plan").is_none());
    assert_eq!(body["folder_titles"], 40);

    let full = parsed(
        &e.call("preview_cleanup_rule", json!({"id": 3, "detailed": true}))
            .await,
    );
    assert_eq!(full["matches"][0]["plan"], json!({"files": [1]}));
}

#[tokio::test]
async fn preview_cleanup_rule_posts_an_unsaved_rule_and_needs_exactly_one_of_id_and_rule() {
    let e = env(register).await;
    e.script(vec![ok(json!({"matches": [], "skipped": []}))])
        .await;
    let rule = json!({"name": "Old", "kind": "show", "conditions": {"added_unwatched_days": 365}});
    e.call("preview_cleanup_rule", json!({"rule": rule})).await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/library/cleanup-rules/preview");
    assert_eq!(e.body(0).await.unwrap(), rule);

    for args in [json!({}), json!({"id": 3, "rule": rule})] {
        let res = e.call("preview_cleanup_rule", args).await;
        assert!(res.is_error);
        assert_eq!(res.text, "Error: send either id or rule");
    }
    assert_eq!(e.requests().await.len(), 1);
}

#[tokio::test]
async fn list_leaving_soon_and_the_keep_mark_use_their_routes() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"titles": [{"id": 7, "leaves_at": "2026-12-20"}]})),
        ok(json!({"keep": false, "leaves_at": null})),
        ok(json!({"keep": true})),
    ])
    .await;
    e.call("list_leaving_soon", json!({})).await;
    assert_eq!(e.url(0).await, "/api/v1/library/leaving-soon");

    e.call("get_title_keep", json!({"id": 7})).await;
    assert_eq!(e.url(1).await, "/api/v1/titles/7/keep");
    assert_eq!(e.method(1).await, "GET");

    let res = e
        .call("set_title_keep", json!({"id": 7, "keep": true}))
        .await;
    assert_eq!(e.method(2).await, "PUT");
    assert_eq!(e.url(2).await, "/api/v1/titles/7/keep");
    assert_eq!(e.body(2).await.unwrap(), json!({"keep": true}));
    assert_eq!(parsed(&res), json!({"keep": true}));
}

#[tokio::test]
async fn validates_rules_like_the_server_and_annotates_by_prefix() {
    let e = env(register).await;
    let rule = json!({"name": "r", "kind": "movie", "conditions": {"last_watched_days": 30}});
    let with = |key: &str, value: Value| {
        let mut v = rule.clone();
        v[key] = value;
        v
    };
    assert!(parses(&e, "create_cleanup_rule", rule.clone()));
    assert!(!parses(
        &e,
        "create_cleanup_rule",
        with("kind", json!("artist"))
    ));
    assert!(!parses(
        &e,
        "create_cleanup_rule",
        with("grace_days", json!(366))
    ));
    assert!(!parses(
        &e,
        "create_cleanup_rule",
        with("conditions", json!({"last_watched_days": 3651}))
    ));
    assert!(parses(&e, "update_cleanup_rule", json!({"id": 3})));
    assert!(!parses(
        &e,
        "update_cleanup_rule",
        json!({"id": 3, "state": "running"})
    ));
    assert!(!parses(&e, "set_title_keep", json!({"id": 7})));
    let ann = |name: &str| e.registry.entry(name).unwrap().ann;
    for name in [
        "list_cleanup_rules",
        "preview_cleanup_rule",
        "list_leaving_soon",
    ] {
        assert_eq!(ann(name), Ann::Read, "{name}");
    }
    assert_eq!(ann("delete_cleanup_rule"), Ann::Delete);
    assert_eq!(ann("set_title_keep"), Ann::Update);
    assert_eq!(ann("create_cleanup_rule"), Ann::Write);
    assert_eq!(ann("update_cleanup_rule"), Ann::Update);
}

#[tokio::test]
async fn rule_fields_are_checked_at_their_boundaries() {
    let e = env(register).await;
    let base = json!({"name": "r", "kind": "show", "conditions": {}});
    let with = |key: &str, value: Value| {
        let mut v = base.clone();
        v[key] = value;
        v
    };
    assert!(parses(&e, "create_cleanup_rule", base.clone()));
    assert!(parses(
        &e,
        "create_cleanup_rule",
        with("name", json!("x".repeat(100)))
    ));
    assert!(!parses(
        &e,
        "create_cleanup_rule",
        with("name", json!("x".repeat(101)))
    ));
    assert!(!parses(&e, "create_cleanup_rule", with("name", json!(""))));
    assert!(parses(
        &e,
        "create_cleanup_rule",
        with("grace_days", json!(365))
    ));
    assert!(parses(
        &e,
        "create_cleanup_rule",
        with("grace_days", json!(0))
    ));
    assert!(!parses(
        &e,
        "create_cleanup_rule",
        with("grace_days", json!(-1))
    ));
    assert!(parses(
        &e,
        "create_cleanup_rule",
        with("library_folder_id", json!(null))
    ));
    assert!(parses(
        &e,
        "create_cleanup_rule",
        with("library_folder_id", json!(4))
    ));
    assert!(!parses(
        &e,
        "create_cleanup_rule",
        with("library_folder_id", json!(0))
    ));
    assert!(!parses(
        &e,
        "create_cleanup_rule",
        with("never_add", json!(null))
    ));
    assert!(!parses(
        &e,
        "create_cleanup_rule",
        with("conditions", json!(null))
    ));
    assert!(!parses(
        &e,
        "create_cleanup_rule",
        with("conditions", json!([]))
    ));
    assert!(parses(
        &e,
        "create_cleanup_rule",
        with(
            "conditions",
            json!({"finished_by": {"people": [], "days": 3650}, "asked_by": [1]})
        )
    ));
    assert!(!parses(
        &e,
        "create_cleanup_rule",
        with("conditions", json!({"finished_by": {"people": []}}))
    ));
    assert!(!parses(
        &e,
        "create_cleanup_rule",
        with(
            "conditions",
            json!({"finished_by": {"people": [1], "days": 1}})
        )
    ));
    assert!(!parses(
        &e,
        "create_cleanup_rule",
        with("conditions", json!({"asked_by": [0]}))
    ));
    assert!(!parses(&e, "preview_cleanup_rule", json!({"rule": null})));
    assert!(!parses(
        &e,
        "preview_cleanup_rule",
        json!({"rule": {"name": "", "kind": "x"}})
    ));
    assert!(!parses(
        &e,
        "update_cleanup_rule",
        json!({"id": 3, "name": null})
    ));
    assert!(parses(
        &e,
        "update_cleanup_rule",
        json!({"id": 3, "library_folder_id": null})
    ));
    assert!(!parses(&e, "update_cleanup_rule", json!({"name": "x"})));
}

#[tokio::test]
async fn create_cleanup_rule_posts_the_fields_in_schema_order_and_strips_unknown_keys() {
    let e = env(register).await;
    e.script(vec![ok(json!({})), ok(json!({}))]).await;
    e.call(
        "create_cleanup_rule",
        json!({
            "plex_label": true,
            "grace_days": 1,
            "never_add": false,
            "library_folder_id": 4,
            "conditions": {
                "asked_by": [1, 2],
                "added_unwatched_days": 5,
                "last_watched_days": 6,
                "finished_by": {"days": 3, "people": ["1:7"], "q": 1},
                "zzz": 1
            },
            "kind": "show",
            "name": "n",
            "extra": 1
        }),
    )
    .await;
    assert_eq!(
        raw_body(&e, 0).await,
        r#"{"name":"n","kind":"show","conditions":{"finished_by":{"people":["1:7"],"days":3},"last_watched_days":6,"added_unwatched_days":5,"asked_by":[1,2]},"library_folder_id":4,"grace_days":1,"never_add":false,"plex_label":true}"#
    );
    e.call(
        "create_cleanup_rule",
        json!({"name": "n", "kind": "show", "conditions": {}, "library_folder_id": null}),
    )
    .await;
    assert_eq!(
        raw_body(&e, 1).await,
        r#"{"name":"n","kind":"show","conditions":{},"library_folder_id":null}"#
    );
}

#[tokio::test]
async fn update_cleanup_rule_keeps_the_rule_key_order_and_appends_new_keys() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"rules": [{"previewed_at": "x", "id": 3, "state": "on", "kind": "show", "extra": 1}]})),
        ok(json!({})),
        ok(json!({"rules": [{
            "state": "on", "plex_label": false, "id": 3, "never_add": null, "grace_days": 0,
            "conditions": {"b": 1}, "library_folder_id": 5, "kind": "show", "name": "a", "previewed_at": "x"
        }]})),
        ok(json!({})),
    ])
    .await;
    e.call(
        "update_cleanup_rule",
        json!({
            "id": 3,
            "state": "off",
            "plex_label": true,
            "never_add": false,
            "grace_days": 2,
            "library_folder_id": null,
            "conditions": {"asked_by": [1]},
            "kind": "movie",
            "name": "nm"
        }),
    )
    .await;
    assert_eq!(
        raw_body(&e, 1).await,
        r#"{"kind":"movie","state":"off","name":"nm","conditions":{"asked_by":[1]},"library_folder_id":null,"grace_days":2,"never_add":false,"plex_label":true}"#
    );
    e.call("update_cleanup_rule", json!({"id": 3, "name": "z"}))
        .await;
    assert_eq!(
        raw_body(&e, 3).await,
        r#"{"name":"z","kind":"show","library_folder_id":5,"conditions":{"b":1},"grace_days":0,"never_add":null,"plex_label":false,"state":"on"}"#
    );
}

#[tokio::test]
async fn update_cleanup_rule_searches_only_up_to_the_match() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"rules": [{"id": 2}, rule(), null]})),
        ok(json!({})),
        ok(json!({"rules": [{"id": 2}, null, rule()]})),
    ])
    .await;
    let res = e
        .call("update_cleanup_rule", json!({"id": 3, "name": "z"}))
        .await;
    assert!(!res.is_error);
    assert_eq!(
        raw_body(&e, 1).await,
        r#"{"name":"z","kind":"movie","library_folder_id":null,"conditions":{"last_watched_days":90},"grace_days":14,"never_add":false,"plex_label":true,"state":"preview"}"#
    );
    let res = e
        .call("update_cleanup_rule", json!({"id": 3, "name": "z"}))
        .await;
    assert!(res.is_error);
    assert_eq!(
        res.text,
        "TypeError: Cannot read properties of null (reading 'id')"
    );
    assert_eq!(e.requests().await.len(), 3);
}

#[tokio::test]
async fn update_cleanup_rule_matches_ids_strictly_and_tolerates_odd_upstream_data() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"rules": [5, "x", [1], {}, true, {"id": "3"}, {"id": null}, {"id": 3.5}]})),
        Reply {
            status: 200,
            body: r#"{"rules":[{"id":3.0}]}"#.into(),
            content_type: Some("application/json"),
        },
        ok(json!({})),
        ok(json!(null)),
        text("txt"),
        ok(json!({"rules": {"a": rule()}})),
        ok(json!({"rules": null})),
        ok(json!([rule()])),
    ])
    .await;
    let res = e
        .call("update_cleanup_rule", json!({"id": 3, "name": "z"}))
        .await;
    assert_eq!(res.text, "Error: no clean-up rule 3");
    let res = e
        .call("update_cleanup_rule", json!({"id": 3, "name": "z"}))
        .await;
    assert!(!res.is_error);
    assert_eq!(raw_body(&e, 2).await, r#"{"name":"z"}"#);
    for _ in 0..5 {
        let res = e.call("update_cleanup_rule", json!({"id": 3})).await;
        assert!(res.is_error);
        assert_eq!(res.text, "Error: no clean-up rule 3");
    }
}

#[tokio::test]
async fn update_cleanup_rule_replaces_conditions_whole_and_sends_null_folders() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"rules": [rule()]})),
        ok(json!({})),
        ok(json!({"rules": [rule()]})),
        ok(json!({})),
    ])
    .await;
    e.call(
        "update_cleanup_rule",
        json!({"id": 3, "conditions": {"zzz": 1, "added_unwatched_days": 4, "finished_by": {"days": 1, "people": ["x"], "q": 1}}}),
    )
    .await;
    assert_eq!(
        e.body(1).await.unwrap()["conditions"],
        json!({"finished_by": {"people": ["x"], "days": 1}, "added_unwatched_days": 4})
    );
    e.call(
        "update_cleanup_rule",
        json!({"id": 3, "library_folder_id": null}),
    )
    .await;
    assert_eq!(e.body(3).await.unwrap()["library_folder_id"], json!(null));
}

#[tokio::test]
async fn preview_cleanup_rule_reports_null_entries_like_javascript() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"matches": [{"a": 1}, null], "skipped": [null]})),
        ok(json!({"matches": [{"a": 1}], "skipped": [{"b": 1}, null]})),
        ok(json!({"matches": [null], "skipped": [null]})),
    ])
    .await;
    for _ in 0..2 {
        let res = e.call("preview_cleanup_rule", json!({"id": 3})).await;
        assert!(res.is_error);
        assert_eq!(
            res.text,
            "TypeError: Cannot convert undefined or null to object"
        );
    }
    let res = e
        .call("preview_cleanup_rule", json!({"id": 3, "detailed": true}))
        .await;
    assert!(!res.is_error);
    assert_eq!(res.text, r#"{"matches":[null],"skipped":[null]}"#);
}

#[tokio::test]
async fn preview_cleanup_rule_maps_odd_entries_like_object_entries_and_leaves_non_arrays_alone() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({
            "matches": [{"plan": 1, "a": 1}, 5, "abc", [1, {"plan": 2}], true, {}, "", 0, false],
            "skipped": [{"plan": 1, "z": 2}],
            "bytes": 9
        })),
        ok(json!({"matches": {"plan": 1}, "skipped": "x"})),
        ok(json!(null)),
        ok(json!([1])),
        text("txt"),
    ])
    .await;
    let res = e.call("preview_cleanup_rule", json!({"id": 3})).await;
    assert_eq!(
        res.text,
        r#"{"matches":[{"a":1},{},{"0":"a","1":"b","2":"c"},{"0":1,"1":{"plan":2}},{},{},{},{},{}],"skipped":[{"z":2}],"bytes":9}"#
    );
    let res = e.call("preview_cleanup_rule", json!({"id": 3})).await;
    assert_eq!(res.text, r#"{"matches":{"plan":1},"skipped":"x"}"#);
    for expected in ["null", "[1]", "txt"] {
        let res = e.call("preview_cleanup_rule", json!({"id": 3})).await;
        assert_eq!(res.text, expected);
    }
}

#[tokio::test]
async fn preview_cleanup_rule_posts_the_rule_in_schema_order() {
    let e = env(register).await;
    e.script(vec![ok(json!({"matches": [{"plan": 1}]}))]).await;
    let res = e
        .call(
            "preview_cleanup_rule",
            json!({
                "detailed": true,
                "rule": {
                    "plex_label": true,
                    "conditions": {"asked_by": [1], "finished_by": {"days": 1, "people": []}},
                    "kind": "movie",
                    "name": "n",
                    "library_folder_id": null,
                    "extra": 1
                }
            }),
        )
        .await;
    assert_eq!(
        raw_body(&e, 0).await,
        r#"{"name":"n","kind":"movie","conditions":{"finished_by":{"people":[],"days":1},"asked_by":[1]},"library_folder_id":null,"plex_label":true}"#
    );
    assert_eq!(res.text, r#"{"matches":[{"plan":1}]}"#);
}

#[tokio::test]
async fn emits_the_rule_schema_for_create_update_and_preview() {
    let e = env(register).await;
    let schema = |tool: &str| e.registry.entry(tool).unwrap().schema.input_schema();
    let create = schema("create_cleanup_rule");
    assert_eq!(create["required"], json!(["name", "kind", "conditions"]));
    let update = schema("update_cleanup_rule");
    assert_eq!(update["required"], json!(["id"]));
    let names: Vec<&String> = update["properties"].as_object().unwrap().keys().collect();
    assert_eq!(
        names,
        [
            "id",
            "name",
            "kind",
            "conditions",
            "library_folder_id",
            "grace_days",
            "never_add",
            "plex_label",
            "state"
        ]
    );
    assert_eq!(
        update["properties"]["library_folder_id"]["anyOf"][1],
        json!({"type": "null"})
    );
    let preview = schema("preview_cleanup_rule");
    assert_eq!(
        preview["properties"]["rule"]["required"],
        json!(["name", "kind", "conditions"])
    );
    assert_eq!(
        preview["properties"]["rule"]["description"],
        "An unsaved rule, as in create_cleanup_rule"
    );
}

#[tokio::test]
async fn set_title_keep_and_get_title_keep_pass_replies_through() {
    let e = env(register).await;
    e.script(vec![
        error(404, &json!({"error": "no title"}).to_string()),
        Reply {
            status: 200,
            body: String::new(),
            content_type: Some("application/json"),
        },
    ])
    .await;
    let res = e
        .call("set_title_keep", json!({"id": 7, "keep": true}))
        .await;
    assert!(res.is_error);
    assert!(res.text.contains("no title"));
    let res = e
        .call("set_title_keep", json!({"id": 7, "keep": false}))
        .await;
    assert_eq!(parsed(&res), json!({"success": true}));
    assert_eq!(e.body(1).await.unwrap(), json!({"keep": false}));
    assert!(!parses(
        &e,
        "set_title_keep",
        json!({"id": 7, "keep": "yes"})
    ));
    assert!(!parses(&e, "get_title_keep", json!({"id": 0})));
}
