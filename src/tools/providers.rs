use crate::prelude::*;
use crate::tools::shared::*;

const ADOPT_PART_BYTES: usize = 32 * 1024;
const ADOPT_PART_MOST: usize = 250;

const HIDDEN: &str = "[hidden]";

fn seasons_choice() -> S {
    string_enum(&["future", "all", "have", "latest", "pilot", "none"])
}

const PICK_RULES_BODY: &str = r#"Body keys (get_pick_rules shows an example):
steps [{quality, allowed}]: every step of the kind once, worst to best, at least one allowed (a preset's body lists them).
good_enough_at: an allowed step where the search for better stops.
traits [{trait, points}]: points added for a trait. Video: hevc, ddp_audio, web_dl, upscaled, dubbed_only, hardcoded_subs, 3d, cam, telesync, remux, av1, dv, hdr10, hdr10plus, atmos, h264, dts_audio, truehd_audio, dv_no_fallback, sdr_4k. Music: cd_source, web_source, vinyl_source, log_cue, hires, mp3, aac, opus, vorbis, flac, alac, single_image, lossy_transcode, deluxe. Own traits: own:<id> (list_own_traits).
must_have, never: trait keys (never also sample, executable, password_protected, disc_image).
min_points, upgrade_min_points (gain needed to replace the file), good_enough_points?
size_limits {"<step>" or "*": {min, max, preferred?, per_minute}}: bytes.
protocol {prefer: torrent|usenet|either, wait_minutes_torrent, wait_minutes_usenet, skip_wait_at_good_enough}.
language {wanted: [codes], original_ok, wait_days, french_versions?}.
order: quality_then_points|points_then_quality.
proper_policy {mode: take_any|same_group_only|prefer_only|ignore, max_age_days}.
Optional: blocked_groups, tags, devices, replace_under_min, equal_steps."#;

const TRAIT_TERMS_TEXT: &str = "1 to 50 terms. name/group: words (case-insensitive) or /regex/. size: one GB range such as 60-, -8 or 2-8";

const SOURCE_KEYS: [&str; 14] = [
    "id",
    "name",
    "format",
    "site",
    "protocol",
    "priority",
    "state",
    "kinds",
    "use_for",
    "tags",
    "min_seeders",
    "downloader_id",
    "health",
    "summary",
];

const DOWNLOADER_KEYS: [&str; 16] = [
    "id",
    "name",
    "kind",
    "protocol",
    "url",
    "priority",
    "category",
    "category_movies",
    "category_shows",
    "category_music",
    "tags",
    "writable",
    "own_only",
    "active_downloads",
    "health",
    "checked_at",
];

const OWN_TRAIT_KEYS: [&str; 7] = ["id", "key", "name", "match", "terms", "source", "app"];

const KINDS: [&str; 3] = ["movie", "show", "music"];

const PAUSABLES: [(&str, &str, &str, &str); 2] = [
    (
        "set_source_paused",
        "sources",
        "Source",
        "Pause a Source (HolyArrs stops using it; shown 'paused by you') or resume one you paused. Returns the Source.",
    ),
    (
        "set_downloader_paused",
        "downloaders",
        "Downloader",
        "Pause a Downloader (nothing new is sent to it; downloads already there are still followed and the client's own downloads keep running) or resume it, clearing any rest or failure count. Returns the Downloader.",
    ),
];

const ACTIONS: [(&str, &str, &str, &str, &str); 9] = [
    (
        "test_source",
        "sources",
        "test",
        "Source",
        "Test a Source now: returns ok, milliseconds, an explanation and its health. Success ends a back-off pause; a failure only shows in its health.",
    ),
    (
        "retry_source",
        "sources",
        "try",
        "Source",
        "Try a Source that HolyArrs paused itself after failures right now instead of waiting: ends the pause and runs test_source; a failure restores the back-off.",
    ),
    (
        "check_bridge",
        "bridges",
        "check",
        "Bridge",
        "Check a Jackett or Prowlarr bridge now. Jackett: syncs its sites into Sources (a new site adds a Source, a gone site removes its Source). Prowlarr: runs its 'Sync App Indexers'. Returns the bridge.",
    ),
    (
        "test_downloader",
        "downloaders",
        "test",
        "Downloader",
        "Test a saved Downloader (asks for its version): returns ok, milliseconds, an explanation and its health. Success ends a rest.",
    ),
    (
        "test_media_server",
        "media-servers",
        "test",
        "Media server",
        "Test a media server's address and token. Returns ok and what it found, or the refusal.",
    ),
    (
        "check_library_folder",
        "library-folders",
        "check",
        "Library folder",
        "Check a Library folder now: path exists, writable, free space, hardlinks from the download folders. Returns the folder with health and health_reason.",
    ),
    (
        "undo_tidy_library_folder",
        "library-folders",
        "tidy/undo",
        "Library folder",
        "Undo the last tidy: moves the files back and removes the folders it made (preview_tidy_library_folder shows undo_files). Returns {moved, failed}.",
    ),
    (
        "sync_outside_list",
        "outside-lists",
        "sync",
        "Outside list",
        "Read an Outside list now instead of on schedule; new entries are added to the Library. Returns {job_id}; follow it with get_job.",
    ),
    (
        "test_alert",
        "alerts",
        "test",
        "Alert",
        "Send a real test message through an Alert. Returns {sent: true}, or the service's error.",
    ),
];

fn is_hash(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

const HASH_PATTERN: Pattern = Pattern {
    source: "^[0-9a-f]{64}$",
    test: is_hash,
};

fn summarize_own_trait(t: &Value) -> Result<Value> {
    let mut out = pick(t, &OWN_TRAIT_KEYS);
    if let Some(Value::Array(specs)) = read(t, "specs")? {
        out.insert("spec_count".into(), json!(specs.len()));
    }
    Ok(Value::Object(out))
}

fn hide_alert_secrets(data: Value) -> Result<Value> {
    let Value::Object(obj) = &data else {
        return Ok(data);
    };
    let Some(Value::Array(alerts)) = obj.get("alerts") else {
        return Ok(data);
    };
    let mut hidden = Vec::new();
    for alert in alerts {
        let mut out = spread(alert);
        if read(alert, "topic")?.is_some_and(truthy) {
            out.insert("topic".into(), json!(HIDDEN));
        }
        if read(alert, "user_key")?.is_some_and(truthy) {
            out.insert("user_key".into(), json!(HIDDEN));
        }
        hidden.push(Value::Object(out));
    }
    let mut out = obj.clone();
    out.insert("alerts".into(), Value::Array(hidden));
    Ok(Value::Object(out))
}

fn destructure_error(what: &str) -> Error {
    Error::named(
        "TypeError",
        format!("Cannot destructure property 'synced' of 'base.body' as it is {what}."),
    )
}

fn trait_terms() -> S {
    array(string()).min(1).max(50).describe(TRAIT_TERMS_TEXT)
}

pub fn register(r: &mut Registry) {
    r.tool(
        "list_sources",
        "List Sources (indexers): id, name, format, site, protocol, priority, state (enabled, paused after failures, disabled by you), health, kinds, tags, last-day call counts. Added in the HolyArrs UI.",
        object(vec![(
            "detailed",
            boolean()
                .optional()
                .describe("Full objects (categories, limits, proxy) instead of the summary"),
        )]),
        Ann::Read,
        |c, a| async move {
            let data = c.client.get("/api/v1/sources").await?;
            summarize_in(
                &data,
                "sources",
                |s| Ok(Value::Object(pick(s, &SOURCE_KEYS))),
                a.bool("detailed") == Some(true),
            )
        },
    );

    r.tool(
        "get_source_stats",
        "Get one Source's health and call stats: last-day summary, calls and failures per day, recent calls with outcome.",
        object(vec![
            ("id", id_arg("Source id")),
            ("days", int().min(1).max(90).optional().describe("Days of history (default 14)")),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new().add("days", a.get("days")).build();
            c.client
                .get(&format!("/api/v1/sources/{}/stats{qs}", a.js("id")))
                .await
        },
    );

    r.tool(
        "test_source_search",
        "Run one test search on every enabled Source and report per Source whether it answered, how many results and how fast. Nothing is paused; each call counts in the Source's stats.",
        object(vec![
            ("query", string().max(200).optional().describe("Search text (default 'The Matrix'; an artist for music)")),
            ("kind", string_enum(&KINDS).optional().describe("Kind of search (default movie)")),
        ]),
        Ann::Write,
        |c, a| async move {
            let body = Value::Object(prune(vec![
                ("query", a.get("query").cloned()),
                ("kind", a.get("kind").cloned()),
            ]));
            c.client.post("/api/v1/sources/check", Some(&body)).await
        },
    );

    r.tool(
        "list_source_sites",
        "List the built-in sites a Source can read directly: id (a Source's 'site' value), name, address, private, kinds, pacing.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/sources/sites").await },
    );

    r.tool(
        "list_bridges",
        "List Jackett and Prowlarr bridges: id, kind, address, last check and error, sites offered, Sources made from them, plus home_ip. Bridges are added in the HolyArrs UI.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/bridges").await },
    );

    r.tool(
        "list_downloaders",
        "List Downloaders (download clients): id, name, kind, address, priority, categories, writable, active downloads and health. Downloaders are added in the HolyArrs UI.",
        object(vec![(
            "detailed",
            boolean()
                .optional()
                .describe("Full objects (path map, seeding rules) instead of the summary"),
        )]),
        Ann::Read,
        |c, a| async move {
            let data = c.client.get("/api/v1/downloaders").await?;
            summarize_in(
                &data,
                "downloaders",
                |d| Ok(Value::Object(pick(d, &DOWNLOADER_KEYS))),
                a.bool("detailed") == Some(true),
            )
        },
    );

    r.tool(
        "set_downloader_speed_limit",
        "Set a Downloader's speed cap in bytes per second (1 MiB/s is 1048576), 0 for no limit. Both directions are set together, so resend the current value of the one you keep. Not every client kind supports it.",
        object(vec![
            ("id", id_arg("Downloader id")),
            ("down", int().min(0).describe("Download limit, bytes per second")),
            ("up", int().min(0).describe("Upload limit, bytes per second")),
        ]),
        Ann::Update,
        |c, a| async move {
            let body = json!({"down": a.value("down"), "up": a.value("up")});
            c.client
                .put(
                    &format!("/api/v1/downloaders/{}/speed-limit", a.js("id")),
                    Some(&body),
                )
                .await
        },
    );

    r.tool(
        "list_media_servers",
        "List media servers (Plex, Jellyfin, Emby...): id, name, kind, address, enabled, notify events, path mapping, last result. Media servers are added in the HolyArrs UI.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/media-servers").await },
    );

    r.tool(
        "get_watch_links",
        "Get where a Library title opens on the Plex, Jellyfin and Emby servers: [{server, kind, url}], empty if none has it.",
        object(vec![("title_id", id_arg("Library title id (list_titles)"))]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new().add("title", a.get("title_id")).build();
            c.client
                .get(&format!("/api/v1/media-servers/watch-links{qs}"))
                .await
        },
    );

    r.tool(
        "list_library_folders",
        "List Library folders (root folders): id, path, kind, label, default Pick rules id, free space, health and settings such as look_only.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/library-folders").await },
    );

    r.tool(
        "scan_library_folder",
        "Queue a dry-run scan of a Library folder for folders HolyArrs could adopt; nothing is adopted. Returns {job_id}; get_job shows the plan's counts and the folders needing a choice, with a 'next' marker for a big folder. Then adopt_library_folder.",
        object(vec![
            ("id", id_arg("Library folder id")),
            ("after", string().optional().describe("Previous plan's 'next' marker, to scan the rest")),
        ]),
        Ann::Write,
        |c, a| async move {
            let body = a
                .str("after")
                .filter(|s| !s.is_empty())
                .map(|s| json!({"after": s}));
            c.client
                .post(
                    &format!("/api/v1/library-folders/{}/scan", a.js("id")),
                    body.as_ref(),
                )
                .await
        },
    );

    r.tool(
        "adopt_library_folder",
        "Adopt folders already on disk as Library titles with their files (no download). scan_job_id takes every folder a finished scan_library_folder job matched; folders adds chosen ones (unsure, unmatched: id from the scan's match or others). Queues a Job per 250 folders (answers job_id, or job_ids, and the folder count).",
        object(vec![
            ("id", id_arg("Library folder id")),
            ("scan_job_id", id().optional().describe("Finished scan_library_folder job: adopt its matched folders")),
            (
                "folders",
                array(object(vec![
                    ("folder", string().min(1).describe("Folder name as the scan gives it")),
                    ("tmdb_id", string().optional().describe("Movie: TMDB id")),
                    ("id", string().optional().describe("Show <source>:<id> or artist mbid:<id>")),
                    ("seasons", seasons_choice().optional().describe("Show: episodes to keep up to date")),
                ]))
                .min(1)
                .optional()
                .describe("Folders to adopt, each with tmdb_id or id"),
            ),
            ("seasons", seasons_choice().optional().describe("Shows from the scan: episodes to keep up to date (default show settings)")),
            ("follow", boolean().optional().describe("Keep adopted titles up to date (default true)")),
        ]),
        Ann::Write,
        |c, a| async move {
            let mut chosen: Vec<Value> = Vec::new();
            if a.has("scan_job_id") {
                let job = c.client.get(&format!("/api/v1/jobs/{}", a.js("scan_job_id"))).await?;
                let plan = job
                    .as_object()
                    .and_then(|m| m.iter().find(|(k, _)| k.eq_ignore_ascii_case("result")))
                    .and_then(|(_, r)| prop(r, "plan"))
                    .filter(|p| prop(p, "folders").is_some())
                    .ok_or_else(|| Error::new("that job holds no scan plan; wait until the scan_library_folder job is done"))?;
                if prop(plan, "library_folder_id").and_then(Value::as_f64) != a.get("id").and_then(Value::as_f64) {
                    return Err(Error::new("that scan is of another Library folder"));
                }
                let shows = prop(plan, "kind").and_then(Value::as_str) == Some("show");
                for f in rows(prop(plan, "folders")) {
                    if prop(f, "status").and_then(Value::as_str) != Some("matched") {
                        continue;
                    }
                    let (Some(folder), Some(m)) = (prop(f, "folder"), prop(f, "match")) else {
                        continue;
                    };
                    let mut row = Map::new();
                    row.insert("folder".into(), folder.clone());
                    match prop(m, "id").filter(|v| v.as_str().is_some_and(|s| !s.is_empty())) {
                        Some(id) => row.insert("id".into(), id.clone()),
                        None => row.insert("tmdb_id".into(), prop(m, "tmdb_id").cloned().unwrap_or(Value::Null)),
                    };
                    if let (true, Some(s)) = (shows, a.get("seasons")) {
                        row.insert("seasons".into(), s.clone());
                    }
                    chosen.push(Value::Object(row));
                }
            }
            if let Some(Value::Array(extra)) = a.get("folders") {
                let names: Vec<&Value> = extra.iter().filter_map(|f| prop(f, "folder")).collect();
                chosen.retain(|f| !names.contains(&prop(f, "folder").unwrap_or(&Value::Null)));
                chosen.extend(extra.iter().cloned());
            }
            if chosen.is_empty() {
                return Err(Error::new("nothing to adopt: send scan_job_id of a scan with matched folders, or folders"));
            }
            let count = chosen.len();
            let mut parts: Vec<Vec<Value>> = Vec::new();
            let mut size = 0;
            for f in chosen {
                let b = serde_json::to_string(&f).map_or(0, |s| s.len()) + 1;
                match parts.last_mut() {
                    Some(p) if size + b <= ADOPT_PART_BYTES && p.len() < ADOPT_PART_MOST => p.push(f),
                    _ => {
                        parts.push(vec![f]);
                        size = 0;
                    }
                }
                size += b;
            }
            let path = format!("/api/v1/library-folders/{}/adopt", a.js("id"));
            let mut jobs = Vec::new();
            let mut sent = 0;
            let mut data = Value::Null;
            for part in &parts {
                let mut body = Map::new();
                body.insert("folders".into(), Value::Array(part.clone()));
                if let Some(v) = a.get("follow") {
                    body.insert("follow".into(), v.clone());
                }
                data = match c.client.post(&path, Some(&Value::Object(body))).await {
                    Ok(d) => d,
                    Err(e) if sent > 0 => {
                        return Err(Error::new(format!(
                            "{} (after {sent} of {count} folders were queued in jobs {})",
                            e.message,
                            Value::Array(jobs)
                        )))
                    }
                    Err(e) => return Err(e),
                };
                jobs.push(prop(&data, "job_id").cloned().unwrap_or(Value::Null));
                sent += part.len();
            }
            if parts.len() == 1 {
                let mut out = spread(&data);
                out.insert("folders".into(), json!(count));
                return Ok(Value::Object(out));
            }
            Ok(json!({"job_ids": jobs, "folders": count}))
        },
    );

    r.tool(
        "preview_tidy_library_folder",
        "Preview 'Tidy my folders' for a movie Library folder (loose movie files get a folder each); moves nothing. Returns moves, blocked, unmatched, undo_files and a hash for tidy_library_folder.",
        object(vec![("id", id_arg("Library folder id (movies)"))]),
        Ann::Read,
        |c, a| async move {
            c.client
                .get(&format!("/api/v1/library-folders/{}/tidy", a.js("id")))
                .await
        },
    );

    r.tool(
        "tidy_library_folder",
        "Apply the tidy from preview_tidy_library_folder: pass its hash; if the folder changed since, nothing moves. Undo with undo_tidy_library_folder. Returns {moved, failed}.",
        object(vec![
            ("id", id_arg("Library folder id (movies)")),
            ("hash", string().regex(HASH_PATTERN).describe("Hash from the preview")),
        ]),
        Ann::Write,
        |c, a| async move {
            let body = json!({"hash": a.value("hash")});
            c.client
                .post(
                    &format!("/api/v1/library-folders/{}/tidy", a.js("id")),
                    Some(&body),
                )
                .await
        },
    );

    r.tool(
        "list_pick_rules",
        "List Pick rules (quality profiles): id, name, kinds, preset, in_use, allowed quality steps (lowest first), stops_at (where it stops looking for better) and steps_edited (a changed preset). get_pick_rules shows the rules themselves.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/pick-rules").await },
    );

    r.tool(
        "get_pick_rules",
        "Get one set of Pick rules in full: name, kinds, revision, body and what uses it. The body is the example for create_pick_rules and update_pick_rules.",
        object(vec![("id", id_arg("Pick rules id"))]),
        Ann::Read,
        |c, a| async move {
            c.client
                .get(&format!("/api/v1/pick-rules/{}", a.js("id")))
                .await
        },
    );

    r.tool(
        "create_pick_rules",
        format!("Make a new set of Pick rules from a complete body, or pass base_id and send only the keys that differ from that set (easiest way to copy a preset). Music rules cannot share kinds with movie or show.\n{PICK_RULES_BODY}"),
        object(vec![
            ("name", string().min(1).max(200).describe("Unique name")),
            ("kinds", array(string_enum(&KINDS)).min(1).max(3).describe("Kinds these rules are for")),
            ("body", record().optional().describe("Rules body; required without base_id, else its keys replace the base's")),
            ("base_id", id().optional().describe("Pick rules id to start from (list_pick_rules)")),
        ]),
        Ann::Write,
        |c, a| async move {
            if a.get("body").is_none() && a.get("base_id").is_none() {
                return Err(Error::new("Send body, or base_id to start from"));
            }
            let mut rules = a.get("body").cloned().unwrap_or_else(|| json!({}));
            if a.get("base_id").is_some() {
                let base = c
                    .client
                    .get(&format!("/api/v1/pick-rules/{}", a.js("base_id")))
                    .await?;
                let mut merged = match read(&base, "body")? {
                    None => return Err(destructure_error("undefined")),
                    Some(Value::Null) => return Err(destructure_error("null")),
                    Some(v) => spread(v),
                };
                merged.shift_remove("synced");
                for (k, v) in a.record("body") {
                    merged.insert(k, v);
                }
                rules = Value::Object(merged);
            }
            let body = json!({"name": a.value("name"), "kinds": a.value("kinds"), "body": rules});
            c.client.post("/api/v1/pick-rules", Some(&body)).await
        },
    );

    r.tool(
        "update_pick_rules",
        "Change a set of Pick rules (body keys as in create_pick_rules; saving re-checks the titles that use it). Given top-level body keys replace the stored ones whole, so send a nested key such as traits in full. A set in use cannot lose a kind in use or switch between video and music.",
        object(vec![
            ("id", id_arg("Pick rules id")),
            ("name", string().min(1).max(200).optional().describe("New name")),
            ("kinds", array(string_enum(&KINDS)).min(1).max(3).optional().describe("New kinds, replacing the old")),
            ("body", record().optional().describe("Body keys to change; the rest keep their value")),
        ]),
        Ann::Update,
        |c, a| async move {
            let path = format!("/api/v1/pick-rules/{}", a.js("id"));
            let current = c.client.get(&path).await?;
            let name = match a.get("name") {
                Some(v) => Some(v.clone()),
                None => read(&current, "name")?.cloned(),
            };
            let kinds = match a.get("kinds") {
                Some(v) => Some(v.clone()),
                None => read(&current, "kinds")?.cloned(),
            };
            let mut merged = spread(read(&current, "body")?.unwrap_or(&Value::Null));
            for (k, v) in a.record("body") {
                merged.insert(k, v);
            }
            let body = Value::Object(prune(vec![
                ("name", name),
                ("kinds", kinds),
                ("body", Some(Value::Object(merged))),
            ]));
            c.client.put(&path, Some(&body)).await
        },
    );

    r.tool(
        "delete_pick_rules",
        "Delete a set of Pick rules. Refused for ready-made sets and when anything uses it (the error says what).",
        object(vec![("id", id_arg("Pick rules id"))]),
        Ann::Delete,
        |c, a| async move {
            c.client
                .delete(&format!("/api/v1/pick-rules/{}", a.js("id")), None)
                .await
        },
    );

    r.tool(
        "list_own_traits",
        "List own traits (custom formats): tests on a release's name, group or size that Pick rules can score. Shows id, key (own:<id>), name, match, terms, and for synced or imported ones source and spec_count.",
        object(vec![(
            "detailed",
            boolean().optional().describe("Include the synced tests (specs)"),
        )]),
        Ann::Read,
        |c, a| async move {
            let data = c.client.get("/api/v1/own-traits").await?;
            summarize_in(
                &data,
                "own_traits",
                summarize_own_trait,
                a.bool("detailed") == Some(true),
            )
        },
    );

    r.tool(
        "create_own_trait",
        "Create an own trait: a named test on a release's name, group or size in GB. Use it in Pick rules by its key own:<id> (traits, must_have or never).",
        object(vec![
            ("name", string().min(1).max(60).describe("Unique name")),
            ("match", string_enum(&["name", "group", "size"]).describe("What the terms test")),
            ("terms", trait_terms()),
        ]),
        Ann::Write,
        |c, a| async move {
            let body = json!({"name": a.value("name"), "match": a.value("match"), "terms": a.value("terms")});
            c.client.post("/api/v1/own-traits", Some(&body)).await
        },
    );

    r.tool(
        "update_own_trait",
        "Change an own trait; fields you leave out keep their value. Pick rules using it judge by the new terms. Traits synced from TRaSH Guides or imported cannot be edited.",
        object(vec![
            ("id", id_arg("Own trait id")),
            ("name", string().min(1).max(60).optional().describe("New name")),
            ("match", string_enum(&["name", "group", "size"]).optional().describe("New match")),
            ("terms", trait_terms().optional().describe("New terms")),
        ]),
        Ann::Update,
        |c, a| async move {
            let data = c.client.get("/api/v1/own-traits").await?;
            let mut current = None;
            match read(&data, "own_traits")? {
                None | Some(Value::Null) => {}
                Some(Value::Array(list)) => {
                    for t in list {
                        if strict_equal(read(t, "id")?, a.get("id")) {
                            current = Some(t);
                            break;
                        }
                    }
                }
                Some(_) => {
                    return Err(Error::named(
                        "TypeError",
                        "data.own_traits?.find is not a function",
                    ))
                }
            }
            let Some(current) = current else {
                return Err(Error::new(format!("No own trait with id {}", a.js("id"))));
            };
            let field = |k: &str| a.get(k).or_else(|| prop(current, k)).cloned();
            let body = Value::Object(prune(vec![
                ("name", field("name")),
                ("match", field("match")),
                ("terms", field("terms")),
            ]));
            c.client
                .put(&format!("/api/v1/own-traits/{}", a.js("id")), Some(&body))
                .await
        },
    );

    r.tool(
        "delete_own_trait",
        "Delete an own trait and take it out of every Pick rules set. Returns pick_rules_changed.",
        object(vec![("id", id_arg("Own trait id"))]),
        Ann::Delete,
        |c, a| async move {
            c.client
                .delete(&format!("/api/v1/own-traits/{}", a.js("id")), None)
                .await
        },
    );

    r.tool(
        "list_outside_lists",
        "List Outside lists (TMDB, Trakt and MDBList import lists): id, name, kind, target Library folder and Pick rules, flags, sync interval and last result or error.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/outside-lists").await },
    );

    r.tool(
        "list_alerts",
        "List Alerts (Discord, email, webhook, Telegram, ntfy, Gotify, Pushover): id, name, kind, enabled, moments, last send and error, plus the moments available. Secrets are masked. Added in the HolyArrs UI.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { hide_alert_secrets(c.client.get("/api/v1/alerts").await?) },
    );

    for (name, route, label, description) in PAUSABLES {
        r.tool(
            name,
            description,
            object(vec![
                ("id", id_arg(&format!("{label} id"))),
                (
                    "paused",
                    boolean().describe("true to pause, false to resume"),
                ),
            ]),
            Ann::Update,
            move |c, a| async move {
                let action = if a.bool("paused") == Some(true) {
                    "pause"
                } else {
                    "resume"
                };
                c.client
                    .post(&format!("/api/v1/{route}/{}/{action}", a.js("id")), None)
                    .await
            },
        );
    }

    for (name, route, action, label, description) in ACTIONS {
        r.tool(
            name,
            description,
            object(vec![("id", id_arg(&format!("{label} id")))]),
            Ann::Write,
            move |c, a| async move {
                c.client
                    .post(&format!("/api/v1/{route}/{}/{action}", a.js("id")), None)
                    .await
            },
        );
    }
}
