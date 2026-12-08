#![allow(dead_code)]
use holyarrs_mcp::holyarrs::client::HolyArrsClient;
use holyarrs_mcp::registry::{Ctx, CtxInner, Outcome, Registry};
use serde_json::{json, Value};
use std::collections::VecDeque;
use std::sync::Mutex;
use wiremock::matchers::any;
use wiremock::{Mock, MockServer, Request, Respond, ResponseTemplate};

pub struct Reply {
    pub status: u16,
    pub body: String,
    pub content_type: Option<&'static str>,
}

pub struct Script(Mutex<VecDeque<Reply>>);

impl Respond for Script {
    fn respond(&self, _: &Request) -> ResponseTemplate {
        match self.0.lock().unwrap().pop_front() {
            Some(reply) => {
                let mut t = ResponseTemplate::new(reply.status);
                if let Some(ct) = reply.content_type {
                    t = t.insert_header("content-type", ct);
                }
                t.set_body_bytes(reply.body.into_bytes())
            }
            None => ResponseTemplate::new(599).set_body_string("unscripted request"),
        }
    }
}

pub fn ok(body: Value) -> Reply {
    Reply {
        status: 200,
        body: body.to_string(),
        content_type: Some("application/json"),
    }
}

pub fn text(body: &str) -> Reply {
    Reply {
        status: 200,
        body: body.to_string(),
        content_type: Some("text/plain"),
    }
}

pub fn error(status: u16, body: &str) -> Reply {
    Reply {
        status,
        body: body.to_string(),
        content_type: Some("application/json"),
    }
}

pub struct Env {
    pub server: MockServer,
    pub registry: Registry,
}

pub fn client_for(server: &MockServer) -> HolyArrsClient {
    HolyArrsClient::new(&server.uri(), "test-key")
}

pub fn ctx_for(server: &MockServer) -> Ctx {
    Ctx::new(CtxInner {
        client: client_for(server),
    })
}

pub async fn env(register: fn(&mut Registry)) -> Env {
    let server = MockServer::start().await;
    let mut registry = Registry::new(ctx_for(&server));
    register(&mut registry);
    Env { server, registry }
}

pub async fn script(server: &MockServer, replies: Vec<Reply>) {
    Mock::given(any())
        .respond_with(Script(Mutex::new(replies.into())))
        .mount(server)
        .await;
}

impl Env {
    pub async fn script(&self, replies: Vec<Reply>) {
        script(&self.server, replies).await;
    }

    pub async fn call(&self, name: &str, args: Value) -> Outcome {
        let Some(log) = std::env::var_os("HOLYARRS_ENDPOINT_LOG") else {
            return self.registry.call(name, args.as_object().cloned()).await;
        };
        let before = self.requests().await.len();
        let outcome = self.registry.call(name, args.as_object().cloned()).await;
        let mut lines = String::new();
        for r in &self.requests().await[before..] {
            let query = r.url.query().unwrap_or("");
            lines += &format!("{name}\t{}\t{}\t{query}\n", r.method, r.url.path());
        }
        append(&log, &lines);
        outcome
    }

    pub async fn requests(&self) -> Vec<Request> {
        self.server.received_requests().await.unwrap()
    }

    pub async fn url(&self, index: usize) -> String {
        let r = &self.requests().await[index];
        match r.url.query() {
            Some(q) => format!("{}?{q}", r.url.path()),
            None => r.url.path().to_string(),
        }
    }

    pub async fn method(&self, index: usize) -> String {
        self.requests().await[index].method.to_string()
    }

    pub async fn body(&self, index: usize) -> Option<Value> {
        let r = &self.requests().await[index];
        if r.body.is_empty() {
            None
        } else {
            Some(serde_json::from_slice(&r.body).unwrap())
        }
    }
}

fn append(log: &std::ffi::OsStr, lines: &str) {
    use std::io::Write;
    if let Some(dir) = std::path::Path::new(log).parent() {
        std::fs::create_dir_all(dir).unwrap();
    }
    std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(log)
        .unwrap()
        .write_all(lines.as_bytes())
        .unwrap();
}

pub fn log_tools(names: &[String]) {
    if let Some(log) = std::env::var_os("HOLYARRS_ENDPOINT_LOG") {
        let lines: String = names.iter().map(|n| format!("{n}\t\t\t\n")).collect();
        append(&log, &lines);
    }
}

pub fn parsed(outcome: &Outcome) -> Value {
    serde_json::from_str(&outcome.text).unwrap_or(json!(null))
}
