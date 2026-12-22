use crate::prelude::*;
use crate::tools::shared::*;

const SUBTITLE_KEYS: [&str; 15] = [
    "language",
    "forced",
    "hearing_impaired",
    "place",
    "state",
    "origin",
    "site",
    "relative_path",
    "track_index",
    "codec",
    "score",
    "tries",
    "next_try_at",
    "made",
    "picture",
];

const WISH_KEYS: [&str; 4] = ["title_id", "version_id", "item_id", "languages"];

const FILE_KEYS: [&str; 6] = [
    "file_id",
    "item_id",
    "version_id",
    "version_label",
    "relative_path",
    "wish",
];

const SITE_KEYS: [&str; 13] = [
    "name",
    "kind",
    "url",
    "state",
    "pause_reason",
    "paused_until",
    "failures",
    "downloads_today",
    "priority",
    "has_account",
    "machine_made",
    "allow_local_network",
    "limits",
];

const MISSING_KEYS: [&str; 13] = [
    "file_id",
    "item_id",
    "title_id",
    "title",
    "kind",
    "season",
    "episode",
    "language",
    "forced",
    "hearing_impaired",
    "state",
    "tries",
    "next_try_at",
];

fn plain(message: &'static str) -> Error {
    Error::named(message, "")
}

fn row_id(v: &Value) -> Result<Option<Value>> {
    Ok(match read(v, "ID")? {
        Some(x) if !x.is_null() => Some(x.clone()),
        _ => prop(v, "id").cloned(),
    })
}

fn has_keys(v: &Value) -> bool {
    match v {
        Value::Object(m) => !m.is_empty(),
        Value::Array(a) => !a.is_empty(),
        Value::String(s) => !s.is_empty(),
        _ => false,
    }
}

fn summarize_subtitle(s: &Value) -> Result<Value> {
    let sync = read(s, "sync")?;
    let mut out = Map::new();
    if let Some(id) = row_id(s)? {
        out.insert("id".into(), id);
    }
    out.extend(pick(s, &SUBTITLE_KEYS));
    if let Some(sync) = sync.filter(|v| has_keys(v)) {
        out.insert("sync".into(), sync.clone());
    }
    Ok(Value::Object(out))
}

fn summarize_wish(w: &Value) -> Result<Value> {
    let mut out = Map::new();
    if let Some(id) = row_id(w)? {
        out.insert("id".into(), id);
    }
    out.extend(pick(w, &WISH_KEYS));
    Ok(Value::Object(out))
}

fn summarize_file(f: &Value) -> Result<Value> {
    let mut subtitles = Vec::new();
    for s in rows(read(f, "subtitles")?) {
        subtitles.push(summarize_subtitle(s)?);
    }
    let mut out = pick(f, &FILE_KEYS);
    out.insert("subtitles".into(), Value::Array(subtitles));
    Ok(Value::Object(out))
}

fn summarize_site(s: &Value) -> Result<Value> {
    let mut out = Map::new();
    if let Some(id) = row_id(s)? {
        out.insert("id".into(), id);
    }
    out.extend(pick(s, &SITE_KEYS));
    Ok(Value::Object(out))
}

fn want() -> S {
    object(vec![
        (
            "language",
            string()
                .min(2)
                .max(10)
                .describe("Code such as en, fr-ca, es-419"),
        ),
        (
            "hearing_impaired",
            string_enum(&["normal", "hi", "either"])
                .optional()
                .describe("normal (default), hi only, or either"),
        ),
        (
            "forced",
            boolean()
                .optional()
                .describe("Forced (foreign-speech) track"),
        ),
        (
            "audio",
            string_enum(&["always", "missing", "present"])
                .optional()
                .describe("Only files whose audio lacks (missing) or has (present) the language"),
        ),
    ])
}

fn offset_ms() -> S {
    int().min(-600000).max(600000)
}

fn fps() -> S {
    number().min(1).max(120)
}

pub fn register(r: &mut Registry) {
    r.tool(
        "list_title_subtitles",
        "Show a title's subtitle state: wish rows and each video file with its wish and subtitle rows. Subtitle ids go to sync_subtitle and turn_down_subtitle.",
        object(vec![
            ("id", id_arg("Movie or show title id")),
            (
                "item_id",
                id().optional()
                    .describe("Shows: only this episode's files (id from list_episodes)"),
            ),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new().add("item_id", a.get("item_id")).build();
            let data = c
                .client
                .get(&format!("/api/v1/titles/{}/subtitles{qs}", a.js("id")))
                .await?;
            let files = summarize_in(&data, "files", summarize_file, false)?;
            summarize_in(&files, "wishes", summarize_wish, false)
        },
    );

    r.tool(
        "list_missing_subtitles",
        "List wished subtitles not there yet, with tries and next try, plus the total. Use search_missing_subtitles to fetch them.",
        object(vec![
            ("title_id", id().optional().describe("Only this title")),
            (
                "limit",
                int().min(1).max(500).optional().describe("Rows per page (default 100)"),
            ),
            ("offset", int().min(0).optional().describe("Rows to skip")),
            (
                "ids_only",
                boolean()
                    .optional()
                    .describe("Only {title_ids} of the matching titles; no paging"),
            ),
        ]),
        Ann::Read,
        |c, a| async move {
            let mut qs = Qs::new()
                .add("title", a.get("title_id"))
                .add("limit", a.get("limit"))
                .add("offset", a.get("offset"));
            if a.bool("ids_only") == Some(true) {
                qs = qs.set("ids_only", 1);
            }
            let qs = qs.build();
            let data = c
                .client
                .get(&format!("/api/v1/subtitles/missing{qs}"))
                .await?;
            let summary = summarize_in(
                &data,
                "missing",
                |m| Ok(Value::Object(pick(m, &MISSING_KEYS))),
                false,
            )?;
            let mut out = spread(&summary);
            out.shift_remove("titles");
            Ok(Value::Object(out))
        },
    );

    r.tool(
        "search_subtitles",
        "Queue a subtitle search for all files of a title or one file (file_id wins); answers how many files were queued. Music is refused.",
        object(vec![
            ("title_id", id().optional().describe("Search every file of this title")),
            ("file_id", id().optional().describe("Search just this video file")),
        ]),
        Ann::Write,
        |c, a| async move {
            if a.get("title_id").is_none() && a.get("file_id").is_none() {
                return Err(plain("Send title_id or file_id"));
            }
            let body = Value::Object(a.without(&[]));
            c.client.post("/api/v1/subtitles/search", Some(&body)).await
        },
    );

    r.tool(
        "search_missing_subtitles",
        "Queue a subtitle search for every file missing a wished subtitle (up to 1000 rows). Unfiltered it covers the whole library: many requests to the subtitle sites.",
        object(vec![("title_id", id().optional().describe("Only this title"))]),
        Ann::Write,
        |c, a| async move {
            let body = Value::Object(a.without(&[]));
            c.client
                .post("/api/v1/subtitles/missing/search", Some(&body))
                .await
        },
    );

    r.tool(
        "set_subtitle_wish",
        "Set a title's wanted subtitle languages, replacing its wish: send the full list ([] for none) or inherit: true to fall back to the defaults. Files are rechecked at once; fetch missing ones with search_subtitles.",
        object(vec![
            ("id", id_arg("Movie or show title id")),
            (
                "languages",
                array(want())
                    .max(10)
                    .optional()
                    .describe("Full wish ([] for none); required unless inherit is true"),
            ),
            (
                "inherit",
                boolean().optional().describe("Delete the wish so it inherits again"),
            ),
        ]),
        Ann::Update,
        |c, a| async move {
            let inherit = a.bool("inherit") == Some(true);
            if !inherit && a.get("languages").is_none() {
                return Err(plain(
                    "Send languages (use [] for no subtitles) or inherit: true",
                ));
            }
            let mut body = Map::new();
            if !inherit {
                if let Some(languages) = a.get("languages") {
                    body.insert("languages".into(), languages.clone());
                }
            }
            if let Some(v) = a.get("inherit") {
                body.insert("inherit".into(), v.clone());
            }
            let data = c
                .client
                .put(
                    &format!("/api/v1/titles/{}/subtitle-wish", a.js("id")),
                    Some(&Value::Object(body)),
                )
                .await?;
            summarize_in(&data, "wishes", summarize_wish, false)
        },
    );

    r.tool(
        "sync_subtitle",
        "Retime a saved subtitle: shift every cue by offset_ms, shift differently from given points on (breaks) and/or convert the frame rate (from_fps and to_fps together). Send at least one. Not repeat-safe: twice shifts twice. The old text goes to the holding folder. Only for subtitles HolyArrs saved. Returns the new row with a new id.",
        object(vec![
            ("id", id_arg("Subtitle id from list_title_subtitles")),
            (
                "offset_ms",
                offset_ms().optional().describe("Shift in ms, positive is later"),
            ),
            (
                "breaks",
                array(object(vec![
                    (
                        "from_ms",
                        int().min(0).describe("Cues starting here or later"),
                    ),
                    (
                        "offset_ms",
                        int()
                            .min(-3600000)
                            .max(3600000)
                            .describe("Their whole shift in ms, not added to the one before"),
                    ),
                ]))
                .min(1)
                .max(50)
                .optional()
                .describe("Other shifts from points in the video on, in rising order"),
            ),
            (
                "from_fps",
                fps().optional().describe("Frame rate it was timed for, such as 25"),
            ),
            (
                "to_fps",
                fps().optional().describe("Frame rate of the video, such as 23.976"),
            ),
        ]),
        Ann::Write,
        |c, a| async move {
            let body = a.without(&["id"]);
            if body.is_empty() {
                return Err(Error::new(
                    "send offset_ms, breaks and/or from_fps with to_fps",
                ));
            }
            if body.contains_key("from_fps") != body.contains_key("to_fps") {
                return Err(Error::new("from_fps and to_fps go together"));
            }
            let data = c
                .client
                .post(
                    &format!("/api/v1/subtitles/{}/sync", a.js("id")),
                    Some(&Value::Object(body)),
                )
                .await?;
            summarize_subtitle(&data)
        },
    );

    r.tool(
        "run_subtitle_clean",
        "Clean subtitles again by the subtitle settings' clean rules (such as ad lines): one subtitle, a title's, or with all true the whole library as a background job. Send exactly one of subtitle_id, title_id and all. Answers changed, or queued for all.",
        object(vec![
            (
                "subtitle_id",
                id().optional().describe("One subtitle, from list_title_subtitles"),
            ),
            ("title_id", id().optional().describe("Every subtitle of this title")),
            (
                "all",
                boolean().optional().describe("true: every subtitle in the library"),
            ),
            (
                "found",
                boolean().optional().describe(
                    "Also clean subtitles other apps left beside the videos (default only saved ones)",
                ),
            ),
        ]),
        Ann::Write,
        |c, a| async move {
            let mut targets = Vec::new();
            if a.get("subtitle_id").is_some() {
                targets.push(format!("/api/v1/subtitles/{}/clean", a.js("subtitle_id")));
            }
            if a.get("title_id").is_some() {
                targets.push(format!("/api/v1/titles/{}/subtitles/clean", a.js("title_id")));
            }
            if a.bool("all") == Some(true) {
                targets.push("/api/v1/subtitles/clean".to_string());
            }
            if targets.len() != 1 {
                return Err(Error::new(
                    "send exactly one of subtitle_id, title_id and all: true",
                ));
            }
            let qs = if a.bool("found") == Some(true) {
                Qs::new().set("found", true).build()
            } else {
                String::new()
            };
            c.client.post(&format!("{}{qs}", targets[0]), None).await
        },
    );

    r.tool(
        "turn_down_subtitle",
        "Reject a wrong fetched subtitle: it moves to the holding folder, is never fetched again and a replacement search is queued. Cannot be undone through the API.",
        object(vec![("id", id_arg("Subtitle id from list_title_subtitles"))]),
        Ann::Destructive,
        |c, a| async move {
            c.client
                .post(
                    &format!("/api/v1/subtitles/{}/turn-down", a.js("id")),
                    Some(&json!({})),
                )
                .await
        },
    );

    r.tool(
        "list_subtitle_languages",
        "List the language codes subtitle wishes may use, with English names (en, fr-ca, es-419).",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/subtitles/languages").await },
    );

    r.tool(
        "list_subtitle_sites",
        "List the subtitle sites by priority with state, pause reason, failures and download limits. Credentials are never returned and sites cannot be added or changed here.",
        object(vec![]),
        Ann::Read,
        |c, _| async move {
            let data = c.client.get("/api/v1/subtitle-sites").await?;
            summarize_in(&data, "sites", summarize_site, false)
        },
    );

    r.tool(
        "test_subtitle_site",
        "Test a subtitle site with a real search (changes nothing, never pauses it). Returns ok, results found and a failure message. Needs settings permission.",
        object(vec![("id", id_arg("Subtitle site id from list_subtitle_sites"))]),
        Ann::Write,
        |c, a| async move {
            c.client
                .post(&format!("/api/v1/subtitle-sites/{}/test", a.js("id")), None)
                .await
        },
    );
}
