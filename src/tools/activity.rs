use crate::prelude::*;
use crate::tools::shared::*;

fn is_day(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10
        && b.iter().enumerate().all(|(i, c)| {
            if i == 4 || i == 7 {
                *c == b'-'
            } else {
                c.is_ascii_digit()
            }
        })
}

fn is_plan_hash(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn is_schedule_kind(s: &str) -> bool {
    (1..=40).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_lowercase() || b == b'_')
}

const DAY: Pattern = Pattern {
    source: "^\\d{4}-\\d{2}-\\d{2}$",
    test: is_day,
};

fn plan_hash() -> S {
    string()
        .regex(Pattern {
            source: "^[0-9a-f]{64}$",
            test: is_plan_hash,
        })
        .describe("plan_hash from the matching preview")
}

const EVENT_KINDS: &str = "Comma-separated event kinds; a trailing * is a prefix (import_*, ask_*). E.g. title_added, download_failed, needs_decision";

fn schedule_kind() -> S {
    string()
        .regex(Pattern {
            source: "^[a-z_]{1,40}$",
            test: is_schedule_kind,
        })
        .describe("Schedule kind from list_schedules")
}

fn detailed_param() -> S {
    boolean().optional().describe("Raw payload")
}

fn preview_limit() -> S {
    int()
        .min(1)
        .optional()
        .describe("Steps to list (default 100)")
}

fn rename_titles() -> S {
    array(id())
        .min(1)
        .optional()
        .describe("Only these titles (default the whole Library)")
}

fn tidy(map: Map<String, Value>) -> Map<String, Value> {
    map.into_iter()
        .filter(|(_, v)| !v.is_null() && v.as_str() != Some(""))
        .collect()
}

fn snake(key: &str) -> String {
    let c: Vec<char> = key.chars().collect();
    let mut first = Vec::with_capacity(c.len());
    let mut i = 0;
    while i < c.len() {
        if i + 1 < c.len()
            && (c[i].is_ascii_lowercase() || c[i].is_ascii_digit())
            && c[i + 1].is_ascii_uppercase()
        {
            first.push(c[i]);
            first.push('_');
            first.push(c[i + 1]);
            i += 2;
        } else {
            first.push(c[i]);
            i += 1;
        }
    }
    let mut second = String::with_capacity(first.len() + 4);
    let mut i = 0;
    while i < first.len() {
        let mut j = i;
        while j < first.len() && first[j].is_ascii_uppercase() {
            j += 1;
        }
        if j - i >= 2 && j < first.len() && first[j].is_ascii_lowercase() {
            second.extend(&first[i..j - 1]);
            second.push('_');
            second.push(first[j - 1]);
            second.push(first[j]);
            i = j + 1;
        } else {
            second.push(first[i]);
            i += 1;
        }
    }
    second.to_lowercase()
}

fn snake_keys(value: &Value) -> Value {
    let mut out = Map::new();
    if let Value::Object(m) = value {
        for (k, v) in m {
            out.insert(snake(k), v.clone());
        }
    }
    Value::Object(out)
}

fn actor_kind(actor: Option<&Value>) -> Option<Value> {
    match actor {
        Some(v @ Value::Object(_)) => prop(v, "kind").cloned(),
        _ => None,
    }
}

fn js_text(value: Option<&Value>) -> String {
    match value {
        Some(v) => to_js_string(v),
        None => "undefined".into(),
    }
}

fn slice10(s: &str) -> String {
    let units: Vec<u16> = s.encode_utf16().take(10).collect();
    String::from_utf16_lossy(&units)
}

fn summarize_date(d: &Value) -> Result<Value> {
    let mut out = pick(d, &["kind", "title_id", "name", "year"]);
    let date = read(d, "date")?;
    let timed = matches!(prop(d, "timed"), Some(Value::Bool(true)));
    let date = match date {
        Some(Value::String(s)) if !timed => Some(Value::String(slice10(s))),
        other => other.cloned(),
    };
    if let Some(v) = date {
        out.insert("date".into(), v);
    }
    if timed {
        out.insert("timed".into(), json!(true));
    }
    for (k, v) in pick(
        d,
        &[
            "air_day",
            "season",
            "episode",
            "episode_name",
            "album",
            "album_type",
            "have",
            "tracks",
            "state",
            "keep_up_to_date",
            "following",
        ],
    ) {
        out.insert(k, v);
    }
    Ok(Value::Object(tidy(out)))
}

fn summarize_event(raw: &Value) -> Result<Value> {
    let e = snake_keys(raw);
    let mut out = pick(
        &e,
        &[
            "id",
            "at",
            "kind",
            "summary",
            "title_id",
            "title_name",
            "episode",
            "version",
            "download_id",
            "job_id",
        ],
    );
    let actor = match prop(&e, "actor_name") {
        Some(v) if !v.is_null() => Some(v.clone()),
        _ => actor_kind(prop(&e, "actor")),
    };
    if let Some(v) = actor {
        out.insert("actor".into(), v);
    }
    Ok(Value::Object(tidy(out)))
}

fn job_base(raw: &Value) -> (Value, Map<String, Value>) {
    let j = snake_keys(raw);
    let mut out = pick(&j, &["id", "kind"]);
    if let Some(s @ (Value::Object(_) | Value::Array(_))) = prop(&j, "subject") {
        out.insert(
            "subject".into(),
            Value::String(format!(
                "{}:{}",
                js_text(prop(s, "type")),
                js_text(prop(s, "id"))
            )),
        );
    }
    for (k, v) in pick(
        &j,
        &[
            "state",
            "progress",
            "progress_note",
            "attempt",
            "max_attempts",
            "created_at",
            "started_at",
            "ended_at",
            "error",
        ],
    ) {
        out.insert(k, v);
    }
    if let Some(by) = actor_kind(prop(&j, "asked_by")) {
        out.insert("by".into(), by);
    }
    (j, tidy(out))
}

fn summarize_job(raw: &Value) -> Result<Value> {
    Ok(Value::Object(job_base(raw).1))
}

fn show_folders() -> S {
    boolean()
        .optional()
        .describe("Also rename show folders; use the same value in both steps")
}

fn show_folders_qs(on: bool) -> &'static str {
    if on {
        "?show_folders=1"
    } else {
        ""
    }
}

fn summarize_job_detail(raw: &Value) -> Value {
    let (j, mut out) = job_base(raw);
    for (k, v) in pick(
        &j,
        &["priority", "run_after", "dedupe_key", "params", "result"],
    ) {
        out.insert(k, v);
    }
    if let Some(Value::Object(result)) = out.get_mut("result") {
        if let Some(plan) = result.get("plan").filter(|p| prop(p, "folders").is_some()) {
            let plan = summarize_scan_plan(plan);
            result.insert("plan".into(), plan);
        }
    }
    Value::Object(tidy(out))
}

const SETTLED: [&str; 3] = ["matched", "in_library", "version"];

fn summarize_scan_plan(plan: &Value) -> Value {
    let mut out = pick(
        plan,
        &[
            "kind",
            "path",
            "library_folder_id",
            "total",
            "counts",
            "more",
            "next",
        ],
    );
    let open: Vec<&Value> = rows(prop(plan, "folders"))
        .into_iter()
        .filter(|f| !SETTLED.contains(&prop(f, "status").and_then(Value::as_str).unwrap_or("")))
        .collect();
    let shown: Vec<Value> = open
        .iter()
        .take(200)
        .map(|f| {
            let mut row = pick(f, &["folder", "status", "why"]);
            if let Some(m) = prop(f, "match") {
                row.insert("match".into(), Value::Object(adopt_match(m)));
            }
            let others: Vec<Value> = rows(prop(f, "others"))
                .into_iter()
                .take(3)
                .map(|m| Value::Object(adopt_match(m)))
                .collect();
            if !others.is_empty() {
                row.insert("others".into(), Value::Array(others));
            }
            Value::Object(row)
        })
        .collect();
    if open.len() > shown.len() {
        out.insert("folders_shown".into(), json!(shown.len()));
    }
    out.insert("folders".into(), Value::Array(shown));
    out.insert(
        "note".into(),
        json!("folders lists only those needing a choice; adopt_library_folder with scan_job_id adopts every matched one"),
    );
    Value::Object(out)
}

fn adopt_match(m: &Value) -> Map<String, Value> {
    tidy(pick(m, &["id", "tmdb_id", "name", "year", "score"]))
}

fn summarize_schedule(s: &Value) -> Result<Value> {
    Ok(Value::Object(tidy(pick(
        s,
        &[
            "kind",
            "label",
            "enabled",
            "every_s",
            "min_s",
            "max_s",
            "step_s",
            "state",
            "last_run",
            "next_run",
            "last_job",
            "last_job_error",
            "last_job_note",
            "part",
        ],
    ))))
}

fn summarize_loop(l: &Value) -> Result<Value> {
    Ok(Value::Object(tidy(pick(
        l,
        &[
            "name",
            "state",
            "reason",
            "stuck",
            "restarts",
            "every_s",
            "last_pass",
            "next_pass",
            "part",
        ],
    ))))
}

fn summarize_step(s: &Value) -> Result<Value> {
    let mut out = pick(
        s,
        &[
            "file_id",
            "title_id",
            "title_name",
            "album_id",
            "from",
            "to",
            "skip",
        ],
    );
    if let Some(Value::Array(subtitles)) = read(s, "subtitles")? {
        out.insert("subtitles".into(), json!(subtitles.len()));
    }
    Ok(Value::Object(tidy(out)))
}

fn summarize_rename(data: &Value, limit: f64) -> Result<Value> {
    let Value::Object(map) = data else {
        return Ok(data.clone());
    };
    let Some(Value::Array(list)) = map.get("steps") else {
        return Ok(data.clone());
    };
    let mut skipped = 0;
    for s in list {
        if read(s, "skip")?.is_some_and(truthy) {
            skipped += 1;
        }
    }
    let shown = (limit as usize).min(list.len());
    let mut steps = Vec::with_capacity(shown);
    for s in &list[..shown] {
        steps.push(summarize_step(s)?);
    }
    let mut out = Map::new();
    if let Some(hash) = map.get("plan_hash") {
        out.insert("plan_hash".into(), hash.clone());
    }
    out.insert("count".into(), json!(list.len()));
    out.insert("to_rename".into(), json!(list.len() - skipped));
    out.insert("skipped".into(), json!(skipped));
    out.insert("shown".into(), json!(shown));
    out.insert("steps".into(), Value::Array(steps));
    Ok(Value::Object(out))
}

fn summarize_held(h: &Value) -> Result<Value> {
    Ok(Value::Object(tidy(pick(
        h,
        &[
            "id",
            "path",
            "title_id",
            "title",
            "kind",
            "title_deleted",
            "size",
            "deleted_at",
            "expires_at",
            "replaced",
        ],
    ))))
}

pub fn register(r: &mut Registry) {
    r.tool(
        "get_calendar",
        "What is coming up: cinema, digital and disc dates of Library movies, episodes of shows and album releases. Defaults to the next 30 days; to is excluded.",
        object(vec![
            ("from", string().regex(DAY).optional().describe("First day, YYYY-MM-DD (default today)")),
            ("to", string().regex(DAY).optional().describe("End day, excluded (default from + 30)")),
            ("titles", string_enum(&["all", "movies", "shows", "music"]).optional().describe("Only this part")),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new()
                .add("from", a.get("from"))
                .add("to", a.get("to"))
                .add("titles", a.get("titles"))
                .build();
            let data = c.client.get(&format!("/api/v1/calendar{qs}")).await?;
            let out = summarize_in(&data, "dates", summarize_date, false)?;
            let count = match prop(&data, "dates") {
                Some(Value::Array(dates)) => Some(dates.len()),
                _ => None,
            };
            match (count, out) {
                (Some(n), Value::Object(mut m)) => {
                    m.insert("count".into(), json!(n));
                    Ok(Value::Object(m))
                }
                (_, out) => Ok(out),
            }
        },
    );

    r.tool(
        "get_history",
        "Page through History, the log of everything HolyArrs did, newest first (default 50). Needs manage Library permission.",
        object(vec![
            ("title_id", id().optional().describe("Only events about this title")),
            ("episode_id", id().optional().describe("Only events about this episode")),
            ("album_id", id().optional().describe("Only events about this album")),
            ("kind", string().min(1).optional().describe(EVENT_KINDS)),
            ("from", string().optional().describe("Day (2026-10-01) or RFC 3339 time")),
            ("to", string().optional().describe("Day, included (or RFC 3339 time, excluded)")),
            ("limit", int().min(1).max(500).optional().describe("Default 50")),
            ("offset", int().min(0).optional().describe("Events to skip")),
            ("detailed", detailed_param()),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new()
                .add("title", a.get("title_id"))
                .add("episode", a.get("episode_id"))
                .add("album", a.get("album_id"))
                .add("kind", a.get("kind"))
                .add("from", a.get("from"))
                .add("to", a.get("to"))
                .add("limit", a.get("limit"))
                .add("offset", a.get("offset"))
                .build();
            let data = c.client.get(&format!("/api/v1/events{qs}")).await?;
            summarize_in(&data, "events", summarize_event, a.bool("detailed") == Some(true))
        },
    );

    r.tool(
        "list_jobs",
        "List the newest background Jobs (searches, imports, renames, scans), newest first. Use get_job for a result.",
        object(vec![
            ("limit", int().min(1).max(500).optional().describe("Default 50")),
            ("detailed", detailed_param()),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new().add("limit", a.get("limit")).build();
            let data = c.client.get(&format!("/api/v1/jobs{qs}")).await?;
            summarize_in(&data, "jobs", summarize_job, a.bool("detailed") == Some(true))
        },
    );

    r.tool(
        "list_active_jobs",
        "List the Jobs running or waiting right now (at most 50), running first.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/jobs/active").await },
    );

    r.tool(
        "get_job",
        "Get one Job with its error, params and result. Use the job_id that rename_library, rename_title or run_schedule answer.",
        object(vec![("id", id_arg("Job id"))]),
        Ann::Read,
        |c, a| async move {
            let data = c.client.get(&format!("/api/v1/jobs/{}", a.js("id"))).await?;
            Ok(summarize_job_detail(&data))
        },
    );

    r.tool(
        "list_schedules",
        "List every scheduled Job kind (min_s, max_s, step_s, last and next run) and the loops; the kind goes to update_schedule and run_schedule.",
        object(vec![("detailed", detailed_param())]),
        Ann::Read,
        |c, a| async move {
            let data = c.client.get("/api/v1/schedules").await?;
            let detailed = a.bool("detailed") == Some(true);
            let schedules = summarize_in(&data, "schedules", summarize_schedule, detailed)?;
            summarize_in(&schedules, "loops", summarize_loop, detailed)
        },
    );

    r.tool(
        "update_schedule",
        "Change how often a Job kind runs and/or switch it on or off; only sent fields change. every_s must be within min_s and max_s and a multiple of step_s. Needs the settings permission.",
        object(vec![
            ("kind", schedule_kind()),
            ("every_s", id().optional().describe("Seconds between runs")),
            ("enabled", boolean().optional().describe("refresh_titles and rescan_library only")),
        ]),
        Ann::Update,
        |c, a| async move {
            if !a.has("every_s") && !a.has("enabled") {
                return Err(Error::new("Send every_s, enabled, or both"));
            }
            let body = Value::Object(prune(vec![
                ("every_s", a.get("every_s").cloned()),
                ("enabled", a.get("enabled").cloned()),
            ]));
            c.client
                .put(
                    &format!("/api/v1/schedules/{}", enc(a.req("kind"))),
                    Some(&body),
                )
                .await
        },
    );

    r.tool(
        "run_schedule",
        "Run a scheduled Job kind now without moving its clock. Answers job_id (see get_job), or already: true when one is running. 409 while its part is off or in safe mode.",
        object(vec![("kind", schedule_kind())]),
        Ann::Write,
        |c, a| async move {
            c.client
                .post(
                    &format!("/api/v1/schedules/{}/run", enc(a.req("kind"))),
                    None,
                )
                .await
        },
    );

    r.tool(
        "preview_rename_library",
        "Preview renaming the whole Library, or title_ids, under the naming settings: old and new path (from, to) or a skip reason per file. Changes nothing. Step one of two: pass the plan_hash to rename_library with the same title_ids.",
        object(vec![
            ("title_ids", rename_titles()),
            ("show_folders", show_folders()),
            ("limit", preview_limit()),
        ]),
        Ann::Read,
        |c, a| async move {
            let folders = a.bool("show_folders") == Some(true);
            let data = match a.get("title_ids") {
                Some(ids) => {
                    let mut body = json!({"title_ids": ids});
                    if folders {
                        body["show_folders"] = json!(true);
                    }
                    c.client.post("/api/v1/rename/preview", Some(&body)).await?
                }
                None => c.client.get(&format!("/api/v1/rename{}", show_folders_qs(folders))).await?,
            };
            let limit = a.get("limit").and_then(Value::as_f64).unwrap_or(100.0);
            summarize_rename(&data, limit)
        },
    );

    r.tool(
        "rename_library",
        "Rename every file the Library preview showed. Step two of two: call preview_rename_library first and pass its plan_hash and the same title_ids. Queues a rename Job (answers job_id); it renames nothing and fails with plan_changed if the plan changed.",
        object(vec![
            ("plan_hash", plan_hash()),
            ("title_ids", rename_titles()),
            ("show_folders", show_folders()),
        ]),
        Ann::Write,
        |c, a| async move {
            let body = Value::Object(prune(vec![
                ("plan_hash", a.get("plan_hash").cloned()),
                ("title_ids", a.get("title_ids").cloned()),
                ("show_folders", a.get("show_folders").cloned()),
            ]));
            c.client.post("/api/v1/rename", Some(&body)).await
        },
    );

    r.tool(
        "preview_rename_title",
        "Preview renaming one title's files: old and new path (from, to) or a skip reason. Changes nothing. Step one of two: pass the plan_hash to rename_title.",
        object(vec![
            ("id", id_arg("Library title id")),
            ("show_folders", show_folders()),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = show_folders_qs(a.bool("show_folders") == Some(true));
            let data = c
                .client
                .get(&format!("/api/v1/titles/{}/rename{qs}", a.js("id")))
                .await?;
            summarize_rename(&data, 100.0)
        },
    );

    r.tool(
        "rename_title",
        "Rename one title's files. Step two of two: call preview_rename_title first and pass its plan_hash. Queues a rename Job (answers job_id); it renames nothing and fails with plan_changed if the plan changed.",
        object(vec![
            ("id", id_arg("Library title id")),
            ("plan_hash", plan_hash()),
            ("file_ids", array(id()).min(1).optional().describe("Only these file_ids (default all)")),
            ("show_folders", show_folders()),
        ]),
        Ann::Write,
        |c, a| async move {
            let body = Value::Object(prune(vec![
                ("plan_hash", a.get("plan_hash").cloned()),
                ("file_ids", a.get("file_ids").cloned()),
                ("show_folders", a.get("show_folders").cloned()),
            ]));
            c.client
                .post(&format!("/api/v1/titles/{}/rename", a.js("id")), Some(&body))
                .await
        },
    );

    r.tool(
        "list_holding",
        "List deleted files that can still be restored from the holding folders, newest first; id goes to restore_from_holding and delete_from_holding.",
        object(vec![
            ("title_id", id().optional().describe("Only this title")),
            ("detailed", detailed_param()),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new().add("title_id", a.get("title_id")).build();
            let data = c.client.get(&format!("/api/v1/holding{qs}")).await?;
            summarize_in(&data, "files", summarize_held, a.bool("detailed") == Some(true))
        },
    );

    r.tool(
        "restore_from_holding",
        "Restore deleted files from the holding folders. A taken place is never overwritten: the result says taken (and can_swap), then call again with how. A deleted title comes back to the Library.",
        object(vec![
            ("ids", array(id()).min(1).describe("File ids from list_holding")),
            (
                "how",
                string_enum(&["both", "swap"])
                    .optional()
                    .describe("If the place is taken: both keeps both, swap replaces the tracked copy (needs can_swap)"),
            ),
        ]),
        Ann::Write,
        |c, a| async move {
            let body = Value::Object(prune(vec![
                ("ids", a.get("ids").cloned()),
                ("how", a.get("how").cloned()),
            ]));
            c.client.post("/api/v1/holding/restore", Some(&body)).await
        },
    );

    r.tool(
        "delete_from_holding",
        "DESTRUCTIVE: delete files from the holding folders for good, before their keep time is over. Cannot be undone; nothing can restore them afterwards. Owner only. Returns a result per file.",
        object(vec![
            ("ids", array(id()).min(1).max(5000).describe("File ids from list_holding")),
            ("confirm", literal_true().describe("Must be true: the files are gone for good")),
        ]),
        Ann::Destructive,
        |c, a| async move {
            let body = json!({"ids": a.value("ids")});
            c.client.post("/api/v1/holding/delete", Some(&body)).await
        },
    );
}
