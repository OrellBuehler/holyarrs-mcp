mod common;
use common::*;
use holyarrs_mcp::registry::Ann;
use holyarrs_mcp::tools::system::register;
use serde_json::{json, Value};

fn checks() -> Value {
    json!({
        "checks": [{
            "id": 4,
            "key": "downloader:3",
            "kind": "downloader",
            "subject": "qBittorrent",
            "state": "error",
            "message": "Cannot reach qBittorrent",
            "since": "2026-11-27T20:00:00Z",
            "checked_at": "2026-11-27T20:05:00Z",
            "confirmed": "error"
        }],
        "sync": [],
        "worst": "error"
    })
}

fn no_content() -> Reply {
    Reply {
        status: 204,
        body: String::new(),
        content_type: Some("application/json"),
    }
}

macro_rules! reads_as_it_comes {
    ($test:ident, $name:expr, $path:expr, $body:expr) => {
        #[tokio::test]
        async fn $test() {
            let e = env(register).await;
            let body: Value = $body;
            e.script(vec![ok(body.clone())]).await;
            let res = e.call($name, json!({})).await;
            assert_eq!(e.method(0).await, "GET");
            assert_eq!(e.url(0).await, $path);
            assert_eq!(parsed(&res), body);
            assert_eq!(e.registry.entry($name).unwrap().ann, Ann::Read);
        }
    };
}

reads_as_it_comes!(
    get_about_reads_the_app_about_route_as_it_comes,
    "get_about",
    "/api/v1/app/about",
    json!({"version": "1.2.3", "uptime_s": 5})
);
reads_as_it_comes!(
    get_health_reads_the_health_route_as_it_comes,
    "get_health",
    "/api/v1/health",
    json!({"ok": true, "version": "1.2.3", "sources": []})
);
reads_as_it_comes!(
    get_disk_space_reads_the_disks_route_as_it_comes,
    "get_disk_space",
    "/api/v1/health/disks",
    json!({"disks": [{"path": "/movies", "free_bytes": 10}]})
);
reads_as_it_comes!(
    get_metadata_health_reads_the_metadata_health_route_as_it_comes,
    "get_metadata_health",
    "/api/v1/metadata/health",
    json!({"up": true})
);
reads_as_it_comes!(
    get_update_status_reads_the_update_route_as_it_comes,
    "get_update_status",
    "/api/v1/app/update",
    json!({"on": true, "newer": false, "version": "1.2.3"})
);

#[tokio::test]
async fn list_health_checks_summarizes_checks_and_keeps_the_worst_state() {
    let e = env(register).await;
    e.script(vec![ok(checks())]).await;
    let res = e.call("list_health_checks", json!({})).await;
    assert_eq!(e.url(0).await, "/api/v1/health/checks");
    let body = parsed(&res);
    assert_eq!(body["worst"], "error");
    assert_eq!(body["sync"], json!([]));
    assert_eq!(
        body["checks"][0],
        json!({
            "key": "downloader:3",
            "kind": "downloader",
            "subject": "qBittorrent",
            "state": "error",
            "message": "Cannot reach qBittorrent",
            "since": "2026-11-27T20:00:00Z",
            "checked_at": "2026-11-27T20:05:00Z"
        })
    );
}

#[tokio::test]
async fn list_health_checks_detailed_returns_the_raw_checks() {
    let e = env(register).await;
    e.script(vec![ok(checks())]).await;
    let body = parsed(
        &e.call("list_health_checks", json!({"detailed": true}))
            .await,
    );
    assert_eq!(body["checks"][0]["confirmed"], "error");
}

#[tokio::test]
async fn run_health_checks_posts_without_a_body_and_summarizes() {
    let e = env(register).await;
    e.script(vec![ok(checks())]).await;
    let body = parsed(&e.call("run_health_checks", json!({})).await);
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/health/checks/run");
    assert!(e.body(0).await.is_none());
    assert!(body["checks"][0].get("confirmed").is_none());
    assert_eq!(body["checks"][0]["state"], "error");
}

#[tokio::test]
async fn run_health_checks_can_run_one_group() {
    let e = env(register).await;
    e.script(vec![ok(checks())]).await;
    e.call(
        "run_health_checks",
        json!({"only": "downloader", "detailed": true}),
    )
    .await;
    assert_eq!(e.url(0).await, "/api/v1/health/checks/run?only=downloader");
}

#[tokio::test]
async fn run_health_checks_only_accepts_the_groups_the_server_knows() {
    let e = env(register).await;
    let entry = e.registry.entry("run_health_checks").unwrap();
    for only in ["backups", "library_folder", "source", "downloader"] {
        assert!(entry.schema.parse(Some(&json!({"only": only}))).is_ok());
    }
    for only in ["all", "../x", "downloader&x=1"] {
        assert!(entry.schema.parse(Some(&json!({"only": only}))).is_err());
    }
    assert_eq!(entry.ann, Ann::Write);
}

#[tokio::test]
async fn get_health_states_trims_every_state_to_what_matters() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({
            "safe_mode": false,
            "states": [{
                "key": "stage:backups",
                "kind": "stage",
                "name": "Backups",
                "state": "running",
                "reason": "",
                "since": "2026-11-27T20:00:00Z",
                "stuck": false,
                "restarts": 0,
                "every_s": 600,
                "last_pass": "2026-11-27T20:06:00Z",
                "next_pass": "2026-11-27T20:16:00Z"
            }]
        })),
        ok(json!({"safe_mode": false, "states": [{"key": "a", "every_s": 600}]})),
    ])
    .await;
    let body = parsed(&e.call("get_health_states", json!({})).await);
    assert_eq!(e.url(0).await, "/api/v1/health/states");
    assert_eq!(body["safe_mode"], false);
    let state = &body["states"][0];
    assert_eq!(state["key"], "stage:backups");
    assert_eq!(state["state"], "running");
    assert_eq!(state["stuck"], false);
    assert!(state.get("every_s").is_none());
    assert!(state.get("next_pass").is_none());

    let raw = parsed(&e.call("get_health_states", json!({"detailed": true})).await);
    assert_eq!(raw["states"][0]["every_s"], 600);
}

#[tokio::test]
async fn get_logs_caps_the_default_limit_and_sends_the_filters() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"lines": [], "total": 0, "offset": 0, "limit": 50})),
        ok(json!({"lines": [], "total": 0, "offset": 20, "limit": 10})),
    ])
    .await;
    e.call("get_logs", json!({})).await;
    assert_eq!(e.url(0).await, "/api/v1/logs?limit=50");

    e.call(
        "get_logs",
        json!({
            "level": "error",
            "q": "disk full",
            "from": "2026-11-01",
            "to": "2026-11-27T12:00:00Z",
            "offset": 20,
            "limit": 10
        }),
    )
    .await;
    assert_eq!(
        e.url(1).await,
        "/api/v1/logs?level=error&q=disk+full&from=2026-11-01&to=2026-11-27T12%3A00%3A00Z&offset=20&limit=10"
    );
}

#[tokio::test]
async fn get_logs_returns_the_lines_and_explains_the_admin_scope() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "lines": [{"at": "2026-11-27T20:00:00Z", "level": "error", "text": "boom"}],
        "total": 1,
        "offset": 0,
        "limit": 50
    }))])
    .await;
    let body = parsed(&e.call("get_logs", json!({})).await);
    assert_eq!(
        body["lines"][0],
        json!({"at": "2026-11-27T20:00:00Z", "level": "error", "text": "boom"})
    );
    assert!(e
        .registry
        .entry("get_logs")
        .unwrap()
        .description
        .contains("admin scope"));
}

#[tokio::test]
async fn get_logs_surfaces_the_403_for_a_key_without_the_admin_scope() {
    let e = env(register).await;
    e.script(vec![error(
        403,
        r#"{"error":"this API key's scope does not cover this route; make a key with the admin scope"}"#,
    )])
    .await;
    let res = e.call("get_logs", json!({})).await;
    assert!(res.is_error);
    assert!(res.text.contains("403"));
    assert!(res.text.contains("admin scope"));
}

#[tokio::test]
async fn get_logs_validates_its_filters() {
    let e = env(register).await;
    let schema = &e.registry.entry("get_logs").unwrap().schema;
    let valid = |v: Value| schema.parse(Some(&v)).is_ok();
    assert!(valid(json!({"level": "warning", "limit": 200})));
    assert!(valid(json!({"from": "2026-11-01T10:00:00.5+02:00"})));
    assert!(!valid(json!({"level": "debug"})));
    assert!(!valid(json!({"limit": 201})));
    assert!(!valid(json!({"limit": 0})));
    assert!(!valid(json!({"offset": -1})));
    assert!(!valid(json!({"from": "yesterday"})));
    assert!(!valid(json!({"q": "x".repeat(201)})));
}

#[tokio::test]
async fn get_logs_date_pattern_follows_the_javascript_regex() {
    let e = env(register).await;
    let schema = &e.registry.entry("get_logs").unwrap().schema;
    let accepted = [
        "2026-11-01",
        "2026-11-01T10:00:00Z",
        "2026-11-01T10:00:00.5+02:00",
        "2026-11-01T10:00:00-02:00",
        "2026-11-01T1Z",
        "2026-11-01T:Z",
        "2026-11-01T1:2:3.4.5Z",
        "2026-11-01T..Z",
        "2026-11-01T1+00:00",
        "9999-99-99T99:99:99.99999Z",
    ];
    let rejected = [
        "",
        "yesterday",
        "2026-11-01T",
        "2026-11-01TZ",
        "2026-11-01T10:00:00",
        "2026-11-01T10:00:00+0200",
        "2026-11-01T10:00:00+02:0",
        "2026-11-01\n",
        "2026-11-01T10:00:00Z\n",
        "2026-11-01T10:00:00+02:00\n",
        " 2026-11-01",
        "2026-11-01 ",
        "2026-11-01T1Z ",
        "\u{662}026-11-01",
        "\u{ff12}026-11-01",
        "2026-11-01T\u{ff11}0:00Z",
        "2026-1-01",
        "2026-11-011",
        "20261101",
        "2026-11-01t10:00:00Z",
        "2026-11-01T10:00:00z",
        "2026-11-01T10:00:00ZZ",
        "2026-11-01T10:00:00+02:00Z",
        "2026-11-01T1,2Z",
        "2026-11-01T1-0a:00",
        "2026-11-01T1:+00:00Z",
    ];
    for text in accepted {
        for key in ["from", "to"] {
            assert!(
                schema.parse(Some(&json!({key: text}))).is_ok(),
                "{key} {text:?}"
            );
        }
    }
    for text in rejected {
        for key in ["from", "to"] {
            let err = schema.parse(Some(&json!({key: text}))).unwrap_err();
            assert_eq!(
                err,
                format!(
                    "Invalid string: must match pattern /^\\d{{4}}-\\d{{2}}-\\d{{2}}(T[\\d:.]+(Z|[+-]\\d{{2}}:\\d{{2}}))?$/ at {key}"
                ),
                "{key} {text:?}"
            );
        }
    }
}

#[tokio::test]
async fn list_parts_drops_the_screen_map_and_stage_list_unless_detailed() {
    let e = env(register).await;
    let data = json!({
        "parts": [{"part": "movies", "name": "Movies", "on": true, "state": "running"}],
        "screens": {"/library": "media"},
        "safe_mode": false,
        "safe_screens": [],
        "stages": ["backups"]
    });
    e.script(vec![ok(data.clone()), ok(data.clone())]).await;
    let res = e.call("list_parts", json!({})).await;
    assert_eq!(e.url(0).await, "/api/v1/parts");
    assert_eq!(
        res.text,
        r#"{"safe_mode":false,"parts":[{"part":"movies","name":"Movies","on":true,"state":"running"}]}"#
    );
    assert_eq!(
        parsed(&e.call("list_parts", json!({"detailed": true})).await),
        data
    );
}

#[tokio::test]
async fn list_parts_follows_javascript_destructuring_for_odd_replies() {
    for (reply, expected) in [
        (
            ok(json!(null)),
            "TypeError: Cannot destructure property 'parts' of 'data' as it is null.",
        ),
        (ok(json!("abc")), "{}"),
        (ok(json!(5)), "{}"),
        (ok(json!([1])), "{}"),
        (
            ok(json!({"parts": null, "safe_mode": null})),
            r#"{"safe_mode":null,"parts":null}"#,
        ),
        (ok(json!({"parts": 0})), r#"{"parts":0}"#),
        (text("hello"), "{}"),
    ] {
        let e = env(register).await;
        e.script(vec![reply]).await;
        let res = e.call("list_parts", json!({})).await;
        assert_eq!(res.text, expected);
    }
}

#[tokio::test]
async fn list_parts_detailed_returns_even_a_null_reply() {
    let e = env(register).await;
    e.script(vec![ok(json!(null))]).await;
    let res = e.call("list_parts", json!({"detailed": true})).await;
    assert!(!res.is_error);
    assert_eq!(res.text, "null");
}

#[tokio::test]
async fn list_health_checks_leaves_odd_replies_alone() {
    for (reply, expected) in [
        (ok(json!(null)), "null"),
        (ok(json!("x")), "x"),
        (ok(json!({"checks": "x"})), r#"{"checks":"x"}"#),
        (ok(json!({"checks": null})), r#"{"checks":null}"#),
        (
            ok(json!({"checks": [null, 1, "a", [], {"key": 1, "extra": 2}]})),
            r#"{"checks":[{},{},{},{},{"key":1}]}"#,
        ),
    ] {
        let e = env(register).await;
        e.script(vec![reply]).await;
        let res = e.call("list_health_checks", json!({})).await;
        assert_eq!(res.text, expected);
    }
}

#[tokio::test]
async fn list_messages_passes_the_limit() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"messages": [{"id": 1, "kind": "ready", "text": "Alien is ready"}], "unread": 1})),
        ok(json!({"messages": [], "unread": 0})),
    ])
    .await;
    let body = parsed(&e.call("list_messages", json!({"limit": 5})).await);
    assert_eq!(e.url(0).await, "/api/v1/messages?limit=5");
    assert_eq!(body["unread"], 1);

    e.call("list_messages", json!({})).await;
    assert_eq!(e.url(1).await, "/api/v1/messages");
}

#[tokio::test]
async fn mark_messages_read_posts_without_a_body_and_treats_204_as_success() {
    let e = env(register).await;
    e.script(vec![no_content()]).await;
    let res = e.call("mark_messages_read", json!({})).await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/messages/read");
    assert!(e.body(0).await.is_none());
    assert_eq!(parsed(&res), json!({"success": true}));
    assert_eq!(
        e.registry.entry("mark_messages_read").unwrap().ann,
        Ann::Update
    );
}

#[tokio::test]
async fn offers_no_control_over_the_app_its_parts_or_updates() {
    let e = env(register).await;
    let mut names = e.registry.names();
    names.sort();
    assert_eq!(
        names,
        vec![
            "get_about",
            "get_disk_space",
            "get_health",
            "get_health_states",
            "get_logs",
            "get_metadata_health",
            "get_update_status",
            "list_health_checks",
            "list_messages",
            "list_parts",
            "mark_messages_read",
            "run_health_checks",
        ]
    );
}
