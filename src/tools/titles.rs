use crate::prelude::*;
use crate::tools::shared::*;

const TITLE_KEYS: [&str; 16] = [
    "id",
    "kind",
    "name",
    "year",
    "stage",
    "keep_up_to_date",
    "release_gate",
    "gate_open",
    "gate_reason",
    "pick_rules_id",
    "pick_rules_name",
    "library_folder_id",
    "folder_path",
    "tags",
    "ids",
    "size_bytes",
];

const VERSION_KEYS: [&str; 5] = ["id", "label", "main", "keep_up_to_date", "pick_rules_name"];

const SHOW_KEYS: [&str; 14] = [
    "status",
    "season_count",
    "episodes",
    "in_library",
    "missing",
    "not_out_yet",
    "better_wanted",
    "downloading",
    "failed",
    "next_air_date",
    "details_source",
    "episode_order",
    "season_choice",
    "new_seasons",
];

const ARTIST_KEYS: [&str; 13] = [
    "status",
    "albums",
    "included",
    "tracks",
    "in_library",
    "missing",
    "not_out_yet",
    "better_wanted",
    "next_release",
    "new_albums",
    "album_types",
    "secondary_types",
    "release_statuses",
];

const MOVIE_LOOKUP_KEYS: [&str; 18] = [
    "name",
    "year",
    "ids",
    "title_id",
    "never_add",
    "owned_on",
    "has_4k",
    "hidden",
    "ask",
    "ask_4k",
    "original_language",
    "runtime",
    "rating",
    "score",
    "genres",
    "directors",
    "studio",
    "overview",
];

const SHOW_LOOKUP_KEYS: [&str; 18] = [
    "name",
    "year",
    "source",
    "ids",
    "title_id",
    "never_add",
    "owned_on",
    "copies",
    "hidden",
    "ask",
    "status",
    "network",
    "original_language",
    "runtime",
    "rating",
    "score",
    "genres",
    "overview",
];

const ARTIST_LOOKUP_KEYS: [&str; 10] = [
    "mbid",
    "name",
    "type",
    "disambiguation",
    "country",
    "status",
    "score",
    "title_id",
    "never_add",
    "ask",
];

const SEASON_CHOICES: [&str; 4] = ["all", "future", "latest", "none"];
const ALBUM_CHOICES: [&str; 6] = ["all", "future", "missing", "latest", "first", "none"];
const RELEASE_GATES: [&str; 3] = ["announced", "in_cinemas", "released"];
const NEW_SEASONS: [&str; 2] = ["all", "none"];

fn inherited_function(key: &str) -> Option<String> {
    let name = match key {
        "constructor" => "Object",
        "__defineGetter__"
        | "__defineSetter__"
        | "__lookupGetter__"
        | "__lookupSetter__"
        | "hasOwnProperty"
        | "isPrototypeOf"
        | "propertyIsEnumerable"
        | "toLocaleString"
        | "toString"
        | "valueOf" => key,
        _ => return None,
    };
    Some(format!("function {name}() {{ [native code] }}"))
}

fn count_state(states: &mut Map<String, Value>, state: String) {
    if state == "__proto__" {
        return;
    }
    let next = match states.get(&state) {
        Some(Value::String(text)) => json!(format!("{text}1")),
        Some(n) => json!(n.as_i64().unwrap_or(0) + 1),
        None => match inherited_function(&state) {
            Some(text) => json!(format!("{text}1")),
            None => json!(1),
        },
    };
    states.insert(state, next);
}

fn summarize_title(t: &Value) -> Result<Value> {
    let slots = rows(read(t, "slots")?);
    let mut versions = Vec::new();
    for v in rows(read(t, "versions")?) {
        let mut states = Map::new();
        for s in &slots {
            if !strict_equal(read(s, "version_id")?, read(v, "id")?) {
                continue;
            }
            let state = match prop(s, "state") {
                Some(x) => to_js_string(x),
                None => "undefined".into(),
            };
            count_state(&mut states, state);
        }
        let mut out = pick(v, &VERSION_KEYS);
        if !states.is_empty() {
            out.insert("slot_states".into(), Value::Object(states));
        }
        versions.push(Value::Object(out));
    }
    let mut out = pick(t, &TITLE_KEYS);
    out.insert("versions".into(), Value::Array(versions));
    if let Some(show) = prop(t, "show").filter(|v| truthy(v)) {
        out.insert("show".into(), Value::Object(pick(show, &SHOW_KEYS)));
    }
    if let Some(artist) = prop(t, "artist").filter(|v| truthy(v)) {
        out.insert("artist".into(), Value::Object(pick(artist, &ARTIST_KEYS)));
    }
    Ok(Value::Object(out))
}

pub fn summarize_title_result(data: Value) -> Result<Value> {
    let Value::Object(mut obj) = data else {
        return Ok(data);
    };
    let Some(title) = obj.get("title").filter(|t| truthy(t)) else {
        return Ok(Value::Object(obj));
    };
    if !matches!(title, Value::Object(_) | Value::Array(_)) {
        return Ok(Value::Object(obj));
    }
    let summary = summarize_title(title)?;
    obj.insert("title".into(), summary);
    Ok(Value::Object(obj))
}

fn summarize_file(f: &Value) -> Result<Value> {
    let media = read(f, "MediaInfo")?.cloned().unwrap_or(Value::Null);
    let g = |k: &str| prop(f, k).cloned();
    Ok(Value::Object(prune(vec![
        ("id", g("ID")),
        ("version_id", g("VersionID")),
        ("relative_path", g("RelativePath")),
        ("size", g("Size")),
        ("state", g("State")),
        ("origin", g("Origin")),
        ("protected", g("Protected")),
        ("quality", g("Quality")),
        (
            "release_name",
            prop(f, "ReleaseName").filter(|v| !v.is_null()).cloned(),
        ),
        ("edition", prop(&media, "edition").cloned()),
        ("audio_languages", prop(&media, "audio_languages").cloned()),
    ])))
}

fn add_common() -> Vec<(&'static str, S)> {
    vec![
        (
            "keep_up_to_date",
            boolean()
                .optional()
                .describe("false adds it without fetching anything"),
        ),
        (
            "library_folder_id",
            number().optional().describe("Library folder id"),
        ),
        (
            "pick_rules_id",
            number().optional().describe("Pick rules id"),
        ),
        ("tags", array(string()).optional().describe("Tags to set")),
    ]
}

fn lookup_detailed() -> S {
    boolean().optional().describe("Raw entries (large)")
}

fn id_body(a: &Args) -> Map<String, Value> {
    let mut body = Map::new();
    body.insert("id".into(), a.value("external_id"));
    for (k, v) in a.without(&["external_id"]) {
        body.insert(k, v);
    }
    body
}

pub fn register(r: &mut Registry) {
    r.tool(
        "list_titles",
        "List the Library as summaries (stage, Pick rules, folder, tags, Slot states or episode/album counts). get_title gives one in full.",
        object(vec![
            ("q", string().optional().describe("Word prefixes of names, aliases or years")),
            ("kind", string_enum(&["movie", "show", "artist"]).optional().describe("Only this kind")),
            ("detailed", boolean().optional().describe("Raw views (large)")),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new().add("q", a.get("q")).add("kind", a.get("kind")).build();
            let data = c.client.get(&format!("/api/v1/titles{qs}")).await?;
            let mut titles = Vec::new();
            for t in rows(prop(&data, "titles")) {
                let keep = match a.str("kind") {
                    None | Some("") => true,
                    Some(kind) => read(t, "kind")? == Some(&Value::String(kind.to_string())),
                };
                if keep {
                    titles.push(t.clone());
                }
            }
            let count = titles.len();
            let mut merged = spread(&data);
            merged.insert("titles".into(), Value::Array(titles));
            let res = summarize_in(
                &Value::Object(merged),
                "titles",
                summarize_title,
                a.bool("detailed") == Some(true),
            )?;
            let mut out = Map::new();
            out.insert("count".into(), json!(count));
            if let Value::Object(m) = res {
                for (k, v) in m {
                    out.insert(k, v);
                }
            }
            Ok(Value::Object(out))
        },
    );

    r.tool(
        "get_title",
        "Get one title in full, with its Versions and Slots. Episodes come from list_episodes, albums from list_artist_albums.",
        object(vec![("id", id_arg("Title id, from list_titles"))]),
        Ann::Read,
        |c, a| async move { c.client.get(&format!("/api/v1/titles/{}", a.js("id"))).await },
    );

    r.tool(
        "lookup_movie",
        "Look a movie up by name or id (tmdb:693134, imdb:tt15239678) before add_movie. A title_id means it is in the Library already.",
        object(vec![
            ("term", string().describe("Movie name or id")),
            ("detailed", lookup_detailed()),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new().add("term", a.get("term")).build();
            let data = c.client.get(&format!("/api/v1/titles/lookup{qs}")).await?;
            summarize_in(
                &data,
                "movies",
                |m| Ok(Value::Object(pick(m, &MOVIE_LOOKUP_KEYS))),
                a.bool("detailed") == Some(true),
            )
        },
    );

    r.tool(
        "lookup_show",
        "Look a show up by name or id (tmdb:1399, tvdb:121361, tvmaze:82, imdb:tt0944947) before add_show. A title_id means it is in the Library already.",
        object(vec![
            ("term", string().describe("Show name or id")),
            ("detailed", lookup_detailed()),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new().add("term", a.get("term")).build();
            let data = c.client.get(&format!("/api/v1/shows/lookup{qs}")).await?;
            summarize_in(
                &data,
                "shows",
                |s| {
                    let mut out = pick(s, &SHOW_LOOKUP_KEYS);
                    out.insert("season_count".into(), json!(rows(read(s, "seasons")?).len()));
                    Ok(Value::Object(out))
                },
                a.bool("detailed") == Some(true),
            )
        },
    );

    r.tool(
        "lookup_artist",
        "Look an artist up on MusicBrainz by name or mbid:<id> before add_artist. A title_id means it is in the Library already; pending true: ask again shortly.",
        object(vec![
            ("term", string().describe("Artist name or id")),
            ("detailed", lookup_detailed()),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new().add("term", a.get("term")).build();
            let data = c.client.get(&format!("/api/v1/artists/lookup{qs}")).await?;
            summarize_in(
                &data,
                "artists",
                |x| Ok(Value::Object(pick(x, &ARTIST_LOOKUP_KEYS))),
                a.bool("detailed") == Some(true),
            )
        },
    );

    r.tool(
        "add_movie",
        "Add a movie to the Library; options left out use the saved defaults.",
        object({
            let mut f = vec![(
                "external_id",
                string().describe("Id from lookup_movie, e.g. tmdb:693134"),
            )];
            f.extend(add_common());
            f.push((
                "release_gate",
                string_enum(&RELEASE_GATES)
                    .optional()
                    .describe("Earliest point to fetch it"),
            ));
            f.push((
                "search_on_add",
                boolean().optional().describe("Search right after adding"),
            ));
            f
        }),
        Ann::Write,
        |c, a| async move {
            let body = Value::Object(id_body(&a));
            summarize_title_result(c.client.post("/api/v1/titles", Some(&body)).await?)
        },
    );

    r.tool(
        "add_show",
        "Add a show to the Library; options left out use the saved defaults.",
        object({
            let mut f = vec![(
                "external_id",
                string().describe("Id from lookup_show, e.g. tmdb:1399"),
            )];
            f.extend(add_common());
            f.push((
                "seasons",
                string_enum(&SEASON_CHOICES)
                    .optional()
                    .describe("Seasons to keep up to date"),
            ));
            f.push((
                "season_numbers",
                array(int().min(0)).optional().describe(
                    "Keep only these seasons up to date (0: specials); wins over seasons",
                ),
            ));
            f.push((
                "new_seasons",
                string_enum(&NEW_SEASONS)
                    .optional()
                    .describe("Keep seasons added later"),
            ));
            f.push((
                "search_on_add",
                boolean().optional().describe("Search right after adding"),
            ));
            f
        }),
        Ann::Write,
        |c, a| async move {
            let body = Value::Object(id_body(&a));
            summarize_title_result(c.client.post("/api/v1/shows", Some(&body)).await?)
        },
    );

    r.tool(
        "add_artist",
        "Add an artist to the Library; options left out use the saved music settings (see update_artist_choices).",
        object({
            let mut f = vec![("external_id", string().describe("mbid:<id> from lookup_artist"))];
            f.extend(add_common());
            f.push(("albums", string_enum(&ALBUM_CHOICES).optional().describe("Albums to keep up to date")));
            f
        }),
        Ann::Write,
        |c, a| async move {
            let body = Value::Object(id_body(&a));
            summarize_title_result(c.client.post("/api/v1/artists", Some(&body)).await?)
        },
    );

    r.tool(
        "update_title",
        "Change title settings; only fields you pass change. Pick rules and folder apply to the main Version (update_version for others); a new folder on a title with files only queues a dry-run move (see move_title).",
        object(vec![
            ("id", id_arg("Title id")),
            ("keep_up_to_date", boolean().optional().describe("Keep it up to date")),
            ("pick_rules_id", number().optional().describe("Pick rules id")),
            ("library_folder_id", number().optional().describe("Library folder id")),
            ("release_gate", string_enum(&RELEASE_GATES).optional().describe("Movies: earliest point to fetch")),
            ("new_seasons", string_enum(&NEW_SEASONS).optional().describe("Shows: keep seasons added later")),
            ("season_choice", string_enum(&SEASON_CHOICES).optional().describe("Shows: re-apply a season choice")),
            ("episode_group_id", string().optional().describe("TMDB shows: id from list_episode_groups; empty resets")),
            ("tags", array(string()).optional().describe("Replace all tags (empty clears)")),
            ("custom_name", string().optional().describe("Own name for a movie or show; empty restores the source's")),
        ]),
        Ann::Update,
        |c, a| async move {
            let body = Value::Object(a.without(&["id"]));
            let res = c
                .client
                .put(&format!("/api/v1/titles/{}", a.js("id")), Some(&body))
                .await?;
            summarize_title_result(res)
        },
    );

    r.tool(
        "change_title_match",
        "Fix a wrongly matched title: make it another movie, show or artist of the same kind. Files, Versions and choices stay and no file moves, but requests, watched marks, scores and found releases of the old match are gone for good, so ask the person first. Refused (409) when another title already has that match (title_id), it is on the Never-add list, or a search, download or import is under way.",
        object(vec![
            ("id", id_arg("Title id")),
            ("external_id", string().min(1).describe("The right one, from lookup_movie, lookup_show or lookup_artist, e.g. tmdb:603, tvdb:121361 or mbid:<id>")),
        ]),
        Ann::Destructive,
        |c, a| async move {
            let body = json!({"id": a.value("external_id")});
            let res = c
                .client
                .post(&format!("/api/v1/titles/{}/match", a.js("id")), Some(&body))
                .await?;
            summarize_title_result(res)
        },
    );

    r.tool(
        "delete_title",
        "Delete a title, or one part of it (at most one of season, episode_ids, album_id, file_id). DESTRUCTIVE, two steps: without apply it returns only the plan; read it, then repeat with apply true. Files stay on disk unless delete_files.",
        object(vec![
            ("id", id_arg("Title id")),
            ("apply", boolean().optional().describe("true carries it out (default: plan only)")),
            ("delete_files", boolean().optional().describe("Also move the files to the holding folder")),
            ("season", number().optional().describe("Shows: only this season (0: specials)")),
            ("episode_ids", array(number()).min(1).optional().describe("Shows: only these episodes")),
            ("album_id", number().optional().describe("Artists: only this album")),
            ("file_id", number().optional().describe("Movies: only this file (list_title_copies)")),
            ("never_add", boolean().optional().describe("Whole title: also put it on Never-add")),
        ]),
        Ann::Destructive,
        |c, a| async move {
            let scope: Vec<(&str, Value)> = ["season", "episode_ids", "album_id", "file_id"]
                .into_iter()
                .filter_map(|k| a.get(k).map(|v| (k, v.clone())))
                .collect();
            if scope.len() > 1 {
                return Err(Error::new(
                    "send at most one of season, episode_ids, album_id and file_id",
                ));
            }
            let mut body = Map::new();
            body.insert("apply".into(), json!(a.bool("apply").unwrap_or(false)));
            body.insert("delete_files".into(), json!(a.bool("delete_files").unwrap_or(false)));
            if let Some(v) = a.get("never_add") {
                body.insert("never_add".into(), v.clone());
            }
            for (k, v) in scope {
                body.insert(k.into(), v);
            }
            c.client
                .post(&format!("/api/v1/titles/{}/delete", a.js("id")), Some(&Value::Object(body)))
                .await
        },
    );

    r.tool(
        "move_title",
        "Move a title's main Version to another Library folder. Without apply it queues a dry run (the plan is on the job); apply true moves the files.",
        object(vec![
            ("id", id_arg("Title id")),
            ("library_folder_id", number().describe("Target folder id")),
            ("apply", boolean().optional().describe("true moves the files (default: dry run)")),
        ]),
        Ann::Write,
        |c, a| async move {
            let body = json!({
                "library_folder_id": a.value("library_folder_id"),
                "apply": a.bool("apply").unwrap_or(false),
            });
            c.client
                .post(&format!("/api/v1/titles/{}/move", a.js("id")), Some(&body))
                .await
        },
    );

    r.tool(
        "refresh_title",
        "Queue a metadata refresh of one title (names, dates, episodes or albums, posters).",
        object(vec![("id", id_arg("Title id"))]),
        Ann::Write,
        |c, a| async move {
            c.client
                .post(&format!("/api/v1/titles/{}/refresh", a.js("id")), None)
                .await
        },
    );

    r.tool(
        "refresh_titles",
        "Queue a metadata refresh for 1 to 500 titles (not the whole Library). Returns a job id per title.",
        object(vec![("title_ids", array(number()).min(1).max(500).describe("Title ids"))]),
        Ann::Write,
        |c, a| async move {
            let body = json!({"title_ids": a.value("title_ids")});
            c.client.post("/api/v1/titles/refresh", Some(&body)).await
        },
    );

    r.tool(
        "rescan_title",
        "Queue a rescan of one title: refresh its episodes, then re-read its Library folder.",
        object(vec![("id", id_arg("Title id"))]),
        Ann::Write,
        |c, a| async move {
            c.client
                .post(&format!("/api/v1/titles/{}/rescan", a.js("id")), None)
                .await
        },
    );

    r.tool(
        "add_version",
        "Add another wanted copy (a Version such as 4K) to a title. The label must be unique within the title.",
        object(vec![
            ("id", id_arg("Title id")),
            ("label", string().describe("Version label, such as 4K")),
            ("pick_rules_id", number().optional().describe("Pick rules id (default: main's)")),
            ("library_folder_id", number().optional().describe("Library folder id (default: main's)")),
        ]),
        Ann::Write,
        |c, a| async move {
            let body = Value::Object(a.without(&["id"]));
            c.client
                .post(&format!("/api/v1/titles/{}/versions", a.js("id")), Some(&body))
                .await
        },
    );

    r.tool(
        "update_version",
        "Change one Version of a title; only the fields you pass change.",
        object(vec![
            ("id", id_arg("Title id")),
            ("version_id", id_arg("Version id (get_title)")),
            (
                "pick_rules_id",
                number().optional().describe("New Pick rules id"),
            ),
            (
                "keep_up_to_date",
                boolean()
                    .optional()
                    .describe("Keep this Version up to date"),
            ),
            (
                "edition",
                string()
                    .optional()
                    .describe("Movies: required edition (empty clears)"),
            ),
            (
                "audio_languages",
                array(string())
                    .optional()
                    .describe("Required audio language codes (empty clears)"),
            ),
        ]),
        Ann::Update,
        |c, a| async move {
            let body = Value::Object(a.without(&["id", "version_id"]));
            c.client
                .put(
                    &format!(
                        "/api/v1/titles/{}/versions/{}",
                        a.js("id"),
                        a.js("version_id")
                    ),
                    Some(&body),
                )
                .await
        },
    );

    r.tool(
        "remove_version",
        "Remove a non-main Version and its Slots; no file is deleted. Refused (409) while it holds a file or a download runs; use delete_title with file_id first.",
        object(vec![
            ("id", id_arg("Title id")),
            ("version_id", id_arg("Non-main Version id")),
        ]),
        Ann::Delete,
        |c, a| async move {
            c.client
                .delete(
                    &format!("/api/v1/titles/{}/versions/{}", a.js("id"), a.js("version_id")),
                    None,
                )
                .await
        },
    );

    r.tool(
        "list_version_folders",
        "For a Version whose files went missing because its folder was renamed on disk: list folders it may now be in (found = missing files there) and the missing count. Pick one for set_version_folder.",
        object(vec![
            ("id", id_arg("Title id")),
            ("version_id", id_arg("Version id (get_title)")),
        ]),
        Ann::Read,
        |c, a| async move {
            c.client
                .get(&format!(
                    "/api/v1/titles/{}/versions/{}/relink",
                    a.js("id"),
                    a.js("version_id")
                ))
                .await
        },
    );

    r.tool(
        "set_version_folder",
        "Point a Version at the folder it was renamed to on disk, then scan the title again. Moves and deletes nothing.",
        object(vec![
            ("id", id_arg("Title id")),
            ("version_id", id_arg("Version id (get_title)")),
            ("folder", string().min(1).describe("Folder name inside the Library folder")),
        ]),
        Ann::Update,
        |c, a| async move {
            let body = json!({"folder": a.value("folder")});
            c.client
                .post(
                    &format!(
                        "/api/v1/titles/{}/versions/{}/relink",
                        a.js("id"),
                        a.js("version_id")
                    ),
                    Some(&body),
                )
                .await
        },
    );

    r.tool(
        "list_title_copies",
        "List a movie's files (path, size, quality, protected, edition) beside its Versions. Gives file ids for delete_title.",
        object(vec![
            ("id", id_arg("Movie title id")),
            ("detailed", boolean().optional().describe("Raw records (large)")),
        ]),
        Ann::Read,
        |c, a| async move {
            let data = c
                .client
                .get(&format!("/api/v1/titles/{}/copies", a.js("id")))
                .await?;
            summarize_in(&data, "files", summarize_file, a.bool("detailed") == Some(true))
        },
    );

    r.tool(
        "get_title_points",
        "Show how Pick rules score the file in one Slot: quality step, trait points, total, good enough bar.",
        object(vec![
            ("id", id_arg("Title id")),
            ("slot_id", number().describe("Slot id holding a file")),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new().add("slot", a.get("slot_id")).build();
            c.client
                .get(&format!("/api/v1/titles/{}/points{qs}", a.js("id")))
                .await
        },
    );

    r.tool(
        "list_collections",
        "List movie series (collections) with a movie in the Library: movies owned and their title ids.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/collections").await },
    );

    r.tool(
        "get_collection",
        "Get one movie series with its Library movies, Versions, files and protection.",
        object(vec![("id", id_arg("Collection id, from list_collections"))]),
        Ann::Read,
        |c, a| async move {
            c.client
                .get(&format!("/api/v1/collections/{}", a.js("id")))
                .await
        },
    );

    r.tool(
        "list_tags",
        "List the tags in use on titles, Downloaders, Sources and folders. Matching tags route a title's grabs and searches; set a title's tags with update_title.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/tags").await },
    );
}
