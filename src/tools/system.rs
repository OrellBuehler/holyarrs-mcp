use crate::prelude::*;

const CHECK_KEYS: [&str; 7] = [
    "key",
    "kind",
    "subject",
    "state",
    "message",
    "since",
    "checked_at",
];

const STATE_KEYS: [&str; 9] = [
    "key",
    "kind",
    "name",
    "state",
    "reason",
    "since",
    "stuck",
    "restarts",
    "last_pass",
];

fn detailed_param() -> S {
    boolean().optional().describe("Raw payload")
}

fn digits(b: &[u8]) -> bool {
    b.iter().all(u8::is_ascii_digit)
}

fn date_or_time(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() < 10
        || !digits(&b[0..4])
        || b[4] != b'-'
        || !digits(&b[5..7])
        || b[7] != b'-'
        || !digits(&b[8..10])
    {
        return false;
    }
    if b.len() == 10 {
        return true;
    }
    if b[10] != b'T' {
        return false;
    }
    let rest = &b[11..];
    let run = rest
        .iter()
        .take_while(|c| c.is_ascii_digit() || **c == b':' || **c == b'.')
        .count();
    if run == 0 {
        return false;
    }
    let tail = &rest[run..];
    tail == b"Z"
        || (tail.len() == 6
            && (tail[0] == b'+' || tail[0] == b'-')
            && digits(&tail[1..3])
            && tail[3] == b':'
            && digits(&tail[4..6]))
}

const DATE_OR_TIME: Pattern = Pattern {
    source: "^\\d{4}-\\d{2}-\\d{2}(T[\\d:.]+(Z|[+-]\\d{2}:\\d{2}))?$",
    test: date_or_time,
};

fn summarize_check(c: &Value) -> Result<Value> {
    Ok(Value::Object(pick(c, &CHECK_KEYS)))
}

pub fn register(r: &mut Registry) {
    r.tool(
        "get_about",
        "Get this HolyArrs's version, Go and SQLite versions, OS, container flag, schema number, config folder, uptime and start time.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/app/about").await },
    );

    r.tool(
        "get_health",
        "Quick health: ok, version, schema, uptime, state of every source and downloader, URL base and database write timings. list_health_checks says what is wrong.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/health").await },
    );

    r.tool(
        "list_health_checks",
        "List the health checks from their last run, worst first (library folders, disk space, sources, downloaders, backups, update) with state (ok, warning, error), message and since. Does not run them; use run_health_checks for fresh results.",
        object(vec![("detailed", detailed_param())]),
        Ann::Read,
        |c, a| async move {
            let data = c.client.get("/api/v1/health/checks").await?;
            summarize_in(
                &data,
                "checks",
                summarize_check,
                a.bool("detailed") == Some(true),
            )
        },
    );

    r.tool(
        "run_health_checks",
        "Run the health checks now and return fresh results like list_health_checks, all or one group. State changes that hold past the flap guard also send Alerts.",
        object(vec![
            (
                "only",
                string_enum(&["backups", "library_folder", "source", "downloader"])
                    .optional()
                    .describe("Only this group (default all)"),
            ),
            ("detailed", detailed_param()),
        ]),
        Ann::Write,
        |c, a| async move {
            let qs = Qs::new().add("only", a.get("only")).build();
            let data = c
                .client
                .post(&format!("/api/v1/health/checks/run{qs}"), None)
                .await?;
            summarize_in(
                &data,
                "checks",
                summarize_check,
                a.bool("detailed") == Some(true),
            )
        },
    );

    r.tool(
        "get_health_states",
        "Get the running state of every background stage, part and linked app, plus safe mode. Look for a state other than running, a reason, stuck: true or many restarts.",
        object(vec![("detailed", detailed_param())]),
        Ann::Read,
        |c, a| async move {
            let data = c.client.get("/api/v1/health/states").await?;
            summarize_in(
                &data,
                "states",
                |s| Ok(Value::Object(pick(s, &STATE_KEYS))),
                a.bool("detailed") == Some(true),
            )
        },
    );

    r.tool(
        "get_disk_space",
        "Get free and total bytes (-1 is unknown) for every library folder.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/health/disks").await },
    );

    r.tool(
        "get_metadata_health",
        "Check whether the metadata server answers: up: true, or up: false with a message.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/metadata/health").await },
    );

    r.tool(
        "get_update_status",
        "Get the update check's last answer: newest version, whether it is newer than the running one, release link, notes and any problem. Never asks the feed itself and never installs anything.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/app/update").await },
    );

    r.tool(
        "get_logs",
        "Read the app log, newest first. Needs an API key with the admin scope (403 otherwise). Secrets are masked. Returns lines (at, level, text), the total and the offset and limit used; 503 when this install keeps no log file.",
        object(vec![
            (
                "level",
                string_enum(&["info", "warning", "error"])
                    .optional()
                    .describe("Lowest level to show (default all)"),
            ),
            (
                "q",
                string()
                    .max(200)
                    .optional()
                    .describe("Only lines containing this text, any case"),
            ),
            (
                "from",
                string()
                    .regex(DATE_OR_TIME)
                    .optional()
                    .describe("Start day (2026-10-01) or RFC 3339 time"),
            ),
            (
                "to",
                string()
                    .regex(DATE_OR_TIME)
                    .optional()
                    .describe("End day (included) or RFC 3339 time"),
            ),
            ("offset", int().min(0).optional().describe("Lines to skip")),
            (
                "limit",
                int()
                    .min(1)
                    .max(200)
                    .optional()
                    .describe("Lines to return (default 50)"),
            ),
        ]),
        Ann::Read,
        |c, a| async move {
            let limit = a.get("limit").cloned().unwrap_or_else(|| json!(50));
            let qs = Qs::new()
                .add("level", a.get("level"))
                .add("q", a.get("q"))
                .add("from", a.get("from"))
                .add("to", a.get("to"))
                .add("offset", a.get("offset"))
                .add("limit", Some(&limit))
                .build();
            c.client.get(&format!("/api/v1/logs{qs}")).await
        },
    );

    r.tool(
        "list_parts",
        "List the app's parts (movies, shows, music, subtitles, requests, sources) with on/off, running state, why one is not running, and whether safe mode is active. Read only; detailed adds the screen-to-part map and stages.",
        object(vec![("detailed", detailed_param())]),
        Ann::Read,
        |c, a| async move {
            let data = c.client.get("/api/v1/parts").await?;
            if a.bool("detailed") == Some(true) {
                return Ok(data);
            }
            if data.is_null() {
                return Err(Error::named(
                    "TypeError",
                    "Cannot destructure property 'parts' of 'data' as it is null.",
                ));
            }
            let mut out = Map::new();
            if let Some(v) = prop(&data, "safe_mode") {
                out.insert("safe_mode".into(), v.clone());
            }
            if let Some(v) = prop(&data, "parts") {
                out.insert("parts".into(), v.clone());
            }
            Ok(Value::Object(out))
        },
    );

    r.tool(
        "list_messages",
        "List the in-app messages of this key's user, newest first, with the unread count. Approvers also get how many requests wait; library managers how many reports are open.",
        object(vec![(
            "limit",
            int()
                .min(1)
                .max(500)
                .optional()
                .describe("Messages to return (default 30)"),
        )]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new().add("limit", a.get("limit")).build();
            c.client.get(&format!("/api/v1/messages{qs}")).await
        },
    );

    r.tool(
        "mark_messages_read",
        "Mark every in-app message of this key's user as read; single messages cannot be picked.",
        object(vec![]),
        Ann::Update,
        |c, _| async move { c.client.post("/api/v1/messages/read", None).await },
    );
}
