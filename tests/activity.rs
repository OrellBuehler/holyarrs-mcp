mod common;
use common::*;
use holyarrs_mcp::registry::Ann;
use holyarrs_mcp::tools::activity::register;
use serde_json::{json, Value};

fn hash() -> String {
    "a".repeat(64)
}

fn accepted(body: Value) -> Reply {
    Reply {
        status: 202,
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

fn event() -> Value {
    json!({
        "ID": 41,
        "CreatedAt": "2026-11-27T20:00:00Z",
        "CreatedBy": {"kind": "job", "id": 5},
        "UpdatedAt": "2026-11-27T20:00:00Z",
        "UpdatedBy": {"kind": "job", "id": 5},
        "At": "2026-11-27T19:59:00Z",
        "Actor": {"kind": "user", "id": 2},
        "Kind": "import_done",
        "TitleID": 12,
        "SlotID": 300,
        "DownloadID": 8,
        "JobID": null,
        "Summary": "Imported S01E02 The Mill",
        "Data": {"release_id": 4},
        "GroupKey": "download:8",
        "ViaPlugin": null,
        "title_name": "Severance",
        "episode": "S01E02 The Mill",
        "version": "4K",
        "actor_name": "anna"
    })
}

fn job() -> Value {
    json!({
        "ID": 13,
        "CreatedAt": "2026-11-27T20:06:09Z",
        "CreatedBy": {"kind": "system"},
        "UpdatedAt": "2026-11-27T20:06:10Z",
        "UpdatedBy": {"kind": "system"},
        "Kind": "rename_files",
        "Subject": {"type": "title", "id": 12},
        "Params": {"title_ids": [12], "plan_hash": hash()},
        "Priority": "normal",
        "State": "failed",
        "Progress": 0.5,
        "ProgressNote": "Renaming",
        "Attempt": 2,
        "MaxAttempts": 5,
        "RunAfter": "2026-11-27T20:06:09Z",
        "StartedAt": "2026-11-27T20:06:09Z",
        "EndedAt": "2026-11-27T20:06:10Z",
        "Result": {"renamed": 0},
        "Error": {"code": "plan_changed", "message": "The plan changed since the preview: preview again."},
        "AskedBy": {"kind": "user", "id": 1},
        "DedupeKey": "rename_files:12"
    })
}

fn dates() -> Value {
    json!({
        "from": "2026-11-27",
        "to": "2026-12-27",
        "titles": "all",
        "my_follows": 3,
        "people": 2,
        "dates": [
            {
                "title_id": 5,
                "name": "Dune",
                "year": 2021,
                "kind": "digital",
                "date": "2026-12-01T00:00:00Z",
                "timed": false,
                "poster": "/api/v1/artwork/d",
                "genres": ["Sci-Fi"],
                "followers": [{"id": 2, "name": "anna"}],
                "following": true
            },
            {
                "title_id": 12,
                "name": "Severance",
                "kind": "episode",
                "date": "2026-12-03T02:00:00Z",
                "timed": true,
                "air_day": "2026-12-02",
                "season": 2,
                "episode": 3,
                "episode_name": "Who Is Alive?",
                "state": "wanted",
                "keep_up_to_date": true,
                "network": "Apple TV+"
            },
            {
                "title_id": 31,
                "name": "Portishead",
                "kind": "album",
                "date": "2026-12-10T00:00:00Z",
                "timed": false,
                "album": "Third",
                "album_type": "album",
                "tracks": 11,
                "have": 4
            }
        ]
    })
}

#[tokio::test]
async fn asks_for_the_default_window_when_nothing_is_given() {
    let e = env(register).await;
    e.script(vec![ok(json!({"dates": []}))]).await;
    e.call("get_calendar", json!({})).await;
    assert_eq!(e.url(0).await, "/api/v1/calendar");
}

#[tokio::test]
async fn forwards_from_to_and_titles() {
    let e = env(register).await;
    e.script(vec![ok(json!({"dates": []}))]).await;
    e.call(
        "get_calendar",
        json!({"from": "2026-12-01", "to": "2026-12-08", "titles": "shows"}),
    )
    .await;
    assert_eq!(
        e.url(0).await,
        "/api/v1/calendar?from=2026-12-01&to=2026-12-08&titles=shows"
    );
}

#[tokio::test]
async fn summarizes_the_entries_and_keeps_the_envelope() {
    let e = env(register).await;
    e.script(vec![ok(dates())]).await;
    let body = parsed(&e.call("get_calendar", json!({})).await);
    assert_eq!(body["from"], "2026-11-27");
    assert_eq!(body["to"], "2026-12-27");
    assert_eq!(body["titles"], "all");
    assert_eq!(body["my_follows"], 3);
    assert_eq!(body["people"], 2);
    assert_eq!(body["count"], 3);
    assert_eq!(
        body["dates"][0],
        json!({
            "kind": "digital",
            "title_id": 5,
            "name": "Dune",
            "year": 2021,
            "date": "2026-12-01",
            "following": true
        })
    );
    assert_eq!(
        body["dates"][1],
        json!({
            "kind": "episode",
            "title_id": 12,
            "name": "Severance",
            "date": "2026-12-03T02:00:00Z",
            "timed": true,
            "air_day": "2026-12-02",
            "season": 2,
            "episode": 3,
            "episode_name": "Who Is Alive?",
            "state": "wanted",
            "keep_up_to_date": true
        })
    );
    assert_eq!(body["dates"][2]["album"], "Third");
    assert_eq!(body["dates"][2]["have"], 4);
    assert_eq!(body["dates"][2]["tracks"], 11);
}

#[tokio::test]
async fn only_accepts_yyyy_mm_dd_days_and_known_parts() {
    let e = env(register).await;
    assert!(parses(
        &e,
        "get_calendar",
        json!({"from": "2026-12-01", "titles": "music"})
    ));
    assert!(!parses(&e, "get_calendar", json!({"from": "12/01/2026"})));
    assert!(!parses(
        &e,
        "get_calendar",
        json!({"to": "2026-12-01T00:00:00Z"})
    ));
    assert!(!parses(&e, "get_calendar", json!({"titles": "everything"})));
}

#[tokio::test]
async fn maps_its_filters_onto_the_events_query() {
    let e = env(register).await;
    e.script(vec![ok(
        json!({"events": [], "total": 0, "limit": 20, "offset": 40}),
    )])
    .await;
    e.call(
        "get_history",
        json!({
            "title_id": 12,
            "kind": "import_*,download_failed",
            "from": "2026-11-01",
            "to": "2026-11-30",
            "limit": 20,
            "offset": 40
        }),
    )
    .await;
    assert_eq!(
        e.url(0).await,
        "/api/v1/events?title=12&kind=import_*%2Cdownload_failed&from=2026-11-01&to=2026-11-30&limit=20&offset=40"
    );
}

#[tokio::test]
async fn narrows_to_one_episode_or_album() {
    let e = env(register).await;
    e.script(vec![ok(json!({"events": []})), ok(json!({"events": []}))])
        .await;
    e.call("get_history", json!({"episode_id": 31})).await;
    assert_eq!(e.url(0).await, "/api/v1/events?episode=31");
    e.call("get_history", json!({"album_id": 8})).await;
    assert_eq!(e.url(1).await, "/api/v1/events?album=8");
}

#[tokio::test]
async fn summarizes_the_pascal_case_events_into_snake_case() {
    let e = env(register).await;
    e.script(vec![ok(
        json!({"events": [event()], "total": 120, "limit": 50, "offset": 0}),
    )])
    .await;
    let body = parsed(&e.call("get_history", json!({})).await);
    assert_eq!(e.url(0).await, "/api/v1/events");
    assert_eq!(body["total"], 120);
    assert_eq!(body["limit"], 50);
    assert_eq!(body["offset"], 0);
    assert_eq!(
        body["events"][0],
        json!({
            "id": 41,
            "at": "2026-11-27T19:59:00Z",
            "kind": "import_done",
            "summary": "Imported S01E02 The Mill",
            "title_id": 12,
            "title_name": "Severance",
            "episode": "S01E02 The Mill",
            "version": "4K",
            "download_id": 8,
            "actor": "anna"
        })
    );
}

#[tokio::test]
async fn names_the_kind_of_actor_when_no_person_did_it_and_leaves_out_empty_ids() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "events": [{
            "ID": 3,
            "At": "2026-11-27T20:06:09Z",
            "Actor": {"kind": "job", "id": 5},
            "Kind": "library_rescanned",
            "TitleID": null,
            "DownloadID": null,
            "JobID": 5,
            "Summary": "Rescanned 0 Library folders"
        }],
        "total": 1
    }))])
    .await;
    let body = parsed(&e.call("get_history", json!({})).await);
    assert_eq!(
        body["events"][0],
        json!({
            "id": 3,
            "at": "2026-11-27T20:06:09Z",
            "kind": "library_rescanned",
            "summary": "Rescanned 0 Library folders",
            "job_id": 5,
            "actor": "job"
        })
    );
}

#[tokio::test]
async fn also_reads_events_that_already_use_snake_case_keys() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "events": [{
            "id": 9,
            "at": "2026-11-27T20:00:00Z",
            "kind": "title_added",
            "title_id": 4,
            "summary": "Added"
        }]
    }))])
    .await;
    let body = parsed(&e.call("get_history", json!({})).await);
    assert_eq!(
        body["events"][0],
        json!({
            "id": 9,
            "at": "2026-11-27T20:00:00Z",
            "kind": "title_added",
            "summary": "Added",
            "title_id": 4
        })
    );
}

#[tokio::test]
async fn can_return_the_raw_events() {
    let e = env(register).await;
    e.script(vec![ok(json!({"events": [event()], "total": 1}))])
        .await;
    let body = parsed(&e.call("get_history", json!({"detailed": true})).await);
    assert_eq!(body["events"][0]["ID"], 41);
    assert_eq!(body["events"][0]["Data"], json!({"release_id": 4}));
}

#[tokio::test]
async fn lists_the_event_kinds_a_person_can_filter_by() {
    let e = env(register).await;
    let schema = e
        .registry
        .entry("get_history")
        .unwrap()
        .schema
        .input_schema();
    let description = schema["properties"]["kind"]["description"]
        .as_str()
        .unwrap();
    for k in [
        "import_*",
        "download_failed",
        "title_added",
        "needs_decision",
        "ask_*",
    ] {
        assert!(description.contains(k), "{k}");
    }
}

#[tokio::test]
async fn list_jobs_summarizes_the_pascal_case_jobs() {
    let e = env(register).await;
    e.script(vec![ok(json!({"jobs": [job()]}))]).await;
    let body = parsed(&e.call("list_jobs", json!({"limit": 10})).await);
    assert_eq!(e.url(0).await, "/api/v1/jobs?limit=10");
    assert_eq!(
        body["jobs"][0],
        json!({
            "id": 13,
            "kind": "rename_files",
            "subject": "title:12",
            "state": "failed",
            "progress": 0.5,
            "progress_note": "Renaming",
            "attempt": 2,
            "max_attempts": 5,
            "created_at": "2026-11-27T20:06:09Z",
            "started_at": "2026-11-27T20:06:09Z",
            "ended_at": "2026-11-27T20:06:10Z",
            "error": {
                "code": "plan_changed",
                "message": "The plan changed since the preview: preview again."
            },
            "by": "user"
        })
    );
}

#[tokio::test]
async fn list_jobs_leaves_out_missing_fields_and_can_return_raw_jobs() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({
            "jobs": [{
                "ID": 14,
                "Kind": "clean_releases",
                "Subject": null,
                "State": "queued",
                "Progress": 0,
                "ProgressNote": null,
                "Attempt": 0,
                "MaxAttempts": 5,
                "StartedAt": null,
                "EndedAt": null,
                "Error": null,
                "AskedBy": {"kind": "system"}
            }]
        })),
        ok(json!({"jobs": [job()]})),
    ])
    .await;
    let job_row = parsed(&e.call("list_jobs", json!({})).await)["jobs"][0].clone();
    assert_eq!(e.url(0).await, "/api/v1/jobs");
    assert_eq!(
        job_row,
        json!({
            "id": 14,
            "kind": "clean_releases",
            "state": "queued",
            "progress": 0,
            "attempt": 0,
            "max_attempts": 5,
            "by": "system"
        })
    );

    let raw = parsed(&e.call("list_jobs", json!({"detailed": true})).await);
    assert!(raw["jobs"][0].get("Params").is_some());
}

#[tokio::test]
async fn list_active_jobs_returns_what_the_server_answers() {
    let e = env(register).await;
    let active = json!({
        "jobs": [{"id": 3, "kind": "rename_files", "label": "rename files", "state": "running", "progress": 0.4}]
    });
    e.script(vec![ok(active.clone())]).await;
    let res = e.call("list_active_jobs", json!({})).await;
    assert_eq!(e.url(0).await, "/api/v1/jobs/active");
    assert_eq!(parsed(&res), active);
}

#[tokio::test]
async fn get_job_answers_one_job_in_snake_case_with_its_params_and_result() {
    let e = env(register).await;
    e.script(vec![ok(job())]).await;
    let body = parsed(&e.call("get_job", json!({"id": 13})).await);
    assert_eq!(e.url(0).await, "/api/v1/jobs/13");
    assert_eq!(body["id"], 13);
    assert_eq!(body["kind"], "rename_files");
    assert_eq!(body["state"], "failed");
    assert_eq!(body["priority"], "normal");
    assert_eq!(body["run_after"], "2026-11-27T20:06:09Z");
    assert_eq!(body["dedupe_key"], "rename_files:12");
    assert_eq!(
        body["params"],
        json!({"title_ids": [12], "plan_hash": hash()})
    );
    assert_eq!(body["result"], json!({"renamed": 0}));
    assert_eq!(body["error"]["code"], "plan_changed");
    assert_eq!(body["by"], "user");
    assert!(body.get("ID").is_none());
    assert!(body.get("created_by").is_none());
}

#[tokio::test]
async fn get_job_shortens_a_scan_plan_to_the_folders_needing_a_choice() {
    let e = env(register).await;
    let others: Vec<Value> = (0..5)
        .map(|i| json!({"tmdb_id": i.to_string(), "name": "X", "year": 2000, "score": 0.3, "poster": "p"}))
        .collect();
    e.script(vec![ok(json!({
        "ID": 9,
        "Kind": "scan_library_folder",
        "State": "done",
        "Result": {"dry_run": true, "plan": {
            "kind": "movie", "path": "/data/movies", "library_folder_id": 2, "total": 4,
            "counts": {"matched": 1, "in_library": 1, "version": 1, "unsure": 1},
            "more": false, "offset": 0, "limit": 5000,
            "folders": [
                {"folder": "Dune (2021)", "status": "matched", "videos": [{"path": "a", "size": 1}], "match": {"tmdb_id": "438631", "name": "Dune", "year": 2021, "score": 1}},
                {"folder": "Heat (1995)", "status": "in_library", "title_id": 4},
                {"folder": "Heat 4K", "status": "version", "title_id": 4},
                {"folder": "After (2023)", "status": "unsure", "why": "two fit", "videos": [{"path": "b", "size": 2}], "match": {"tmdb_id": "1", "name": "After", "year": 2023, "score": 1, "poster": "p"}, "others": others}
            ]
        }}
    }))])
    .await;
    let body = parsed(&e.call("get_job", json!({"id": 9})).await);
    let plan = &body["result"]["plan"];
    assert_eq!(body["result"]["dry_run"], true);
    assert_eq!(plan["counts"]["matched"], 1);
    assert_eq!(plan["path"], "/data/movies");
    assert!(plan.get("limit").is_none());
    assert_eq!(
        plan["folders"],
        json!([{
            "folder": "After (2023)",
            "status": "unsure",
            "why": "two fit",
            "match": {"tmdb_id": "1", "name": "After", "year": 2023, "score": 1},
            "others": [
                {"tmdb_id": "0", "name": "X", "year": 2000, "score": 0.3},
                {"tmdb_id": "1", "name": "X", "year": 2000, "score": 0.3},
                {"tmdb_id": "2", "name": "X", "year": 2000, "score": 0.3}
            ]
        }])
    );
    assert!(plan["note"]
        .as_str()
        .unwrap()
        .contains("adopt_library_folder"));
}

#[tokio::test]
async fn get_job_returns_a_missing_job_as_an_error() {
    let e = env(register).await;
    e.script(vec![error(
        404,
        &json!({"error": "no such job"}).to_string(),
    )])
    .await;
    let res = e.call("get_job", json!({"id": 999})).await;
    assert!(res.is_error);
    assert!(res.text.contains("no such job"));
}

fn schedules() -> Value {
    json!({
        "safe_mode": false,
        "schedules": [{
            "kind": "refresh_titles",
            "label": "Refresh movie details",
            "about": "Reads names, dates and artwork of every movie again from TMDB.",
            "every_s": 86400,
            "min_s": 21600,
            "max_s": 604800,
            "step_s": 3600,
            "enabled": true,
            "last_run": "2026-11-27T20:06:09Z",
            "next_run": "2026-11-28T20:06:09Z",
            "state": "waiting",
            "last_job": "done",
            "part": "movies"
        }],
        "loops": [{
            "key": "stage:backups",
            "kind": "stage",
            "name": "Backups",
            "state": "running",
            "reason": "",
            "since": "2026-11-27T20:06:09Z",
            "stuck": false,
            "restarts": 0,
            "every_s": 600,
            "last_pass": "2026-11-27T20:06:09Z",
            "next_pass": "2026-11-27T20:16:09Z",
            "part": "core"
        }]
    })
}

#[tokio::test]
async fn list_schedules_summarizes_schedules_and_loops() {
    let e = env(register).await;
    e.script(vec![ok(schedules())]).await;
    let body = parsed(&e.call("list_schedules", json!({})).await);
    assert_eq!(e.url(0).await, "/api/v1/schedules");
    assert_eq!(body["safe_mode"], false);
    assert_eq!(
        body["schedules"][0],
        json!({
            "kind": "refresh_titles",
            "label": "Refresh movie details",
            "enabled": true,
            "every_s": 86400,
            "min_s": 21600,
            "max_s": 604800,
            "step_s": 3600,
            "state": "waiting",
            "last_run": "2026-11-27T20:06:09Z",
            "next_run": "2026-11-28T20:06:09Z",
            "last_job": "done",
            "part": "movies"
        })
    );
    assert_eq!(
        body["loops"][0],
        json!({
            "name": "Backups",
            "state": "running",
            "stuck": false,
            "restarts": 0,
            "every_s": 600,
            "last_pass": "2026-11-27T20:06:09Z",
            "next_pass": "2026-11-27T20:16:09Z",
            "part": "core"
        })
    );
}

#[tokio::test]
async fn list_schedules_can_return_everything() {
    let e = env(register).await;
    e.script(vec![ok(schedules())]).await;
    let body = parsed(&e.call("list_schedules", json!({"detailed": true})).await);
    assert!(body["schedules"][0]["about"]
        .as_str()
        .unwrap()
        .contains("TMDB"));
    assert_eq!(body["loops"][0]["key"], "stage:backups");
}

#[tokio::test]
async fn update_schedule_sends_only_the_fields_given() {
    let e = env(register).await;
    let reply = schedules()["schedules"][0].clone();
    e.script(vec![ok(reply.clone()), ok(reply.clone()), ok(reply)])
        .await;
    e.call(
        "update_schedule",
        json!({"kind": "refresh_titles", "every_s": 43200}),
    )
    .await;
    assert_eq!(e.method(0).await, "PUT");
    assert_eq!(e.url(0).await, "/api/v1/schedules/refresh_titles");
    assert_eq!(e.body(0).await.unwrap(), json!({"every_s": 43200}));

    e.call(
        "update_schedule",
        json!({"kind": "rescan_library", "enabled": false}),
    )
    .await;
    assert_eq!(e.body(1).await.unwrap(), json!({"enabled": false}));

    e.call(
        "update_schedule",
        json!({"kind": "refresh_titles", "every_s": 3600, "enabled": true}),
    )
    .await;
    assert_eq!(
        e.body(2).await.unwrap(),
        json!({"every_s": 3600, "enabled": true})
    );
}

#[tokio::test]
async fn update_schedule_refuses_an_empty_change_before_calling_the_server() {
    let e = env(register).await;
    let res = e
        .call("update_schedule", json!({"kind": "refresh_titles"}))
        .await;
    assert!(res.is_error);
    assert_eq!(res.text, "Error: Send every_s, enabled, or both");
    assert!(e.requests().await.is_empty());
}

#[tokio::test]
async fn update_schedule_shows_the_servers_bounds_message() {
    let e = env(register).await;
    e.script(vec![error(
        400,
        &json!({"error": "every_s must be 6 hours to 7 days in steps of 1 hour"}).to_string(),
    )])
    .await;
    let res = e
        .call(
            "update_schedule",
            json!({"kind": "refresh_titles", "every_s": 60}),
        )
        .await;
    assert!(res.is_error);
    assert!(res.text.contains("every_s must be 6 hours to 7 days"));
}

#[tokio::test]
async fn run_schedule_posts_to_the_run_route_without_a_body() {
    let e = env(register).await;
    e.script(vec![accepted(json!({"job_id": 14, "already": false}))])
        .await;
    let res = e
        .call("run_schedule", json!({"kind": "clean_releases"}))
        .await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/schedules/clean_releases/run");
    assert!(e.body(0).await.is_none());
    assert_eq!(parsed(&res), json!({"job_id": 14, "already": false}));
}

#[tokio::test]
async fn only_accepts_the_schedule_kinds_holyarrs_has() {
    let e = env(register).await;
    for name in ["update_schedule", "run_schedule"] {
        assert!(
            parses(&e, name, json!({"kind": "feed_check", "every_s": 600})),
            "{name}"
        );
        for bad in [
            "../jobs",
            "feed_check/run",
            "feed_check?x=1",
            "FEED",
            "",
            "feed_check\n",
            "feed-check",
            "feed_chéck",
        ] {
            assert!(
                !parses(&e, name, json!({"kind": bad, "every_s": 600})),
                "{name} {bad}"
            );
        }
        assert!(parses(&e, name, json!({"kind": "_"})));
        assert!(parses(&e, name, json!({"kind": "a".repeat(40)})));
        assert!(!parses(&e, name, json!({"kind": "a".repeat(41)})));
    }
}

fn steps() -> Value {
    json!([
        {
            "file_id": 100,
            "title_id": 5,
            "title_name": "Dune",
            "version_id": 6,
            "library_folder_id": 1,
            "origin": "imported",
            "from": "Dune (2021)/dune.mkv",
            "to": "Dune (2021)/Dune (2021).mkv",
            "subtitles": [{"from": "Dune (2021)/dune.en.srt", "to": "Dune (2021)/Dune (2021).en.srt"}]
        },
        {
            "file_id": 101,
            "title_id": 6,
            "title_name": "Arrival",
            "version_id": 7,
            "library_folder_id": 1,
            "origin": "found",
            "from": "Arrival/a.mkv",
            "skip": "found on disk, not imported or adopted; HolyArrs never renames it"
        },
        {
            "file_id": 102,
            "title_id": 7,
            "title_name": "Heat",
            "version_id": 8,
            "library_folder_id": 1,
            "origin": "adopted",
            "from": "Heat/h.mkv",
            "to": "Heat (1995)/Heat (1995).mkv"
        }
    ])
}

#[tokio::test]
async fn preview_rename_library_summarizes_the_plan_and_keeps_the_hash() {
    let e = env(register).await;
    e.script(vec![ok(json!({"plan_hash": hash(), "steps": steps()}))])
        .await;
    let body = parsed(&e.call("preview_rename_library", json!({})).await);
    assert_eq!(e.method(0).await, "GET");
    assert_eq!(e.url(0).await, "/api/v1/rename");
    assert_eq!(body["plan_hash"], hash());
    assert_eq!(body["count"], 3);
    assert_eq!(body["to_rename"], 2);
    assert_eq!(body["skipped"], 1);
    assert_eq!(body["shown"], 3);
    assert_eq!(
        body["steps"][0],
        json!({
            "file_id": 100,
            "title_id": 5,
            "title_name": "Dune",
            "from": "Dune (2021)/dune.mkv",
            "to": "Dune (2021)/Dune (2021).mkv",
            "subtitles": 1
        })
    );
    assert!(body["steps"][1]["skip"]
        .as_str()
        .unwrap()
        .contains("never renames"));
    assert!(body["steps"][1].get("to").is_none());
}

#[tokio::test]
async fn preview_rename_library_lists_at_most_limit_steps_but_counts_them_all() {
    let e = env(register).await;
    e.script(vec![ok(json!({"plan_hash": hash(), "steps": steps()}))])
        .await;
    let body = parsed(&e.call("preview_rename_library", json!({"limit": 2})).await);
    assert_eq!(body["plan_hash"], hash());
    assert_eq!(body["count"], 3);
    assert_eq!(body["shown"], 2);
    assert_eq!(body["steps"].as_array().unwrap().len(), 2);
}

#[tokio::test]
async fn rename_tools_pass_show_folders_to_both_steps() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"plan_hash": hash(), "steps": []})),
        ok(json!({"plan_hash": hash(), "steps": []})),
        accepted(json!({"job_id": 5})),
        accepted(json!({"job_id": 6})),
    ])
    .await;
    e.call("preview_rename_library", json!({"show_folders": true}))
        .await;
    assert_eq!(e.url(0).await, "/api/v1/rename?show_folders=1");
    e.call(
        "preview_rename_library",
        json!({"title_ids": [3], "show_folders": true}),
    )
    .await;
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"title_ids": [3], "show_folders": true})
    );
    e.call(
        "rename_library",
        json!({"plan_hash": hash(), "show_folders": true}),
    )
    .await;
    assert_eq!(
        e.body(2).await.unwrap(),
        json!({"plan_hash": hash(), "show_folders": true})
    );
    e.call(
        "rename_title",
        json!({"id": 5, "plan_hash": hash(), "show_folders": true}),
    )
    .await;
    assert_eq!(
        e.body(3).await.unwrap(),
        json!({"plan_hash": hash(), "show_folders": true})
    );
}

#[tokio::test]
async fn preview_rename_library_handles_an_empty_plan() {
    let e = env(register).await;
    e.script(vec![ok(json!({"plan_hash": hash(), "steps": []}))])
        .await;
    assert_eq!(
        parsed(&e.call("preview_rename_library", json!({})).await),
        json!({
            "plan_hash": hash(),
            "count": 0,
            "to_rename": 0,
            "skipped": 0,
            "shown": 0,
            "steps": []
        })
    );
}

#[tokio::test]
async fn rename_library_posts_the_plan_hash_from_the_preview() {
    let e = env(register).await;
    e.script(vec![accepted(json!({"job_id": 21}))]).await;
    let res = e.call("rename_library", json!({"plan_hash": hash()})).await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/rename");
    assert_eq!(e.body(0).await.unwrap(), json!({"plan_hash": hash()}));
    assert_eq!(parsed(&res), json!({"job_id": 21}));
}

#[tokio::test]
async fn rename_library_and_rename_title_need_a_real_plan_hash() {
    let e = env(register).await;
    for (name, args) in [
        ("rename_library", json!({})),
        ("rename_title", json!({"id": 5})),
    ] {
        let with = |hash: Value| {
            let mut v = args.clone();
            v["plan_hash"] = hash;
            v
        };
        assert!(parses(&e, name, with(json!(hash()))), "{name}");
        for bad in [
            "".to_string(),
            "abc".to_string(),
            "A".repeat(64),
            format!("{}0", hash()),
            "../x".to_string(),
            format!("{}\n", &hash()[..63]),
            "é".repeat(32),
            "٠".repeat(64),
        ] {
            assert!(!parses(&e, name, with(json!(bad))), "{name} {bad}");
        }
        assert!(!parses(&e, name, args.clone()), "{name}");
    }
}

#[tokio::test]
async fn explains_the_two_step_flow_in_both_apply_tools() {
    let e = env(register).await;
    let description = |name: &str| e.registry.entry(name).unwrap().description.clone();
    assert!(description("rename_library").contains("preview_rename_library"));
    assert!(description("rename_library").contains("plan_hash"));
    assert!(description("rename_title").contains("preview_rename_title"));
    assert!(description("preview_rename_library").contains("rename_library"));
    assert!(description("preview_rename_title").contains("rename_title"));
}

#[tokio::test]
async fn preview_rename_title_previews_one_title() {
    let e = env(register).await;
    e.script(vec![ok(
        json!({"plan_hash": hash(), "steps": [steps()[0].clone()]}),
    )])
    .await;
    let body = parsed(&e.call("preview_rename_title", json!({"id": 5})).await);
    assert_eq!(e.url(0).await, "/api/v1/titles/5/rename");
    e.script(vec![ok(json!({"plan_hash": hash(), "steps": []}))])
        .await;
    e.call(
        "preview_rename_title",
        json!({"id": 5, "show_folders": true}),
    )
    .await;
    assert_eq!(e.url(1).await, "/api/v1/titles/5/rename?show_folders=1");
    assert_eq!(body["plan_hash"], hash());
    assert_eq!(body["count"], 1);
    assert_eq!(body["to_rename"], 1);
    assert_eq!(body["skipped"], 0);
    assert_eq!(body["steps"][0]["file_id"], 100);
}

#[tokio::test]
async fn rename_title_posts_the_hash_and_the_file_ids_only_when_given() {
    let e = env(register).await;
    e.script(vec![
        accepted(json!({"job_id": 22})),
        accepted(json!({"job_id": 23})),
    ])
    .await;
    e.call("rename_title", json!({"id": 5, "plan_hash": hash()}))
        .await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/titles/5/rename");
    assert_eq!(e.body(0).await.unwrap(), json!({"plan_hash": hash()}));

    e.call(
        "rename_title",
        json!({"id": 5, "plan_hash": hash(), "file_ids": [100, 102]}),
    )
    .await;
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"plan_hash": hash(), "file_ids": [100, 102]})
    );
}

fn held() -> Value {
    json!({
        "id": 77,
        "path": "Dune (2021)/Dune (2021).mkv",
        "held_path": "/holding/2026-11-20/Dune.mkv",
        "folder": "Movies",
        "title_id": 5,
        "title": "Dune",
        "kind": "movie",
        "title_deleted": true,
        "size": 12345,
        "deleted_at": "2026-11-20T10:00:00Z",
        "expires_at": "2026-12-20T10:00:00Z"
    })
}

#[tokio::test]
async fn list_holding_summarizes_the_held_files() {
    let e = env(register).await;
    e.script(vec![ok(json!({"files": [held()]}))]).await;
    let body = parsed(&e.call("list_holding", json!({})).await);
    assert_eq!(e.url(0).await, "/api/v1/holding");
    assert_eq!(
        body["files"][0],
        json!({
            "id": 77,
            "path": "Dune (2021)/Dune (2021).mkv",
            "title_id": 5,
            "title": "Dune",
            "kind": "movie",
            "title_deleted": true,
            "size": 12345,
            "deleted_at": "2026-11-20T10:00:00Z",
            "expires_at": "2026-12-20T10:00:00Z"
        })
    );
}

#[tokio::test]
async fn list_holding_narrows_to_one_title_and_can_return_the_raw_files() {
    let e = env(register).await;
    e.script(vec![ok(json!({"files": [held()]}))]).await;
    let body = parsed(
        &e.call("list_holding", json!({"title_id": 5, "detailed": true}))
            .await,
    );
    assert_eq!(e.url(0).await, "/api/v1/holding?title_id=5");
    assert_eq!(
        body["files"][0]["held_path"],
        "/holding/2026-11-20/Dune.mkv"
    );
}

#[tokio::test]
async fn restore_from_holding_posts_the_ids_and_how_only_when_given() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({
            "results": [{"id": 77, "result": "restored"}],
            "titles_back": [5],
            "rescan_job_id": 30
        })),
        ok(json!({"results": [{"id": 78, "result": "restored"}]})),
    ])
    .await;
    let res = e.call("restore_from_holding", json!({"ids": [77]})).await;
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.url(0).await, "/api/v1/holding/restore");
    assert_eq!(e.body(0).await.unwrap(), json!({"ids": [77]}));
    let body = parsed(&res);
    assert_eq!(body["titles_back"], json!([5]));
    assert_eq!(body["rescan_job_id"], 30);

    e.call("restore_from_holding", json!({"ids": [78], "how": "both"}))
        .await;
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"ids": [78], "how": "both"})
    );
}

#[tokio::test]
async fn restore_from_holding_needs_ids_and_a_known_how() {
    let e = env(register).await;
    assert!(parses(
        &e,
        "restore_from_holding",
        json!({"ids": [1], "how": "swap"})
    ));
    assert!(!parses(&e, "restore_from_holding", json!({"ids": []})));
    assert!(!parses(
        &e,
        "restore_from_holding",
        json!({"ids": [1], "how": "overwrite"})
    ));
}

#[tokio::test]
async fn marks_reads_as_read_only_and_writes_as_non_destructive() {
    let e = env(register).await;
    let ann = |name: &str| e.registry.entry(name).unwrap().ann;
    for name in [
        "get_calendar",
        "get_history",
        "list_jobs",
        "list_active_jobs",
        "get_job",
        "list_schedules",
        "preview_rename_library",
        "preview_rename_title",
        "list_holding",
    ] {
        assert_eq!(ann(name), Ann::Read, "{name}");
    }
    assert_eq!(ann("update_schedule"), Ann::Update);
    for name in [
        "run_schedule",
        "rename_library",
        "rename_title",
        "restore_from_holding",
    ] {
        assert_eq!(ann(name), Ann::Write, "{name}");
    }
}

#[tokio::test]
async fn rename_by_title_ids_previews_with_a_post_and_renames_with_the_same_ids() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"plan_hash": hash(), "steps": []})),
        ok(json!({"job_id": 5})),
    ])
    .await;
    let body = parsed(
        &e.call("preview_rename_library", json!({"title_ids": [3, 4]}))
            .await,
    );
    assert_eq!(e.url(0).await, "/api/v1/rename/preview");
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.body(0).await.unwrap(), json!({"title_ids": [3, 4]}));
    assert_eq!(body["plan_hash"], hash());

    e.call(
        "rename_library",
        json!({"plan_hash": hash(), "title_ids": [3, 4]}),
    )
    .await;
    assert_eq!(e.url(1).await, "/api/v1/rename");
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"plan_hash": hash(), "title_ids": [3, 4]})
    );
}

#[tokio::test]
async fn delete_from_holding_needs_confirm_true_and_is_destructive() {
    let e = env(register).await;
    assert!(!parses(&e, "delete_from_holding", json!({"ids": [5]})));
    assert!(!parses(
        &e,
        "delete_from_holding",
        json!({"ids": [5], "confirm": false})
    ));
    assert!(!parses(
        &e,
        "delete_from_holding",
        json!({"ids": [], "confirm": true})
    ));
    assert!(parses(
        &e,
        "delete_from_holding",
        json!({"ids": [5], "confirm": true})
    ));
    let entry = e.registry.entry("delete_from_holding").unwrap();
    assert_eq!(entry.ann, Ann::Destructive);
    assert!(entry.description.contains("Cannot be undone"));

    e.script(vec![ok(
        json!({"results": [{"id": 5, "result": "deleted"}]}),
    )])
    .await;
    let res = e
        .call("delete_from_holding", json!({"ids": [5], "confirm": true}))
        .await;
    assert_eq!(e.url(0).await, "/api/v1/holding/delete");
    assert_eq!(e.body(0).await.unwrap(), json!({"ids": [5]}));
    assert_eq!(parsed(&res)["results"][0]["id"], 5);
}

#[tokio::test]
async fn emits_the_regex_sources_as_patterns() {
    let e = env(register).await;
    let pattern = |tool: &str, key: &str| {
        e.registry.entry(tool).unwrap().schema.input_schema()["properties"][key]["pattern"]
            .as_str()
            .unwrap()
            .to_string()
    };
    assert_eq!(pattern("get_calendar", "from"), "^\\d{4}-\\d{2}-\\d{2}$");
    assert_eq!(pattern("get_calendar", "to"), "^\\d{4}-\\d{2}-\\d{2}$");
    assert_eq!(pattern("rename_library", "plan_hash"), "^[0-9a-f]{64}$");
    assert_eq!(pattern("rename_title", "plan_hash"), "^[0-9a-f]{64}$");
    assert_eq!(pattern("update_schedule", "kind"), "^[a-z_]{1,40}$");
    assert_eq!(pattern("run_schedule", "kind"), "^[a-z_]{1,40}$");
}

#[tokio::test]
async fn day_pattern_matches_like_the_javascript_regex() {
    let e = env(register).await;
    for good in ["2026-12-01", "0000-00-00", "9999-99-99"] {
        assert!(parses(&e, "get_calendar", json!({"from": good})), "{good}");
        assert!(parses(&e, "get_calendar", json!({"to": good})), "{good}");
    }
    for bad in [
        "",
        "2026-12-01\n",
        "\n2026-12-01",
        " 2026-12-01",
        "2026-12-01 ",
        "2026-1-01",
        "2026-12-011",
        "26-12-01",
        "2026/12/01",
        "２０２６-12-01",
        "٢٠٢٦-12-01",
        "2026-12-01T00:00:00Z",
    ] {
        assert!(!parses(&e, "get_calendar", json!({"from": bad})), "{bad:?}");
    }
}

#[tokio::test]
async fn plan_hash_pattern_matches_like_the_javascript_regex() {
    let e = env(register).await;
    for good in [hash(), "0123456789abcdef".repeat(4)] {
        assert!(parses(&e, "rename_library", json!({"plan_hash": good})));
    }
    for bad in [
        "".to_string(),
        hash()[..63].to_string(),
        format!("{}a", hash()),
        format!("{}\n", &hash()[..63]),
        format!("{}\n", hash()),
        "g".repeat(64),
        "A".repeat(64),
        "é".repeat(32),
        "٠".repeat(64),
    ] {
        assert!(
            !parses(&e, "rename_library", json!({"plan_hash": bad})),
            "{bad:?}"
        );
    }
}

#[tokio::test]
async fn calendar_keeps_javascript_key_order_and_overwrites_count_in_place() {
    let e = env(register).await;
    e.script(vec![
        ok(dates()),
        ok(json!({"a": 1, "count": 99, "dates": [{"kind": "x", "name": "n"}], "z": 2})),
    ])
    .await;
    let res = e.call("get_calendar", json!({})).await;
    assert_eq!(
        res.text,
        r#"{"from":"2026-11-27","to":"2026-12-27","titles":"all","my_follows":3,"people":2,"dates":[{"kind":"digital","title_id":5,"name":"Dune","year":2021,"date":"2026-12-01","following":true},{"kind":"episode","title_id":12,"name":"Severance","date":"2026-12-03T02:00:00Z","timed":true,"air_day":"2026-12-02","season":2,"episode":3,"episode_name":"Who Is Alive?","state":"wanted","keep_up_to_date":true},{"kind":"album","title_id":31,"name":"Portishead","date":"2026-12-10","album":"Third","album_type":"album","have":4,"tracks":11}],"count":3}"#
    );
    let res = e.call("get_calendar", json!({})).await;
    assert_eq!(
        res.text,
        r#"{"a":1,"count":1,"dates":[{"kind":"x","name":"n"}],"z":2}"#
    );
}

#[tokio::test]
async fn calendar_reports_odd_upstream_data_like_javascript() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"dates": [
            5,
            "abc",
            [1],
            {},
            {"date": 5, "kind": null, "name": ""},
            {"date": "short"},
            {"date": "2026-12-01T00:00:00Z", "timed": "true"},
            {"date": "0123456789abc", "timed": true, "year": 0}
        ]})),
        ok(json!({"dates": [{"kind": "x"}, null]})),
        ok(json!({"dates": {"a": 1}, "x": 1})),
        text("plain text"),
        ok(json!(null)),
        ok(json!(5)),
        ok(json!([1, 2])),
    ])
    .await;
    let texts = [
        r#"{"dates":[{},{},{},{},{"date":5},{"date":"short"},{"date":"2026-12-01"},{"year":0,"date":"0123456789abc","timed":true}],"count":8}"#,
        "TypeError: Cannot read properties of null (reading 'date')",
        r#"{"dates":{"a":1},"x":1}"#,
        "plain text",
        "null",
        "5",
        "[1,2]",
    ];
    for expected in texts {
        let res = e.call("get_calendar", json!({})).await;
        assert_eq!(res.text, expected);
        assert_eq!(res.is_error, expected.starts_with("TypeError"));
    }
}

#[tokio::test]
async fn history_reads_snake_case_variants_of_event_keys_like_javascript() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"events": [
            {"titleID": 1, "titleId": 2},
            {"TitleId": 3},
            {"JOBId": 4},
            {"TITLEId": 5, "DOWNLOADId": 6},
            {"ACTORName": "z"},
            {"ID": 1, "id": 2},
            {"id": 2, "ID": 1},
            {"JobId": 8, "job_id": 9},
            {"job_id": 9, "JobId": 8},
            {"AT": "a1"},
            {"aT": "a3"}
        ]})),
        ok(json!({"events": [{
            "ActorName": "a", "JobID": 1, "DownloadID": 2, "Version": "v", "Episode": "e",
            "TitleName": "tn", "TitleID": 3, "Summary": "s", "Kind": "k", "At": "t", "ID": 4
        }]})),
    ])
    .await;
    let res = e.call("get_history", json!({})).await;
    assert_eq!(
        res.text,
        r#"{"events":[{"title_id":2},{"title_id":3},{"job_id":4},{"title_id":5,"download_id":6},{"actor":"z"},{"id":2},{"id":1},{"job_id":9},{"job_id":8},{"at":"a1"},{}]}"#
    );
    let res = e.call("get_history", json!({})).await;
    assert_eq!(
        res.text,
        r#"{"events":[{"id":4,"at":"t","kind":"k","summary":"s","title_id":3,"title_name":"tn","episode":"e","version":"v","download_id":2,"job_id":1,"actor":"a"}]}"#
    );
}

#[tokio::test]
async fn history_summarizes_odd_events_without_failing() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"events": [
            null, 5, "abc", [1, {"id": 1}], {},
            {"Actor": null}, {"Actor": [1]}, {"Actor": {"kind": ""}}, {"Actor": {"kind": 5}},
            {"actor_name": "", "Actor": {"kind": "k"}},
            {"actor_name": null, "Actor": {"kind": "k"}},
            {"actor_name": 0, "Actor": {"kind": "k"}},
            {"actor_name": {"a": 1}}
        ]})),
        text("txt"),
    ])
    .await;
    let res = e.call("get_history", json!({})).await;
    assert_eq!(
        res.text,
        r#"{"events":[{},{},{},{},{},{},{},{},{"actor":5},{},{"actor":"k"},{"actor":0},{"actor":{"a":1}}]}"#
    );
    let res = e.call("get_history", json!({})).await;
    assert_eq!(res.text, "txt");
}

#[tokio::test]
async fn jobs_render_the_subject_like_a_template_literal() {
    let e = env(register).await;
    e.script(vec![ok(json!({"jobs": [
        {"Subject": {"type": "t", "id": 1}},
        {"Subject": {}},
        {"Subject": []},
        {"Subject": "str"},
        {"Subject": 5},
        {"Subject": {"type": null, "id": {"a": 1}}},
        {"Subject": {"type": [1, null, "x"], "id": 1.5}},
        {"Subject": {"type": true, "id": 1e21}},
        {"AskedBy": {"kind": 5}, "Error": ""},
        null,
        5,
        "s"
    ]}))])
    .await;
    let res = e.call("list_jobs", json!({})).await;
    assert_eq!(
        res.text,
        r#"{"jobs":[{"subject":"t:1"},{"subject":"undefined:undefined"},{"subject":"undefined:undefined"},{},{},{"subject":"null:[object Object]"},{"subject":"1,,x:1.5"},{"subject":"true:1e+21"},{"by":5},{},{},{}]}"#
    );
}

#[tokio::test]
async fn get_job_summarizes_odd_replies() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"Params": null, "Result": "", "Error": "", "DedupeKey": "", "Priority": 0, "RunAfter": false, "ID": 1})),
        ok(json!(null)),
        ok(json!([1])),
        text("txt"),
    ])
    .await;
    let res = e.call("get_job", json!({"id": 1})).await;
    assert_eq!(res.text, r#"{"id":1,"priority":0,"run_after":false}"#);
    for _ in 0..3 {
        let res = e.call("get_job", json!({"id": 1})).await;
        assert_eq!(res.text, "{}");
    }
}

#[tokio::test]
async fn list_schedules_summarizes_odd_entries_and_leaves_non_arrays_alone() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({
            "schedules": [null, 5, {}, {"kind": "", "label": null, "enabled": false, "every_s": 0}],
            "loops": [null, 1, {"name": "n", "stuck": false}]
        })),
        ok(json!({"schedules": {"a": 1}, "loops": "x"})),
    ])
    .await;
    let res = e.call("list_schedules", json!({})).await;
    assert_eq!(
        res.text,
        r#"{"schedules":[{},{},{},{"enabled":false,"every_s":0}],"loops":[{},{},{"name":"n","stuck":false}]}"#
    );
    let res = e.call("list_schedules", json!({})).await;
    assert_eq!(res.text, r#"{"schedules":{"a":1},"loops":"x"}"#);
}

#[tokio::test]
async fn preview_rename_library_handles_odd_plans_like_javascript() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"plan_hash": hash(), "steps": [{"skip": 1}, null, {}]})),
        ok(json!({"steps": [{"file_id": 1, "skip": "x"}]})),
        ok(json!({"plan_hash": hash(), "steps": {"a": 1}})),
        ok(json!("x")),
        ok(json!({"plan_hash": hash(), "steps": [
            5,
            {"skip": 0},
            {"skip": "x", "subtitles": [1, 2], "file_id": 1, "from": "", "to": null},
            {"subtitles": "ab"},
            {"skip": []}
        ]})),
    ])
    .await;
    let res = e.call("preview_rename_library", json!({})).await;
    assert!(res.is_error);
    assert_eq!(
        res.text,
        "TypeError: Cannot read properties of null (reading 'skip')"
    );
    let res = e.call("preview_rename_library", json!({})).await;
    assert_eq!(
        res.text,
        r#"{"count":1,"to_rename":0,"skipped":1,"shown":1,"steps":[{"file_id":1,"skip":"x"}]}"#
    );
    let res = e.call("preview_rename_library", json!({})).await;
    assert_eq!(
        res.text,
        format!(r#"{{"plan_hash":"{}","steps":{{"a":1}}}}"#, hash())
    );
    let res = e.call("preview_rename_library", json!({})).await;
    assert_eq!(res.text, "x");
    let res = e.call("preview_rename_library", json!({"limit": 4})).await;
    assert_eq!(
        res.text,
        format!(
            r#"{{"plan_hash":"{}","count":5,"to_rename":3,"skipped":2,"shown":4,"steps":[{{}},{{"skip":0}},{{"file_id":1,"skip":"x","subtitles":2}},{{}}]}}"#,
            hash()
        )
    );
}

#[tokio::test]
async fn bodies_follow_the_schema_order_whatever_order_the_caller_used() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"job_id": 5})),
        ok(json!({"job_id": 5})),
        ok(json!({})),
    ])
    .await;
    e.call(
        "rename_library",
        json!({"title_ids": [3, 4], "plan_hash": hash()}),
    )
    .await;
    e.call(
        "rename_title",
        json!({"file_ids": [100], "plan_hash": hash(), "id": 5}),
    )
    .await;
    e.call(
        "restore_from_holding",
        json!({"how": "swap", "ids": [78, 79]}),
    )
    .await;
    assert_eq!(
        raw_body(&e, 0).await,
        format!(r#"{{"plan_hash":"{}","title_ids":[3,4]}}"#, hash())
    );
    assert_eq!(
        raw_body(&e, 1).await,
        format!(r#"{{"plan_hash":"{}","file_ids":[100]}}"#, hash())
    );
    assert_eq!(raw_body(&e, 2).await, r#"{"ids":[78,79],"how":"swap"}"#);
}

#[tokio::test]
async fn list_holding_summarizes_odd_entries() {
    let e = env(register).await;
    e.script(vec![ok(json!({"files": [
        null, 1, {}, {"id": null, "size": 0, "title": ""}, {"replaced": false}
    ]}))])
    .await;
    let res = e.call("list_holding", json!({})).await;
    assert_eq!(
        res.text,
        r#"{"files":[{},{},{},{"size":0},{"replaced":false}]}"#
    );
}

#[tokio::test]
async fn run_schedule_answers_no_content_with_success_and_whole_floats_are_sent_as_integers() {
    let e = env(register).await;
    e.script(vec![no_content(), accepted(json!({"job_id": 1}))])
        .await;
    let res = e.call("run_schedule", json!({"kind": "a"})).await;
    assert_eq!(parsed(&res), json!({"success": true}));
    let res = e
        .call("update_schedule", json!({"kind": "a", "every_s": 600.0}))
        .await;
    assert_eq!(parsed(&res), json!({"job_id": 1}));
    assert_eq!(e.body(1).await.unwrap(), json!({"every_s": 600}));
}
