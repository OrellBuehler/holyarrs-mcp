mod common;
use common::*;
use holyarrs_mcp::registry::Ann;
use holyarrs_mcp::tools::discover::register;
use serde_json::{json, Value};

fn long() -> String {
    "x".repeat(500)
}

fn item() -> Value {
    json!({
        "tmdb_id": "603",
        "kind": "movie",
        "name": "The Matrix",
        "year": 1999,
        "poster": "https://image.example/poster.jpg",
        "backdrop": "https://image.example/backdrop.jpg",
        "overview": long(),
        "genres": ["Action", "Science Fiction"],
        "in_library": false,
        "ask": {"id": 4, "state": "waiting", "state_label": "Waiting", "mine": true, "people": 2},
        "fresh": {"kind": "top10", "text": "Top 10 today", "rank": 3},
        "trailer_key": "abcdef",
        "card_art": "https://image.example/art.jpg"
    })
}

fn details() -> Value {
    let people: Vec<Value> = (0..14)
        .map(|i| {
            json!({
                "name": format!("Person {i}"),
                "role": "actor",
                "character": format!("Role {i}"),
                "profile": "https://image.example/face.jpg",
                "id": (100 + i).to_string()
            })
        })
        .collect();
    json!({
        "tmdb_id": "1396",
        "kind": "show",
        "name": "Breaking Bad",
        "year": 2008,
        "poster": "https://image.example/p.jpg",
        "overview": "A teacher turns to crime.",
        "genres": ["Drama"],
        "runtime_minutes": 47,
        "rating": "TV-MA",
        "score": 8.9,
        "votes": 14000,
        "status": "Ended",
        "people": people,
        "moods": ["gritty"],
        "seasons": [{"number": 1, "episode_count": 7, "year": 2008}],
        "videos": [{"key": "yt", "type": "Trailer", "official": true}],
        "backdrops": ["https://image.example/b1.jpg"],
        "similar": [item()],
        "streaming": [{"id": 8, "name": "Netflix", "logo": "l", "priority": 1}],
        "in_library": true,
        "title_id": 12,
        "ask": null,
        "never_add": false
    })
}

fn off() -> Value {
    json!({"note": "Some rows are off on this install.", "source_off": true})
}

fn subset(actual: &Value, expected: &Value) -> bool {
    match (actual, expected) {
        (Value::Object(a), Value::Object(e)) => e
            .iter()
            .all(|(k, v)| a.get(k).is_some_and(|x| subset(x, v))),
        (Value::Array(a), Value::Array(e)) => {
            a.len() == e.len() && a.iter().zip(e).all(|(x, y)| subset(x, y))
        }
        _ => actual == expected,
    }
}

fn parse_ok(e: &Env, name: &str, input: Value) -> bool {
    e.registry
        .entry(name)
        .unwrap()
        .schema
        .parse(Some(&input))
        .is_ok()
}

#[tokio::test]
async fn every_tool_is_read_only() {
    let e = env(register).await;
    assert_eq!(e.registry.names().len(), 10);
    for entry in e.registry.entries() {
        assert_eq!(entry.ann, Ann::Read, "{}", entry.name);
    }
}

#[tokio::test]
async fn find_titles_reads_the_plain_words_search_and_summarizes_both_lists() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "query": {"text": "space movie", "plain": false, "kind": "movie", "genres": ["Science Fiction"]},
        "titles": [
            {
                "id": 7,
                "kind": "movie",
                "name": "Alien",
                "year": 1979,
                "overview": long(),
                "genres": ["Horror"],
                "ids": {"tmdb": "348"},
                "stage": "released",
                "people": ["Sigourney Weaver"],
                "artwork": ["a"],
                "size_bytes": 123
            }
        ],
        "more": [item()],
        "note": "careful"
    }))])
    .await;
    let res = e
        .call("find_titles", json!({"q": "space movie from 1979"}))
        .await;
    assert_eq!(e.url(0).await, "/api/v1/search?q=space+movie+from+1979");
    let body = parsed(&res);
    assert_eq!(body["query"]["kind"], "movie");
    assert_eq!(body["note"], "careful");
    assert!(subset(
        &body["titles"][0],
        &json!({"id": 7, "name": "Alien", "ids": {"tmdb": "348"}})
    ));
    assert_eq!(
        body["titles"][0]["overview"]
            .as_str()
            .unwrap()
            .chars()
            .count(),
        200
    );
    assert!(body["titles"][0].get("people").is_none());
    assert!(body["titles"][0].get("size_bytes").is_none());
    assert_eq!(
        body["more"][0],
        json!({
            "tmdb_id": "603",
            "kind": "movie",
            "name": "The Matrix",
            "year": 1999,
            "genres": ["Action", "Science Fiction"],
            "in_library": false,
            "overview": format!("{}...", "x".repeat(197)),
            "ask": {"id": 4, "state": "waiting", "mine": true, "people": 2},
            "fresh": "Top 10 today"
        })
    );
}

#[tokio::test]
async fn find_titles_detailed_returns_the_raw_payload_and_an_off_source_passes_through() {
    let raw = json!({"query": {}, "titles": [{"id": 7, "people": ["x"]}], "more": [item()]});
    let e = env(register).await;
    e.script(vec![ok(raw.clone()), ok(off())]).await;
    let res = e
        .call("find_titles", json!({"q": "alien", "detailed": true}))
        .await;
    assert_eq!(parsed(&res), raw);

    let res = e.call("find_titles", json!({"q": "alien"})).await;
    assert_eq!(parsed(&res), off());
}

#[tokio::test]
async fn get_search_suggestions_sends_q_and_kind_and_drops_the_pictures() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "q": "mat",
        "completions": ["matrix"],
        "items": [
            {
                "kind": "movie",
                "name": "The Matrix",
                "sub": "1999",
                "art": "https://image.example/a.jpg",
                "state": "missing",
                "tmdb": "603"
            }
        ]
    }))])
    .await;
    let res = e
        .call(
            "get_search_suggestions",
            json!({"q": "mat", "kind": "movie"}),
        )
        .await;
    assert_eq!(e.url(0).await, "/api/v1/search/suggest?q=mat&kind=movie");
    let body = parsed(&res);
    assert_eq!(body["completions"], json!(["matrix"]));
    assert_eq!(
        body["items"][0],
        json!({
            "kind": "movie",
            "name": "The Matrix",
            "sub": "1999",
            "state": "missing",
            "tmdb": "603"
        })
    );
}

#[tokio::test]
async fn get_search_suggestions_validates_the_query_and_kind() {
    let e = env(register).await;
    let name = "get_search_suggestions";
    assert!(parse_ok(&e, name, json!({"q": "ma", "kind": "people"})));
    assert!(!parse_ok(&e, name, json!({"q": "m"})));
    assert!(!parse_ok(&e, name, json!({"q": "x".repeat(101)})));
    assert!(!parse_ok(&e, name, json!({"q": "ma", "kind": "tv"})));
}

#[tokio::test]
async fn get_title_details_builds_the_path_and_uppercases_the_region() {
    let e = env(register).await;
    e.script(vec![ok(details()), ok(details())]).await;
    e.call(
        "get_title_details",
        json!({"kind": "show", "tmdb_id": 1396, "region": "ch"}),
    )
    .await;
    assert_eq!(e.url(0).await, "/api/v1/metadata/show/1396?region=CH");

    e.call(
        "get_title_details",
        json!({"kind": "movie", "tmdb_id": 603}),
    )
    .await;
    assert_eq!(e.url(1).await, "/api/v1/metadata/movie/603");
}

#[tokio::test]
async fn get_title_details_summarizes_the_page() {
    let e = env(register).await;
    e.script(vec![ok(details())]).await;
    let res = e
        .call(
            "get_title_details",
            json!({"kind": "show", "tmdb_id": 1396}),
        )
        .await;
    let body = parsed(&res);
    assert!(subset(
        &body,
        &json!({
            "tmdb_id": "1396",
            "name": "Breaking Bad",
            "status": "Ended",
            "in_library": true,
            "title_id": 12,
            "seasons": [{"number": 1, "episode_count": 7, "year": 2008}],
            "streaming": ["Netflix"]
        })
    ));
    assert_eq!(body["people"].as_array().unwrap().len(), 10);
    assert_eq!(
        body["people"][0],
        json!({"id": "100", "name": "Person 0", "role": "actor", "character": "Role 0"})
    );
    assert_eq!(body["similar"][0]["name"], "The Matrix");
    assert!(body["similar"][0].get("poster").is_none());
    assert!(body.get("videos").is_none());
    assert!(body.get("backdrops").is_none());
    assert!(body.get("poster").is_none());
}

#[tokio::test]
async fn get_title_details_summarizes_a_collection_and_keeps_an_open_ask() {
    let mut page = details();
    page["kind"] = json!("movie");
    page["collection"] =
        json!({"id": "2344", "name": "The Matrix Collection", "parts": [item(), item()]});
    page["ask"] =
        json!({"id": 4, "state": "waiting", "state_label": "Waiting", "mine": true, "people": 1});
    let e = env(register).await;
    e.script(vec![ok(page)]).await;
    let res = e
        .call(
            "get_title_details",
            json!({"kind": "movie", "tmdb_id": 603}),
        )
        .await;
    let body = parsed(&res);
    assert_eq!(body["collection"]["name"], "The Matrix Collection");
    assert_eq!(body["collection"]["parts"].as_array().unwrap().len(), 2);
    assert_eq!(body["collection"]["parts"][0]["tmdb_id"], "603");
    assert_eq!(
        body["ask"],
        json!({"id": 4, "state": "waiting", "mine": true, "people": 1})
    );
}

#[tokio::test]
async fn get_title_details_detailed_and_off_source_answers_pass_through() {
    let e = env(register).await;
    e.script(vec![ok(details()), ok(off())]).await;
    let raw = parsed(
        &e.call(
            "get_title_details",
            json!({"kind": "show", "tmdb_id": 1396, "detailed": true}),
        )
        .await,
    );
    assert_eq!(raw["videos"].as_array().unwrap().len(), 1);

    let res = e
        .call(
            "get_title_details",
            json!({"kind": "movie", "tmdb_id": 603}),
        )
        .await;
    assert_eq!(parsed(&res), off());
    assert!(e
        .registry
        .entry("get_title_details")
        .unwrap()
        .description
        .contains("source_off"));
}

#[tokio::test]
async fn get_title_details_only_accepts_movie_or_show_and_a_positive_tmdb_id() {
    let e = env(register).await;
    let name = "get_title_details";
    assert!(parse_ok(&e, name, json!({"kind": "show", "tmdb_id": 1})));
    for kind in ["tv", "../metadata", "movie/1", "", "anime"] {
        assert!(
            !parse_ok(&e, name, json!({"kind": kind, "tmdb_id": 1})),
            "{kind}"
        );
    }
    for tmdb_id in [json!(0), json!(-1), json!(1.5), json!("603"), json!("../1")] {
        assert!(
            !parse_ok(&e, name, json!({"kind": "movie", "tmdb_id": tmdb_id})),
            "{tmdb_id}"
        );
    }
    assert!(!parse_ok(
        &e,
        name,
        json!({"kind": "movie", "tmdb_id": 1, "region": "CHE"})
    ));
}

#[tokio::test]
async fn get_title_details_surfaces_a_lookup_error() {
    let e = env(register).await;
    e.script(vec![error(404, r#"{"error":"not found"}"#)]).await;
    let res = e
        .call("get_title_details", json!({"kind": "movie", "tmdb_id": 1}))
        .await;
    assert!(res.is_error);
    assert!(res.text.contains("404"));
    assert_eq!(res.text, "Error: 404 Not Found: not found");
}

#[tokio::test]
async fn get_season_details_reads_one_season_and_trims_the_episodes() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({
            "tmdb_id": "1396",
            "season": 1,
            "episodes": [
                {
                    "number": 1,
                    "name": "Pilot",
                    "overview": long(),
                    "runtime": 58,
                    "still": "https://image.example/s.jpg",
                    "air_day": "2008-01-20"
                }
            ]
        })),
        ok(json!({"tmdb_id": "1396", "season": 0, "episodes": []})),
    ])
    .await;
    let res = e
        .call("get_season_details", json!({"tmdb_id": 1396, "season": 1}))
        .await;
    assert_eq!(e.url(0).await, "/api/v1/metadata/show/1396/seasons/1");
    let body = parsed(&res);
    assert_eq!(body["season"], 1);
    assert!(subset(
        &body["episodes"][0],
        &json!({"number": 1, "name": "Pilot", "runtime": 58})
    ));
    assert_eq!(
        body["episodes"][0]["overview"]
            .as_str()
            .unwrap()
            .chars()
            .count(),
        200
    );
    assert!(body["episodes"][0].get("still").is_none());

    e.call("get_season_details", json!({"tmdb_id": 1396, "season": 0}))
        .await;
    assert_eq!(e.url(1).await, "/api/v1/metadata/show/1396/seasons/0");
}

#[tokio::test]
async fn get_season_details_validates_the_season_number() {
    let e = env(register).await;
    let name = "get_season_details";
    assert!(parse_ok(&e, name, json!({"tmdb_id": 1, "season": 999})));
    for season in [
        json!(-1),
        json!(1000),
        json!(1.5),
        json!("1"),
        json!("../2"),
    ] {
        assert!(
            !parse_ok(&e, name, json!({"tmdb_id": 1, "season": season})),
            "{season}"
        );
    }
}

#[tokio::test]
async fn find_people_searches_by_name_and_trims_people_to_what_identifies_them() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "people": [
            {
                "id": "6384",
                "name": "Keanu Reeves",
                "department": "Acting",
                "biography": format!("{}{}", long(), long()),
                "profile": "https://image.example/k.jpg",
                "known_for": [
                    {"name": "The Matrix", "year": 1999, "ids": {"tmdb": "603"}, "poster": "p", "overview": "o"}
                ]
            }
        ],
        "page": 1,
        "total_pages": 2,
        "total_results": 30,
        "attribution": "TMDB"
    }))])
    .await;
    let res = e
        .call("find_people", json!({"q": "keanu reeves", "page": 2}))
        .await;
    assert_eq!(
        e.url(0).await,
        "/api/v1/people/search?q=keanu+reeves&page=2"
    );
    let body = parsed(&res);
    assert_eq!(body["total_pages"], 2);
    let mut person = body["people"][0].clone();
    let biography = person.as_object_mut().unwrap().remove("biography").unwrap();
    let biography = biography.as_str().unwrap();
    assert_eq!(biography.chars().count(), 600);
    assert!(biography.ends_with("..."));
    assert_eq!(
        person,
        json!({
            "id": "6384",
            "name": "Keanu Reeves",
            "department": "Acting",
            "known_for": [{"tmdb_id": "603", "name": "The Matrix", "year": 1999}]
        })
    );
}

#[tokio::test]
async fn get_person_sends_the_filters_and_summarizes_the_filmography() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "person": {
            "id": "6384",
            "name": "Keanu Reeves",
            "department": "Acting",
            "biography": "Canadian",
            "known_for": []
        },
        "movies": [
            {
                "name": "The Matrix",
                "year": 1999,
                "ids": {"tmdb": "603", "imdb": "tt0133093"},
                "overview": long(),
                "poster": "p",
                "roles": ["actor"],
                "characters": ["Neo"],
                "popularity": 90,
                "title_id": 12,
                "never_add": false,
                "ask": null
            },
            {
                "name": "Speed",
                "year": 1994,
                "ids": {"tmdb": "1637"},
                "roles": ["actor"],
                "characters": ["Jack"],
                "never_add": false,
                "ask": {"id": 9, "state": "waiting", "mine": false, "people": 1}
            }
        ],
        "page": 2,
        "page_size": 2,
        "total_pages": 5,
        "total_results": 10,
        "complete": true,
        "library": [{"name": "The Matrix"}],
        "known_for": [{"name": "The Matrix"}],
        "often_with": [],
        "stats": {"films": 10, "active": true},
        "attribution": "TMDB"
    }))])
    .await;
    let res = e
        .call(
            "get_person",
            json!({"id": 6384, "role": "actor", "sort": "newest", "page": 2}),
        )
        .await;
    assert_eq!(
        e.url(0).await,
        "/api/v1/people/6384?role=actor&sort=newest&page=2"
    );
    let body = parsed(&res);
    assert!(subset(
        &body["person"],
        &json!({"id": "6384", "name": "Keanu Reeves", "department": "Acting"})
    ));
    assert_eq!(body["stats"], json!({"films": 10, "active": true}));
    assert_eq!(body["total_results"], 10);
    assert!(body.get("library").is_none());
    assert_eq!(
        body["movies"][0],
        json!({
            "tmdb_id": "603",
            "name": "The Matrix",
            "year": 1999,
            "roles": ["actor"],
            "characters": ["Neo"],
            "title_id": 12,
            "never_add": false,
            "in_library": true
        })
    );
    assert!(subset(
        &body["movies"][1],
        &json!({
            "tmdb_id": "1637",
            "in_library": false,
            "ask": {"id": 9, "state": "waiting"}
        })
    ));
}

#[tokio::test]
async fn get_person_detailed_and_off_source_answers_pass_through() {
    let raw = json!({"person": {"id": "1"}, "movies": [], "library": [{"name": "x"}]});
    let e = env(register).await;
    e.script(vec![ok(raw.clone()), ok(off())]).await;
    let res = e
        .call("get_person", json!({"id": 1, "detailed": true}))
        .await;
    assert_eq!(parsed(&res), raw);
    assert_eq!(e.url(0).await, "/api/v1/people/1");

    let res = e.call("get_person", json!({"id": 1})).await;
    assert_eq!(parsed(&res), off());
}

#[tokio::test]
async fn get_person_validates_paging_role_and_sort() {
    let e = env(register).await;
    let name = "get_person";
    assert!(parse_ok(
        &e,
        name,
        json!({"id": 1, "role": "director", "sort": "popular", "page": 2})
    ));
    for bad in [
        json!({"id": "../1"}),
        json!({"id": 0}),
        json!({"id": 1, "role": "writer"}),
        json!({"id": 1, "sort": "random"}),
        json!({"id": 1, "page": 501}),
    ] {
        assert!(!parse_ok(&e, name, bad.clone()), "{bad}");
    }
}

#[tokio::test]
async fn list_watch_services_needs_a_region_and_returns_id_and_name() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "region": "CH",
        "services": [{"id": 8, "name": "Netflix", "logo": "https://image.example/n.png", "priority": 1}]
    }))])
    .await;
    let res = e.call("list_watch_services", json!({"region": "ch"})).await;
    assert_eq!(e.url(0).await, "/api/v1/watch-services?region=CH");
    assert_eq!(
        parsed(&res),
        json!({"region": "CH", "services": [{"id": 8, "name": "Netflix", "priority": 1}]})
    );

    let name = "list_watch_services";
    assert!(!parse_ok(&e, name, json!({})));
    assert!(!parse_ok(&e, name, json!({"region": "CHE"})));
    assert!(!parse_ok(&e, name, json!({"region": "C1"})));
}

#[tokio::test]
async fn get_trending_asks_the_trending_row_by_default_and_can_ask_for_popular_shows() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"row": "trending", "title": "Trending this week", "items": [item()]})),
        ok(json!({"row": "popular", "title": "Popular", "items": []})),
    ])
    .await;
    let res = e.call("get_trending", json!({})).await;
    assert_eq!(e.url(0).await, "/api/v1/discover?row=trending");
    let body = parsed(&res);
    assert_eq!(body["title"], "Trending this week");
    assert_eq!(body["items"][0]["tmdb_id"], "603");
    assert!(body["items"][0].get("poster").is_none());
    assert!(body["items"][0].get("trailer_key").is_none());

    e.call("get_trending", json!({"row": "popular", "kind": "show"}))
        .await;
    assert_eq!(e.url(1).await, "/api/v1/discover?row=popular&kind=show");
}

#[tokio::test]
async fn get_new_releases_asks_the_best_row_by_default_and_can_ask_for_upcoming() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"row": "best", "title": "Best new releases", "items": [item()]})),
        ok(json!({"row": "upcoming", "title": "Coming soon", "items": []})),
    ])
    .await;
    e.call("get_new_releases", json!({})).await;
    assert_eq!(e.url(0).await, "/api/v1/discover?row=best");

    e.call(
        "get_new_releases",
        json!({"row": "upcoming", "kind": "movie"}),
    )
    .await;
    assert_eq!(e.url(1).await, "/api/v1/discover?row=upcoming&kind=movie");
}

#[tokio::test]
async fn the_discover_rows_only_accept_the_rows_their_tool_covers() {
    let e = env(register).await;
    assert!(!parse_ok(&e, "get_trending", json!({"row": "best"})));
    assert!(!parse_ok(&e, "get_trending", json!({"row": "services"})));
    assert!(!parse_ok(
        &e,
        "get_new_releases",
        json!({"row": "trending"})
    ));
    assert!(parse_ok(&e, "get_new_releases", json!({"row": "upcoming"})));
    assert!(!parse_ok(&e, "get_trending", json!({"kind": "music"})));
}

#[tokio::test]
async fn get_similar_titles_asks_the_similar_row_for_a_library_title() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"row": "similar", "title": "Because you have it", "items": [item()]})),
        error(404, r#"{"error":"no such Title"}"#),
    ])
    .await;
    let res = e.call("get_similar_titles", json!({"id": 12})).await;
    assert_eq!(e.url(0).await, "/api/v1/discover?row=similar&id=12");
    assert_eq!(parsed(&res)["items"][0]["name"], "The Matrix");

    let res = e.call("get_similar_titles", json!({"id": 99})).await;
    assert!(res.is_error);
    assert_eq!(res.text, "Error: 404 Not Found: no such Title");
}

#[tokio::test]
async fn an_off_metadata_source_passes_through_the_row_tools_untouched() {
    let calls = [
        ("get_trending", json!({})),
        ("get_new_releases", json!({})),
        ("get_similar_titles", json!({"id": 1})),
        ("find_people", json!({"q": "keanu"})),
        ("list_watch_services", json!({"region": "CH"})),
        ("get_season_details", json!({"tmdb_id": 1, "season": 1})),
    ];
    let e = env(register).await;
    e.script(calls.iter().map(|_| ok(off())).collect()).await;
    for (name, args) in calls {
        let res = e.call(name, args).await;
        assert_eq!(parsed(&res), off(), "{name}");
    }
}

#[tokio::test]
async fn path_ids_reject_anything_but_positive_integers() {
    let e = env(register).await;
    for name in ["get_person", "get_similar_titles"] {
        for bad in [json!("../1"), json!("1/2"), json!(0), json!(-1), json!(1.5)] {
            assert!(!parse_ok(&e, name, json!({"id": bad})), "{name} {bad}");
        }
    }
}

#[tokio::test]
async fn region_accepts_exactly_two_ascii_letters() {
    let e = env(register).await;
    for name in ["list_watch_services", "get_title_details"] {
        for region in ["CH", "ch", "cH", "Ch", "aa", "ZZ", "zZ"] {
            let mut input = json!({"region": region});
            if name == "get_title_details" {
                input["kind"] = json!("movie");
                input["tmdb_id"] = json!(1);
            }
            assert!(parse_ok(&e, name, input), "{name} {region}");
        }
        for region in [
            "",
            "C",
            "CHE",
            "C1",
            "1C",
            "ch\n",
            "\nch",
            " ch",
            "ch ",
            "c h",
            "\u{e4}b",
            "\u{df}",
            "\u{212a}\u{212a}",
            "\u{131}i",
            "\u{1f600}",
            "c-",
            "[a",
            "a@",
            "a`",
            "a{",
            "\0a",
        ] {
            let mut input = json!({"region": region});
            if name == "get_title_details" {
                input["kind"] = json!("movie");
                input["tmdb_id"] = json!(1);
            }
            assert!(!parse_ok(&e, name, input), "{name} {region:?}");
        }
    }
    let schema = e.registry.entry("list_watch_services").unwrap();
    assert_eq!(
        schema.schema.input_schema()["properties"]["region"]["pattern"],
        "^[A-Za-z]{2}$"
    );
    let err = schema
        .schema
        .parse(Some(&json!({"region": "ch\n"})))
        .unwrap_err();
    assert_eq!(
        err,
        "Invalid string: must match pattern /^[A-Za-z]{2}$/ at region"
    );
}

#[tokio::test]
async fn overviews_are_clipped_by_utf16_length_and_a_split_surrogate_pair_is_escaped() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({
            "titles": [],
            "more": [
                {"overview": "x".repeat(200)},
                {"overview": "x".repeat(201)},
                {"overview": format!("{}\u{1f600}yyyy", "x".repeat(195))},
                {"overview": "\u{e9}".repeat(201)},
                {"overview": 5},
                {"overview": null},
                {"overview": "a\u{fdd0}b\u{fdd1}"}
            ]
        })),
        ok(json!({
            "titles": [],
            "more": [{"overview": format!("{}\u{1f600}yyy", "x".repeat(196))}]
        })),
    ])
    .await;
    let res = e.call("find_titles", json!({"q": "x"})).await;
    assert!(!res.is_error);
    let more = &parsed(&res)["more"];
    assert_eq!(more[0]["overview"], "x".repeat(200));
    assert_eq!(more[1]["overview"], format!("{}...", "x".repeat(197)));
    assert_eq!(
        more[2]["overview"],
        format!("{}\u{1f600}...", "x".repeat(195))
    );
    assert_eq!(more[3]["overview"], format!("{}...", "\u{e9}".repeat(197)));
    assert_eq!(more[4]["overview"], 5);
    assert_eq!(more[5]["overview"], Value::Null);
    assert_eq!(more[6]["overview"], "a\u{fdd0}b\u{fdd1}");

    let res = e.call("find_titles", json!({"q": "x"})).await;
    assert_eq!(
        res.text,
        format!(
            "{{\"titles\":[],\"more\":[{{\"overview\":\"{}\\ud83d...\"}}]}}",
            "x".repeat(196)
        )
    );
}

#[tokio::test]
async fn null_items_in_upstream_lists_raise_the_javascript_type_errors() {
    let cases = [
        (
            "find_titles",
            json!({"q": "x"}),
            json!({"titles": [null]}),
            "TypeError: Cannot read properties of null (reading 'overview')",
        ),
        (
            "find_titles",
            json!({"q": "x"}),
            json!({"more": [null]}),
            "TypeError: Cannot read properties of null (reading 'ask')",
        ),
        (
            "get_trending",
            json!({}),
            json!({"items": [null]}),
            "TypeError: Cannot read properties of null (reading 'ask')",
        ),
        (
            "get_season_details",
            json!({"tmdb_id": 1, "season": 1}),
            json!({"episodes": [null]}),
            "TypeError: Cannot read properties of null (reading 'overview')",
        ),
        (
            "find_people",
            json!({"q": "x"}),
            json!({"people": [null]}),
            "TypeError: Cannot read properties of null (reading 'known_for')",
        ),
        (
            "find_people",
            json!({"q": "x"}),
            json!({"people": [{"known_for": [null]}]}),
            "TypeError: Cannot read properties of null (reading 'ids')",
        ),
        (
            "get_person",
            json!({"id": 1}),
            json!({"movies": [null]}),
            "TypeError: Cannot read properties of null (reading 'ids')",
        ),
        (
            "get_title_details",
            json!({"kind": "movie", "tmdb_id": 1}),
            json!({"streaming": [null]}),
            "TypeError: Cannot read properties of null (reading 'name')",
        ),
        (
            "get_title_details",
            json!({"kind": "movie", "tmdb_id": 1}),
            json!({"similar": [null]}),
            "TypeError: Cannot read properties of null (reading 'ask')",
        ),
    ];
    let e = env(register).await;
    e.script(cases.iter().map(|c| ok(c.2.clone())).collect())
        .await;
    for (name, args, _, message) in cases {
        let res = e.call(name, args).await;
        assert!(res.is_error, "{name}");
        assert_eq!(res.text, message, "{name}");
    }
}

#[tokio::test]
async fn streaming_entries_without_a_name_become_null() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "streaming": [{"name": "Netflix"}, {}, "x", {"name": null}],
        "people": [null, 5],
        "collection": {"parts": []},
        "ask": 0
    }))])
    .await;
    let res = e
        .call("get_title_details", json!({"kind": "movie", "tmdb_id": 1}))
        .await;
    assert_eq!(
        res.text,
        r#"{"people":[{},{}],"streaming":["Netflix",null,null,null],"collection":{"parts":[]}}"#
    );
}

#[tokio::test]
async fn an_array_or_a_scalar_upstream_answer_is_handled_like_javascript() {
    let e = env(register).await;
    e.script(vec![
        ok(json!([1, 2])),
        ok(json!(0)),
        ok(json!("text")),
        ok(json!([null])),
        ok(json!({"movies": "x", "stats": null})),
    ])
    .await;
    let args = json!({"kind": "movie", "tmdb_id": 1});
    assert_eq!(e.call("get_title_details", args.clone()).await.text, "{}");
    assert_eq!(e.call("get_title_details", args.clone()).await.text, "0");
    assert_eq!(e.call("get_title_details", args).await.text, "text");
    assert_eq!(e.call("get_person", json!({"id": 1})).await.text, "{}");
    assert_eq!(
        e.call("get_person", json!({"id": 1})).await.text,
        r#"{"stats":null}"#
    );
}
