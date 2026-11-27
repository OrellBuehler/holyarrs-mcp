export class HolyArrsClient {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly timeoutMs: number;

  constructor(baseUrl: string, apiKey: string, timeoutMs = 30000) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.apiKey = apiKey;
    this.timeoutMs = timeoutMs;
  }

  private headers(options: RequestInit): Record<string, string> {
    return {
      "X-Api-Key": this.apiKey,
      Accept: "application/json",
      ...(typeof options.body === "string" ? { "Content-Type": "application/json" } : {}),
      ...((options.headers as Record<string, string>) ?? {}),
    };
  }

  private async request(path: string, options: RequestInit): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        ...options,
        headers: this.headers(options),
        redirect: "error",
        signal: options.signal ?? AbortSignal.timeout(this.timeoutMs),
      });
    } catch (e) {
      if (e instanceof DOMException && e.name === "TimeoutError") {
        throw new Error(`HolyArrs request timed out after ${this.timeoutMs}ms`, { cause: e });
      }
      if (e instanceof TypeError && /redirect/i.test(String((e.cause as Error)?.message))) {
        throw new Error(
          "HolyArrs answered with a redirect, which is not followed so the API key never leaves the configured host. Point HOLYARRS_URL at the final URL.",
          { cause: e },
        );
      }
      throw e;
    }
    if (!res.ok) {
      const body = (await res.text()).replaceAll(this.apiKey, "[redacted]");
      throw new Error(`${res.status} ${res.statusText}: ${errorText(body)}`);
    }
    return res;
  }

  async fetch(path: string, options: RequestInit = {}): Promise<unknown> {
    const res = await this.request(path, options);
    if (res.status === 204) return { success: true };
    const ct = res.headers.get("content-type") ?? "";
    const text = await res.text();
    if (!text) return { success: true };
    return ct.includes("application/json") ? JSON.parse(text) : text;
  }

  async fetchText(path: string, options: RequestInit = {}): Promise<string> {
    return (await this.request(path, options)).text();
  }

  get(path: string): Promise<unknown> {
    return this.fetch(path);
  }

  post(path: string, body?: unknown): Promise<unknown> {
    return this.fetch(path, {
      method: "POST",
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  put(path: string, body?: unknown): Promise<unknown> {
    return this.fetch(path, {
      method: "PUT",
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  delete(path: string, body?: unknown): Promise<unknown> {
    return this.fetch(path, {
      method: "DELETE",
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
}

function errorText(body: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return body;
  }
  if (!parsed || typeof parsed !== "object") return body;
  const { error, ...rest } = parsed as Record<string, unknown>;
  if (typeof error !== "string") return body;
  return Object.keys(rest).length ? `${error} ${JSON.stringify(rest)}` : error;
}
