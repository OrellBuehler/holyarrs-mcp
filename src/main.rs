use holyarrs_mcp::config::Config;
use holyarrs_mcp::holyarrs::client::HolyArrsClient;
use holyarrs_mcp::registry::{Ctx, CtxInner};
use holyarrs_mcp::server::{build_registry, HolyArrsServer};
use rmcp::ServiceExt;

#[tokio::main]
async fn main() {
    let config = match Config::from_env() {
        Ok(c) => c,
        Err(message) => {
            eprintln!("{message}");
            std::process::exit(1);
        }
    };

    let ctx = Ctx::new(CtxInner {
        client: HolyArrsClient::new(&config.base_url, &config.api_key),
    });
    let server = HolyArrsServer::new(build_registry(ctx));
    let result = async {
        let running = server.serve(rmcp::transport::stdio()).await?;
        running.waiting().await?;
        Ok::<_, Box<dyn std::error::Error>>(())
    }
    .await;
    if let Err(e) = result {
        eprintln!("Failed to start holyarrs-mcp: {e}");
        std::process::exit(1);
    }
}
