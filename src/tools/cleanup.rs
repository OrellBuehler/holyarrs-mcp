use crate::prelude::*;
use crate::tools::shared::*;

const RULE_KEYS: [&str; 8] = [
    "name",
    "kind",
    "library_folder_id",
    "conditions",
    "grace_days",
    "never_add",
    "plex_label",
    "state",
];

fn days() -> S {
    int().min(0).max(3650)
}

fn conditions() -> S {
    object(vec![
        (
            "finished_by",
            object(vec![
                (
                    "people",
                    array(string()).describe("People keys from list_cleanup_rules; [] is everyone"),
                ),
                (
                    "days",
                    days().describe("Finished at least this many days ago"),
                ),
            ])
            .optional()
            .describe("Every chosen person finished it"),
        ),
        (
            "last_watched_days",
            days()
                .optional()
                .describe("Last watched at least this many days ago"),
        ),
        (
            "added_unwatched_days",
            days()
                .optional()
                .describe("Added this long ago and never watched"),
        ),
        (
            "asked_by",
            array(id())
                .optional()
                .describe("User ids: one of them asked for it"),
        ),
    ])
    .describe("All set conditions must hold; set at least one. Watch ones need watch history on")
}

fn rule_fields() -> Vec<(&'static str, S)> {
    vec![
        ("name", string().min(1).max(100).describe("Rule name")),
        (
            "kind",
            string_enum(&["movie", "show"]).describe("Titles it looks at"),
        ),
        ("conditions", conditions()),
        (
            "library_folder_id",
            id().nullable()
                .optional()
                .describe("Only this Library folder (null: all)"),
        ),
        (
            "grace_days",
            int()
                .min(0)
                .max(365)
                .optional()
                .describe("Days on Leaving soon before deletion (default 0)"),
        ),
        (
            "never_add",
            boolean()
                .optional()
                .describe("Also put deleted titles on Never-add"),
        ),
        (
            "plex_label",
            boolean()
                .optional()
                .describe("Label Leaving soon titles in Plex"),
        ),
    ]
}

fn without_plan(m: &Value) -> Result<Value> {
    if m.is_null() {
        return Err(Error::named(
            "TypeError",
            "Cannot convert undefined or null to object",
        ));
    }
    let mut out = spread(m);
    out.shift_remove("plan");
    Ok(Value::Object(out))
}

pub fn register(r: &mut Registry) {
    r.tool(
        "list_cleanup_rules",
        "List the clean-up rules (they pick movies and shows to leave the Library), whether watch history is on, and the people a finished_by condition can name. Needs the admin scope.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/library/cleanup-rules").await },
    );

    r.tool(
        "create_cleanup_rule",
        "Add a clean-up rule. It starts in state preview and deletes nothing until preview_cleanup_rule was run and update_cleanup_rule turns it on. Never picks titles marked Keep, protected, downloading, asked for and not yet available, or added today.",
        object(rule_fields()),
        Ann::Write,
        |c, a| async move {
            let body = Value::Object(a.without(&[]));
            c.client
                .post("/api/v1/library/cleanup-rules", Some(&body))
                .await
        },
    );

    r.tool(
        "update_cleanup_rule",
        "Change a clean-up rule; fields left out keep their value, conditions are replaced whole. State on is refused (409) unless preview_cleanup_rule ran for it within a day, and changing kind, folder or conditions needs a new preview. Once on, the daily run puts picked titles on Leaving soon, then deletes them (files go to the holding folder).",
        object({
            let mut f = vec![("id", id_arg("Rule id from list_cleanup_rules"))];
            f.extend(rule_fields().into_iter().map(|(k, v)| (k, v.optional())));
            f.push((
                "state",
                string_enum(&["preview", "on", "off"])
                    .optional()
                    .describe("on lets it delete"),
            ));
            f
        }),
        Ann::Update,
        |c, a| async move {
            let id = a.value("id");
            let data = c.client.get("/api/v1/library/cleanup-rules").await?;
            let mut old = None;
            for r in rows(prop(&data, "rules")) {
                if strict_equal(read(r, "id")?, Some(&id)) {
                    old = Some(r);
                    break;
                }
            }
            let Some(old) = old else {
                return Err(Error::new(format!("no clean-up rule {}", a.js("id"))));
            };
            let mut body = Map::new();
            for k in RULE_KEYS {
                if let Some(v) = prop(old, k) {
                    body.insert(k.into(), v.clone());
                }
            }
            for (k, v) in a.without(&["id"]) {
                body.insert(k, v);
            }
            c.client
                .put(
                    &format!("/api/v1/library/cleanup-rules/{}", a.js("id")),
                    Some(&Value::Object(body)),
                )
                .await
        },
    );

    r.tool(
        "delete_cleanup_rule",
        "Delete a clean-up rule. Titles it already put on Leaving soon are taken off at the next run unless another rule picks them.",
        object(vec![("id", id_arg("Rule id from list_cleanup_rules"))]),
        Ann::Delete,
        |c, a| async move {
            c.client
                .delete(
                    &format!("/api/v1/library/cleanup-rules/{}", a.js("id")),
                    None,
                )
                .await
        },
    );

    r.tool(
        "preview_cleanup_rule",
        "Show what a clean-up rule would pick today: matches (with why), skipped (with the reason), bytes, and too_wide when it picks over a quarter of the titles, which a run refuses. Deletes nothing. With id it previews a saved rule and lets it be turned on for a day; else send rule to try an unsaved one.",
        object(vec![
            ("id", id().optional().describe("Saved rule id")),
            (
                "rule",
                object(rule_fields())
                    .optional()
                    .describe("An unsaved rule, as in create_cleanup_rule"),
            ),
            (
                "detailed",
                boolean()
                    .optional()
                    .describe("Keep each match's delete plan (large)"),
            ),
        ]),
        Ann::Read,
        |c, a| async move {
            if a.has("id") == a.has("rule") {
                return Err(Error::new("send either id or rule"));
            }
            let data = match a.get("id") {
                Some(_) => {
                    c.client
                        .get(&format!(
                            "/api/v1/library/cleanup-rules/{}/preview",
                            a.js("id")
                        ))
                        .await?
                }
                None => {
                    c.client
                        .post(
                            "/api/v1/library/cleanup-rules/preview",
                            Some(&a.value("rule")),
                        )
                        .await?
                }
            };
            let detailed = a.bool("detailed") == Some(true);
            let matches = summarize_in(&data, "matches", without_plan, detailed)?;
            summarize_in(&matches, "skipped", without_plan, detailed)
        },
    );

    r.tool(
        "list_leaving_soon",
        "List the titles clean-up rules will delete, soonest first: id, kind, name, bytes, why and leaves_at. set_title_keep takes one off.",
        object(vec![]),
        Ann::Read,
        |c, _| async move { c.client.get("/api/v1/library/leaving-soon").await },
    );

    r.tool(
        "get_title_keep",
        "Get a title's Keep mark (clean-up rules never pick a kept title) and leaves_at when it is on Leaving soon.",
        object(vec![("id", id_arg("Title id"))]),
        Ann::Read,
        |c, a| async move {
            c.client
                .get(&format!("/api/v1/titles/{}/keep", a.js("id")))
                .await
        },
    );

    r.tool(
        "set_title_keep",
        "Set or clear a title's Keep mark. A kept title is never picked by clean-up rules and leaves the Leaving soon list at once.",
        object(vec![
            ("id", id_arg("Title id")),
            ("keep", boolean().describe("Keep it, or clear the mark")),
        ]),
        Ann::Update,
        |c, a| async move {
            let body = json!({"keep": a.value("keep")});
            c.client
                .put(&format!("/api/v1/titles/{}/keep", a.js("id")), Some(&body))
                .await
        },
    );
}
