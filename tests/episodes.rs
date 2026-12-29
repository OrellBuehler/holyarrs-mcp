mod common;
use common::*;
use holyarrs_mcp::registry::Ann;
use holyarrs_mcp::tools::episodes::register;
use serde_json::{json, Value};

fn seasons() -> Value {
    json!({
        "seasons": [
            {
                "number": 0,
                "name": "Specials",
                "episodes": 2,
                "aired": 2,
                "in_library": 0,
                "missing": 2,
                "not_out_yet": 0,
                "better_wanted": 0,
                "keep_up_to_date": false
            },
            {
                "number": 1,
                "name": "Season 1",
                "episodes": 9,
                "aired": 9,
                "in_library": 8,
                "missing": 1,
                "not_out_yet": 0,
                "better_wanted": 1,
                "keep_up_to_date": true,
                "next_air_date": "2026-03-01"
            }
        ]
    })
}

fn episodes() -> Value {
    json!({
        "episode_order": "aired",
        "episodes": [
            {
                "id": 501,
                "season": 1,
                "episode": 1,
                "absolute": 1,
                "name": "Good News About Hell",
                "air_date": "2022-02-18T05:00:00Z",
                "air_day": "2022-02-18",
                "runtime": 57,
                "runtime_minutes": 57,
                "still": "https://image.example/t/p/w780/still.jpg",
                "keep_up_to_date": true,
                "ids": {"tmdb": "1"},
                "slots": [
                    {
                        "id": 9001,
                        "version": "Main",
                        "version_id": 20,
                        "state": "in_library",
                        "state_label": "In library",
                        "file_id": 77,
                        "good_enough": true,
                        "points": 35,
                        "good_enough_points": 30,
                        "file": {
                            "ID": 77,
                            "RelativePath": "Show/Season 01/S01E01.mkv",
                            "Size": 2500000000_i64,
                            "Quality": {"resolution": 1080, "source": "web"},
                            "MediaInfo": {"streams": [{}]}
                        }
                    },
                    {
                        "id": 9002,
                        "version": "4K",
                        "version_id": 21,
                        "state": "wanted",
                        "state_label": "Missing",
                        "reason": "no release found yet",
                        "good_enough": false
                    }
                ]
            },
            {
                "id": 502,
                "season": 1,
                "episode": 2,
                "name": "Half Loop",
                "air_day": "2022-02-18",
                "keep_up_to_date": false,
                "dropped": true,
                "ids": {},
                "slots": []
            }
        ]
    })
}

fn albums() -> Value {
    json!({
        "albums": [
            {
                "id": 31,
                "mbid": "a1",
                "name": "Tomorrow's Harvest",
                "type": "album",
                "secondary_types": [],
                "release_date": "2013-06-04T00:00:00Z",
                "included": true,
                "keep_up_to_date": true,
                "pressings": 4,
                "pressing": "2013 GB CD, 17 tracks",
                "pressing_id": 301,
                "tracks": 17,
                "in_library": 10,
                "missing": 7,
                "better_wanted": 0,
                "not_out_yet": 0,
                "state": "partial"
            },
            {
                "id": 32,
                "mbid": "a2",
                "name": "Peel Session",
                "type": "ep",
                "secondary_types": ["live"],
                "disambiguation": "BBC",
                "included": false,
                "keep_up_to_date": false,
                "pressings": 1,
                "tracks": 4,
                "in_library": 0,
                "missing": 0,
                "better_wanted": 0,
                "not_out_yet": 0,
                "state": "not_included"
            }
        ]
    })
}

fn album() -> Value {
    json!({
        "album": albums()["albums"][0].clone(),
        "title_id": 3,
        "pressings": [
            {
                "id": 301,
                "mbid": "p1",
                "name": "Tomorrow's Harvest",
                "status": "official",
                "country": "GB",
                "date": "2013-06-04",
                "formats": ["CD"],
                "track_count": 17,
                "chosen": true,
                "chosen_by": "auto",
                "tracks": [{"id": "t1", "disc": 1, "number": 1, "name": "Gemini", "length_ms": 100000, "position": 1}]
            },
            {
                "id": 302,
                "mbid": "p2",
                "name": "Tomorrow's Harvest",
                "status": "official",
                "formats": ["Digital Media"],
                "track_count": 17,
                "chosen": false,
                "tracks": [{"id": "t2", "disc": 1, "number": 1, "name": "Gemini", "length_ms": 100000, "position": 1}]
            }
        ]
    })
}

fn tracks() -> Value {
    json!({
        "album_id": 31,
        "tracks": [
            {
                "id": 801,
                "disc": 1,
                "number": 1,
                "name": "Gemini",
                "length_ms": 245000,
                "recording_id": "r1",
                "keep_up_to_date": true,
                "ids": {"mbid": "t1"},
                "slots": [
                    {
                        "id": 9501,
                        "version": "Main",
                        "version_id": 30,
                        "state": "in_library",
                        "state_label": "In library",
                        "file_id": 88,
                        "good_enough": true
                    }
                ]
            },
            {
                "id": 802,
                "disc": 1,
                "number": 2,
                "name": "Reach for the Dead",
                "keep_up_to_date": true,
                "ids": {},
                "slots": [
                    {"id": 9502, "version": "Main", "version_id": 30, "state": "wanted", "state_label": "Missing"}
                ]
            }
        ]
    })
}

#[tokio::test]
async fn list_seasons_returns_the_season_summaries() {
    let e = env(register).await;
    e.script(vec![ok(seasons())]).await;
    let res = e.call("list_seasons", json!({"id": 2})).await;
    assert_eq!(e.url(0).await, "/api/v1/titles/2/seasons");
    assert_eq!(parsed(&res), seasons());
}

#[tokio::test]
async fn list_episodes_summarizes_episodes_with_compact_slots() {
    let e = env(register).await;
    e.script(vec![ok(episodes())]).await;
    let res = e.call("list_episodes", json!({"id": 2})).await;
    assert_eq!(e.url(0).await, "/api/v1/titles/2/episodes");
    let body = parsed(&res);
    assert_eq!(body["count"], 2);
    assert_eq!(body["episode_order"], "aired");
    assert_eq!(
        body["episodes"][0],
        json!({
            "id": 501,
            "season": 1,
            "episode": 1,
            "absolute": 1,
            "name": "Good News About Hell",
            "air_day": "2022-02-18",
            "keep_up_to_date": true,
            "slots": [
                {
                    "id": 9001,
                    "version": "Main",
                    "version_id": 20,
                    "state": "in_library",
                    "good_enough": true,
                    "points": 35,
                    "good_enough_points": 30,
                    "file_id": 77
                },
                {
                    "id": 9002,
                    "version": "4K",
                    "version_id": 21,
                    "state": "wanted",
                    "reason": "no release found yet",
                    "good_enough": false
                }
            ]
        })
    );
    assert!(body["episodes"][0].get("still").is_none());
    assert!(body["episodes"][0].get("ids").is_none());
    assert_eq!(body["episodes"][1]["id"], 502);
    assert_eq!(body["episodes"][1]["dropped"], true);
    assert_eq!(body["episodes"][1]["slots"], json!([]));
}

#[tokio::test]
async fn list_episodes_passes_the_season() {
    let e = env(register).await;
    e.script(vec![ok(episodes())]).await;
    let res = e.call("list_episodes", json!({"id": 2, "season": 0})).await;
    assert_eq!(e.url(0).await, "/api/v1/titles/2/episodes?season=0");
    assert_eq!(parsed(&res)["count"], 2);
}

#[tokio::test]
async fn set_season_kept_up_to_date_puts_the_flag_to_the_season_route() {
    let e = env(register).await;
    e.script(vec![ok(seasons()["seasons"][0].clone())]).await;
    let res = e
        .call(
            "set_season_kept_up_to_date",
            json!({"id": 2, "season": 0, "keep_up_to_date": true}),
        )
        .await;
    assert_eq!(e.url(0).await, "/api/v1/titles/2/seasons/0");
    assert_eq!(e.method(0).await, "PUT");
    assert_eq!(e.body(0).await.unwrap(), json!({"keep_up_to_date": true}));
    assert_eq!(parsed(&res)["number"], 0);
}

#[tokio::test]
async fn set_season_search_names_puts_only_the_names_to_the_season_route() {
    let e = env(register).await;
    let names = json!([{"name": "Big Bang Mission", "first": 21}, {"name": "Second Arc"}]);
    let mut season = seasons()["seasons"][0].clone();
    season["other_names"] = names.clone();
    e.script(vec![ok(season), ok(seasons()["seasons"][0].clone())])
        .await;
    let res = e
        .call(
            "set_season_search_names",
            json!({"id": 2, "season": 3, "names": names}),
        )
        .await;
    assert_eq!(e.url(0).await, "/api/v1/titles/2/seasons/3");
    assert_eq!(e.method(0).await, "PUT");
    assert_eq!(e.body(0).await.unwrap(), json!({"other_names": names}));
    assert_eq!(parsed(&res)["other_names"], names);
    e.call(
        "set_season_search_names",
        json!({"id": 2, "season": 3, "names": []}),
    )
    .await;
    assert_eq!(e.body(1).await.unwrap(), json!({"other_names": []}));
}

#[tokio::test]
async fn set_episode_kept_up_to_date_puts_the_flag_to_the_episode_route() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"id": 502, "season": 1, "episode": 2, "keep_up_to_date": true})),
        ok(json!({"id": 502, "keep_up_to_date": false})),
    ])
    .await;
    let res = e
        .call(
            "set_episode_kept_up_to_date",
            json!({"id": 502, "keep_up_to_date": true}),
        )
        .await;
    assert_eq!(e.url(0).await, "/api/v1/episodes/502");
    assert_eq!(e.method(0).await, "PUT");
    assert_eq!(e.body(0).await.unwrap(), json!({"keep_up_to_date": true}));
    assert_eq!(parsed(&res)["keep_up_to_date"], true);

    e.call(
        "set_episode_kept_up_to_date",
        json!({"id": 502, "keep_up_to_date": false}),
    )
    .await;
    assert_eq!(e.body(1).await.unwrap(), json!({"keep_up_to_date": false}));
}

#[tokio::test]
async fn set_episode_kept_up_to_date_can_choose_for_one_version_or_let_it_follow_again() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"id": 502, "slots": [{"id": 9002, "version_id": 21}]})),
        ok(json!({"id": 502, "slots": [{"id": 9002, "version_id": 21}]})),
    ])
    .await;
    e.call(
        "set_episode_kept_up_to_date",
        json!({"id": 502, "keep_up_to_date": false, "version_id": 21}),
    )
    .await;
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"keep_up_to_date": false, "version_id": 21})
    );
    e.call(
        "set_episode_kept_up_to_date",
        json!({"id": 502, "keep_up_to_date": null, "version_id": 21}),
    )
    .await;
    assert_eq!(
        e.body(1).await.unwrap(),
        json!({"keep_up_to_date": null, "version_id": 21})
    );

    let res = e
        .call(
            "set_episode_kept_up_to_date",
            json!({"id": 502, "keep_up_to_date": null}),
        )
        .await;
    assert!(res.is_error);
    assert_eq!(res.text, "Error: keep_up_to_date null needs version_id");
    assert_eq!(e.requests().await.len(), 2);
}

#[tokio::test]
async fn list_episode_groups_returns_the_orders_and_the_chosen_one() {
    let e = env(register).await;
    let groups = json!({
        "groups": [{"id": "g1", "name": "Production order", "type": 6, "seasons": 2, "episodes": 19}],
        "chosen": null
    });
    e.script(vec![ok(groups.clone())]).await;
    let res = e.call("list_episode_groups", json!({"id": 2})).await;
    assert_eq!(e.url(0).await, "/api/v1/titles/2/episode-groups");
    assert_eq!(parsed(&res), groups);
}

#[tokio::test]
async fn list_artist_albums_summarizes_albums_and_can_limit_to_included_ones() {
    let e = env(register).await;
    e.script(vec![ok(albums()), ok(albums()), ok(albums())])
        .await;
    let res = e
        .call("list_artist_albums", json!({"id": 3, "included": true}))
        .await;
    assert_eq!(e.url(0).await, "/api/v1/titles/3/albums?included=true");
    let body = parsed(&res);
    assert_eq!(body["count"], 2);
    assert_eq!(
        body["albums"][0],
        json!({
            "id": 31,
            "mbid": "a1",
            "name": "Tomorrow's Harvest",
            "type": "album",
            "secondary_types": [],
            "release_date": "2013-06-04T00:00:00Z",
            "state": "partial",
            "included": true,
            "keep_up_to_date": true,
            "pressing": "2013 GB CD, 17 tracks",
            "pressing_id": 301,
            "tracks": 17,
            "in_library": 10,
            "missing": 7,
            "better_wanted": 0,
            "not_out_yet": 0
        })
    );
    assert!(body["albums"][1].get("disambiguation").is_none());

    e.call("list_artist_albums", json!({"id": 3})).await;
    assert_eq!(e.url(1).await, "/api/v1/titles/3/albums");
    e.call("list_artist_albums", json!({"id": 3, "included": false}))
        .await;
    assert_eq!(e.url(2).await, "/api/v1/titles/3/albums");
}

#[tokio::test]
async fn get_album_drops_the_pressing_track_lists() {
    let e = env(register).await;
    e.script(vec![ok(album())]).await;
    let res = e.call("get_album", json!({"id": 31})).await;
    assert_eq!(e.url(0).await, "/api/v1/albums/31");
    let body = parsed(&res);
    assert_eq!(body["title_id"], 3);
    assert_eq!(body["album"]["name"], "Tomorrow's Harvest");
    assert_eq!(body["pressings"].as_array().unwrap().len(), 2);
    assert_eq!(body["pressings"][0]["id"], 301);
    assert_eq!(body["pressings"][0]["chosen"], true);
    assert_eq!(body["pressings"][0]["track_count"], 17);
    assert_eq!(body["pressings"][0]["formats"], json!(["CD"]));
    assert!(body["pressings"][0].get("tracks").is_none());
}

#[tokio::test]
async fn list_album_tracks_summarizes_tracks_with_compact_slots() {
    let e = env(register).await;
    e.script(vec![ok(tracks())]).await;
    let res = e.call("list_album_tracks", json!({"id": 31})).await;
    assert_eq!(e.url(0).await, "/api/v1/albums/31/tracks");
    let body = parsed(&res);
    assert_eq!(body["count"], 2);
    assert_eq!(body["album_id"], 31);
    assert_eq!(
        body["tracks"][0],
        json!({
            "id": 801,
            "disc": 1,
            "number": 1,
            "name": "Gemini",
            "length_ms": 245000,
            "keep_up_to_date": true,
            "slots": [
                {
                    "id": 9501,
                    "version": "Main",
                    "version_id": 30,
                    "state": "in_library",
                    "good_enough": true,
                    "file_id": 88
                }
            ]
        })
    );
    assert_eq!(body["tracks"][1]["slots"][0]["state"], "wanted");
    assert!(body["tracks"][0].get("recording_id").is_none());
}

#[tokio::test]
async fn update_album_sends_only_the_fields_given() {
    let e = env(register).await;
    e.script(vec![
        ok(albums()["albums"][0].clone()),
        ok(albums()["albums"][0].clone()),
        ok(albums()["albums"][0].clone()),
    ])
    .await;
    e.call("update_album", json!({"id": 31, "keep_up_to_date": false}))
        .await;
    assert_eq!(e.url(0).await, "/api/v1/albums/31");
    assert_eq!(e.method(0).await, "PUT");
    assert_eq!(e.body(0).await.unwrap(), json!({"keep_up_to_date": false}));

    e.call("update_album", json!({"id": 31, "pressing_id": 302}))
        .await;
    assert_eq!(e.body(1).await.unwrap(), json!({"pressing_id": 302}));

    e.call(
        "update_album",
        json!({"id": 31, "keep_up_to_date": true, "pressing_id": 302}),
    )
    .await;
    assert_eq!(
        e.body(2).await.unwrap(),
        json!({"keep_up_to_date": true, "pressing_id": 302})
    );
}

#[tokio::test]
async fn update_album_refuses_an_empty_change_without_calling_the_api() {
    let e = env(register).await;
    let res = e.call("update_album", json!({"id": 31})).await;
    assert!(res.is_error);
    assert!(res.text.contains("keep_up_to_date"));
    assert_eq!(
        res.text,
        "Error: send include, keep_up_to_date, pressing_id, keep_edition and/or folder"
    );
    assert!(e.requests().await.is_empty());
}

#[tokio::test]
async fn update_album_includes_keeps_an_edition_and_links_a_folder() {
    let e = env(register).await;
    let reply = || ok(albums()["albums"][0].clone());
    e.script(vec![reply(), reply(), reply(), reply()]).await;
    e.call("update_album", json!({"id": 31, "include": true}))
        .await;
    assert_eq!(e.body(0).await.unwrap(), json!({"include": true}));
    e.call("update_album", json!({"id": 31, "keep_edition": 303}))
        .await;
    assert_eq!(e.body(1).await.unwrap(), json!({"keep_edition": 303}));
    e.call(
        "update_album",
        json!({"id": 31, "folder": "Geogaddi (2002)", "dry_run": true}),
    )
    .await;
    assert_eq!(
        e.body(2).await.unwrap(),
        json!({"folder": "Geogaddi (2002)", "dry_run": true})
    );
    e.call(
        "update_album",
        json!({"id": 31, "folder": "", "dry_run": true}),
    )
    .await;
    assert_eq!(
        e.body(3).await.unwrap(),
        json!({"folder": "", "dry_run": true})
    );
}

#[tokio::test]
async fn update_album_refuses_mixes_the_server_would_refuse() {
    let e = env(register).await;
    let cases = [
        (
            json!({"id": 31, "include": false}),
            "send include, keep_up_to_date, pressing_id, keep_edition and/or folder",
        ),
        (
            json!({"id": 31, "dry_run": true}),
            "send include, keep_up_to_date, pressing_id, keep_edition and/or folder",
        ),
        (
            json!({"id": 31, "keep_edition": 303, "keep_up_to_date": true}),
            "keep_edition goes alone",
        ),
        (
            json!({"id": 31, "keep_edition": 303, "dry_run": false}),
            "keep_edition goes alone",
        ),
        (
            json!({"id": 31, "folder": "x", "dry_run": true, "pressing_id": 302}),
            "dry_run goes with folder alone",
        ),
        (
            json!({"id": 31, "include": true, "dry_run": true, "folder": "x"}),
            "dry_run goes with folder alone",
        ),
        (
            json!({"id": 31, "keep_up_to_date": true, "dry_run": true}),
            "dry_run goes with folder alone",
        ),
    ];
    for (args, message) in cases {
        let res = e.call("update_album", args.clone()).await;
        assert!(res.is_error, "{args}");
        assert_eq!(res.text, format!("Error: {message}"), "{args}");
    }
    assert!(e.requests().await.is_empty());
}

#[tokio::test]
async fn update_album_drops_include_false_and_keeps_a_false_dry_run() {
    let e = env(register).await;
    e.script(vec![ok(json!({})), ok(json!({}))]).await;
    e.call(
        "update_album",
        json!({"id": 31, "include": false, "dry_run": false, "folder": "x"}),
    )
    .await;
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"folder": "x", "dry_run": false})
    );
    e.call(
        "update_album",
        json!({"id": 31, "dry_run": false, "folder": "x", "keep_up_to_date": true}),
    )
    .await;
    assert_eq!(
        e.requests().await[1].body,
        br#"{"keep_up_to_date":true,"folder":"x","dry_run":false}"#
    );
}

#[tokio::test]
async fn update_artist_choices_sends_the_given_choices_and_summarizes_the_title() {
    let e = env(register).await;
    e.script(vec![ok(json!({
        "title": {
            "id": 3,
            "kind": "artist",
            "name": "Boards of Canada",
            "slots": [],
            "versions": [],
            "artwork": ["/x"],
            "artist": {"albums": 14, "included": 8, "album_types": ["album"], "bio": "long"}
        },
        "job_id": 12
    }))])
    .await;
    let res = e
        .call(
            "update_artist_choices",
            json!({"id": 3, "new_albums": "none", "album_types": ["album"]}),
        )
        .await;
    assert_eq!(e.url(0).await, "/api/v1/titles/3/artist");
    assert_eq!(e.method(0).await, "PUT");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"new_albums": "none", "album_types": ["album"]})
    );
    let body = parsed(&res);
    assert_eq!(body["job_id"], 12);
    assert_eq!(
        body["title"]["artist"],
        json!({"albums": 14, "included": 8, "album_types": ["album"]})
    );
    assert!(body["title"].get("artwork").is_none());
}

#[tokio::test]
async fn update_artist_choices_refuses_an_empty_change_without_calling_the_api() {
    let e = env(register).await;
    let res = e.call("update_artist_choices", json!({"id": 3})).await;
    assert!(res.is_error);
    assert!(res.text.contains("at least one"));
    assert_eq!(
        res.text,
        "Error: send at least one of new_albums, album_types and secondary_types"
    );
    assert!(e.requests().await.is_empty());
}

#[tokio::test]
async fn surfaces_api_errors_as_tool_errors() {
    let e = env(register).await;
    e.script(vec![
        error(404, r#"{"error":"that Title is not a show"}"#),
        error(409, r#"{"error":"this album is not included"}"#),
    ])
    .await;
    let res = e.call("list_seasons", json!({"id": 1})).await;
    assert!(res.is_error);
    assert!(res.text.contains("404"));
    assert!(res.text.contains("not a show"));

    let conflict = e
        .call("update_album", json!({"id": 32, "keep_up_to_date": true}))
        .await;
    assert!(conflict.is_error);
    assert!(conflict.text.contains("409"));
}

#[tokio::test]
async fn validates_ids_season_numbers_and_album_kinds_in_the_schemas() {
    let e = env(register).await;
    let parse = |name: &str, input: Value| {
        e.registry
            .entry(name)
            .unwrap()
            .schema
            .parse(Some(&input))
            .is_ok()
    };
    assert!(!parse("list_seasons", json!({"id": 0})));
    assert!(!parse("list_episodes", json!({"id": 1, "season": -1})));
    assert!(!parse("list_episodes", json!({"id": 1, "season": 1.5})));
    assert!(!parse(
        "set_season_kept_up_to_date",
        json!({"id": 1, "season": 1})
    ));
    assert!(!parse(
        "set_season_kept_up_to_date",
        json!({"id": 1, "season": "../1", "keep_up_to_date": true})
    ));
    assert!(!parse(
        "set_season_search_names",
        json!({"id": 1, "season": 0, "names": [{"name": "Arc"}]})
    ));
    assert!(!parse(
        "set_season_search_names",
        json!({"id": 1, "season": 1, "names": [{"first": 2}]})
    ));
    assert!(!parse(
        "set_season_search_names",
        json!({"id": 1, "season": 1, "names": [{"name": "A"}, {"name": "B"}, {"name": "C"}, {"name": "D"}]})
    ));
    assert!(!parse("set_episode_kept_up_to_date", json!({"id": 5})));
    assert!(!parse("update_album", json!({"id": 1, "pressing_id": 0})));
    assert!(!parse(
        "update_artist_choices",
        json!({"id": 1, "album_types": []})
    ));
    assert!(!parse(
        "update_artist_choices",
        json!({"id": 1, "secondary_types": ["leaked"]})
    ));
    assert!(parse(
        "update_artist_choices",
        json!({"id": 1, "secondary_types": ["live", "mixtape/street"]})
    ));
}

#[tokio::test]
async fn declares_annotations_that_match_what_each_tool_does() {
    let e = env(register).await;
    for name in [
        "list_seasons",
        "list_episodes",
        "list_episode_groups",
        "list_artist_albums",
        "get_album",
        "list_album_tracks",
    ] {
        assert_eq!(e.registry.entry(name).unwrap().ann, Ann::Read, "{name}");
    }
    for name in [
        "set_season_kept_up_to_date",
        "set_season_search_names",
        "set_episode_kept_up_to_date",
        "update_album",
        "update_artist_choices",
    ] {
        let ann = e.registry.entry(name).unwrap().ann;
        assert_eq!(ann, Ann::Update, "{name}");
        assert_eq!(
            serde_json::to_value(ann.to_tool()).unwrap(),
            json!({"readOnlyHint": false, "destructiveHint": false, "idempotentHint": true}),
            "{name}"
        );
    }
    assert_eq!(e.registry.names().len(), 11);
}

#[tokio::test]
async fn list_episodes_reports_a_null_row_like_javascript_does() {
    let e = env(register).await;
    e.script(vec![ok(json!({"episodes": [null]}))]).await;
    let res = e.call("list_episodes", json!({"id": 2})).await;
    assert!(res.is_error);
    assert_eq!(
        res.text,
        "TypeError: Cannot read properties of null (reading 'slots')"
    );
}

#[tokio::test]
async fn list_episodes_keeps_odd_replies_and_lets_the_envelope_override_the_count() {
    let e = env(register).await;
    e.script(vec![
        ok(json!([{"id": 1}])),
        text("plain text"),
        ok(json!(null)),
        ok(json!({"episodes": "nope"})),
        ok(json!({
            "count": 99,
            "episodes": [{"id": 5, "slots": [null, 1, {"id": 2, "x": 3}], "name": "n"}, 7, "x"],
            "other": true
        })),
    ])
    .await;
    let res = e.call("list_episodes", json!({"id": 2})).await;
    assert_eq!(res.text, r#"{"0":{"id":1},"count":0}"#);
    let res = e.call("list_episodes", json!({"id": 2})).await;
    assert_eq!(res.text, "plain text");
    let res = e.call("list_episodes", json!({"id": 2})).await;
    assert_eq!(res.text, "null");
    let res = e.call("list_episodes", json!({"id": 2})).await;
    assert_eq!(res.text, r#"{"count":0,"episodes":"nope"}"#);
    let res = e.call("list_episodes", json!({"id": 2})).await;
    assert_eq!(
        res.text,
        r#"{"count":99,"episodes":[{"id":5,"name":"n","slots":[{},{},{"id":2}]},{"slots":[]},{"slots":[]}],"other":true}"#
    );
}

#[tokio::test]
async fn album_and_track_lists_treat_odd_rows_like_javascript_does() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"albums": [null]})),
        ok(json!({"albums": [1, "a", {"id": 1, "pressings": 3, "name": null}]})),
        ok(json!({"tracks": [null]})),
        ok(json!({
            "tracks": [{"id": 1, "slots": {"a": 1}}, {"id": 2, "slots": [{"state": "x", "junk": 1}]}],
            "album_id": 31
        })),
    ])
    .await;
    let res = e.call("list_artist_albums", json!({"id": 3})).await;
    assert_eq!(res.text, r#"{"count":1,"albums":[{}]}"#);
    let res = e.call("list_artist_albums", json!({"id": 3})).await;
    assert_eq!(
        res.text,
        r#"{"count":3,"albums":[{},{},{"id":1,"name":null}]}"#
    );
    let res = e.call("list_album_tracks", json!({"id": 3})).await;
    assert!(res.is_error);
    assert_eq!(
        res.text,
        "TypeError: Cannot read properties of null (reading 'slots')"
    );
    let res = e.call("list_album_tracks", json!({"id": 3})).await;
    assert_eq!(
        res.text,
        r#"{"count":2,"tracks":[{"id":1,"slots":[]},{"id":2,"slots":[{"state":"x"}]}],"album_id":31}"#
    );
}

#[tokio::test]
async fn get_album_copies_odd_pressings_like_object_entries_does() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"pressings": [null]})),
        ok(json!({"pressings": ["ab", 5, true, [7, 8], {"tracks": 1, "id": 2}, {}]})),
        ok(json!([1, 2])),
    ])
    .await;
    let res = e.call("get_album", json!({"id": 3})).await;
    assert!(res.is_error);
    assert_eq!(
        res.text,
        "TypeError: Cannot convert undefined or null to object"
    );
    let res = e.call("get_album", json!({"id": 3})).await;
    assert_eq!(
        res.text,
        r#"{"pressings":[{"0":"a","1":"b"},{},{},{"0":7,"1":8},{"id":2},{}]}"#
    );
    let res = e.call("get_album", json!({"id": 3})).await;
    assert_eq!(res.text, "[1,2]");
}

#[tokio::test]
async fn update_artist_choices_summarizes_odd_titles_like_javascript_does() {
    let e = env(register).await;
    e.script(vec![
        ok(json!({"title": {"slots": [{"version_id": 1}], "versions": [null]}})),
        ok(json!({
            "title": {
                "slots": [
                    {"version_id": 1, "state": "wanted"},
                    {"version_id": 1},
                    {"version_id": 2, "state": "a"}
                ],
                "versions": [{"id": 1, "label": "x", "extra": 1}, {"id": 2}],
                "show": {"status": "s", "junk": 1},
                "artist": 0,
                "id": 9,
                "zzz": 1
            },
            "job_id": 3
        })),
        ok(json!({"title": []})),
        ok(json!({"title": "str"})),
        ok(json!([1])),
        ok(json!(null)),
    ])
    .await;
    let args = json!({"id": 3, "new_albums": "all"});
    let res = e.call("update_artist_choices", args.clone()).await;
    assert!(res.is_error);
    assert_eq!(
        res.text,
        "TypeError: Cannot read properties of null (reading 'id')"
    );
    let res = e.call("update_artist_choices", args.clone()).await;
    assert_eq!(
        res.text,
        r#"{"title":{"id":9,"versions":[{"id":1,"label":"x","slot_states":{"wanted":1,"undefined":1}},{"id":2,"slot_states":{"a":1}}],"show":{"status":"s"}},"job_id":3}"#
    );
    let res = e.call("update_artist_choices", args.clone()).await;
    assert_eq!(res.text, r#"{"title":{"versions":[]}}"#);
    let res = e.call("update_artist_choices", args.clone()).await;
    assert_eq!(res.text, r#"{"title":"str"}"#);
    let res = e.call("update_artist_choices", args.clone()).await;
    assert_eq!(res.text, "[1]");
    let res = e.call("update_artist_choices", args).await;
    assert_eq!(res.text, "null");
}

#[tokio::test]
async fn set_episode_kept_up_to_date_sends_a_fractional_version_id_as_given() {
    let e = env(register).await;
    e.script(vec![ok(json!({}))]).await;
    let res = e
        .call(
            "set_episode_kept_up_to_date",
            json!({"id": 3, "keep_up_to_date": null, "version_id": 4.5}),
        )
        .await;
    assert_eq!(res.text, "{}");
    assert_eq!(
        e.body(0).await.unwrap(),
        json!({"keep_up_to_date": null, "version_id": 4.5})
    );
}
