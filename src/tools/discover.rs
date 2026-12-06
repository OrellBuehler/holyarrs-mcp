use crate::js::stringify;
use crate::prelude::*;
use crate::tools::shared::*;

const MARK_OPEN: char = '\u{FDD0}';
const MARK_CLOSE: char = '\u{FDD1}';

fn region_code(s: &str) -> bool {
    s.len() == 2 && s.bytes().all(|b| b.is_ascii_alphabetic())
}

const REGION: Pattern = Pattern {
    source: "^[A-Za-z]{2}$",
    test: region_code,
};

const ASK_KEYS: [&str; 4] = ["id", "state", "mine", "people"];

const ITEM_KEYS: [&str; 7] = [
    "tmdb_id",
    "kind",
    "name",
    "year",
    "genres",
    "in_library",
    "title_id",
];

const LIBRARY_TITLE_KEYS: [&str; 7] = ["id", "kind", "name", "year", "genres", "ids", "stage"];

const MOVIE_KEYS: [&str; 2] = ["name", "year"];

const PERSON_KEYS: [&str; 6] = [
    "id",
    "name",
    "department",
    "birthday",
    "deathday",
    "birthplace",
];

const CREDIT_KEYS: [&str; 6] = [
    "name",
    "year",
    "roles",
    "characters",
    "title_id",
    "never_add",
];

const DETAIL_KEYS: [&str; 27] = [
    "tmdb_id",
    "kind",
    "name",
    "year",
    "original_title",
    "tagline",
    "genres",
    "moods",
    "runtime_minutes",
    "episode_runtime",
    "rating",
    "score",
    "votes",
    "status",
    "show_type",
    "original_language",
    "spoken_languages",
    "studios",
    "dates",
    "next_episode",
    "seasons",
    "content_notes",
    "in_library",
    "title_id",
    "never_add",
    "hidden",
    "quality",
];

const DETAIL_PERSON_KEYS: [&str; 4] = ["id", "name", "role", "character"];

const COLLECTION_KEYS: [&str; 2] = ["id", "name"];

const SUGGESTION_KEYS: [&str; 9] = [
    "kind",
    "name",
    "sub",
    "state",
    "title_id",
    "tmdb",
    "person_id",
    "mbid",
    "artist_mbid",
];

const EPISODE_KEYS: [&str; 4] = ["number", "name", "runtime", "air_day"];

const SERVICE_KEYS: [&str; 3] = ["id", "name", "priority"];

const PAGE_KEYS: [&str; 5] = [
    "page",
    "page_size",
    "total_pages",
    "total_results",
    "complete",
];

fn clip(value: Option<&Value>, max: usize) -> Option<Value> {
    let Some(Value::String(s)) = value else {
        return value.cloned();
    };
    let units: Vec<u16> = s.encode_utf16().collect();
    if units.len() <= max {
        return Some(Value::String(s.clone()));
    }
    let head = &units[..max - 3];
    let text = match String::from_utf16(head) {
        Ok(text) => text,
        Err(_) => {
            let (last, rest) = head.split_last().unwrap();
            format!(
                "{}{MARK_OPEN}{last:04x}{MARK_CLOSE}",
                String::from_utf16_lossy(rest)
            )
        }
    };
    Some(Value::String(format!("{text}...")))
}

fn finish(value: Value) -> Result<Value> {
    let text = stringify(&value);
    if !text.contains(MARK_OPEN) {
        return Ok(value);
    }
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    while i < chars.len() {
        let marked = chars[i] == MARK_OPEN
            && chars.get(i + 5) == Some(&MARK_CLOSE)
            && chars[i + 1..i + 5].iter().all(char::is_ascii_hexdigit);
        if marked {
            out.push_str("\\u");
            out.extend(&chars[i + 1..i + 5]);
            i += 6;
        } else {
            out.push(chars[i]);
            i += 1;
        }
    }
    Ok(Value::String(out))
}

fn is_source_off(data: &Value) -> bool {
    match data {
        Value::Object(m) => m.get("source_off") == Some(&Value::Bool(true)),
        Value::Array(_) => false,
        _ => true,
    }
}

fn picked(value: &Value, keys: &[&str]) -> Option<Value> {
    Some(Value::Object(pick(value, keys)))
}

fn summarize_item(it: &Value) -> Result<Value> {
    let ask = read(it, "ask")?;
    let fresh = prop(it, "fresh");
    let streaming = prop(it, "streaming");
    let mut out = pick(it, &ITEM_KEYS);
    out.extend(prune(vec![
        ("overview", clip(prop(it, "overview"), 200)),
        (
            "ask",
            ask.filter(|a| truthy(a)).and_then(|a| picked(a, &ASK_KEYS)),
        ),
        ("fresh", fresh.and_then(|f| prop(f, "text")).cloned()),
        (
            "streaming",
            streaming.and_then(|s| prop(s, "name")).cloned(),
        ),
    ]));
    Ok(Value::Object(out))
}

fn summarize_library_title(t: &Value) -> Result<Value> {
    let mut out = pick(t, &LIBRARY_TITLE_KEYS);
    out.extend(prune(vec![("overview", clip(read(t, "overview")?, 200))]));
    Ok(Value::Object(out))
}

fn summarize_movie(m: &Value) -> Result<Value> {
    let ids = read(m, "ids")?;
    let mut out = prune(vec![(
        "tmdb_id",
        ids.and_then(|i| prop(i, "tmdb")).cloned(),
    )]);
    out.extend(pick(m, &MOVIE_KEYS));
    Ok(Value::Object(out))
}

fn summarize_person(p: &Value) -> Result<Value> {
    let known = rows(read(p, "known_for")?);
    let mut out = pick(p, &PERSON_KEYS);
    out.extend(prune(vec![("biography", clip(prop(p, "biography"), 600))]));
    let mut movies = Vec::new();
    for m in known {
        movies.push(summarize_movie(m)?);
    }
    out.insert("known_for".into(), Value::Array(movies));
    Ok(Value::Object(out))
}

fn summarize_credit(c: &Value) -> Result<Value> {
    let ids = read(c, "ids")?;
    let ask = read(c, "ask")?;
    let mut out = prune(vec![(
        "tmdb_id",
        ids.and_then(|i| prop(i, "tmdb")).cloned(),
    )]);
    out.extend(pick(c, &CREDIT_KEYS));
    out.insert(
        "in_library".into(),
        json!(prop(c, "title_id").is_some_and(truthy)),
    );
    out.extend(prune(vec![(
        "ask",
        ask.filter(|a| truthy(a)).and_then(|a| picked(a, &ASK_KEYS)),
    )]));
    Ok(Value::Object(out))
}

fn summarize_details(d: &Value) -> Result<Value> {
    let people = match prop(d, "people") {
        Some(Value::Array(list)) => Some(&list[..list.len().min(10)]),
        _ => None,
    };
    let streaming = match prop(d, "streaming") {
        Some(Value::Array(list)) => Some(list),
        _ => None,
    };
    let similar = match prop(d, "similar") {
        Some(Value::Array(list)) => Some(list),
        _ => None,
    };
    let ask = prop(d, "ask");
    let collection = prop(d, "collection");
    let parts = rows(collection.and_then(|c| prop(c, "parts")));
    let mut out = pick(d, &DETAIL_KEYS);
    out.extend(prune(vec![
        ("overview", clip(prop(d, "overview"), 800)),
        (
            "people",
            people.map(|list| {
                Value::Array(
                    list.iter()
                        .map(|p| Value::Object(pick(p, &DETAIL_PERSON_KEYS)))
                        .collect(),
                )
            }),
        ),
    ]));
    if let Some(list) = streaming {
        let mut names = Vec::new();
        for s in list {
            names.push(read(s, "name")?.cloned().unwrap_or(Value::Null));
        }
        out.insert("streaming".into(), Value::Array(names));
    }
    out.extend(prune(vec![(
        "ask",
        ask.filter(|a| truthy(a)).and_then(|a| picked(a, &ASK_KEYS)),
    )]));
    if let Some(collection) = collection.filter(|c| truthy(c)) {
        let mut summary = pick(collection, &COLLECTION_KEYS);
        let mut items = Vec::new();
        for part in parts {
            items.push(summarize_item(part)?);
        }
        summary.insert("parts".into(), Value::Array(items));
        out.insert("collection".into(), Value::Object(summary));
    }
    if let Some(list) = similar {
        let mut items = Vec::new();
        for s in list {
            items.push(summarize_item(s)?);
        }
        out.insert("similar".into(), Value::Array(items));
    }
    Ok(Value::Object(out))
}

fn summarize_row(data: &Value) -> Result<Value> {
    summarize_in(data, "items", summarize_item, false)
}

fn detailed_param() -> S {
    boolean().optional().describe("Raw payload")
}

fn kind_param() -> S {
    string_enum(&["movie", "show"])
        .optional()
        .describe("Only this kind (default both)")
}

pub fn register(r: &mut Registry) {
    r.tool(
        "find_titles",
        "Search by name or plain-word description (\"scary movies from the 90s\", \"movie with Tom Hanks\"). Returns library titles (id) and addable ones (more, with tmdb_id).",
        object(vec![
            ("q", string().min(1).max(300).describe("Name or description")),
            ("detailed", detailed_param()),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new().add("q", a.get("q")).build();
            let data = c.client.get(&format!("/api/v1/search{qs}")).await?;
            let detailed = a.bool("detailed") == Some(true);
            let titles = summarize_in(&data, "titles", summarize_library_title, detailed)?;
            finish(summarize_in(&titles, "more", summarize_item, detailed)?)
        },
    );

    r.tool(
        "get_search_suggestions",
        "Live search dropdown for typed letters: up to 8 ranked suggestions from the library, TMDB and the music index, with kind, state and ids. Quicker than find_titles for resolving a name to an id.",
        object(vec![
            ("q", string().min(2).max(100).describe("Letters typed so far")),
            (
                "kind",
                string_enum(&["all", "movie", "show", "music", "people"])
                    .optional()
                    .describe("One kind only (default all)"),
            ),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new()
                .add("q", a.get("q"))
                .add("kind", a.get("kind"))
                .build();
            let data = c.client.get(&format!("/api/v1/search/suggest{qs}")).await?;
            summarize_in(
                &data,
                "items",
                |i| Ok(Value::Object(pick(i, &SUGGESTION_KEYS))),
                false,
            )
        },
    );

    r.tool(
        "get_title_details",
        "Get the TMDB page of a movie or show, in the library or not: overview, genres, rating, cast, seasons, release dates, streaming in a region, similar titles, and library (title_id) and ask state. tmdb_id comes from find_titles or the discover tools. Answers {source_off: true} if metadata lookups are off.",
        object(vec![
            ("kind", string_enum(&["movie", "show"]).describe("Title kind")),
            ("tmdb_id", id_arg("TMDB id")),
            (
                "region",
                string()
                    .regex(REGION)
                    .optional()
                    .describe("Country code, such as CH (default US)"),
            ),
            ("detailed", detailed_param()),
        ]),
        Ann::Read,
        |c, a| async move {
            let region = a.str("region").map(|r| json!(r.to_uppercase()));
            let qs = Qs::new().add("region", region.as_ref()).build();
            let data = c
                .client
                .get(&format!(
                    "/api/v1/metadata/{}/{}{qs}",
                    enc(a.req("kind")),
                    a.js("tmdb_id")
                ))
                .await?;
            if a.bool("detailed") == Some(true) || is_source_off(&data) {
                return Ok(data);
            }
            finish(summarize_details(&data)?)
        },
    );

    r.tool(
        "get_season_details",
        "Get one season's episode list from TMDB, in the library or not. Season 0 is specials.",
        object(vec![
            ("tmdb_id", id_arg("TMDB show id")),
            ("season", int().min(0).max(999).describe("Season number")),
        ]),
        Ann::Read,
        |c, a| async move {
            let data = c
                .client
                .get(&format!(
                    "/api/v1/metadata/show/{}/seasons/{}",
                    a.js("tmdb_id"),
                    a.js("season")
                ))
                .await?;
            finish(summarize_in(
                &data,
                "episodes",
                |e| {
                    let mut out = pick(e, &EPISODE_KEYS);
                    out.extend(prune(vec![("overview", clip(read(e, "overview")?, 200))]));
                    Ok(Value::Object(out))
                },
                false,
            )?)
        },
    );

    r.tool(
        "find_people",
        "Search TMDB for actors, directors and other people by name; the id goes to get_person.",
        object(vec![
            ("q", string().min(1).max(200).describe("Person name")),
            (
                "page",
                int().min(1).max(500).optional().describe("Result page"),
            ),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new()
                .add("q", a.get("q"))
                .add("page", a.get("page"))
                .build();
            let data = c.client.get(&format!("/api/v1/people/search{qs}")).await?;
            finish(summarize_in(&data, "people", summarize_person, false)?)
        },
    );

    r.tool(
        "get_person",
        "Get one person from TMDB: biography, stats and one page of movie credits (roles, in_library with title_id, ask), oldest first, 24 a page.",
        object(vec![
            ("id", id_arg("TMDB person id from find_people")),
            (
                "role",
                string_enum(&["all", "actor", "director"])
                    .optional()
                    .describe("Credit role (default all)"),
            ),
            (
                "sort",
                string_enum(&["oldest", "newest", "popular"])
                    .optional()
                    .describe("Credit order (default oldest)"),
            ),
            ("page", int().min(1).max(500).optional().describe("Credits page")),
            ("detailed", detailed_param()),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new()
                .add("role", a.get("role"))
                .add("sort", a.get("sort"))
                .add("page", a.get("page"))
                .build();
            let data = c
                .client
                .get(&format!("/api/v1/people/{}{qs}", a.js("id")))
                .await?;
            if a.bool("detailed") == Some(true) || is_source_off(&data) {
                return Ok(data);
            }
            let person = match prop(&data, "person").filter(|p| truthy(p)) {
                Some(p) => Some(summarize_person(p)?),
                None => None,
            };
            let movies = match prop(&data, "movies") {
                Some(Value::Array(list)) => {
                    let mut items = Vec::new();
                    for m in list {
                        items.push(summarize_credit(m)?);
                    }
                    Some(Value::Array(items))
                }
                _ => None,
            };
            let mut out = prune(vec![
                ("person", person),
                ("stats", prop(&data, "stats").cloned()),
                ("movies", movies),
            ]);
            out.extend(pick(&data, &PAGE_KEYS));
            finish(Value::Object(out))
        },
    );

    r.tool(
        "list_watch_services",
        "List the streaming services TMDB knows in a region, best known first.",
        object(vec![(
            "region",
            string().regex(REGION).describe("Country code, such as CH"),
        )]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new()
                .set("region", a.req("region").to_uppercase())
                .build();
            let data = c.client.get(&format!("/api/v1/watch-services{qs}")).await?;
            summarize_in(
                &data,
                "services",
                |s| Ok(Value::Object(pick(s, &SERVICE_KEYS))),
                false,
            )
        },
    );

    r.tool(
        "get_trending",
        "Get up to 20 movies and shows trending this week or popular now on TMDB, with tmdb_id, in_library/title_id and ask state.",
        object(vec![
            (
                "row",
                string_enum(&["trending", "popular"])
                    .optional()
                    .describe("Default trending"),
            ),
            ("kind", kind_param()),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new()
                .set("row", a.get("row").cloned().unwrap_or(json!("trending")))
                .add("kind", a.get("kind"))
                .build();
            let data = c.client.get(&format!("/api/v1/discover{qs}")).await?;
            finish(summarize_row(&data)?)
        },
    );

    r.tool(
        "get_new_releases",
        "Get up to 20 new or upcoming movies and shows from TMDB, with tmdb_id, in_library and ask state. best: out in the last 24 months, rated 7.5+ by 300+ people; upcoming: not out yet or on the air.",
        object(vec![
            (
                "row",
                string_enum(&["best", "upcoming"])
                    .optional()
                    .describe("Default best"),
            ),
            ("kind", kind_param()),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new()
                .set("row", a.get("row").cloned().unwrap_or(json!("best")))
                .add("kind", a.get("kind"))
                .build();
            let data = c.client.get(&format!("/api/v1/discover{qs}")).await?;
            finish(summarize_row(&data)?)
        },
    );

    r.tool(
        "get_similar_titles",
        "Get up to 20 titles TMDB recommends because you have one library movie or show, with tmdb_id and in_library/ask state. 404 when the library title does not exist.",
        object(vec![("id", id_arg("Library title id (see list_titles)"))]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new()
                .set("row", "similar")
                .add("id", a.get("id"))
                .build();
            let data = c.client.get(&format!("/api/v1/discover{qs}")).await?;
            finish(summarize_row(&data)?)
        },
    );
}
