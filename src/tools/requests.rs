use crate::prelude::*;
use crate::tools::shared::*;

const ASK_KINDS: &[&str] = &["movie", "show", "artist"];
const ASK_STATES: &[&str] = &["asked", "approved", "turned_down", "available"];
const REPORT_KINDS: &[&str] = &["picture", "sound", "subtitles", "wont_play", "other"];

const ASK_KEYS: &[&str] = &[
    "id",
    "kind",
    "name",
    "year",
    "ref",
    "state",
    "state_label",
    "season_words",
    "album_words",
    "quality",
    "asked_at",
    "title_id",
    "note",
    "problem",
    "mine",
];

const REPORT_KEYS: &[&str] = &[
    "id",
    "created_at",
    "title_id",
    "title_name",
    "title_kind",
    "year",
    "where",
    "kind",
    "note",
    "state",
    "closed_at",
    "reply",
    "mine",
];

const FOLLOW_KEYS: &[&str] = &[
    "title_id",
    "kind",
    "name",
    "year",
    "followed_at",
    "tmdb_id",
    "mbid",
    "artist",
];

const ASK_REF_PREFIXES: &[&str] = &["tmdb", "tvdb", "tvmaze", "imdb", "mbid", "musicbrainz"];

fn ask_ref_matches(s: &str) -> bool {
    let Some((prefix, tail)) = s.split_once(':') else {
        return false;
    };
    ASK_REF_PREFIXES.contains(&prefix)
        && (1..=40).contains(&tail.len())
        && tail.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn tmdb_number_matches(s: &str) -> bool {
    (1..=12).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_digit())
}

const ASK_REF: Pattern = Pattern {
    source: "^(tmdb|tvdb|tvmaze|imdb|mbid|musicbrainz):[A-Za-z0-9-]{1,40}$",
    test: ask_ref_matches,
};

const TMDB_NUMBER: Pattern = Pattern {
    source: "^[0-9]{1,12}$",
    test: tmdb_number_matches,
};

fn tidy(map: Map<String, Value>) -> Value {
    Value::Object(
        map.into_iter()
            .filter(|(_, v)| !v.is_null() && !matches!(v, Value::String(s) if s.is_empty()))
            .collect(),
    )
}

fn person_name(who: Option<&Value>) -> Option<Value> {
    match who {
        Some(w @ (Value::Object(_) | Value::Array(_))) => prop(w, "name").cloned(),
        _ => None,
    }
}

fn with_people(a: &Value, keys: &[&str], first: &str, second: &str) -> Result<Value> {
    let mut out = pick(a, keys);
    let one = person_name(read(a, first)?);
    let two = person_name(read(a, second)?);
    if let Some(v) = one {
        out.insert(first.into(), v);
    }
    if let Some(v) = two {
        out.insert(second.into(), v);
    }
    Ok(tidy(out))
}

fn summarize_ask(a: &Value) -> Result<Value> {
    with_people(a, ASK_KEYS, "asked_by", "decided_by")
}

fn summarize_report(r: &Value) -> Result<Value> {
    with_people(r, REPORT_KEYS, "made_by", "closed_by")
}

fn summarize_follow(f: &Value) -> Result<Value> {
    Ok(tidy(pick(f, FOLLOW_KEYS)))
}

pub fn register(r: &mut Registry) {
    r.tool(
        "list_requests",
        "List requests (HolyArrs calls them asks), newest first. Approvers see everyone's, others only their own. Also returns counts (pending, processing, done, failed) and total. Default first 200.",
        object(vec![
            ("state", string_enum(ASK_STATES).optional().describe("Only this state")),
            ("kind", string_enum(&["movie", "show", "artist"]).optional().describe("Only this kind")),
            ("limit", int().min(1).max(500).optional().describe("Default 200")),
            ("offset", int().min(0).optional().describe("Requests to skip")),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new()
                .add("state", a.get("state"))
                .add("kind", a.get("kind"))
                .add("limit", a.get("limit"))
                .add("offset", a.get("offset"))
                .build();
            let data = c.client.get(&format!("/api/v1/asks{qs}")).await?;
            summarize_in(&data, "asks", summarize_ask, false)
        },
    );

    r.tool(
        "get_request",
        "Get one request (ask): who asked, what was asked for, who decided, the note and where an approved one is now. Non-approvers see only their own.",
        object(vec![("id", id_arg("Request (ask) id"))]),
        Ann::Read,
        |c, a| async move { c.client.get(&format!("/api/v1/asks/{}", a.js("id"))).await },
    );

    r.tool(
        "create_request",
        "Ask for a movie, show or artist (HolyArrs calls a request an ask). Approved at once when the caller may approve, else it waits and counts against the weekly limit (get_request_limits). A repeat ask joins the first; 409 if already in the Library.",
        object(vec![
            (
                "id",
                string()
                    .regex(ASK_REF)
                    .describe("tmdb:<n> movie; tmdb:/tvdb:/tvmaze:/imdb:<id> show; mbid:<id> artist"),
            ),
            ("kind", string_enum(ASK_KINDS).optional().describe("Default movie; must match the id")),
            ("seasons", array(int().min(0)).optional().describe("Shows: only these seasons")),
            ("albums", array(string().min(1)).optional().describe("Artists: only these MusicBrainz album ids")),
            ("four_k", boolean().optional().describe("Movies and shows: ask for a 4K copy")),
            ("library_folder_id", id().optional().describe("Land in this Library folder once approved (needs manage Library)")),
        ]),
        Ann::Write,
        |c, a| async move {
            let g = |k: &str| a.get(k).cloned();
            let body = Value::Object(prune(vec![
                ("id", g("id")),
                ("kind", g("kind")),
                ("seasons", g("seasons")),
                ("albums", g("albums")),
                ("four_k", g("four_k")),
                ("library_folder_id", g("library_folder_id")),
            ]));
            c.client.post("/api/v1/asks", Some(&body)).await
        },
    );

    r.tool(
        "approve_request",
        "Approve a request (ask): adds the title to the Library, searches for it and tells the asker. Needs the approve permission. Send only the id to approve as asked, or seasons or albums for part.",
        object(vec![
            ("id", id_arg("Request (ask) id")),
            ("note", string().max(500).optional().describe("Message for the people who asked")),
            ("library_folder_id", id().optional().describe("Add to this Library folder")),
            ("pick_rules_id", id().optional().describe("Use these Pick rules")),
            ("seasons", array(int().min(0)).optional().describe("Shows: only these seasons")),
            ("albums", array(string().min(1)).optional().describe("Artists: only these album ids")),
        ]),
        Ann::Write,
        |c, a| async move {
            let g = |k: &str| a.get(k).cloned();
            let body = Value::Object(prune(vec![
                ("note", g("note")),
                ("library_folder_id", g("library_folder_id")),
                ("pick_rules_id", g("pick_rules_id")),
                ("seasons", g("seasons")),
                ("albums", g("albums")),
            ]));
            c.client
                .post(&format!("/api/v1/asks/{}/approve", a.js("id")), Some(&body))
                .await
        },
    );

    r.tool(
        "turn_down_request",
        "Turn down a request (ask); the askers get the note and it stops counting against their weekly limit. Can be approved later. Needs the approve permission.",
        object(vec![
            ("id", id_arg("Request (ask) id")),
            ("note", string().max(500).optional().describe("Why, shown to the people who asked")),
        ]),
        Ann::Write,
        |c, a| async move {
            let body = Value::Object(prune(vec![("note", a.get("note").cloned())]));
            c.client
                .post(&format!("/api/v1/asks/{}/turn-down", a.js("id")), Some(&body))
                .await
        },
    );

    r.tool(
        "delete_request",
        "Take a request (ask) back: the asker while it waits, approvers in any state. Only the request goes; the title, files, downloads and follows stay.",
        object(vec![("id", id_arg("Request (ask) id"))]),
        Ann::Delete,
        |c, a| async move {
            c.client
                .delete(&format!("/api/v1/asks/{}", a.js("id")), None)
                .await
        },
    );

    r.tool(
        "remove_requests",
        "DESTRUCTIVE: deletes request (ask) records in any state for good (people must ask again); titles, files, downloads and follows stay. Needs the approve permission. Send ids, or a filter alone to remove EVERY matching request: failed (approved, never reached the Library) or finished (ready or turned down).",
        object(vec![
            ("ids", array(id()).max(5000).optional().describe("Request ids")),
            ("filter", string_enum(&["failed", "finished"]).optional().describe("With ids, only those among them")),
        ]),
        Ann::Destructive,
        |c, a| async move {
            let no_ids = !matches!(a.get("ids"), Some(Value::Array(ids)) if !ids.is_empty());
            if no_ids && a.get("filter").is_none() {
                return Err(Error::new("Send ids, or a filter (failed or finished)"));
            }
            let body = Value::Object(prune(vec![
                ("ids", a.get("ids").cloned()),
                ("filter", a.get("filter").cloned()),
            ]));
            c.client.post("/api/v1/asks/remove", Some(&body)).await
        },
    );

    r.tool(
        "get_request_limits",
        "Get your weekly request limits per kind (limit, used, left in the rolling 7 days; no_limit for approvers) and whether a 4K copy can be asked for.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/asks/limit").await },
    );

    r.tool(
        "get_asked_by",
        "Find who asked for Library titles: per title id, the people who asked and when, earliest first. Titles nobody asked for are left out.",
        object(vec![(
            "title_ids",
            array(id()).min(1).max(200).describe("Library title ids (up to 200)"),
        )]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new().add("title_id", a.get("title_ids")).build();
            c.client.get(&format!("/api/v1/asked-by{qs}")).await
        },
    );

    r.tool(
        "list_reports",
        "List problem reports on Library titles, open first then newest (default 200). Library managers see all and the open count, others only their own.",
        object(vec![
            ("state", string_enum(&["open", "fixed"]).optional().describe("Only this state")),
            ("title_id", id().optional().describe("Only this Library title")),
            ("limit", int().min(1).max(500).optional().describe("Default 200")),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new()
                .add("state", a.get("state"))
                .add("title_id", a.get("title_id"))
                .add("limit", a.get("limit"))
                .build();
            let data = c.client.get(&format!("/api/v1/reports{qs}")).await?;
            summarize_in(&data, "reports", summarize_report, false)
        },
    );

    r.tool(
        "create_report",
        "Report a problem with a Library title that has files; the owner and admins are alerted. At most 20 open reports; the same open problem cannot be reported twice.",
        object(vec![
            ("title_id", id_arg("Library title id")),
            ("kind", string_enum(REPORT_KINDS).describe("What is wrong")),
            ("note", string().max(500).optional().describe("Details, such as the episode")),
        ]),
        Ann::Write,
        |c, a| async move {
            let g = |k: &str| a.get(k).cloned();
            let body = Value::Object(prune(vec![
                ("title_id", g("title_id")),
                ("kind", g("kind")),
                ("note", g("note")),
            ]));
            c.client.post("/api/v1/reports", Some(&body)).await
        },
    );

    r.tool(
        "fix_report",
        "Mark a problem report fixed, with an optional reply sent to the reporter. Needs the manage Library permission.",
        object(vec![
            ("id", id_arg("Report id")),
            ("reply", string().max(500).optional().describe("What was done, shown to the reporter")),
        ]),
        Ann::Write,
        |c, a| async move {
            let body = Value::Object(prune(vec![("reply", a.get("reply").cloned())]));
            c.client
                .post(&format!("/api/v1/reports/{}/fix", a.js("id")), Some(&body))
                .await
        },
    );

    r.tool(
        "reopen_report",
        "Reopen a fixed problem report whose problem came back (clears the reply). Needs the manage Library permission.",
        object(vec![("id", id_arg("Report id"))]),
        Ann::Write,
        |c, a| async move {
            c.client
                .post(&format!("/api/v1/reports/{}/reopen", a.js("id")), None)
                .await
        },
    );

    r.tool(
        "list_never_add",
        "List the Never-add list, newest first: movies and shows Outside lists skip and that cannot be added by hand. Needs the manage Library permission.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/never-add").await },
    );

    r.tool(
        "add_never_add",
        "Put a movie or show on the Never-add list: Outside lists skip it and adding it by hand is refused. Needs the manage Library permission. Adding a listed one changes nothing.",
        object(vec![
            ("tmdb_id", string().regex(TMDB_NUMBER).describe("TMDB id, digits only")),
            ("name", string().min(1).describe("Name to show in the list")),
            ("kind", string_enum(&["movie", "show"]).optional().describe("Default movie")),
        ]),
        Ann::Write,
        |c, a| async move {
            let g = |k: &str| a.get(k).cloned();
            let body = Value::Object(prune(vec![
                ("tmdb_id", g("tmdb_id")),
                ("name", g("name")),
                ("kind", g("kind")),
            ]));
            c.client.post("/api/v1/never-add", Some(&body)).await
        },
    );

    r.tool(
        "remove_never_add",
        "Take an entry off the Never-add list so the title can be added again. Needs the manage Library permission.",
        object(vec![("id", id_arg("Entry id from list_never_add"))]),
        Ann::Delete,
        |c, a| async move {
            c.client
                .delete(&format!("/api/v1/never-add/{}", a.js("id")), None)
                .await
        },
    );

    r.tool(
        "list_follows",
        "List what you follow: Library shows and artists whose new episodes, seasons or albums notify you, and movies or shows followed by TMDB id.",
        object(vec![]),
        Ann::Read,
        |c, _| async move {
            let data = c.client.get("/api/v1/my/follows").await?;
            summarize_in(&data, "follows", summarize_follow, false)
        },
    );

    r.tool(
        "follow_title",
        "Follow a Library show or artist to hear about new episodes, seasons or albums; nothing is asked for or added. Repeating changes nothing.",
        object(vec![("id", id_arg("Library title id"))]),
        Ann::Update,
        |c, a| async move {
            c.client
                .put(&format!("/api/v1/titles/{}/follow", a.js("id")), None)
                .await
        },
    );

    r.tool(
        "unfollow_title",
        "Stop following a title: no more new-episode or new-album notices.",
        object(vec![("id", id_arg("Library title id"))]),
        Ann::Update,
        |c, a| async move {
            c.client
                .delete(&format!("/api/v1/titles/{}/follow", a.js("id")), None)
                .await
        },
    );
}
