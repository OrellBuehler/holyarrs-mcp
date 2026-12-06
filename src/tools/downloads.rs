use crate::prelude::*;
use crate::tools::shared::*;

const DOWNLOAD_KEYS: &[&str] = &[
    "id",
    "title",
    "title_id",
    "kind",
    "year",
    "version",
    "album",
    "covers",
    "name",
    "phase",
    "state",
    "text",
    "progress",
    "speed",
    "up_speed",
    "eta",
    "size",
    "downloader",
    "downloader_id",
    "protocol",
    "seeds",
    "peers",
    "ratio",
    "can_act",
    "can_import",
    "refused_why",
    "replaced",
    "client_hint",
    "tracker_problem",
    "client_locked",
    "downloader_gone",
    "cleanup_wait",
    "clear_waiting",
    "source_name",
    "hash",
    "category",
    "slot_state",
];

const IMPORT_KEYS: &[&str] = &[
    "id",
    "download_id",
    "from_path",
    "kind",
    "mode",
    "state",
    "created_at",
];

const MATCH_KEYS: &[&str] = &[
    "id",
    "downloader_id",
    "hash",
    "name",
    "state",
    "title_id",
    "covers",
    "how",
    "matched_at",
];

const CANDIDATE_KEYS: &[&str] = &["id", "kind", "name", "year", "score"];

const SCAN_FILE_KEYS: &[&str] = &[
    "path",
    "name",
    "size",
    "kind",
    "quality",
    "in_library",
    "note",
];

const GUESS_KEYS: &[&str] = &[
    "title_id",
    "title_name",
    "title_kind",
    "year",
    "version_id",
    "season",
    "episode",
    "slot_id",
    "has_file",
    "confidence",
    "detail",
    "album_id",
    "album_name",
    "disc",
    "track",
    "track_name",
    "reason",
];

const VIEW_NOISE: &[&str] = &["outside_rest", "revs", "boot", "next_cursor"];

const OBJECT_PROTOTYPE_KEYS: &[&str] = &[
    "constructor",
    "__defineGetter__",
    "__defineSetter__",
    "hasOwnProperty",
    "__lookupGetter__",
    "__lookupSetter__",
    "isPrototypeOf",
    "propertyIsEnumerable",
    "toString",
    "valueOf",
    "toLocaleString",
];

fn snake_key(key: &str) -> String {
    let head = match key.strip_suffix("IDs") {
        Some(head) => format!("{head}Ids"),
        None => key.to_string(),
    };
    let chars: Vec<char> = head.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < chars.len() {
        out.push(chars[i]);
        let boundary = i + 1 < chars.len()
            && (chars[i].is_ascii_lowercase() || chars[i].is_ascii_digit())
            && chars[i + 1].is_ascii_uppercase();
        if boundary {
            out.push('_');
            out.push(chars[i + 1]);
            i += 2;
        } else {
            i += 1;
        }
    }
    out.to_lowercase()
}

fn snake_keys(item: &Map<String, Value>) -> Map<String, Value> {
    let mut out = Map::new();
    for (k, v) in item {
        out.insert(snake_key(k), v.clone());
    }
    out
}

fn count_outcome(outcomes: &mut Map<String, Value>, key: String) {
    let next = match outcomes.get(&key) {
        Some(Value::String(s)) => json!(format!("{s}1")),
        Some(n) => json!(n.as_i64().unwrap_or(0) + 1),
        None if key == "__proto__" => return,
        None if key == "constructor" => json!("function Object() { [native code] }1"),
        None if OBJECT_PROTOTYPE_KEYS.contains(&key.as_str()) => {
            json!(format!("function {key}() {{ [native code] }}1"))
        }
        None => json!(1),
    };
    outcomes.insert(key, next);
}

fn summarize_download(d: &Value) -> Result<Value> {
    Ok(Value::Object(pick(d, DOWNLOAD_KEYS)))
}

fn summarize_import(raw: &Value) -> Result<Value> {
    let i = match raw {
        Value::Null => {
            return Err(Error::named(
                "TypeError",
                "Cannot convert undefined or null to object",
            ))
        }
        Value::Object(m) => Value::Object(snake_keys(m)),
        _ => Value::Object(Map::new()),
    };
    let results = rows(prop(&i, "result"));
    let mut outcomes = Map::new();
    for r in &results {
        let outcome = match prop(r, "outcome").filter(|v| !v.is_null()) {
            Some(v) => to_js_string(v),
            None => "unknown".to_string(),
        };
        count_outcome(&mut outcomes, outcome);
    }
    let errors: Vec<Value> = results
        .iter()
        .filter_map(|r| prop(r, "error"))
        .filter(|e| truthy(e))
        .cloned()
        .collect();
    let mut out = pick(&i, IMPORT_KEYS);
    if let Some(Value::Array(plan)) = prop(&i, "plan") {
        out.insert("files".into(), json!(plan.len()));
    }
    if !results.is_empty() {
        out.insert("outcomes".into(), Value::Object(outcomes));
    }
    if !errors.is_empty() {
        out.insert(
            "errors".into(),
            Value::Array(errors.into_iter().take(5).collect()),
        );
    }
    Ok(Value::Object(out))
}

fn summarize_match(m: &Value) -> Result<Value> {
    let candidates = match read(m, "candidates")? {
        Some(Value::Array(items)) => Some(Value::Array(
            items
                .iter()
                .map(|c| Value::Object(pick(c, CANDIDATE_KEYS)))
                .collect(),
        )),
        _ => None,
    };
    let mut out = pick(m, MATCH_KEYS);
    if let Some(c) = candidates {
        out.insert("candidates".into(), c);
    }
    Ok(Value::Object(out))
}

fn summarize_scan_file(f: &Value) -> Result<Value> {
    let guess = read(f, "guess")?.cloned().unwrap_or(Value::Null);
    let mut out = pick(f, SCAN_FILE_KEYS);
    out.insert("guess".into(), Value::Object(pick(&guess, GUESS_KEYS)));
    Ok(Value::Object(out))
}

fn shape_view(data: Value, detailed: bool) -> Result<Value> {
    if !matches!(data, Value::Object(_) | Value::Array(_)) {
        return Ok(data);
    }
    let mut base = spread(&data);
    if !detailed {
        base = base
            .into_iter()
            .filter(|(k, _)| !VIEW_NOISE.contains(&k.as_str()))
            .collect();
    }
    let mut kept = Vec::new();
    for r in rows(base.get("downloads")) {
        if read(r, "outside")?.is_some_and(truthy) || read(r, "client_item")?.is_some_and(truthy) {
            continue;
        }
        kept.push(r.clone());
    }
    base.insert("downloads".into(), Value::Array(kept));
    summarize_in(
        &Value::Object(base),
        "downloads",
        summarize_download,
        detailed,
    )
}

fn shape_scan(data: Value, limit: usize, detailed: bool) -> Result<Value> {
    if detailed || !matches!(data, Value::Object(_) | Value::Array(_)) {
        return Ok(data);
    }
    let files = rows(prop(&data, "files"));
    let mut out = pick(&data, &["path", "more"]);
    out.insert("total".into(), json!(files.len()));
    out.insert("shown".into(), json!(files.len().min(limit)));
    let mut shown = Vec::new();
    for f in files.into_iter().take(limit) {
        shown.push(summarize_scan_file(f)?);
    }
    out.insert("files".into(), Value::Array(shown));
    Ok(Value::Object(out))
}

fn download_id() -> S {
    id_arg("Download id from list_downloads")
}

pub fn register(r: &mut Registry) {
    r.tool(
        "list_downloads",
        "List the Downloads screen: what HolyArrs sent to its Downloaders and where each stands (phase, progress, speed, eta, text). The id works with the other download tools.",
        object(vec![
            ("limit", number().optional().describe("How many downloads (default 100)")),
            ("detailed", boolean().optional().describe("Raw rows (large)")),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new().add("limit", a.get("limit")).build();
            let data = c.client.get(&format!("/api/v1/downloads/view{qs}")).await?;
            shape_view(data, a.bool("detailed") == Some(true))
        },
    );

    r.tool(
        "list_download_clients",
        "List each Downloader with its state: kind, protocol, whether HolyArrs can control it, paused, speeds, limits, free space or an error.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/downloads/clients").await },
    );

    r.tool(
        "control_download",
        "Control one active download: pause, resume, top (first in the queue), recheck (re-hash files) or reannounce (ask trackers again); the last two are torrent-only. cancel_removal drops a removal still waiting on the Downloader, so the download stays there. 409 when not active or the Downloader is read-only or lacks that control.",
        object(vec![
            ("id", download_id()),
            (
                "action",
                string_enum(&["pause", "resume", "top", "recheck", "reannounce", "cancel_removal"])
                    .describe("What to do"),
            ),
        ]),
        Ann::Update,
        |c, a| async move {
            let action = a.req("action").replacen('_', "-", 1);
            c.client
                .post(&format!("/api/v1/downloads/{}/{action}", a.js("id")), None)
                .await
        },
    );

    r.tool(
        "set_downloads_paused",
        "Pause or resume everything in every Downloader HolyArrs may change (read-only ones are skipped).",
        object(vec![("paused", boolean().describe("true pauses, false resumes"))]),
        Ann::Update,
        |c, a| async move {
            let path = if a.bool("paused") == Some(true) {
                "pause-all"
            } else {
                "resume-all"
            };
            c.client
                .post(&format!("/api/v1/downloads/{path}"), None)
                .await
        },
    );

    r.tool(
        "remove_download",
        "Remove a download from its Downloader, active or finished. Files are deleted only when delete_files is true (this tool sends false, whatever the server setting). turn_down also puts the release on the Turned down list. Never undoes an import. 409 while it is being imported or when the Downloader is read-only.",
        object(vec![
            ("id", download_id()),
            ("delete_files", boolean().optional().describe("Also delete the files (default false)")),
            ("turn_down", boolean().optional().describe("Also turn the release down (default false)")),
        ]),
        Ann::Delete,
        |c, a| async move {
            let body = json!({
                "delete_files": a.bool("delete_files").unwrap_or(false),
                "turn_down": a.bool("turn_down").unwrap_or(false),
                "search_again": false,
            });
            c.client
                .post(&format!("/api/v1/downloads/{}/remove", a.js("id")), Some(&body))
                .await
        },
    );

    r.tool(
        "mark_download_failed",
        "Fail an active download by hand. This cannot be undone: the release is turned down for its Slots, HolyArrs searches for the next release at once, and with the remove_failed setting on (the default) the download and its files are deleted. remove_download leaves the release alone.",
        object(vec![("id", download_id())]),
        Ann::Destructive,
        |c, a| async move {
            c.client
                .post(&format!("/api/v1/downloads/{}/mark-failed", a.js("id")), None)
                .await
        },
    );

    r.tool(
        "import_download",
        "Import a finished download again when its import has not happened or failed (can_import true). Runs in the background; check list_downloads afterwards.",
        object(vec![("id", download_id())]),
        Ann::Write,
        |c, a| async move {
            c.client
                .post(&format!("/api/v1/downloads/{}/import", a.js("id")), None)
                .await
        },
    );

    r.tool(
        "list_imports",
        "List the newest imports (files placed into the library): download_id, from_path, state, files, outcomes and the first errors. detailed gives the result of every file.",
        object(vec![
            ("limit", number().optional().describe("How many imports (default 20)")),
            ("detailed", boolean().optional().describe("Raw records (large)")),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new().add("limit", a.get("limit")).build();
            let data = c.client.get(&format!("/api/v1/imports{qs}")).await?;
            summarize_in(&data, "imports", summarize_import, a.bool("detailed") == Some(true))
        },
    );

    r.tool(
        "list_download_matches",
        "List the Confirm match list: torrents HolyArrs did not send and could not match to a Library title for sure, with candidates and scores. Answer with answer_download_match.",
        object(vec![("detailed", boolean().optional().describe("Raw matches with posters (large)"))]),
        Ann::Read,
        |c, a| async move {
            let data = c.client.get("/api/v1/downloads/matches").await?;
            summarize_in(&data, "matches", summarize_match, a.bool("detailed") == Some(true))
        },
    );

    r.tool(
        "answer_download_match",
        "Answer one Confirm match entry. A candidate id adds the title to the Library (not searched, not kept up to date) and links the torrent to it. Nothing is downloaded or deleted.",
        object(vec![
            ("id", id_arg("Match id from list_download_matches")),
            (
                "answer",
                string().describe("A candidate id from the entry (e.g. tmdb:603), not_media or skip"),
            ),
        ]),
        Ann::Write,
        |c, a| async move {
            let body = match a.req("answer") {
                "not_media" => json!({"not_media": true}),
                "skip" => json!({"skip": true}),
                answer => json!({"candidate": answer}),
            };
            c.client
                .post(&format!("/api/v1/downloads/matches/{}/pick", a.js("id")), Some(&body))
                .await
        },
    );

    r.tool(
        "run_download_matching",
        "Make every unmatched torrent due for matching again, failed lookups included. Runs in the background; read the result with list_download_matches.",
        object(vec![]),
        Ann::Write,
        |c, _| async move { c.client.post("/api/v1/downloads/matches/run", None).await },
    );

    r.tool(
        "confirm_download_edition",
        "Record the edition (such as Director's Cut) of a finished movie download after you checked its files really are that edition, so an import stopped on it can go on. confirm must be true.",
        object(vec![
            ("id", download_id()),
            ("edition", string().min(1).describe("Edition label")),
            ("confirm", boolean().describe("true once you checked the edition")),
        ]),
        Ann::Update,
        |c, a| async move {
            let body = json!({"edition": a.value("edition"), "confirm": a.value("confirm")});
            c.client
                .put(&format!("/api/v1/downloads/{}/edition", a.js("id")), Some(&body))
                .await
        },
    );

    r.tool(
        "clear_waiting_downloads",
        "Try now to clear imported usenet downloads still waiting to be cleared from their Downloader, instead of at the next retry. Returns { left: n }, how many still wait.",
        object(vec![]),
        Ann::Delete,
        |c, _| async move { c.client.post("/api/v1/downloads/clear-now", None).await },
    );

    r.tool(
        "scan_manual_import",
        "Scan a folder or file for video and music files to import by hand, guessing the movie, episode or track (guess.slot_id). Read only; the path must be in a Library, Downloader or import folder.",
        object(vec![
            ("path", string().describe("Absolute path of a folder or file")),
            ("detailed", boolean().optional().describe("Raw scan (large)")),
        ]),
        Ann::Read,
        |c, a| async move {
            let body = json!({"path": a.value("path")});
            let data = c.client.post("/api/v1/manual-import/scan", Some(&body)).await?;
            shape_scan(data, 200, a.bool("detailed") == Some(true))
        },
    );

    r.tool(
        "import_files_by_hand",
        "Import chosen files into their Slots (1 to 500), from scan_manual_import. A Slot that already has a file refuses unless replace is true (the old file goes to Recently deleted). Each file gets its own result; the others still go.",
        object(vec![(
            "items",
            array(object(vec![
                ("path", string().describe("Absolute path of the file")),
                (
                    "slot_id",
                    number().describe("Slot to fill (a movie Version, an episode or a track)"),
                ),
                (
                    "replace",
                    boolean().optional().describe("Replace the Slot's existing file (default false)"),
                ),
            ]))
            .min(1)
            .max(500)
            .describe("The files to import"),
        )]),
        Ann::Write,
        |c, a| async move {
            let body = json!({"items": a.value("items")});
            c.client.post("/api/v1/manual-import", Some(&body)).await
        },
    );
}
