import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HolyArrsClient } from "./holyarrs/client.js";
import { registerTitleTools } from "./tools/titles.js";
import { registerEpisodeTools } from "./tools/episodes.js";
import { registerReleaseTools } from "./tools/releases.js";
import { registerDownloadTools } from "./tools/downloads.js";
import { registerRequestTools } from "./tools/requests.js";
import { registerActivityTools } from "./tools/activity.js";
import { registerSubtitleTools } from "./tools/subtitles.js";
import { registerProviderTools } from "./tools/providers.js";
import { registerSettingsTools } from "./tools/settings.js";
import { registerSystemTools } from "./tools/system.js";
import { registerDiscoverTools } from "./tools/discover.js";
import { registerCleanupTools } from "./tools/cleanup.js";

export function createServer(client: HolyArrsClient): McpServer {
  const server = new McpServer({ name: "holyarrs-mcp", version: "0.1.0" });
  registerTitleTools(server, client);
  registerEpisodeTools(server, client);
  registerReleaseTools(server, client);
  registerDownloadTools(server, client);
  registerRequestTools(server, client);
  registerActivityTools(server, client);
  registerSubtitleTools(server, client);
  registerProviderTools(server, client);
  registerSettingsTools(server, client);
  registerSystemTools(server, client);
  registerDiscoverTools(server, client);
  registerCleanupTools(server, client);
  return server;
}
