use crate::prelude::*;
use crate::tools::shared::*;
use std::time::{SystemTime, UNIX_EPOCH};

const RELEASE_KEYS: [&str; 30] = [
    "id",
    "name",
    "source_name",
    "source_id",
    "protocol",
    "size",
    "seeders",
    "peers",
    "files",
    "published_at",
    "state",
    "found_by",
    "outcome",
    "passed",
    "rank",
    "points",
    "step",
    "good_enough",
    "needs_force",
    "gate_skipped",
    "hold_until",
    "title_id",
    "title_name",
    "version",
    "episode",
    "album",
    "slot_id",
    "slot_ids",
    "turned_down_for",
    "read",
];

const COPY_KEYS: [&str; 10] = [
    "version",
    "pick_rules",
    "episodes",
    "album",
    "outcome",
    "passed",
    "points",
    "step",
    "good_enough",
    "has_file",
];

const DECISION_KEYS: [&str; 20] = [
    "slot_id",
    "title_id",
    "title",
    "year",
    "version",
    "versions",
    "kind",
    "why",
    "reason",
    "release_id",
    "release_name",
    "has_copy",
    "since",
    "retry_at",
    "album",
    "download_id",
    "pack_slot_ids",
    "import_file",
    "import_folder",
    "reading",
];

fn now_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as f64)
        .unwrap_or(0.0)
}

fn js_round(x: f64) -> f64 {
    let up = x.ceil();
    if up - 0.5 > x {
        up - 1.0
    } else {
        up
    }
}

fn age_days_at(published: Option<&Value>, now: f64) -> Option<Value> {
    let Some(Value::String(text)) = published else {
        return None;
    };
    let t = date_parse(text);
    if t.is_nan() {
        return None;
    }
    Some(json!(js_round((now - t) / 86_400_000.0 * 10.0) / 10.0))
}

fn reason_texts(r: &Value, effects: &[&str]) -> Result<Option<Value>> {
    let texts: Vec<Value> = rows(read(r, "reasons")?)
        .into_iter()
        .filter(|x| matches!(prop(x, "effect"), Some(Value::String(e)) if effects.contains(&e.as_str())))
        .map(|x| prop(x, "text").cloned().unwrap_or(Value::Null))
        .collect();
    Ok((!texts.is_empty()).then(|| Value::Array(texts)))
}

fn insert_reasons(out: &mut Map<String, Value>, r: &Value) -> Result<()> {
    if let Some(v) = reason_texts(r, &["fail"])? {
        out.insert("refusal_reasons".into(), v);
    }
    if let Some(v) = reason_texts(r, &["warn", "hold"])? {
        out.insert("warnings".into(), v);
    }
    Ok(())
}

fn summarize_release(r: &Value) -> Result<Value> {
    let mut out = pick(r, &RELEASE_KEYS);
    if let Some(age) = age_days_at(read(r, "published_at")?, now_ms()) {
        out.insert("age_days".into(), age);
    }
    insert_reasons(&mut out, r)?;
    Ok(Value::Object(out))
}

fn summarize_copy(c: &Value) -> Result<Value> {
    let mut out = pick(c, &COPY_KEYS);
    insert_reasons(&mut out, c)?;
    Ok(Value::Object(out))
}

fn summarize_name_check(data: &Value, detailed: bool) -> Result<Value> {
    if detailed || !matches!(data, Value::Object(_) | Value::Array(_)) {
        return Ok(data.clone());
    }
    let copies = match prop(data, "copies") {
        Some(Value::Array(list)) => {
            let mut summaries = Vec::new();
            for c in list {
                summaries.push(summarize_copy(c)?);
            }
            Some(Value::Array(summaries))
        }
        other => other.cloned(),
    };
    let mut out = pick(data, &["name", "read", "title", "note"]);
    if let Some(copies) = copies {
        out.insert("copies".into(), copies);
    }
    Ok(Value::Object(out))
}

fn summarize_decision(d: &Value) -> Result<Value> {
    let episode = read(d, "episode")?.filter(|e| !e.is_null());
    let mut out = pick(d, &DECISION_KEYS);
    if let Some(label) = episode.and_then(|e| prop(e, "label")) {
        out.insert("episode".into(), label.clone());
    }
    if let Some(name) = episode.and_then(|e| prop(e, "name")) {
        out.insert("episode_name".into(), name.clone());
    }
    if let Some(Value::Array(pack)) = prop(d, "pack") {
        out.insert("pack_episodes".into(), json!(pack.len()));
    }
    Ok(Value::Object(out))
}

fn release_id(from: &str) -> S {
    id_arg(&format!("Release id from {from}"))
}

fn limit(default: u32) -> S {
    number()
        .optional()
        .describe(format!("Page size (default {default})"))
}

fn detailed() -> S {
    boolean().optional().describe("Raw releases (large)")
}

fn kind() -> S {
    string_enum(&["movie", "show", "artist"])
        .optional()
        .describe("Only this kind")
}

fn body_of(a: &Args, keys: &[&str]) -> Value {
    Value::Object(prune(
        keys.iter().map(|k| (*k, a.get(k).cloned())).collect(),
    ))
}

pub fn register(r: &mut Registry) {
    r.tool(
        "search_title",
        "Search the Sources now for releases of a title; returns job_ids for list_searches. The best passing release is sent to a Downloader unless choose is false, which only judges and stores releases for list_releases and choose_release. slot_id, item_id, season or album_id narrow it, else every Slot that is looking is searched. words (movies and shows, choose false only) searches typed words instead of the title.",
        object(vec![
            ("id", id_arg("Title id")),
            ("slot_id", number().optional().describe("Only this Slot")),
            ("item_id", number().optional().describe("Shows: only this episode id (from list_episodes)")),
            ("season", number().optional().describe("Shows: only this season (0 is specials)")),
            ("album_id", number().optional().describe("Artists: only this album")),
            ("choose", boolean().optional().describe("false: only judge and store (default true)")),
            ("words", string().min(3).max(120).optional().describe("Search these words instead")),
        ]),
        Ann::Write,
        |c, a| async move {
            if a.get("words").is_some() && a.bool("choose") != Some(false) {
                return Err(Error::new("words need choose false"));
            }
            let body = body_of(&a, &["slot_id", "item_id", "season", "album_id", "choose", "words"]);
            c.client
                .post(&format!("/api/v1/titles/{}/search", a.js("id")), Some(&body))
                .await
        },
    );

    r.tool(
        "list_releases",
        "List the releases found by a title's newest searches, best first: id (for choose_release or turn_down_release), name, source, size, seeders, age_days, outcome, points, refusal_reasons and warnings. Also total, running_job_ids and rules_changed (true: search again).",
        object(vec![
            ("id", id_arg("Title id")),
            ("slot_id", number().optional().describe("Only this Slot")),
            ("item_id", number().optional().describe("Shows: only this episode id")),
            ("season", number().optional().describe("Shows: only this season")),
            ("album_id", number().optional().describe("Artists: only this album")),
            ("limit", limit(100)),
            ("detailed", detailed()),
        ]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new()
                .add("slot_id", a.get("slot_id"))
                .add("item_id", a.get("item_id"))
                .add("season", a.get("season"))
                .add("album_id", a.get("album_id"))
                .add("limit", a.get("limit"))
                .build();
            let data = c
                .client
                .get(&format!("/api/v1/titles/{}/releases{qs}", a.js("id")))
                .await?;
            summarize_in(&data, "releases", summarize_release, a.bool("detailed") == Some(true))
        },
    );

    r.tool(
        "list_release_files",
        "List the files inside a torrent release before choosing it: path and size, biggest first (up to 500) and the total. With no list, reason says why (usenet, magnet, grab_limit, key_changed, unreadable, not_torrent). Reads the .torrent from its Source; skipped (grab_limit) where that would use up a grab.",
        object(vec![("id", id_arg("Release id from list_releases"))]),
        Ann::Read,
        |c, a| async move {
            c.client
                .get(&format!("/api/v1/release-files/{}", a.js("id")))
                .await
        },
    );

    r.tool(
        "get_search_outcome",
        "Say why a title's newest search found nothing: empty false means never searched or a release was chosen; empty true with refused true means every release failed the Pick rules.",
        object(vec![("id", id_arg("Title id"))]),
        Ann::Read,
        |c, a| async move {
            c.client
                .get(&format!("/api/v1/titles/{}/search-outcome", a.js("id")))
                .await
        },
    );

    r.tool(
        "choose_release",
        "Send a release from list_releases to its Slot(s) now (a pack goes to every Slot it fills unless slot_id is given). A release that failed the Pick rules, was turned down or was judged for another Slot is refused with 409 and needs_force: show the reasons to the person and retry with force true only if they accept.",
        object(vec![
            ("id", release_id("list_releases")),
            ("force", boolean().optional().describe("Send anyway (only after the person accepts)")),
            ("slot_id", number().optional().describe("Send to this Slot instead")),
        ]),
        Ann::Write,
        |c, a| async move {
            let body = body_of(&a, &["force", "slot_id"]);
            c.client
                .post(&format!("/api/v1/releases/{}/choose", a.js("id")), Some(&body))
                .await
        },
    );

    r.tool(
        "turn_down_release",
        "Put a release on the Turned down list so it is never picked again for its Slots. Does not stop a running download (use remove_download with turn_down, or mark_download_failed). Undo with remove_turned_down.",
        object(vec![
            ("id", release_id("list_releases")),
            ("reason", string().optional().describe("Why (default: by hand)")),
        ]),
        Ann::Write,
        |c, a| async move {
            let body = body_of(&a, &["reason"]);
            c.client
                .post(&format!("/api/v1/releases/{}/turn-down", a.js("id")), Some(&body))
                .await
        },
    );

    r.tool(
        "check_release_name",
        "Dry run: show how a release name is read, which Library title it matches and how each copy's Pick rules judge it. Nothing is stored or sent.",
        object(vec![
            ("name", string().describe("Release name")),
            ("title_id", number().optional().describe("Only match this Library title")),
            ("detailed", boolean().optional().describe("Raw answer with the parse")),
        ]),
        Ann::Read,
        |c, a| async move {
            let body = body_of(&a, &["name", "title_id"]);
            let data = c
                .client
                .post("/api/v1/releases/name-check", Some(&body))
                .await?;
            summarize_name_check(&data, a.bool("detailed") == Some(true))
        },
    );

    r.tool(
        "run_release_check",
        "Search the Sources for releases of a movie that is not in the Library yet and judge them with the given Pick rules. Adds and downloads nothing. Returns job_ids; the id goes to get_release_check. Take the values from lookup_movie.",
        object(vec![
            ("tmdb", id_arg("TMDB id")),
            ("name", string().min(1).max(300).describe("Movie name")),
            ("pick_rules_id", id_arg("Pick rules id to judge with")),
            ("year", int().min(0).max(3000).optional().describe("Release year")),
            ("imdb", string().max(20).optional().describe("IMDb id, such as tt15239678")),
            ("original_name", string().max(300).optional().describe("Original name")),
            ("original_language", string().max(10).optional().describe("Original language code")),
        ]),
        Ann::Write,
        |c, a| async move {
            let body = Value::Object(a.without(&[]));
            c.client.post("/api/v1/releases/check", Some(&body)).await
        },
    );

    r.tool(
        "get_release_check",
        "Get the releases a release check found, best first, like list_releases. While running_job_ids is not empty it still runs: ask again shortly. last_search says what came of a check that found nothing. Results are only kept for a while.",
        object(vec![
            ("id", id_arg("Job id from run_release_check")),
            ("detailed", detailed()),
        ]),
        Ann::Read,
        |c, a| async move {
            let data = c
                .client
                .get(&format!("/api/v1/releases/check/{}", a.js("id")))
                .await?;
            summarize_in(&data, "releases", summarize_release, a.bool("detailed") == Some(true))
        },
    );

    r.tool(
        "list_release_check_files",
        "List the files inside a torrent release found by a release check, like list_release_files. 410 while the check runs or once its results are no longer kept.",
        object(vec![
            ("id", id_arg("Job id from run_release_check")),
            ("release_id", release_id("get_release_check")),
        ]),
        Ann::Read,
        |c, a| async move {
            c.client
                .get(&format!(
                    "/api/v1/releases/check/{}/files/{}",
                    a.js("id"),
                    a.js("release_id")
                ))
                .await
        },
    );

    r.tool(
        "search_missing",
        "Queue a background job that searches every Slot still missing a copy and sends passing releases itself (may start many downloads). Returns job_ids.",
        object(vec![
            ("kind", kind()),
            ("library_folder_id", id().optional().describe("Only titles in this Library folder")),
        ]),
        Ann::Write,
        |c, a| async move {
            let body = body_of(&a, &["kind", "library_folder_id"]);
            c.client.post("/api/v1/search/missing", Some(&body)).await
        },
    );

    r.tool(
        "search_better",
        "Queue a background job that searches for a better copy of every title wanting an upgrade and sends releases itself. Returns job_ids.",
        object(vec![
            ("kind", kind()),
            ("library_folder_id", id().optional().describe("Only titles in this Library folder")),
        ]),
        Ann::Write,
        |c, a| async move {
            let body = body_of(&a, &["kind", "library_folder_id"]);
            c.client.post("/api/v1/search/better", Some(&body)).await
        },
    );

    r.tool(
        "run_feed_check",
        "Check the Sources' feeds for new releases now instead of on schedule; matches for wanted Slots are sent when they pass.",
        object(vec![]),
        Ann::Write,
        |c, _| async move { c.client.post("/api/v1/search/feed-check", None).await },
    );

    r.tool(
        "list_searches",
        "List running and recent searches with outcome, counts and the picked release. Use it to follow job_ids from the search tools.",
        object(vec![("limit", limit(10))]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new().add("limit", a.get("limit")).build();
            c.client.get(&format!("/api/v1/searches{qs}")).await
        },
    );

    r.tool(
        "list_held_releases",
        "List Held releases: they passed the Pick rules but wait (hold_until; warnings say why) and are sent when the hold ends.",
        object(vec![("limit", limit(50)), ("detailed", detailed())]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new().add("limit", a.get("limit")).build();
            let data = c.client.get(&format!("/api/v1/held{qs}")).await?;
            summarize_in(&data, "releases", summarize_release, a.bool("detailed") == Some(true))
        },
    );

    r.tool(
        "remove_held_release",
        "Stop waiting for one Held release: it is passed over and its Slots go back to looking.",
        object(vec![("id", release_id("list_held_releases"))]),
        Ann::Delete,
        |c, a| async move {
            c.client
                .delete(&format!("/api/v1/held/{}", a.js("id")), None)
                .await
        },
    );

    r.tool(
        "list_turned_down",
        "List the Turned down releases (blocklist), newest first; they are never picked again. The reason is in refusal_reasons.",
        object(vec![("limit", limit(50)), ("detailed", detailed())]),
        Ann::Read,
        |c, a| async move {
            let qs = Qs::new().add("limit", a.get("limit")).build();
            let data = c.client.get(&format!("/api/v1/turned-down{qs}")).await?;
            summarize_in(&data, "releases", summarize_release, a.bool("detailed") == Some(true))
        },
    );

    r.tool(
        "remove_turned_down",
        "Take a release off the Turned down list so it can be picked again.",
        object(vec![("id", release_id("list_turned_down"))]),
        Ann::Delete,
        |c, a| async move {
            c.client
                .delete(&format!("/api/v1/turned-down/{}", a.js("id")), None)
                .await
        },
    );

    r.tool(
        "list_needs_decision",
        "List items waiting on Needs a decision, where the automatic flow stopped: slot_id (for decide_needs_decision), title, why, reason, last release and download, retry_at.",
        object(vec![("detailed", boolean().optional().describe("Raw items (large)"))]),
        Ann::Read,
        |c, a| async move {
            let data = c.client.get("/api/v1/needs-decision").await?;
            summarize_in(&data, "items", summarize_decision, a.bool("detailed") == Some(true))
        },
    );

    r.tool(
        "decide_needs_decision",
        "Answer one Needs a decision item. search: search again. turn_down: turn down the last download's release, then search again. stop: stop looking (Keep up to date turns off for it). import: import a movie's single finished video (replace true if it has a file); shows and packs use import_files_by_hand.",
        object(vec![
            ("id", id_arg("slot_id from list_needs_decision (not a download id)")),
            ("action", string_enum(&["search", "turn_down", "stop", "import"]).describe("What to do")),
            ("pack", boolean().optional().describe("Act on every Slot of the same download")),
            ("replace", boolean().optional().describe("import: replace the existing file")),
        ]),
        Ann::Write,
        |c, a| async move {
            let body = body_of(&a, &["action", "pack", "replace"]);
            c.client
                .post(&format!("/api/v1/needs-decision/{}/decide", a.js("id")), Some(&body))
                .await
        },
    );
}

const NONE: i32 = i32::MAX;
const MAX_TIME: f64 = 8.64e15;

#[derive(Clone, Copy, PartialEq)]
enum Kw {
    Plain,
    Month,
    Zone,
    Separator,
    AmPm,
}

#[derive(Clone, Copy, PartialEq)]
enum Tok {
    Invalid,
    Unknown,
    Space,
    Num(i32, i32),
    Sym(char),
    End,
    Word(Kw, i32, i32),
}

const WORDS: [([u8; 3], Kw, i32); 27] = [
    (*b"jan", Kw::Month, 1),
    (*b"feb", Kw::Month, 2),
    (*b"mar", Kw::Month, 3),
    (*b"apr", Kw::Month, 4),
    (*b"may", Kw::Month, 5),
    (*b"jun", Kw::Month, 6),
    (*b"jul", Kw::Month, 7),
    (*b"aug", Kw::Month, 8),
    (*b"sep", Kw::Month, 9),
    (*b"oct", Kw::Month, 10),
    (*b"nov", Kw::Month, 11),
    (*b"dec", Kw::Month, 12),
    (*b"am\0", Kw::AmPm, 0),
    (*b"pm\0", Kw::AmPm, 12),
    (*b"ut\0", Kw::Zone, 0),
    (*b"utc", Kw::Zone, 0),
    (*b"z\0\0", Kw::Zone, 0),
    (*b"gmt", Kw::Zone, 0),
    (*b"cdt", Kw::Zone, -5),
    (*b"cst", Kw::Zone, -6),
    (*b"edt", Kw::Zone, -4),
    (*b"est", Kw::Zone, -5),
    (*b"mdt", Kw::Zone, -6),
    (*b"mst", Kw::Zone, -7),
    (*b"pdt", Kw::Zone, -7),
    (*b"pst", Kw::Zone, -8),
    (*b"t\0\0", Kw::Separator, 0),
];

impl Tok {
    fn num(self) -> i32 {
        match self {
            Tok::Num(n, _) => n,
            _ => 0,
        }
    }

    fn fixed(self, len: i32) -> bool {
        matches!(self, Tok::Num(_, l) if l == len)
    }

    fn is_num(self) -> bool {
        matches!(self, Tok::Num(..))
    }

    fn sign(self) -> Option<i32> {
        match self {
            Tok::Sym('+') => Some(1),
            Tok::Sym('-') => Some(-1),
            _ => None,
        }
    }

    fn is_z(self) -> bool {
        matches!(self, Tok::Word(Kw::Zone, 0, 1))
    }
}

struct Reader<'a> {
    units: &'a [u16],
    index: usize,
    ch: u16,
}

fn is_space(c: u16) -> bool {
    matches!(
        c,
        0x09 | 0x0b | 0x0c | 0x20 | 0xa0 | 0x1680 | 0x2000
            ..=0x200a | 0x202f | 0x205f | 0x3000 | 0xfeff
    )
}

fn is_space_or_line(c: u16) -> bool {
    is_space(c) || matches!(c, 0x0a | 0x0d | 0x2028 | 0x2029)
}

impl Reader<'_> {
    fn next(&mut self) {
        self.ch = self.units.get(self.index).copied().unwrap_or(0);
        self.index += 1;
    }

    fn digit(&self) -> bool {
        (b'0' as u16..=b'9' as u16).contains(&self.ch)
    }

    fn numeral(&mut self) -> i32 {
        let mut n = 0;
        let mut i = 0;
        while self.ch == b'0' as u16 {
            self.next();
        }
        while self.digit() {
            if i < 9 {
                n = n * 10 + (self.ch - b'0' as u16) as i32;
            }
            i += 1;
            self.next();
        }
        n
    }

    fn scan(&mut self) -> Tok {
        let start = self.index;
        if self.ch == 0 {
            return Tok::End;
        }
        if self.digit() {
            let n = self.numeral();
            return Tok::Num(n, (self.index - start) as i32);
        }
        for c in [':', '-', '+', '.', ')'] {
            if self.ch == c as u16 {
                self.next();
                return Tok::Sym(c);
            }
        }
        if self.ch >= b'A' as u16 && !is_space(self.ch) {
            let mut prefix = [0u16; 3];
            let mut len = 0;
            while self.ch >= b'A' as u16 && !is_space(self.ch) {
                if len < 3 {
                    prefix[len] = self.ch | 0x20;
                }
                self.next();
                len += 1;
            }
            let found = WORDS.iter().find(|(word, kind, _)| {
                word.iter().zip(prefix).all(|(a, b)| *a as u16 == b)
                    && (len <= 3 || *kind == Kw::Month)
            });
            return match found {
                Some((_, kind, value)) => Tok::Word(*kind, *value, len as i32),
                None => Tok::Word(Kw::Plain, 0, len as i32),
            };
        }
        if is_space_or_line(self.ch) {
            self.next();
            return Tok::Space;
        }
        if self.ch == b'(' as u16 {
            let mut balance = 0;
            loop {
                if self.ch == b')' as u16 {
                    balance -= 1;
                } else if self.ch == b'(' as u16 {
                    balance += 1;
                }
                self.next();
                if balance <= 0 || self.ch == 0 {
                    break;
                }
            }
            return Tok::Unknown;
        }
        self.next();
        Tok::Unknown
    }
}

struct Scanner<'a> {
    reader: Reader<'a>,
    ahead: Tok,
}

impl<'a> Scanner<'a> {
    fn new(units: &'a [u16]) -> Self {
        let mut reader = Reader {
            units,
            index: 0,
            ch: 0,
        };
        reader.next();
        let ahead = reader.scan();
        Scanner { reader, ahead }
    }

    fn take(&mut self) -> Tok {
        let token = self.ahead;
        self.ahead = self.reader.scan();
        token
    }

    fn peek(&self) -> Tok {
        self.ahead
    }

    fn skip(&mut self, symbol: char) -> bool {
        if self.ahead == Tok::Sym(symbol) {
            self.ahead = self.reader.scan();
            true
        } else {
            false
        }
    }
}

fn is_month(x: i32) -> bool {
    (1..=12).contains(&x)
}

fn is_day(x: i32) -> bool {
    (1..=31).contains(&x)
}

fn is_hour(x: i32) -> bool {
    (0..=23).contains(&x)
}

fn is_minute(x: i32) -> bool {
    (0..=59).contains(&x)
}

fn millis(n: i32, len: i32) -> i32 {
    match len {
        1 => n * 100,
        2 => n * 10,
        _ if len > 3 => {
            let mut factor = 1;
            let mut left = len.min(9);
            while left > 3 {
                factor *= 10;
                left -= 1;
            }
            n / factor
        }
        _ => n,
    }
}

struct Zone {
    sign: i32,
    hour: i32,
    minute: i32,
}

impl Zone {
    fn set(&mut self, hours: i32) {
        self.sign = if hours < 0 { -1 } else { 1 };
        self.hour = hours * self.sign;
        self.minute = 0;
    }

    fn expecting(&self, n: i32) -> bool {
        self.hour != NONE && self.minute == NONE && is_minute(n)
    }

    fn utc(&self) -> bool {
        self.hour == 0 && self.minute == 0
    }

    fn write(&mut self) -> Option<Option<i32>> {
        if self.sign == NONE {
            return Some(None);
        }
        if self.hour == NONE {
            self.hour = 0;
        }
        if self.minute == NONE {
            self.minute = 0;
        }
        let total = (self.hour as u32)
            .wrapping_mul(3600)
            .wrapping_add((self.minute as u32).wrapping_mul(60));
        if total > i32::MAX as u32 {
            return None;
        }
        let total = total as i32;
        Some(Some(if self.sign < 0 { -total } else { total }))
    }
}

struct Clock {
    parts: [i32; 4],
    len: usize,
    offset: i32,
}

impl Clock {
    fn empty(&self) -> bool {
        self.len == 0
    }

    fn expecting(&self, n: i32) -> bool {
        (self.len == 1 && is_minute(n))
            || (self.len == 2 && is_minute(n))
            || (self.len == 3 && (0..=999).contains(&n))
    }

    fn add(&mut self, n: i32) -> bool {
        if self.len < 4 {
            self.parts[self.len] = n;
            self.len += 1;
            true
        } else {
            false
        }
    }

    fn finish(&mut self, n: i32) -> bool {
        if !self.add(n) {
            return false;
        }
        while self.len < 4 {
            self.parts[self.len] = 0;
            self.len += 1;
        }
        true
    }

    fn write(&mut self) -> Option<[i32; 4]> {
        while self.len < 4 {
            self.parts[self.len] = 0;
            self.len += 1;
        }
        let [mut hour, minute, second, ms] = self.parts;
        if self.offset != NONE {
            if !(0..=12).contains(&hour) {
                return None;
            }
            hour %= 12;
            hour += self.offset;
        }
        let valid =
            is_hour(hour) && is_minute(minute) && is_minute(second) && (0..=999).contains(&ms);
        if !valid && (hour != 24 || minute != 0 || second != 0 || ms != 0) {
            return None;
        }
        Some([hour, minute, second, ms])
    }
}

struct Calendar {
    parts: [i32; 3],
    len: usize,
    month: i32,
    iso: bool,
}

impl Calendar {
    fn add(&mut self, n: i32) -> bool {
        if self.len < 3 {
            self.parts[self.len] = n;
            self.len += 1;
            true
        } else {
            false
        }
    }

    fn write(&mut self) -> Option<[i32; 3]> {
        if self.len < 1 {
            return None;
        }
        while self.len < 3 {
            self.parts[self.len] = 1;
            self.len += 1;
        }
        let [a, b, c] = self.parts;
        let (mut year, month, day);
        if self.month == NONE {
            if self.iso || !is_day(a) {
                (year, month, day) = (a, b, c);
            } else {
                (year, month, day) = (c, a, b);
            }
        } else if !is_day(a) {
            (year, month, day) = (a, self.month, b);
        } else {
            (year, month, day) = (b, self.month, a);
        }
        if !self.iso {
            if (0..=49).contains(&year) {
                year += 2000;
            } else if (50..=99).contains(&year) {
                year += 1900;
            }
        }
        if !is_month(month) || !is_day(day) {
            return None;
        }
        Some([year, month - 1, day])
    }
}

fn parse_iso(sc: &mut Scanner, day: &mut Calendar, time: &mut Clock, zone: &mut Zone) -> Tok {
    if let Some(sign) = sc.peek().sign() {
        let token = sc.take();
        if !sc.peek().fixed(6) {
            return token;
        }
        let year = sc.take().num();
        if sign < 0 && year == 0 {
            return token;
        }
        day.add(sign * year);
    } else if sc.peek().fixed(4) {
        day.add(sc.take().num());
    } else {
        return sc.take();
    }
    if sc.skip('-') {
        if !sc.peek().fixed(2) || !is_month(sc.peek().num()) {
            return sc.take();
        }
        day.add(sc.take().num());
        if sc.skip('-') {
            if !sc.peek().fixed(2) || !is_day(sc.peek().num()) {
                return sc.take();
            }
            day.add(sc.take().num());
        }
    }
    if !matches!(sc.peek(), Tok::Word(Kw::Separator, ..)) {
        if sc.peek() != Tok::End {
            return sc.take();
        }
    } else {
        sc.take();
        if !sc.peek().fixed(2) || !(0..=24).contains(&sc.peek().num()) {
            return Tok::Invalid;
        }
        let midnight = sc.peek().num() == 24;
        time.add(sc.take().num());
        if !sc.skip(':') {
            return Tok::Invalid;
        }
        if !sc.peek().fixed(2) || !is_minute(sc.peek().num()) || (midnight && sc.peek().num() > 0) {
            return Tok::Invalid;
        }
        time.add(sc.take().num());
        if sc.skip(':') {
            if !sc.peek().fixed(2)
                || !is_minute(sc.peek().num())
                || (midnight && sc.peek().num() > 0)
            {
                return Tok::Invalid;
            }
            time.add(sc.take().num());
            if sc.skip('.') {
                if !sc.peek().is_num() || (midnight && sc.peek().num() > 0) {
                    return Tok::Invalid;
                }
                let Tok::Num(n, len) = sc.take() else {
                    return Tok::Invalid;
                };
                time.add(millis(n, len));
            }
        }
        if sc.peek().is_z() {
            sc.take();
            zone.set(0);
        } else if let Some(sign) = sc.peek().sign() {
            sc.take();
            zone.sign = sign;
            if sc.peek().fixed(4) {
                let n = sc.take().num();
                if !is_hour(n / 100) || !is_minute(n % 100) {
                    return Tok::Invalid;
                }
                zone.hour = n / 100;
                zone.minute = n % 100;
            } else {
                if !sc.peek().fixed(2) || !is_hour(sc.peek().num()) {
                    return Tok::Invalid;
                }
                zone.hour = sc.take().num();
                if !sc.skip(':') {
                    return Tok::Invalid;
                }
                if !sc.peek().fixed(2) || !is_minute(sc.peek().num()) {
                    return Tok::Invalid;
                }
                zone.minute = sc.take().num();
            }
        }
        if sc.peek() != Tok::End {
            return Tok::Invalid;
        }
    }
    if zone.hour == NONE && time.empty() {
        zone.set(0);
    }
    day.iso = true;
    Tok::End
}

fn parse_parts(units: &[u16]) -> Option<([i32; 3], [i32; 4], Option<i32>)> {
    let mut sc = Scanner::new(units);
    let mut zone = Zone {
        sign: NONE,
        hour: NONE,
        minute: NONE,
    };
    let mut time = Clock {
        parts: [0; 4],
        len: 0,
        offset: NONE,
    };
    let mut day = Calendar {
        parts: [0; 3],
        len: 0,
        month: NONE,
        iso: false,
    };
    let mut token = parse_iso(&mut sc, &mut day, &mut time, &mut zone);
    if token == Tok::Invalid {
        return None;
    }
    let mut seen_number = day.len > 0;
    while token != Tok::End {
        if let Tok::Num(n, _) = token {
            seen_number = true;
            if sc.skip(':') {
                if sc.skip(':') {
                    if !time.empty() {
                        return None;
                    }
                    time.add(n);
                    time.add(0);
                } else {
                    if !time.add(n) {
                        return None;
                    }
                    if sc.peek() == Tok::Sym('.') {
                        sc.take();
                    }
                }
            } else if sc.skip('.') && time.expecting(n) {
                time.add(n);
                let Tok::Num(m, len) = sc.peek() else {
                    return None;
                };
                sc.take();
                time.finish(millis(m, len));
            } else if zone.expecting(n) {
                zone.minute = n;
            } else if time.expecting(n) {
                time.finish(n);
                let next = sc.peek();
                if !(next == Tok::End || next == Tok::Space || next.is_z() || next.sign().is_some())
                {
                    return None;
                }
            } else {
                if !day.add(n) {
                    return None;
                }
                sc.skip('-');
            }
        } else if let Tok::Word(kind, value, _) = token {
            if kind == Kw::AmPm && !time.empty() {
                time.offset = value;
            } else if kind == Kw::Month {
                day.month = value;
                sc.skip('-');
            } else if kind == Kw::Zone && seen_number {
                zone.set(value);
            } else {
                if seen_number {
                    return None;
                }
                if sc.peek().is_num() {
                    return None;
                }
            }
        } else if token.sign().is_some() && (zone.utc() || !time.empty()) {
            zone.sign = token.sign().unwrap_or(1);
            let mut n = 0;
            let mut len = 0;
            if let Tok::Num(value, length) = sc.peek() {
                sc.take();
                n = value;
                len = length;
            }
            seen_number = true;
            if sc.peek() == Tok::Sym(':') {
                zone.hour = n;
                zone.minute = NONE;
            } else if len == 1 || len == 2 {
                zone.hour = n;
                zone.minute = 0;
            } else if len == 3 || len == 4 {
                zone.hour = n / 100;
                zone.minute = n % 100;
            } else {
                return None;
            }
        } else if (token.sign().is_some() || token == Tok::Sym(')')) && seen_number {
            return None;
        }
        token = sc.take();
    }
    let date = day.write()?;
    let clock = time.write()?;
    let offset = zone.write()?;
    Some((date, clock, offset))
}

fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let y = if month <= 2 { year - 1 } else { year };
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400);
    let doy = (153 * (month + if month > 2 { -3 } else { 9 }) + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

fn date_parse(text: &str) -> f64 {
    let units: Vec<u16> = text.encode_utf16().collect();
    let Some(([year, month, day], [hour, minute, second, ms], offset)) = parse_parts(&units) else {
        return f64::NAN;
    };
    if !(-1_000_000..=1_000_000).contains(&year) {
        return f64::NAN;
    }
    let days = days_from_civil(year as i64, month as i64 + 1, 1) + day as i64 - 1;
    let time =
        hour as f64 * 3_600_000.0 + minute as f64 * 60_000.0 + second as f64 * 1000.0 + ms as f64;
    let mut date = days as f64 * 86_400_000.0 + time;
    if let Some(seconds) = offset {
        date -= seconds as f64 * 1000.0;
    }
    if (-MAX_TIME..=MAX_TIME).contains(&date) {
        date + 0.0
    } else {
        f64::NAN
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_dates_like_v8() {
        let valid = [
            ("2026-01-08", 1767830400000.0),
            ("2026-01", 1767225600000.0),
            ("2026", 1767225600000.0),
            ("2026-01-08T00:00Z", 1767830400000.0),
            ("2026-01-08T00:00:00Z", 1767830400000.0),
            ("2026-01-08T12:34:56.789Z", 1767875696789.0),
            ("2026-01-08T12:34:56.7Z", 1767875696700.0),
            ("2026-01-08T12:34:56.123456789Z", 1767875696123.0),
            ("2026-01-08T12:34:56.9999999999Z", 1767875696999.0),
            ("2026-01-08T12:34:56+02:00", 1767868496000.0),
            ("2026-01-08T12:34:56-05:30", 1767895496000.0),
            ("2026-01-08T12:34:56+0530", 1767855896000.0),
            ("2026-01-08t12:34:56z", 1767875696000.0),
            ("2026-01-08T24:00:00Z", 1767916800000.0),
            ("2026-01-08T24:00:00.000+01:00", 1767913200000.0),
            ("2026-02-31", 1772496000000.0),
            ("2026-04-31T00:00:00Z", 1777593600000.0),
            ("2024-02-29T00:00:00Z", 1709164800000.0),
            ("2023-02-29T00:00:00Z", 1677628800000.0),
            ("0000-01-01T00:00:00Z", -62167219200000.0),
            ("9999-12-31T23:59:59.999Z", 253402300799999.0),
            ("+010000-01-01T00:00:00Z", 253402300800000.0),
            ("-000001-01-01T00:00:00Z", -62198755200000.0),
            ("+275760-09-13T00:00:00.000Z", 8640000000000000.0),
            ("-271821-04-20T00:00:00.000Z", -8640000000000000.0),
            ("2006-01-02T15:04:05.999999999-07:00", 1136239445999.0),
            ("Thu, 08 Jan 2026 00:00:00 GMT", 1767830400000.0),
            (
                "Thu Jan 08 2026 00:00:00 GMT+0100 (Central European Standard Time)",
                1767826800000.0,
            ),
            ("Jan 8, 2026 12:00 PM GMT", 1767873600000.0),
            ("Jan 8, 2026 12:00 AM UTC", 1767830400000.0),
            ("8 January 2026 10:00 EST", 1767884400000.0),
            ("January 8, 2026 10:00:00.5 PDT", 1767891600500.0),
            ("1/2/2026 GMT", 1767312000000.0),
            ("12/31/2026 00:00 GMT", 1798675200000.0),
            ("2026/01/08 10:00 GMT", 1767866400000.0),
            ("Jan 5 GMT", 978652800000.0),
            ("Jan 1 99 GMT", 915148800000.0),
            ("Jan 1 49 GMT", 2493072000000.0),
            ("Jan 1 2000 GMT+0130", 946679400000.0),
            ("Jan 1 2000 GMT+1:30", 946679400000.0),
            ("Jan 1 2000 10:00 GMT-8", 946749600000.0),
            ("2026-01-08 10:00:00 GMT", 1767866400000.0),
            ("2026-01-08 10:00:00 +0200", 1767859200000.0),
            ("2026-01-08 10:00:00 UTC (comment)", 1767866400000.0),
            ("(c) Jan 8 2026 GMT", 1767830400000.0),
            ("10:30 UTC Jan 8 2026", 1767868200000.0),
            ("foo 2026-01-08Z", 1767830400000.0),
            ("2026-01-08\u{0}garbage", 1767830400000.0),
            ("2026-01-08T00:00:00Z\u{0}", 1767830400000.0),
            ("2026-01-08 Z", 1767830400000.0),
            ("2026-01-08 ", 1767830400000.0),
            (" 2026-01-08Z", 1767830400000.0),
            ("Jan 8 2026 \u{3000}GMT", 1767830400000.0),
        ];
        for (text, expected) in valid {
            assert_eq!(date_parse(text), expected, "{text:?}");
        }
    }

    #[test]
    fn rejects_dates_v8_rejects() {
        let invalid = [
            "",
            "  ",
            "now",
            "2026-13-01",
            "2026-01-32",
            "2026-00-10",
            "2026-01-00",
            "2026-01-08T25:00Z",
            "2026-01-08T24:00:01Z",
            "2026-01-08T24:01Z",
            "2026-01-08T12:60Z",
            "2026-01-08T12:00:60Z",
            "2026-01-08T12:00:00+24:00",
            "2026-01-08T12:00:00+01:60",
            "2026-01-08T12",
            "2026-01-08T",
            "2026-01-08T12:00:00.",
            "2026-01-08T12:00:00ZZ",
            "2026-01-08T12:00:00 Z extra",
            "+275760-09-13T00:00:00.001Z",
            "-271821-04-19T23:59:59.999Z",
            "-000000-01-01T00:00:00Z",
            "1 Jan 1000001 GMT",
            "Jan 1 2000 GMT+99999",
            "Jan 8, 2026 13:00 PM GMT",
            "2026-01-08)",
            "٢٠٢٦-٠١-٠٨",
            "+275760-09-12T23:59:59.999-00:01",
            "\u{0}2026-01-08",
            "2026-01-08T00:00:00\tZ",
        ];
        for text in invalid {
            assert!(date_parse(text).is_nan(), "{text:?}");
        }
    }

    #[test]
    fn rounds_ages_to_a_tenth_of_a_day_like_math_round() {
        let rows = [
            ("2026-01-08T00:00:00Z", "2026-01-11T12:00:00Z", Some(3.5)),
            ("2026-01-08T00:00:00Z", "2026-01-08T06:00:00Z", Some(0.3)),
            ("2026-01-08T06:00:00Z", "2026-01-08T00:00:00Z", Some(-0.2)),
            ("2026-01-08T00:00:00Z", "2026-01-08T00:00:00Z", Some(0.0)),
            ("2026-01-08T00:00:00Z", "2026-01-08T03:36:00Z", Some(0.2)),
            ("2026-01-08T00:00:00Z", "2026-01-08T01:12:00Z", Some(0.1)),
            (
                "2026-01-08T00:00:00Z",
                "2026-01-08T01:11:59.999Z",
                Some(0.0),
            ),
            ("2026-01-08T01:12:00Z", "2026-01-08T00:00:00Z", Some(0.0)),
            (
                "2026-01-08T00:00:00Z",
                "2026-01-08T00:00:00.001Z",
                Some(0.0),
            ),
            ("2026-01-09T00:00:00Z", "2026-01-08T00:00:00Z", Some(-1.0)),
            (
                "2026-01-08T00:00:00.123456789Z",
                "2026-01-08T10:00:00Z",
                Some(0.4),
            ),
            ("1970-01-01", "2026-12-06T12:00:00Z", Some(20793.5)),
            ("2026-01-08", "2026-01-08", Some(0.0)),
            ("not a date", "2026-01-08", None),
        ];
        for (published, now, expected) in rows {
            let age = age_days_at(Some(&json!(published)), date_parse(now));
            assert_eq!(
                age.map(|v| v.as_f64().unwrap()),
                expected,
                "{published} {now}"
            );
        }
        for other in [
            json!(5),
            json!(null),
            json!(true),
            json!(["2026-01-08"]),
            json!({}),
        ] {
            assert!(age_days_at(Some(&other), 0.0).is_none());
        }
        assert!(age_days_at(None, 0.0).is_none());
    }

    #[test]
    fn rounds_half_up_and_keeps_the_sign_of_zero() {
        assert_eq!(js_round(0.49999999999999994), 0.0);
        assert_eq!(js_round(2.5), 3.0);
        assert_eq!(js_round(-2.5), -2.0);
        assert_eq!(js_round(-0.5), 0.0);
        assert!(js_round(-0.2).is_sign_negative());
        assert_eq!(js_round(1e300), 1e300);
        assert!(js_round(f64::NAN).is_nan());
    }

    #[test]
    fn prints_a_negative_zero_age_as_zero() {
        let age = age_days_at(
            Some(&json!("2026-01-08T00:00:00.001Z")),
            date_parse("2026-01-08T00:00:00Z"),
        );
        assert_eq!(crate::js::stringify(&age.unwrap()), "0");
    }
}
