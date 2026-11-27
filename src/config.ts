import { HolyArrsClient } from "./holyarrs/client.js";

const rawUrl = (process.env.HOLYARRS_URL || process.env.HOLYARRS_SERVER || "").trim();
const apiKey = (process.env.HOLYARRS_API_KEY || "").trim();

if (!rawUrl || !apiKey) {
  console.error(
    "HOLYARRS_URL (or HOLYARRS_SERVER) and HOLYARRS_API_KEY environment variables are required. " +
      "Make an API key in HolyArrs under Settings > API > API keys.",
  );
  process.exit(1);
}

export function normalizeBaseUrl(url: string): string {
  const withScheme = /^https?:\/\//i.test(url) ? url : `http://${url}`;
  return withScheme.replace(/\/+$/, "").replace(/\/api(\/v1)?$/i, "");
}

const baseUrl = normalizeBaseUrl(rawUrl);

export const config = {
  baseUrl,
  apiKey,
  transport: "stdio" as const,
};

export const client = new HolyArrsClient(baseUrl, apiKey);
