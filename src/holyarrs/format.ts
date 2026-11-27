import { z } from "zod";

export function buildQS(params: Record<string, unknown>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    if (Array.isArray(v)) {
      for (const item of v) {
        if (item === undefined || item === null) continue;
        sp.append(k, String(item));
      }
    } else {
      sp.set(k, String(v));
    }
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export function ok(data: unknown) {
  const text = typeof data === "string" ? data : JSON.stringify(data);
  return { content: [{ type: "text" as const, text }] };
}

export function err(e: unknown) {
  return { content: [{ type: "text" as const, text: String(e) }], isError: true as const };
}

export function pruneUndefined<T extends Record<string, unknown>>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}

export function pick(obj: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!obj || typeof obj !== "object") return {};
  const src = obj as Record<string, unknown>;
  return pruneUndefined(Object.fromEntries(keys.map((k) => [k, src[k]])));
}

export function summarizeIn(
  data: unknown,
  key: string,
  fn: (item: Record<string, unknown>) => Record<string, unknown>,
  detailed?: boolean,
): unknown {
  if (detailed || !data || typeof data !== "object") return data;
  const obj = data as Record<string, unknown>;
  const list = obj[key];
  if (!Array.isArray(list)) return data;
  return { ...obj, [key]: list.map((item) => fn(item as Record<string, unknown>)) };
}

export const id = z.number().int().positive();

export const READ = { readOnlyHint: true };
export const WRITE = { readOnlyHint: false, destructiveHint: false };
export const UPDATE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true };
export const DELETE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true };
export const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true };
