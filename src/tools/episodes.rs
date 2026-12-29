use crate::prelude::*;
use crate::tools::shared::*;
use crate::tools::titles::summarize_title_result;

const SLOT_KEYS: [&str; 10] = [
    "id",
    "version",
    "version_id",
    "state",
    "reason",
    "good_enough",
    "keep_up_to_date",
    "points",
    "good_enough_points",
    "file_id",
];

const EPISODE_KEYS: [&str; 11] = [
    "id",
    "season",
    "episode",
    "absolute",
    "name",
    "air_day",
    "keep_up_to_date",
    "dropped",
    "outside_order",
    "tmdb_season",
    "tmdb_episode",
];

const ALBUM_KEYS: [&str; 17] = [
    "id",
    "mbid",
    "name",
    "type",
    "secondary_types",
    "release_date",
    "state",
    "included",
    "keep_up_to_date",
    "dropped",
    "pressing",
    "pressing_id",
    "tracks",
    "in_library",
    "missing",
    "better_wanted",
    "not_out_yet",
];

const TRACK_KEYS: [&str; 8] = [
    "id",
    "disc",
    "number",
    "name",
    "length_ms",
    "release_date",
    "keep_up_to_date",
    "dropped",
];

fn summarize_slot(s: &Value) -> Value {
    Value::Object(pick(s, &SLOT_KEYS))
}

fn with_slots(keys: &[&str], e: &Value) -> Result<Value> {
    let mut out = pick(e, keys);
    let slots = rows(read(e, "slots")?).into_iter().map(summarize_slot);
    out.insert("slots".into(), Value::Array(slots.collect()));
    Ok(Value::Object(out))
}

fn summarize_episode(e: &Value) -> Result<Value> {
    with_slots(&EPISODE_KEYS, e)
}

fn summarize_track(t: &Value) -> Result<Value> {
    with_slots(&TRACK_KEYS, t)
}

fn counted(data: &Value, key: &str, summary: Value) -> Value {
    if !matches!(summary, Value::Object(_) | Value::Array(_)) {
        return summary;
    }
    let mut out = Map::new();
    out.insert("count".into(), json!(rows(prop(data, key)).len()));
    for (k, v) in spread(&summary) {
        out.insert(k, v);
    }
    Value::Object(out)
}

fn entries_without_tracks(p: &Value) -> Result<Value> {
    if p.is_null() {
        return Err(Error::named(
            "TypeError",
            "Cannot convert undefined or null to object",
        ));
    }
    let mut out = spread(p);
    out.shift_remove("tracks");
    Ok(Value::Object(out))
}

pub fn register(r: &mut Registry) {
    r.tool(
        "list_seasons",
        "List a show's seasons (0 is specials) with episode counts and next air date.",
        object(vec![("id", id_arg("Show title id"))]),
        Ann::Read,
        |c, a| async move {
            c.client
                .get(&format!("/api/v1/titles/{}/seasons", a.js("id")))
                .await
        },
    );

    r.tool(
        "list_episodes",
        "List a show's episodes in aired order with Slot states. Episode ids go to set_episode_kept_up_to_date and delete_title; slot ids to get_title_points.",
        object(vec![
            ("id", id_arg("Show title id")),
            ("season", int().min(0).optional().describe("Only this season")),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new().add("season", a.get("season")).build();
            let data = c
                .client
                .get(&format!("/api/v1/titles/{}/episodes{qs}", a.js("id")))
                .await?;
            let res = summarize_in(&data, "episodes", summarize_episode, false)?;
            Ok(counted(&data, "episodes", res))
        },
    );

    r.tool(
        "set_season_kept_up_to_date",
        "Turn keeping a season (and all its episodes) up to date on or off.",
        object(vec![
            ("id", id_arg("Show title id")),
            ("season", int().min(0).describe("Season number")),
            (
                "keep_up_to_date",
                boolean().describe("Keep up to date, or stop"),
            ),
        ]),
        Ann::Update,
        |c, a| async move {
            let body = json!({"keep_up_to_date": a.value("keep_up_to_date")});
            c.client
                .put(
                    &format!("/api/v1/titles/{}/seasons/{}", a.js("id"), a.js("season")),
                    Some(&body),
                )
                .await
        },
    );

    r.tool(
        "set_season_search_names",
        "Set the other names releases give a season, such as an arc name, so searches ask for them and releases named that way count as this season. Replaces the season's names (other_names in list_seasons); an empty list removes them. Not for specials or a show that uses a TMDB episode group.",
        object(vec![
            ("id", id_arg("Show title id")),
            ("season", int().min(1).describe("Season number")),
            (
                "names",
                array(object(vec![
                    ("name", string().min(1).describe("Name without the show's name, up to 6 words")),
                    (
                        "first",
                        int()
                            .min(1)
                            .max(999)
                            .optional()
                            .describe("Number of the season's first episode after this name (default 1)"),
                    ),
                ]))
                .max(3)
                .describe("Up to 3 names"),
            ),
        ]),
        Ann::Update,
        |c, a| async move {
            let body = json!({"other_names": a.value("names")});
            c.client
                .put(
                    &format!("/api/v1/titles/{}/seasons/{}", a.js("id"), a.js("season")),
                    Some(&body),
                )
                .await
        },
    );

    r.tool(
        "set_episode_kept_up_to_date",
        "Turn keeping one episode up to date on or off, for the episode or (with version_id) for one Version alone.",
        object(vec![
            ("id", id_arg("Episode id from list_episodes")),
            (
                "keep_up_to_date",
                boolean()
                    .nullable()
                    .describe("Keep up to date, or stop; null (with version_id) follows the episode again"),
            ),
            ("version_id", number().optional().describe("Only this Version's Slot")),
        ]),
        Ann::Update,
        |c, a| async move {
            if a.get("keep_up_to_date") == Some(&Value::Null) && a.get("version_id").is_none() {
                return Err(Error::new("keep_up_to_date null needs version_id"));
            }
            let body = Value::Object(prune(vec![
                ("keep_up_to_date", a.get("keep_up_to_date").cloned()),
                ("version_id", a.get("version_id").cloned()),
            ]));
            c.client
                .put(&format!("/api/v1/episodes/{}", a.js("id")), Some(&body))
                .await
        },
    );

    r.tool(
        "list_episode_groups",
        "List a show's TMDB episode orders and the chosen one (null is TMDB's own). Change it with update_title (episode_group_id).",
        object(vec![("id", id_arg("Show title id"))]),
        Ann::Read,
        |c, a| async move {
            c.client
                .get(&format!("/api/v1/titles/{}/episode-groups", a.js("id")))
                .await
        },
    );

    r.tool(
        "list_artist_albums",
        "List an artist's albums, newest first, with state, chosen Pressing and track counts.",
        object(vec![
            ("id", id_arg("Artist title id")),
            (
                "included",
                boolean().optional().describe("Only included albums"),
            ),
        ]),
        Ann::Read,
        |c, a| async move {
            let mut qs = Qs::new();
            if a.bool("included") == Some(true) {
                qs = qs.set("included", "true");
            }
            let data = c
                .client
                .get(&format!(
                    "/api/v1/titles/{}/albums{}",
                    a.js("id"),
                    qs.build()
                ))
                .await?;
            let res = summarize_in(
                &data,
                "albums",
                |x| Ok(Value::Object(pick(x, &ALBUM_KEYS))),
                false,
            )?;
            Ok(counted(&data, "albums", res))
        },
    );

    r.tool(
        "get_album",
        "Get one album with its artist title id and every Pressing, the chosen one flagged. Tracks: list_album_tracks.",
        object(vec![("id", id_arg("Album id from list_artist_albums"))]),
        Ann::Read,
        |c, a| async move {
            let data = c
                .client
                .get(&format!("/api/v1/albums/{}", a.js("id")))
                .await?;
            summarize_in(&data, "pressings", entries_without_tracks, false)
        },
    );

    r.tool(
        "list_album_tracks",
        "List the tracks of an album's chosen Pressing with Slots. Track ids go to delete_title, slot ids to get_title_points.",
        object(vec![("id", id_arg("Album id from list_artist_albums"))]),
        Ann::Read,
        |c, a| async move {
            let data = c
                .client
                .get(&format!("/api/v1/albums/{}/tracks", a.js("id")))
                .await?;
            let res = summarize_in(&data, "tracks", summarize_track, false)?;
            Ok(counted(&data, "tracks", res))
        },
    );

    r.tool(
        "update_album",
        "Change one album; send at least one field. Tracks follow a chosen Pressing. 409 if the artist's kinds exclude the album, unless include is sent. keep_edition goes alone and answers the new album. folder links files by hand; with dry_run it only shows the match (an empty folder lists the artist's folders).",
        object(vec![
            ("id", id_arg("Album id from list_artist_albums")),
            ("include", boolean().optional().describe("true includes this album whatever the kinds")),
            ("keep_up_to_date", boolean().optional().describe("Keep up to date, or stop")),
            ("pressing_id", id().optional().describe("Pressing id from get_album")),
            ("keep_edition", id().optional().describe("Another Pressing id to keep as its own album too")),
            ("folder", string().optional().describe("Album folder inside the artist's folder")),
            ("dry_run", boolean().optional().describe("With folder alone: preview, link nothing")),
        ]),
        Ann::Update,
        |c, a| async move {
            let mut body = a.without(&["id"]);
            if a.bool("include") == Some(false) {
                body.shift_remove("include");
            }
            let fields = body.keys().filter(|k| *k != "dry_run").count();
            if fields == 0 {
                return Err(Error::new(
                    "send include, keep_up_to_date, pressing_id, keep_edition and/or folder",
                ));
            }
            if body.contains_key("keep_edition") && body.len() > 1 {
                return Err(Error::new("keep_edition goes alone"));
            }
            let dry_run = body.get("dry_run").is_some_and(truthy);
            if dry_run && (!body.contains_key("folder") || fields > 1) {
                return Err(Error::new("dry_run goes with folder alone"));
            }
            c.client
                .put(
                    &format!("/api/v1/albums/{}", a.js("id")),
                    Some(&Value::Object(body)),
                )
                .await
        },
    );

    r.tool(
        "update_artist_choices",
        "Change which albums an artist includes; only passed fields change. Queues a refresh: newly included albums get Pressings and tracks, excluded ones lose theirs.",
        object(vec![
            ("id", id_arg("Artist title id")),
            (
                "new_albums",
                string_enum(&["all", "new", "none"])
                    .optional()
                    .describe("Later-added albums; new = released after adding"),
            ),
            (
                "album_types",
                array(string_enum(&["album", "ep", "single", "broadcast", "other"]))
                    .min(1)
                    .optional()
                    .describe("Main kinds included"),
            ),
            (
                "secondary_types",
                array(string_enum(&[
                    "studio",
                    "compilation",
                    "soundtrack",
                    "spokenword",
                    "interview",
                    "audiobook",
                    "audio drama",
                    "live",
                    "remix",
                    "dj-mix",
                    "mixtape/street",
                    "demo",
                    "field recording",
                ]))
                .min(1)
                .optional()
                .describe("Extra kinds included; studio = no extra kind"),
            ),
        ]),
        Ann::Update,
        |c, a| async move {
            let body = a.without(&["id"]);
            if body.is_empty() {
                return Err(Error::new(
                    "send at least one of new_albums, album_types and secondary_types",
                ));
            }
            let res = c
                .client
                .put(
                    &format!("/api/v1/titles/{}/artist", a.js("id")),
                    Some(&Value::Object(body)),
                )
                .await?;
            summarize_title_result(res)
        },
    );
}
