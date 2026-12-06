use crate::error::Result;
use crate::holyarrs::client::HolyArrsClient;
use crate::js;
use crate::schema::S;
use serde_json::{Map, Value};
use std::collections::HashMap;
use std::future::Future;
use std::ops::Deref;
use std::pin::Pin;
use std::sync::Arc;

pub struct CtxInner {
    pub client: HolyArrsClient,
}

#[derive(Clone)]
pub struct Ctx(Arc<CtxInner>);

impl Ctx {
    pub fn new(inner: CtxInner) -> Self {
        Self(Arc::new(inner))
    }
}

impl Deref for Ctx {
    type Target = CtxInner;
    fn deref(&self) -> &CtxInner {
        &self.0
    }
}

#[derive(Clone, Debug, Default)]
pub struct Args(pub Map<String, Value>);

impl Args {
    pub fn get(&self, key: &str) -> Option<&Value> {
        self.0.get(key)
    }

    pub fn has(&self, key: &str) -> bool {
        self.0.contains_key(key)
    }

    pub fn str(&self, key: &str) -> Option<&str> {
        self.0.get(key).and_then(Value::as_str)
    }

    pub fn req(&self, key: &str) -> &str {
        self.str(key).unwrap_or("")
    }

    pub fn bool(&self, key: &str) -> Option<bool> {
        self.0.get(key).and_then(Value::as_bool)
    }

    pub fn record(&self, key: &str) -> Map<String, Value> {
        match self.0.get(key) {
            Some(Value::Object(m)) => m.clone(),
            _ => Map::new(),
        }
    }

    pub fn js(&self, key: &str) -> String {
        match self.0.get(key) {
            Some(v) => crate::js::to_js_string(v),
            None => "undefined".into(),
        }
    }

    pub fn without(&self, keys: &[&str]) -> Map<String, Value> {
        self.0
            .iter()
            .filter(|(k, _)| !keys.contains(&k.as_str()))
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect()
    }

    pub fn value(&self, key: &str) -> Value {
        self.0.get(key).cloned().unwrap_or(Value::Null)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ann {
    Read,
    Write,
    Update,
    Delete,
    Destructive,
}

impl Ann {
    pub fn to_tool(self) -> rmcp::model::ToolAnnotations {
        let base = rmcp::model::ToolAnnotations::new();
        match self {
            Ann::Read => base.read_only(true),
            Ann::Write => base.read_only(false).destructive(false),
            Ann::Update => base.read_only(false).destructive(false).idempotent(true),
            Ann::Delete => base.read_only(false).destructive(true).idempotent(true),
            Ann::Destructive => base.read_only(false).destructive(true),
        }
    }
}

pub type Handler =
    Arc<dyn Fn(Ctx, Args) -> Pin<Box<dyn Future<Output = Result<Value>> + Send>> + Send + Sync>;

pub struct Entry {
    pub name: String,
    pub description: String,
    pub schema: S,
    pub ann: Ann,
    pub handler: Handler,
}

pub struct Outcome {
    pub text: String,
    pub is_error: bool,
}

pub struct Registry {
    pub ctx: Ctx,
    entries: Vec<Entry>,
    index: HashMap<String, usize>,
}

impl Registry {
    pub fn new(ctx: Ctx) -> Self {
        Self {
            ctx,
            entries: Vec::new(),
            index: HashMap::new(),
        }
    }

    pub fn tool<F, Fut>(
        &mut self,
        name: impl Into<String>,
        description: impl Into<String>,
        schema: S,
        ann: Ann,
        handler: F,
    ) where
        F: Fn(Ctx, Args) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<Value>> + Send + 'static,
    {
        let name = name.into();
        let handler: Handler = Arc::new(move |c, a| Box::pin(handler(c, a)));
        self.index.insert(name.clone(), self.entries.len());
        self.entries.push(Entry {
            name,
            description: description.into(),
            schema,
            ann,
            handler,
        });
    }

    pub fn entries(&self) -> &[Entry] {
        &self.entries
    }

    pub fn names(&self) -> Vec<&str> {
        self.entries.iter().map(|e| e.name.as_str()).collect()
    }

    pub fn entry(&self, name: &str) -> Option<&Entry> {
        self.index.get(name).map(|i| &self.entries[*i])
    }

    pub async fn call(&self, name: &str, arguments: Option<Map<String, Value>>) -> Outcome {
        let Some(entry) = self.entry(name) else {
            return Outcome {
                text: format!("MCP error -32602: Tool {name} not found"),
                is_error: true,
            };
        };
        let raw = Value::Object(arguments.unwrap_or_default());
        let parsed = match entry.schema.parse(Some(&raw)) {
            Ok(Value::Object(m)) => Args(m),
            Ok(_) => Args::default(),
            Err(msg) => {
                return Outcome {
                    text: format!(
                        "MCP error -32602: Input validation error: Invalid arguments for tool {name}: {msg}"
                    ),
                    is_error: true,
                }
            }
        };
        match (entry.handler)(self.ctx.clone(), parsed).await {
            Ok(v) => Outcome {
                text: match &v {
                    Value::String(s) => s.clone(),
                    other => js::stringify(other),
                },
                is_error: false,
            },
            Err(e) => Outcome {
                text: e.to_string(),
                is_error: true,
            },
        }
    }
}
