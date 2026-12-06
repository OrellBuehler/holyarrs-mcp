use crate::registry::{Ctx, Registry};
use crate::tools;
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, Implementation,
    ListToolsResult, PaginatedRequestParams, ServerCapabilities, ServerConfig, Tool,
};
use rmcp::service::{RequestContext, RoleServer};
use rmcp::{ErrorData, ServerHandler};
use std::sync::Arc;

pub fn build_registry(ctx: Ctx) -> Registry {
    let mut r = Registry::new(ctx);
    tools::titles::register(&mut r);
    tools::episodes::register(&mut r);
    tools::releases::register(&mut r);
    tools::downloads::register(&mut r);
    tools::requests::register(&mut r);
    tools::activity::register(&mut r);
    tools::subtitles::register(&mut r);
    tools::providers::register(&mut r);
    tools::settings::register(&mut r);
    tools::system::register(&mut r);
    tools::discover::register(&mut r);
    tools::cleanup::register(&mut r);
    r
}

#[derive(Clone)]
pub struct HolyArrsServer {
    registry: Arc<Registry>,
    tools: Arc<Vec<Tool>>,
}

impl HolyArrsServer {
    pub fn new(registry: Registry) -> Self {
        let tools = registry
            .entries()
            .iter()
            .map(|e| {
                Tool::new(
                    e.name.clone(),
                    e.description.clone(),
                    e.schema.input_schema(),
                )
                .with_annotations(e.ann.to_tool())
            })
            .collect();
        Self {
            registry: Arc::new(registry),
            tools: Arc::new(tools),
        }
    }
}

impl ServerHandler for HolyArrsServer {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(
            ServerCapabilities::builder()
                .enable_tools()
                .enable_tool_list_changed()
                .build(),
        )
        .with_server_info(Implementation::new(
            "holyarrs-mcp",
            env!("CARGO_PKG_VERSION"),
        ))
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        Ok(ListToolsResult::with_all_items(self.tools.as_ref().clone()))
    }

    fn get_tool(&self, name: &str) -> Option<Tool> {
        self.tools.iter().find(|t| t.name == name).cloned()
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        let outcome = self.registry.call(&request.name, request.arguments).await;
        let mut result = CallToolResult::default();
        result.content = vec![ContentBlock::text(outcome.text)];
        if outcome.is_error {
            result.is_error = Some(true);
        }
        Ok(result.into())
    }
}
