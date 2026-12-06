mod common;
use common::*;
use holyarrs_mcp::holyarrs::client::HolyArrsClient;
use serde_json::json;
use wiremock::matchers::any;
use wiremock::{Mock, MockServer, ResponseTemplate};

async fn setup() -> (MockServer, HolyArrsClient) {
    let server = MockServer::start().await;
    let client = HolyArrsClient::new(&server.uri(), "secret");
    (server, client)
}

#[tokio::test]
async fn sends_the_api_key_as_a_header_and_strips_trailing_slashes_from_the_base_url() {
    let server = MockServer::start().await;
    script(&server, vec![ok(json!({"version": "1.3.6"}))]).await;
    let client = HolyArrsClient::new(&format!("{}//", server.uri()), "secret");
    assert_eq!(
        client.get("/api/v1/app/about").await.unwrap(),
        json!({"version": "1.3.6"})
    );
    let req = &server.received_requests().await.unwrap()[0];
    assert_eq!(req.url.path(), "/api/v1/app/about");
    assert_eq!(req.headers.get("x-api-key").unwrap(), "secret");
    assert_eq!(req.headers.get("accept").unwrap(), "application/json");
    assert!(req.headers.get("content-type").is_none());
}

#[tokio::test]
async fn sends_json_bodies_with_a_content_type() {
    let (server, client) = setup().await;
    script(&server, vec![ok(json!({"id": 1}))]).await;
    client
        .post("/api/v1/titles", Some(&json!({"id": "tmdb:1"})))
        .await
        .unwrap();
    let req = &server.received_requests().await.unwrap()[0];
    assert_eq!(req.method.to_string(), "POST");
    assert_eq!(req.headers.get("content-type").unwrap(), "application/json");
    assert_eq!(req.body, br#"{"id":"tmdb:1"}"#);
}

#[tokio::test]
async fn posts_without_a_body_when_none_is_given() {
    let (server, client) = setup().await;
    script(&server, vec![ok(json!({}))]).await;
    client.post("/api/v1/titles/1/refresh", None).await.unwrap();
    let req = &server.received_requests().await.unwrap()[0];
    assert!(req.body.is_empty());
    assert!(req.headers.get("content-type").is_none());
}

#[tokio::test]
async fn turns_holyarrs_error_envelopes_into_readable_messages() {
    let (server, client) = setup().await;
    script(&server, vec![error(404, r#"{"error":"no such title"}"#)]).await;
    assert_eq!(
        client
            .get("/api/v1/titles/9")
            .await
            .unwrap_err()
            .to_string(),
        "Error: 404 Not Found: no such title"
    );
}

#[tokio::test]
async fn keeps_extra_error_fields_and_never_echoes_the_api_key() {
    let (server, client) = setup().await;
    script(
        &server,
        vec![error(
            409,
            r#"{"error":"needs force for secret","needs_force":true}"#,
        )],
    )
    .await;
    assert_eq!(
        client
            .post("/api/v1/releases/1/choose", None)
            .await
            .unwrap_err()
            .to_string(),
        r#"Error: 409 Conflict: needs force for [redacted] {"needs_force":true}"#
    );
}

#[tokio::test]
async fn passes_plain_text_errors_through() {
    let (server, client) = setup().await;
    script(&server, vec![error(404, "404 page not found")]).await;
    assert_eq!(
        client.get("/api/v1/nope").await.unwrap_err().to_string(),
        "Error: 404 Not Found: 404 page not found"
    );
}

#[tokio::test]
async fn reports_timeouts_with_the_configured_budget() {
    let (server, client) = setup().await;
    Mock::given(any())
        .respond_with(ResponseTemplate::new(200).set_delay(std::time::Duration::from_millis(500)))
        .mount(&server)
        .await;
    let client = client.with_timeout_ms(5);
    assert_eq!(
        client.get("/api/v1/titles").await.unwrap_err().to_string(),
        "Error: HolyArrs request timed out after 5ms"
    );
}

#[tokio::test]
async fn refuses_to_follow_redirects_so_the_api_key_stays_on_the_configured_host() {
    let (server, client) = setup().await;
    Mock::given(any())
        .respond_with(ResponseTemplate::new(302).insert_header("location", "http://127.0.0.1:1/x"))
        .mount(&server)
        .await;
    let message = "Error: HolyArrs answered with a redirect, which is not followed so the API key never leaves the configured host. Point HOLYARRS_URL at the final URL.";
    assert_eq!(
        client.get("/api/v1/titles").await.unwrap_err().to_string(),
        message
    );
    assert_eq!(
        client
            .post("/api/v1/titles", Some(&json!({"id": "x"})))
            .await
            .unwrap_err()
            .to_string(),
        message
    );
    assert_eq!(server.received_requests().await.unwrap().len(), 2);
}

#[tokio::test]
async fn returns_a_success_marker_for_204_and_empty_bodies_and_text_for_non_json() {
    let (server, client) = setup().await;
    script(
        &server,
        vec![
            Reply {
                status: 204,
                body: String::new(),
                content_type: None,
            },
            text(""),
            text("line one\nline two"),
        ],
    )
    .await;
    assert_eq!(
        client.delete("/api/v1/tags/1", None).await.unwrap(),
        json!({"success": true})
    );
    assert_eq!(
        client.post("/api/v1/x", None).await.unwrap(),
        json!({"success": true})
    );
    assert_eq!(
        client.get("/api/v1/logs/download").await.unwrap(),
        json!("line one\nline two")
    );
}

#[tokio::test]
async fn reports_json_syntax_errors_like_node() {
    let (server, client) = setup().await;
    script(
        &server,
        vec![Reply {
            status: 200,
            body: "{not json".into(),
            content_type: Some("application/json"),
        }],
    )
    .await;
    assert_eq!(
        client.get("/x").await.unwrap_err().to_string(),
        "SyntaxError: Expected property name or '}' in JSON at position 1 (line 1 column 2)"
    );
}

#[tokio::test]
async fn reports_connection_failures_as_fetch_failed() {
    let port = std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port();
    let client = HolyArrsClient::new(&format!("http://127.0.0.1:{port}"), "k");
    assert_eq!(
        client.get("/x").await.unwrap_err().to_string(),
        "TypeError: fetch failed"
    );
}
