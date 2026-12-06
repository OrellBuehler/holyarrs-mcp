use crate::error::{Error, Result};
use crate::js::{form_encode, normalize, stringify, to_js_string};
use crate::jsonparse;
use serde_json::{json, Map, Value};

#[derive(Default)]
pub struct Qs(Vec<(String, String)>);

impl Qs {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn add(mut self, key: &str, value: Option<&Value>) -> Self {
        match value {
            None | Some(Value::Null) => {}
            Some(Value::Array(items)) => {
                for item in items {
                    if !item.is_null() {
                        self.0.push((key.to_string(), to_js_string(item)));
                    }
                }
            }
            Some(other) => self.0.push((key.to_string(), to_js_string(other))),
        }
        self
    }

    pub fn set(self, key: &str, value: impl Into<Value>) -> Self {
        let value = value.into();
        self.add(key, Some(&value))
    }

    pub fn build(&self) -> String {
        if self.0.is_empty() {
            return String::new();
        }
        let pairs: Vec<String> = self
            .0
            .iter()
            .map(|(k, v)| format!("{}={}", form_encode(k), form_encode(v)))
            .collect();
        format!("?{}", pairs.join("&"))
    }
}

pub fn spread(value: &Value) -> Map<String, Value> {
    match value {
        Value::Object(m) => m.clone(),
        Value::Array(items) => items
            .iter()
            .enumerate()
            .map(|(i, v)| (i.to_string(), v.clone()))
            .collect(),
        Value::String(s) => s
            .chars()
            .enumerate()
            .map(|(i, c)| (i.to_string(), Value::String(c.to_string())))
            .collect(),
        _ => Map::new(),
    }
}

pub fn prune(entries: Vec<(&str, Option<Value>)>) -> Map<String, Value> {
    entries
        .into_iter()
        .filter_map(|(k, v)| v.map(|v| (k.to_string(), v)))
        .collect()
}

pub fn prop<'a>(value: &'a Value, key: &str) -> Option<&'a Value> {
    match value {
        Value::Object(m) => m.get(key),
        _ => None,
    }
}

pub fn read<'a>(value: &'a Value, key: &str) -> Result<Option<&'a Value>> {
    match value {
        Value::Null => Err(Error::named(
            "TypeError",
            format!("Cannot read properties of null (reading '{key}')"),
        )),
        other => Ok(prop(other, key)),
    }
}

pub fn chain<'a>(value: &'a Value, keys: &[&str]) -> Option<&'a Value> {
    let mut cur = value;
    for (i, key) in keys.iter().enumerate() {
        if i > 0 && cur.is_null() {
            return None;
        }
        cur = prop(cur, key)?;
    }
    Some(cur)
}

pub fn items<'a>(value: &'a Value, expr: &str, method: &str) -> Result<&'a Vec<Value>> {
    match value {
        Value::Array(a) => Ok(a),
        Value::Null => Err(Error::named(
            "TypeError",
            format!("Cannot read properties of null (reading '{method}')"),
        )),
        _ => Err(Error::named(
            "TypeError",
            format!("{expr}.{method} is not a function"),
        )),
    }
}

pub fn length(value: &Value) -> Result<Option<Value>> {
    match value {
        Value::Array(a) => Ok(Some(json!(a.len()))),
        Value::String(s) => Ok(Some(json!(crate::js::utf16_len(s)))),
        Value::Object(m) => Ok(m.get("length").cloned()),
        Value::Null => Err(Error::named(
            "TypeError",
            "Cannot read properties of null (reading 'length')",
        )),
        _ => Ok(None),
    }
}

pub fn with_count(value: &Value, key: &str) -> Result<Value> {
    let mut out = Map::new();
    if let Some(n) = length(value)? {
        out.insert("count".into(), n);
    }
    out.insert(key.into(), value.clone());
    Ok(Value::Object(out))
}

pub fn pick(value: &Value, keys: &[&str]) -> Map<String, Value> {
    match value {
        Value::Object(m) => keys
            .iter()
            .filter_map(|k| m.get(*k).map(|v| (k.to_string(), v.clone())))
            .collect(),
        _ => Map::new(),
    }
}

pub fn rows(value: Option<&Value>) -> Vec<&Value> {
    match value {
        Some(Value::Array(a)) => a.iter().collect(),
        _ => Vec::new(),
    }
}

pub fn summarize_in(
    data: &Value,
    key: &str,
    f: impl Fn(&Value) -> Result<Value>,
    detailed: bool,
) -> Result<Value> {
    if detailed {
        return Ok(data.clone());
    }
    let Value::Object(map) = data else {
        return Ok(data.clone());
    };
    let Some(Value::Array(list)) = map.get(key) else {
        return Ok(data.clone());
    };
    let mut mapped = Vec::with_capacity(list.len());
    for item in list {
        mapped.push(f(item)?);
    }
    let mut out = map.clone();
    out.insert(key.to_string(), Value::Array(mapped));
    Ok(Value::Object(out))
}

pub fn error_text(body: &str) -> String {
    let Ok(parsed) = jsonparse::parse(body) else {
        return body.to_string();
    };
    let Value::Object(map) = normalize(&parsed) else {
        return body.to_string();
    };
    let Some(Value::String(error)) = map.get("error") else {
        return body.to_string();
    };
    let mut rest = map.clone();
    rest.shift_remove("error");
    if rest.is_empty() {
        error.clone()
    } else {
        format!("{} {}", error, stringify(&Value::Object(rest)))
    }
}

pub fn strict_equal(a: Option<&Value>, b: Option<&Value>) -> bool {
    match (a, b) {
        (None, None) => true,
        (Some(Value::Null), Some(Value::Null)) => true,
        (Some(Value::Bool(x)), Some(Value::Bool(y))) => x == y,
        (Some(Value::String(x)), Some(Value::String(y))) => x == y,
        (Some(Value::Number(x)), Some(Value::Number(y))) => x.as_f64() == y.as_f64(),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn qs_skips_empty_values_and_repeats_arrays() {
        assert_eq!(Qs::new().build(), "");
        assert_eq!(
            Qs::new()
                .add("a", None)
                .add("b", Some(&Value::Null))
                .set("c", 1)
                .add("d", Some(&json!([2, null, 3])))
                .set("e", "x y")
                .build(),
            "?c=1&d=2&d=3&e=x+y"
        );
    }

    #[test]
    fn pick_keeps_only_the_named_keys_that_are_set() {
        assert_eq!(
            Value::Object(pick(
                &json!({"a": 1, "c": 3, "n": null}),
                &["a", "b", "z", "n"]
            )),
            json!({"a": 1, "n": null})
        );
        assert_eq!(Value::Object(pick(&Value::Null, &["a"])), json!({}));
        assert_eq!(Value::Object(pick(&json!([1]), &["a"])), json!({}));
    }

    #[test]
    fn summarize_in_maps_the_list_under_a_key_unless_detailed() {
        let data = json!({"titles": [{"id": 1, "overview": "long"}], "total": 1});
        let f = |t: &Value| Ok(Value::Object(pick(t, &["id"])));
        assert_eq!(
            summarize_in(&data, "titles", f, false).unwrap(),
            json!({"titles": [{"id": 1}], "total": 1})
        );
        assert_eq!(summarize_in(&data, "titles", f, true).unwrap(), data);
        assert_eq!(
            summarize_in(&json!({"other": 1}), "titles", f, false).unwrap(),
            json!({"other": 1})
        );
        assert_eq!(
            summarize_in(&json!("x"), "titles", f, false).unwrap(),
            json!("x")
        );
    }

    #[test]
    fn error_text_unwraps_the_error_field_and_keeps_extra_fields() {
        assert_eq!(error_text(r#"{"error":"no"}"#), "no");
        assert_eq!(
            error_text(r#"{"error":"no","needs_force":true,"n":1.0}"#),
            r#"no {"needs_force":true,"n":1}"#
        );
        assert_eq!(error_text("404 page not found"), "404 page not found");
        assert_eq!(error_text(r#"{"error":5}"#), r#"{"error":5}"#);
        assert_eq!(error_text("[1]"), "[1]");
        assert_eq!(error_text("null"), "null");
    }
}
