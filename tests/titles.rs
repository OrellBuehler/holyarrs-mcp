mod common;
use common::*;
use holyarrs_mcp::registry::Ann;
use holyarrs_mcp::tools::titles::register;
use serde_json::{json, Value};

fn movie() -> Value {
    json!({
        "id": 1,
        "kind": "movie",
        "name": "Dune: Part Two",
        "year": 2024,
        "overview": "Paul Atreides unites with the Fremen.",
        "ids": {"tmdb": "693134", "imdb": "tt15239678"},
        "keep_up_to_date": true,
        "why_added": "by_hand",
        "release_gate": "released",
        "gate_delay_days": 0,
        "gate_driver": "digital",
        "stage": "released",
        "gate_open": true,
        "gate_reason": "Released",
        "library_folder_id": 1,
        "folder_path": "/media/movies",
        "pick_rules_id": 2,
        "pick_rules_name": "HD",
        "artwork": ["/api/v1/artwork/abc.jpg"],
        "genres": ["Science Fiction"],
        "people": ["Timothée Chalamet"],
        "tags": ["4k-box"],
        "added_at": "2026-05-01T10:00:00Z",
        "size_bytes": 12000000000_i64,
        "versions": [
            {
                "id": 10,
                "label": "Main",
                "main": true,
                "keep_up_to_date": true,
                "library_folder_id": 1,
                "folder_path": "/media/movies/Dune Part Two (2024)",
                "pick_rules_id": 2,
                "pick_rules_name": "HD"
            },
            {
                "id": 11,
                "label": "4K",
                "main": false,
                "keep_up_to_date": true,
                "library_folder_id": 1,
                "pick_rules_id": 3,
                "pick_rules_name": "4K"
            }
        ],
        "slots": [
            {
                "id": 100,
                "version": "Main",
                "version_id": 10,
                "state": "in_library",
                "state_label": "In library",
                "file": {"ID": 7, "RelativePath": "Dune.mkv", "Size": 12000000000_i64}
            },
            {"id": 101, "version": "4K", "version_id": 11, "state": "wanted", "state_label": "Missing"}
        ],
        "asks": []
    })
}

fn show() -> Value {
    json!({
        "id": 2,
        "kind": "show",
        "name": "Severance",
        "year": 2022,
        "ids": {"tmdb": "95396", "tvdb": "371980"},
        "keep_up_to_date": true,
        "stage": "released",
        "gate_open": true,
        "gate_reason": "",
        "pick_rules_id": 2,
        "pick_rules_name": "HD",
        "library_folder_id": 4,
        "folder_path": "/media/shows",
        "tags": [],
        "size_bytes": 0,
        "artwork": [],
        "versions": [{"id": 20, "label": "Main", "main": true, "keep_up_to_date": true, "pick_rules_name": "HD"}],
        "slots": [],
        "show": {
            "details_source": "tmdb",
            "episode_order": "aired",
            "season_choice": "all",
            "new_seasons": "all",
            "pack_window": 0,
            "status": "running",
            "network": "Apple TV+",
            "seasons": [{"number": 1, "episodes": 9, "in_library": 9, "keep_up_to_date": true}],
            "episodes": 19,
            "missing": 3,
            "not_out_yet": 7,
            "in_library": 9,
            "better_wanted": 0,
            "downloading": 0,
            "failed": 0,
            "season_count": 2,
            "episode_group": null
        }
    })
}

fn artist() -> Value {
    json!({
        "id": 3,
        "kind": "artist",
        "name": "Boards of Canada",
        "ids": {"mbid": "69158f97-4c07-4c4e-baf8-4e4ab1ed666e"},
        "keep_up_to_date": true,
        "stage": "",
        "gate_open": false,
        "gate_reason": "",
        "library_folder_id": 6,
        "folder_path": "/media/music",
        "tags": [],
        "versions": [{"id": 30, "label": "Main", "main": true}],
        "slots": [],
        "artist": {
            "mbid": "69158f97-4c07-4c4e-baf8-4e4ab1ed666e",
            "album_choice": "all",
            "album_types": ["album", "ep"],
            "secondary_types": ["studio"],
            "release_statuses": ["official"],
            "new_albums": "new",
            "albums": 14,
            "included": 6,
            "tracks": 80,
            "in_library": 40,
            "missing": 40,
            "not_out_yet": 0,
            "better_wanted": 0,
            "status": "running",
            "bio": "Scottish duo"
        }
    })
}

fn off() -> Value {
    json!({"note": "Some rows are off on this install.", "source_off": true})
}

fn with_status(body: Value, status: u16) -> Reply {
    Reply {
        status,
        body: body.to_string(),
        content_type: Some("application/json"),
    }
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
async fn list_titles_summarizes_movies_shows_and_artists() {
    let e = env(register).await;
    e.script(vec![ok(json!({"titles": [movie(), show(), artist()]}))])
        .await;
    let res = e.call("list_titles", json!({})).await;
    assert_eq!(e.url(0).await, "/api/v1/titles");
    assert_eq!(e.method(0).await, "GET");
    let body = parsed(&res);
    assert_eq!(body["count"], 3);
    let movie = &body["titles"][0];
    let show = &body["titles"][1];
    let artist = &body["titles"][2];
    assert!(subset(
        movie,
        &json!({
            "id": 1,
            "kind": "movie",
            "name": "Dune: Part Two",
            "year": 2024,
            "stage": "released",
            "keep_up_to_date": true,
            "pick_rules_name": "HD",
            "library_folder_id": 1,
            "folder_path": "/media/movies",
            "gate_open": true,
            "gate_reason": "Released",
            "tags": ["4k-box"],
            "ids": {"tmdb": "693134", "imdb": "tt15239678"}
        })
    ));
    assert_eq!(
        movie["versions"],
        json!([
            {
                "id": 10,
                "label": "Main",
                "main": true,
                "keep_up_to_date": true,
                "pick_rules_name": "HD",
                "slot_states": {"in_library": 1}
            },
            {
                "id": 11,
                "label": "4K",
                "main": false,
                "keep_up_to_date": true,
                "pick_rules_name": "4K",
                "slot_states": {"wanted": 1}
            }
        ])
    );
    for key in [
        "overview", "artwork", "slots", "asks", "people", "genres", "show",
    ] {
        assert!(movie.get(key).is_none(), "{key}");
    }
    assert!(subset(
        &show["show"],
        &json!({
            "status": "running",
            "season_count": 2,
            "episodes": 19,
            "in_library": 9,
            "missing": 3,
            "not_out_yet": 7,
            "episode_order": "aired"
        })
    ));
    assert!(show["show"].get("seasons").is_none());
    assert!(show["versions"][0].get("slot_states").is_none());
    assert!(subset(
        &artist["artist"],
        &json!({
            "status": "running",
            "albums": 14,
            "included": 6,
            "in_library": 40,
            "album_types": ["album", "ep"]
        })
    ));
    assert!(artist["artist"].get("bio").is_none());
}

#[tokio::test]
async fn list_titles_passes_q_and_kind_and_filters_by_kind_client_side_too() {
    let e = env(register).await;
    e.script(vec![ok(json!({"titles": [movie(), show(), artist()]}))])
        .await;
    let res = e
        .call("list_titles", json!({"q": "sever cé", "kind": "show"}))
        .await;
    assert_eq!(e.url(0).await, "/api/v1/titles?q=sever+c%C3%A9&kind=show");
    let body = parsed(&res);
    assert_eq!(body["count"], 1);
    let ids: Vec<&Value> = body["titles"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| &t["id"])
        .collect();
    assert_eq!(ids, vec![&json!(2)]);
}

#[tokio::test]
async fn list_titles_returns_the_raw_views_when_detailed() {
    let e = env(register).await;
    e.script(vec![ok(json!({"titles": [movie(), artist()]}))])
        .await;
    let res = e
        .call("list_titles", json!({"kind": "movie", "detailed": true}))
        .await;
    let body = parsed(&res);
    assert_eq!(body["count"], 1);
    assert_eq!(body["titles"], json!([movie()]));
}

#[tokio::test]
async fn list_titles_on_an_empty_library_answers_an_empty_list() {
    let e = env(register).await;
    e.script(vec![ok(json!({"titles": []}))]).await;
    let res = e.call("list_titles", json!({})).await;
    assert_eq!(parsed(&res), json!({"count": 0, "titles": []}));
    assert_eq!(res.text, r#"{"count":0,"titles":[]}"#);
}

#[tokio::test]
async fn get_title_returns_the_full_view() {
    let e = env(register).await;
    e.script(vec![ok(movie())]).await;
    let res = e.call("get_title", json!({"id": 1})).await;
    assert_eq!(e.url(0).await, "/api/v1/titles/1");
    assert_eq!(parsed(&res), movie());
}

#[tokio::test]
async fn lookup_movie_sends_the_term_and_summarizes_the_candidates() {
    let entry = json!({
        "name": "Dune: Part Two",
        "year": 2024,
        "overview": "Paul Atreides unites with the Fremen.",
        "original_language": "en",
        "runtime": 167,
        "ids": {"tmdb": "693134", "imdb": "tt15239678"},
        "poster": "https://image.tmdb.org/t/p/w500/poster.jpg",
        "backdrop": "https://image.tmdb.org/t/p/w1280/back.jpg",
        "genres": ["Science Fiction"],
        "people": ["Timothée Chalamet", "Denis Villeneuve"],
        "directors": ["Denis Villeneuve"],
        "score": 8.2,
        "title_id": 1,
        "never_add": false,
        "has_4k": true
    });
    let e = env(register).await;
    e.script(vec![
        ok(json!({"movies": [entry.clone()], "attribution": "TMDB"})),
        ok(json!({"movies": [entry.clone()]})),
    ])
    .await;
    let res = e.call("lookup_movie", json!({"term": "dune"})).await;
    assert_eq!(e.url(0).await, "/api/v1/titles/lookup?term=dune");
    let body = parsed(&res);
    assert_eq!(body["attribution"], "TMDB");
    assert!(subset(
        &body["movies"][0],
        &json!({
            "name": "Dune: Part Two",
            "ids": {"tmdb": "693134", "imdb": "tt15239678"},
            "title_id": 1,
            "never_add": false,
            "has_4k": true
        })
    ));
    assert!(body["movies"][0].get("poster").is_none());
    assert!(body["movies"][0].get("people").is_none());

    let raw = parsed(
        &e.call(
            "lookup_movie",
            json!({"term": "tmdb:693134", "detailed": true}),
        )
        .await,
    );
    assert_eq!(e.url(1).await, "/api/v1/titles/lookup?term=tmdb%3A693134");
    assert_eq!(raw["movies"][0]["poster"], entry["poster"]);
}

#[tokio::test]
async fn lookup_tools_pass_through_the_answer_when_metadata_lookups_are_off() {
    let e = env(register).await;
    e.script(vec![ok(off()), ok(off()), ok(off())]).await;
    for name in ["lookup_movie", "lookup_show", "lookup_artist"] {
        let res = e.call(name, json!({"term": "x"})).await;
        assert_eq!(parsed(&res), off(), "{name}");
    }
}

#[tokio::test]
async fn lookup_show_sends_the_term_and_summarizes_the_candidates() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({
            "shows": [
                {
                    "source": "tmdb",
                    "name": "Severance",
                    "year": 2022,
                    "status": "running",
                    "network": "Apple TV+",
                    "ids": {"tmdb": "95396", "tvdb": "371980"},
                    "poster": "https://image.tmdb.org/t/p/w500/p.jpg",
                    "seasons": [{"number": 1}, {"number": 2}],
                    "people": ["Adam Scott"],
                    "title_id": 2
                }
            ],
            "source": "tmdb",
            "attribution": "TMDB"
        })),
        ok(json!({"shows": [], "source": "tvmaze"})),
    ])
    .await;
    let res = e.call("lookup_show", json!({"term": "severance"})).await;
    assert_eq!(e.url(0).await, "/api/v1/shows/lookup?term=severance");
    let body = parsed(&res);
    assert_eq!(body["source"], "tmdb");
    assert!(subset(
        &body["shows"][0],
        &json!({
            "name": "Severance",
            "status": "running",
            "network": "Apple TV+",
            "title_id": 2,
            "season_count": 2
        })
    ));
    assert!(body["shows"][0].get("poster").is_none());
    assert!(body["shows"][0].get("seasons").is_none());

    e.call("lookup_show", json!({"term": "tvmaze:82"})).await;
    assert_eq!(e.url(1).await, "/api/v1/shows/lookup?term=tvmaze%3A82");
}

#[tokio::test]
async fn lookup_artist_sends_the_term_and_summarizes_the_candidates() {
    let artist = json!({
        "mbid": "69158f97-4c07-4c4e-baf8-4e4ab1ed666e",
        "name": "Boards of Canada",
        "type": "group",
        "country": "GB",
        "status": "running",
        "score": 100,
        "image": "/api/v1/artwork/x",
        "popularity": {"listeners": 1000},
        "title_id": 3
    });
    let e = env(register).await;
    e.script(vec![
        ok(json!({"artists": [artist.clone()], "source": "musicbrainz"})),
        ok(json!({"artists": [], "source": "musicbrainz", "pending": true})),
        ok(json!({"artists": [artist.clone()]})),
    ])
    .await;
    let res = e
        .call(
            "lookup_artist",
            json!({"term": "mbid:69158f97-4c07-4c4e-baf8-4e4ab1ed666e"}),
        )
        .await;
    assert_eq!(
        e.url(0).await,
        "/api/v1/artists/lookup?term=mbid%3A69158f97-4c07-4c4e-baf8-4e4ab1ed666e"
    );
    let body = parsed(&res);
    assert!(subset(
        &body["artists"][0],
        &json!({
            "mbid": artist["mbid"],
            "name": "Boards of Canada",
            "title_id": 3
        })
    ));
    assert!(body["artists"][0].get("popularity").is_none());
    assert!(body["artists"][0].get("image").is_none());

    let pending = e.call("lookup_artist", json!({"term": "boards"})).await;
    assert_eq!(e.url(1).await, "/api/v1/artists/lookup?term=boards");
    assert_eq!(parsed(&pending)["pending"], true);

    let raw = parsed(
        &e.call("lookup_artist", json!({"term": "boards", "detailed": true}))
            .await,
    );
    assert_eq!(raw["artists"][0]["popularity"], json!({"listeners": 1000}));
}

#[tokio::test]
async fn add_movie_posts_only_the_given_fields_under_the_id_key_and_summarizes_the_title() {
    let e = env(register).await;
    e.script(vec![
        with_status(json!({"title": movie(), "job_id": 42}), 201),
        with_status(json!({"title": movie(), "job_id": 43}), 201),
    ])
    .await;
    let res = e
        .call(
            "add_movie",
            json!({
                "external_id": "tmdb:693134",
                "library_folder_id": 1,
                "pick_rules_id": 2,
                "search_on_add": true
            }),
        )
        .await;
    assert_eq!(e.url(0).await, "/api/v1/titles");
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({
            "id": "tmdb:693134",
            "library_folder_id": 1,
            "pick_rules_id": 2,
            "search_on_add": true
        })
    );
    let body = parsed(&res);
    assert_eq!(body["job_id"], 42);
    assert!(subset(
        &body["title"],
        &json!({"id": 1, "name": "Dune: Part Two"})
    ));
    assert!(body["title"].get("slots").is_none());

    e.call("add_movie", json!({"external_id": "imdb:tt15239678"}))
        .await;
    assert_eq!(e.body(1).await.unwrap(), json!({"id": "imdb:tt15239678"}));
}

#[tokio::test]
async fn add_movie_passes_the_metadata_off_note_through_untouched() {
    let e = env(register).await;
    e.script(vec![ok(off())]).await;
    let res = e.call("add_movie", json!({"external_id": "tmdb:1"})).await;
    assert_eq!(parsed(&res), off());
}

#[tokio::test]
async fn add_show_posts_the_season_choice() {
    let e = env(register).await;
    e.script(vec![with_status(
        json!({"title": show(), "job_id": 7}),
        201,
    )])
    .await;
    let res = e
        .call(
            "add_show",
            json!({
                "external_id": "tmdb:95396",
                "library_folder_id": 4,
                "pick_rules_id": 2,
                "seasons": "latest",
                "search_on_add": false
            }),
        )
        .await;
    assert_eq!(e.url(0).await, "/api/v1/shows");
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({
            "id": "tmdb:95396",
            "library_folder_id": 4,
            "pick_rules_id": 2,
            "seasons": "latest",
            "search_on_add": false
        })
    );
    let body = parsed(&res);
    assert_eq!(body["job_id"], 7);
    assert_eq!(body["title"]["show"]["season_count"], 2);
}

#[tokio::test]
async fn add_artist_posts_the_album_choice() {
    let e = env(register).await;
    e.script(vec![with_status(
        json!({"title": artist(), "job_id": 9}),
        201,
    )])
    .await;
    let res = e
        .call(
            "add_artist",
            json!({
                "external_id": "mbid:69158f97-4c07-4c4e-baf8-4e4ab1ed666e",
                "library_folder_id": 6,
                "albums": "latest"
            }),
        )
        .await;
    assert_eq!(e.url(0).await, "/api/v1/artists");
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({
            "id": "mbid:69158f97-4c07-4c4e-baf8-4e4ab1ed666e",
            "library_folder_id": 6,
            "albums": "latest"
        })
    );
    assert_eq!(parsed(&res)["title"]["artist"]["included"], 6);
}

#[tokio::test]
async fn add_tools_surface_conflicts_as_tool_errors() {
    let e = env(register).await;
    e.script(vec![error(
        409,
        &json!({"error": "this artist is already in the Library", "title_id": 3}).to_string(),
    )])
    .await;
    let res = e.call("add_artist", json!({"external_id": "mbid:x"})).await;
    assert!(res.is_error);
    assert!(res.text.contains("409"));
    assert!(res.text.contains("already in the Library"));
    assert!(res.text.contains("\"title_id\":3"));
    assert_eq!(
        res.text,
        "Error: 409 Conflict: this artist is already in the Library {\"title_id\":3}"
    );
}

#[tokio::test]
async fn update_title_is_partial_it_sends_only_the_given_fields() {
    let e = env(register).await;
    let mut changed = movie();
    changed["keep_up_to_date"] = json!(false);
    e.script(vec![ok(json!({
        "title": changed,
        "changes": {
            "dry_run": false,
            "slot_changes": [],
            "good_enough_changes": 0,
            "gate_driver": "digital"
        }
    }))])
    .await;
    let res = e
        .call("update_title", json!({"id": 1, "keep_up_to_date": false}))
        .await;
    assert_eq!(e.url(0).await, "/api/v1/titles/1");
    assert_eq!(e.method(0).await, "PUT");
    assert_eq!(e.body(0).await.unwrap(), json!({"keep_up_to_date": false}));
    let body = parsed(&res);
    assert_eq!(body["title"]["keep_up_to_date"], false);
    assert!(body["title"].get("slots").is_none());
    assert_eq!(body["changes"]["gate_driver"], "digital");
}

#[tokio::test]
async fn update_title_passes_the_movie_gate_and_the_show_season_choices() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"title": show()})),
        ok(json!({"title": show()})),
    ])
    .await;
    e.call(
        "update_title",
        json!({"id": 1, "release_gate": "in_cinemas", "custom_name": "Dune: Part One"}),
    )
    .await;
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"release_gate": "in_cinemas", "custom_name": "Dune: Part One"})
    );
    e.call(
        "update_title",
        json!({"id": 2, "new_seasons": "none", "season_choice": "future"}),
    )
    .await;
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"new_seasons": "none", "season_choice": "future"})
    );
}

#[tokio::test]
async fn update_title_keeps_empty_strings_and_empty_lists() {
    let e = env(register).await;
    e.script(vec![ok(
        json!({"title": show(), "changes": {"dry_run": false}, "rename_suggested": true}),
    )])
    .await;
    let res = e
        .call(
            "update_title",
            json!({
                "id": 2,
                "episode_group_id": "",
                "tags": [],
                "pick_rules_id": 3,
                "library_folder_id": 4
            }),
        )
        .await;
    assert_eq!(e.url(0).await, "/api/v1/titles/2");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({
            "episode_group_id": "",
            "tags": [],
            "pick_rules_id": 3,
            "library_folder_id": 4
        })
    );
    assert_eq!(parsed(&res)["rename_suggested"], true);
}

#[tokio::test]
async fn change_title_match_posts_the_right_id_and_summarizes_the_title() {
    let e = env(register).await;
    e.script(vec![ok(json!({"title": movie()}))]).await;
    let res = e
        .call(
            "change_title_match",
            json!({"id": 1, "external_id": "tmdb:603"}),
        )
        .await;
    assert_eq!(e.url(0).await, "/api/v1/titles/1/match");
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(e.body(0).await.unwrap(), json!({"id": "tmdb:603"}));
    let body = parsed(&res);
    assert_eq!(body["title"]["id"], movie()["id"]);
    assert!(body["title"].get("slots").is_none());
}

#[tokio::test]
async fn change_title_match_says_which_title_already_has_the_match() {
    let e = env(register).await;
    e.script(vec![error(
        409,
        r#"{"error":"already in the Library","title_id":7}"#,
    )])
    .await;
    let res = e
        .call(
            "change_title_match",
            json!({"id": 1, "external_id": "tmdb:603"}),
        )
        .await;
    assert!(res.is_error);
    assert!(res.text.contains("already in the Library"));
    assert!(res.text.contains("title_id"));
}

#[tokio::test]
async fn delete_title_defaults_to_the_preview_with_files_kept() {
    let plan = json!({"title_id": 1, "name": "Dune: Part Two", "scope": "title", "applied": false, "held": []});
    let e = env(register).await;
    e.script(vec![ok(plan.clone())]).await;
    let res = e.call("delete_title", json!({"id": 1})).await;
    assert_eq!(e.url(0).await, "/api/v1/titles/1/delete");
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"apply": false, "delete_files": false})
    );
    assert_eq!(parsed(&res), plan);
}

#[tokio::test]
async fn delete_title_applies_only_when_asked_and_passes_the_scope() {
    let e = env(register).await;
    e.script((0..5).map(|_| ok(json!({"applied": true}))).collect())
        .await;
    e.call(
        "delete_title",
        json!({"id": 2, "apply": true, "delete_files": true, "season": 0}),
    )
    .await;
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"apply": true, "delete_files": true, "season": 0})
    );

    e.call("delete_title", json!({"id": 2, "episode_ids": [5, 6]}))
        .await;
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"apply": false, "delete_files": false, "episode_ids": [5, 6]})
    );

    e.call("delete_title", json!({"id": 1, "file_id": 7})).await;
    assert_eq!(
        e.body(2).await.unwrap(),
        json!({"apply": false, "delete_files": false, "file_id": 7})
    );

    e.call("delete_title", json!({"id": 3, "album_id": 8}))
        .await;
    assert_eq!(
        e.body(3).await.unwrap(),
        json!({"apply": false, "delete_files": false, "album_id": 8})
    );

    e.call(
        "delete_title",
        json!({"id": 3, "apply": true, "never_add": true}),
    )
    .await;
    assert_eq!(
        e.body(4).await.unwrap(),
        json!({"apply": true, "delete_files": false, "never_add": true})
    );
}

#[tokio::test]
async fn delete_title_refuses_several_scopes_without_calling_the_api() {
    let e = env(register).await;
    let res = e
        .call(
            "delete_title",
            json!({"id": 2, "season": 1, "episode_ids": [5]}),
        )
        .await;
    assert!(res.is_error);
    assert!(res.text.contains("at most one of"));
    assert_eq!(
        res.text,
        "Error: send at most one of season, episode_ids, album_id and file_id"
    );
    assert!(e.requests().await.is_empty());
}

#[tokio::test]
async fn delete_title_shows_the_plan_the_api_sends_with_a_conflict() {
    let e = env(register).await;
    e.script(vec![error(
        409,
        &json!({
            "error": "a protected copy is retained; the whole title stays in the Library",
            "plan": {"title_id": 1, "skipped": true}
        })
        .to_string(),
    )])
    .await;
    let res = e
        .call("delete_title", json!({"id": 1, "apply": true}))
        .await;
    assert!(res.is_error);
    assert!(res.text.contains("protected copy"));
    assert!(res.text.contains("\"skipped\":true"));
}

#[tokio::test]
async fn move_title_plans_by_default_and_moves_only_with_apply() {
    let e = env(register).await;
    e.script(vec![
        with_status(json!({"job_id": 5, "dry_run": true}), 202),
        with_status(json!({"job_id": 5, "dry_run": true}), 202),
    ])
    .await;
    let res = e
        .call("move_title", json!({"id": 1, "library_folder_id": 9}))
        .await;
    assert_eq!(e.url(0).await, "/api/v1/titles/1/move");
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"library_folder_id": 9, "apply": false})
    );
    assert_eq!(parsed(&res), json!({"job_id": 5, "dry_run": true}));

    e.call(
        "move_title",
        json!({"id": 1, "library_folder_id": 9, "apply": true}),
    )
    .await;
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"library_folder_id": 9, "apply": true})
    );
}

#[tokio::test]
async fn refresh_title_refresh_titles_and_rescan_title_queue_jobs() {
    let e = env(register).await;
    e.script(vec![
        with_status(json!({"job_ids": [1]}), 202),
        with_status(json!({"job_ids": [2, 3]}), 202),
        with_status(json!({"job_id": 6}), 202),
    ])
    .await;
    let res = e.call("refresh_title", json!({"id": 4})).await;
    assert_eq!(parsed(&res), json!({"job_ids": [1]}));
    assert_eq!(e.url(0).await, "/api/v1/titles/4/refresh");
    assert_eq!(e.method(0).await, "POST");
    assert!(e.body(0).await.is_none());

    e.call("refresh_titles", json!({"title_ids": [4, 5]})).await;
    assert_eq!(e.url(1).await, "/api/v1/titles/refresh");
    assert_eq!(e.method(1).await, "POST");
    assert_eq!(e.body(1).await.unwrap(), json!({"title_ids": [4, 5]}));

    let res = e.call("rescan_title", json!({"id": 4})).await;
    assert_eq!(parsed(&res), json!({"job_id": 6}));
    assert_eq!(e.url(2).await, "/api/v1/titles/4/rescan");
    assert_eq!(e.method(2).await, "POST");
}

#[tokio::test]
async fn refresh_titles_cannot_refresh_the_whole_library() {
    let e = env(register).await;
    assert!(!parse_ok(&e, "refresh_titles", json!({"title_ids": []})));
    assert!(!parse_ok(&e, "refresh_titles", json!({})));
    let many: Vec<i64> = (1..=501).collect();
    assert!(!parse_ok(&e, "refresh_titles", json!({"title_ids": many})));
    assert!(parse_ok(&e, "refresh_titles", json!({"title_ids": [1, 2]})));
}

#[tokio::test]
async fn add_version_posts_the_version_fields() {
    let e = env(register).await;
    e.script(vec![
        with_status(json!({"id": 12, "label": "4K", "main": false}), 201),
        with_status(json!({"id": 13, "label": "HD", "main": false}), 201),
    ])
    .await;
    let res = e
        .call(
            "add_version",
            json!({"id": 1, "label": "4K", "pick_rules_id": 3, "library_folder_id": 2}),
        )
        .await;
    assert_eq!(e.url(0).await, "/api/v1/titles/1/versions");
    assert_eq!(e.method(0).await, "POST");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"label": "4K", "pick_rules_id": 3, "library_folder_id": 2})
    );
    assert_eq!(parsed(&res)["id"], 12);

    e.call("add_version", json!({"id": 1, "label": "HD"})).await;
    assert_eq!(e.body(1).await.unwrap(), json!({"label": "HD"}));
}

#[tokio::test]
async fn update_version_is_partial_and_addresses_the_version() {
    let e = env(register).await;
    e.script(vec![ok(json!({"id": 11, "label": "4K"}))]).await;
    e.call(
        "update_version",
        json!({
            "id": 1,
            "version_id": 11,
            "pick_rules_id": 4,
            "edition": "",
            "audio_languages": []
        }),
    )
    .await;
    assert_eq!(e.url(0).await, "/api/v1/titles/1/versions/11");
    assert_eq!(e.method(0).await, "PUT");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"pick_rules_id": 4, "edition": "", "audio_languages": []})
    );
}

#[tokio::test]
async fn remove_version_deletes_the_version_and_answers_success_on_204() {
    let e = env(register).await;
    e.script(vec![Reply {
        status: 204,
        body: String::new(),
        content_type: None,
    }])
    .await;
    let res = e
        .call("remove_version", json!({"id": 1, "version_id": 11}))
        .await;
    assert_eq!(e.url(0).await, "/api/v1/titles/1/versions/11");
    assert_eq!(e.method(0).await, "DELETE");
    assert!(e.body(0).await.is_none());
    assert_eq!(parsed(&res), json!({"success": true}));
}

#[tokio::test]
async fn remove_version_reports_the_conflict_for_a_version_that_still_holds_files() {
    let e = env(register).await;
    e.script(vec![error(
        409,
        &json!({"error": "this Version still holds files"}).to_string(),
    )])
    .await;
    let res = e
        .call("remove_version", json!({"id": 1, "version_id": 10}))
        .await;
    assert!(res.is_error);
    assert!(res.text.contains("409"));
}

#[tokio::test]
async fn list_title_copies_summarizes_the_pascal_case_file_records() {
    let data = json!({
        "files": [
            {
                "ID": 7,
                "VersionID": 10,
                "RelativePath": "Dune Part Two (2024)/Dune.mkv",
                "Size": 12000000000_i64,
                "State": "present",
                "Origin": "imported",
                "Protected": true,
                "Quality": {"resolution": 1080, "source": "bluray", "codec": "x264"},
                "ReleaseName": "Dune.Part.Two.2024.1080p.BluRay.x264-GRP",
                "Fingerprint": "abc",
                "MediaInfo": {"edition": "IMAX", "audio_languages": ["en", "fr"], "streams": [{}, {}]},
                "Role": "main"
            }
        ],
        "versions": [{"id": 10, "label": "Main", "edition": "", "audio_languages": []}]
    });
    let e = env(register).await;
    e.script(vec![ok(data.clone()), ok(data.clone())]).await;
    let body = parsed(&e.call("list_title_copies", json!({"id": 1})).await);
    assert_eq!(e.url(0).await, "/api/v1/titles/1/copies");
    assert_eq!(
        body["files"],
        json!([
            {
                "id": 7,
                "version_id": 10,
                "relative_path": "Dune Part Two (2024)/Dune.mkv",
                "size": 12000000000_i64,
                "state": "present",
                "origin": "imported",
                "protected": true,
                "quality": {"resolution": 1080, "source": "bluray", "codec": "x264"},
                "release_name": "Dune.Part.Two.2024.1080p.BluRay.x264-GRP",
                "edition": "IMAX",
                "audio_languages": ["en", "fr"]
            }
        ])
    );
    assert_eq!(body["versions"], data["versions"]);

    let raw = parsed(
        &e.call("list_title_copies", json!({"id": 1, "detailed": true}))
            .await,
    );
    assert_eq!(raw["files"][0]["Fingerprint"], "abc");
}

#[tokio::test]
async fn get_title_points_passes_the_slot_as_the_slot_query_parameter() {
    let points = json!({
        "step": "1080p_bluray",
        "good_enough_at": "1080p_web",
        "step_reached": true,
        "points": 40,
        "good_enough_points": 30,
        "traits": [{"trait": "hdr", "points": 10}],
        "good_enough": true,
        "meets_version": true,
        "names": {}
    });
    let e = env(register).await;
    e.script(vec![ok(points.clone())]).await;
    let res = e
        .call("get_title_points", json!({"id": 1, "slot_id": 100}))
        .await;
    assert_eq!(e.url(0).await, "/api/v1/titles/1/points?slot=100");
    assert_eq!(parsed(&res), points);
}

#[tokio::test]
async fn collection_and_tag_tools_read_their_routes() {
    let collections = json!({
        "collections": [
            {"id": 1, "source_id": "tmdb:726871", "name": "Dune", "owned_titles": 2, "title_ids": [1, 8]}
        ]
    });
    let mut detail = collections["collections"][0].clone();
    detail["titles"] = json!([
        {
            "id": 1,
            "name": "Dune: Part Two",
            "year": 2024,
            "state": "active",
            "version_ids": [10],
            "files": [
                {
                    "id": 7,
                    "version_id": 10,
                    "path": "Dune.mkv",
                    "origin": "imported",
                    "state": "present",
                    "protected": false
                }
            ],
            "protected": false
        }
    ]);
    let tags = json!({
        "tags": [{"label": "4k-box", "titles": 1, "downloaders": 1, "sources": 0, "folders": 0}]
    });
    let e = env(register).await;
    e.script(vec![
        ok(collections.clone()),
        ok(detail.clone()),
        ok(tags.clone()),
    ])
    .await;
    assert_eq!(
        parsed(&e.call("list_collections", json!({})).await),
        collections
    );
    assert_eq!(e.url(0).await, "/api/v1/collections");

    assert_eq!(
        parsed(&e.call("get_collection", json!({"id": 1})).await),
        detail
    );
    assert_eq!(e.url(1).await, "/api/v1/collections/1");

    assert_eq!(parsed(&e.call("list_tags", json!({})).await), tags);
    assert_eq!(e.url(2).await, "/api/v1/tags");
}

#[tokio::test]
async fn surfaces_api_errors_as_tool_errors() {
    let e = env(register).await;
    e.script(vec![error(
        404,
        &json!({"error": "no such Title"}).to_string(),
    )])
    .await;
    let res = e.call("get_title", json!({"id": 99})).await;
    assert!(res.is_error);
    assert!(res.text.contains("404"));
    assert!(res.text.contains("no such Title"));
    assert_eq!(res.text, "Error: 404 Not Found: no such Title");
}

#[tokio::test]
async fn validates_ids_enums_and_lengths_in_the_schemas() {
    let e = env(register).await;
    assert!(!parse_ok(&e, "get_title", json!({"id": 0})));
    assert!(!parse_ok(&e, "get_title", json!({"id": "1"})));
    assert!(!parse_ok(&e, "list_titles", json!({"kind": "album"})));
    assert!(!parse_ok(
        &e,
        "delete_title",
        json!({"id": 1, "episode_ids": []})
    ));
    assert!(parse_ok(
        &e,
        "delete_title",
        json!({"id": 1, "episode_ids": [5, 6]})
    ));
    assert!(!parse_ok(&e, "update_title", json!({"id": 1, "tags": "a"})));
    assert!(!parse_ok(
        &e,
        "add_show",
        json!({"external_id": "tmdb:1", "seasons": "some"})
    ));
    assert!(!parse_ok(
        &e,
        "add_artist",
        json!({"external_id": "mbid:x", "albums": "lp"})
    ));
    assert!(!parse_ok(&e, "add_movie", json!({"library_folder_id": 1})));
    assert!(!parse_ok(&e, "move_title", json!({"id": 1})));
    assert!(!parse_ok(&e, "change_title_match", json!({"id": 1})));
    assert!(!parse_ok(
        &e,
        "change_title_match",
        json!({"id": 1, "external_id": ""})
    ));
    assert!(!parse_ok(&e, "get_title_points", json!({"id": 1})));
}

#[tokio::test]
async fn declares_annotations_that_match_what_each_tool_does() {
    let e = env(register).await;
    let ann = |name: &str| e.registry.entry(name).unwrap().ann;
    for name in [
        "list_titles",
        "get_title",
        "lookup_movie",
        "lookup_show",
        "lookup_artist",
        "list_title_copies",
        "get_title_points",
        "list_collections",
        "get_collection",
        "list_tags",
    ] {
        assert_eq!(ann(name), Ann::Read, "{name}");
    }
    assert_eq!(ann("delete_title"), Ann::Destructive);
    assert_eq!(ann("change_title_match"), Ann::Destructive);
    assert_eq!(ann("remove_version"), Ann::Delete);
    let description = |name: &str| e.registry.entry(name).unwrap().description.clone();
    assert!(description("delete_title").contains("apply"));
    assert!(description("delete_title").contains("delete_files"));
    assert!(description("move_title").contains("apply"));
}

#[tokio::test]
async fn add_movie_and_add_show_pass_tags_and_season_numbers_through() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"title": {"id": 9, "kind": "show", "name": "Severance"}})),
        ok(json!({"title": {"id": 9, "kind": "show", "name": "Severance"}})),
    ])
    .await;
    e.call(
        "add_movie",
        json!({"external_id": "tmdb:693134", "tags": ["4k"]}),
    )
    .await;
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"id": "tmdb:693134", "tags": ["4k"]})
    );
    e.call(
        "add_show",
        json!({"external_id": "tmdb:95396", "season_numbers": [0, 2]}),
    )
    .await;
    assert_eq!(e.url(1).await, "/api/v1/shows");
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"id": "tmdb:95396", "season_numbers": [0, 2]})
    );
    assert!(!parse_ok(
        &e,
        "add_show",
        json!({"external_id": "tmdb:1", "season_numbers": [-1]})
    ));
}

#[tokio::test]
async fn lookup_show_keeps_where_a_show_is_owned_and_which_copies_it_has() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "shows": [{"name": "Severance", "title_id": 9, "owned_on": ["Plex"], "copies": ["main", "4k"]}]
    }))])
    .await;
    let body = parsed(&e.call("lookup_show", json!({"term": "severance"})).await);
    assert!(subset(
        &body["shows"][0],
        &json!({"owned_on": ["Plex"], "copies": ["main", "4k"]})
    ));
}

#[tokio::test]
async fn list_version_folders_and_set_version_folder_use_the_relink_route() {
    let found = json!({"folders": [{"folder": "Dune (2021)", "found": 1}], "missing": 1});
    let e = env(register).await;
    e.script(vec![ok(found.clone()), ok(json!({"job_id": 4}))])
        .await;
    let res = e
        .call("list_version_folders", json!({"id": 7, "version_id": 20}))
        .await;
    assert_eq!(e.url(0).await, "/api/v1/titles/7/versions/20/relink");
    assert_eq!(e.method(0).await, "GET");
    assert_eq!(parsed(&res), found);

    e.call(
        "set_version_folder",
        json!({"id": 7, "version_id": 20, "folder": "Dune (2021)"}),
    )
    .await;
    assert_eq!(e.method(1).await, "POST");
    assert_eq!(e.url(1).await, "/api/v1/titles/7/versions/20/relink");
    assert_eq!(e.body(1).await.unwrap(), json!({"folder": "Dune (2021)"}));
    assert!(!parse_ok(
        &e,
        "set_version_folder",
        json!({"id": 7, "version_id": "../1", "folder": "x"})
    ));
}
