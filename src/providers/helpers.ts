import { clampPercent } from "../format.js";
import type { QuotaRow, Severity } from "../types.js";
import type { Credential, Request } from "./types.js";

export type Json = Record<string, unknown>;

export const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
export const object = (value: unknown): Json => (isObject(value) ? value : {});
export const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : []);
export const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

/** Reads numbers that may come as text, such as "12.40" or "$36.00". */
export function number(value: unknown): number | null {
  const parsed = typeof value === "string" && value.trim() ? Number(value.replace(/^\$|,/g, "")) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : null;
}

/** Reads a time as text, in seconds or in milliseconds. */
export function time(value: unknown): string | null {
  if (typeof value === "string" && Number.isNaN(Number(value))) {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
  }
  const amount = number(value);
  if (!amount || amount < 0) return null;
  return new Date(amount < 1e11 ? amount * 1000 : amount).toISOString();
}

export function severityOf(percent: number): Severity {
  if (percent >= 90) return "critical";
  return percent >= 75 ? "warning" : "normal";
}

/** A limit with its bar. Nothing when the service didn't say how much is used. `counts` is for one that doesn't count every message. */
export function limit(label: string, percent: number | null, resetsAt: unknown = null, counts: Pick<QuotaRow, "isSingleModel" | "isOtherUse"> = {}): QuotaRow[] {
  if (percent === null) return [];
  return [{ id: label, label, percent: clampPercent(percent), resetsAt: time(resetsAt), ...counts, severity: severityOf(percent) }];
}

/** An amount without a bar. */
export function amount(label: string, value: number | null, unit: string, isBalance = true): QuotaRow[] {
  if (value === null) return [];
  return [{ id: label, label, percent: null, amount: { value, unit }, resetsAt: null, severity: isBalance && value <= 0 ? "critical" : "normal" }];
}

/** How much of a total is used, in percent. Nothing without a total. */
export function share(used: number | null, total: number | null): number | null {
  return used === null || total === null || total <= 0 ? null : (used / total) * 100;
}

/** What is left, turned into what is used. */
export const usedFrom = (remaining: number | null): number | null => (remaining === null ? null : 100 - remaining);

const HOUR = 3600;
const DAY = 24 * HOUR;

/** Names a limit by its length: "5-hour limit", "Weekly limit". */
export function windowLabel(seconds: number): string {
  if (seconds >= 27 * DAY && seconds <= 32 * DAY) return "Monthly limit";
  if (seconds === 7 * DAY) return "Weekly limit";
  if (seconds === DAY) return "Daily limit";
  if (seconds > DAY) return `${Math.round(seconds / DAY)}-day limit`;
  return seconds >= HOUR ? `${Math.round(seconds / HOUR)}-hour limit` : `${Math.max(1, Math.round(seconds / 60))}-minute limit`;
}

/** The secret to send, whichever way the user signed in. */
export const secretOf = (credential: Credential): string => (credential.type === "oauth" ? credential.access : credential.key);

export function get(url: string, credential: Credential, headers: Record<string, string> = {}): Request {
  return { url, headers: { Authorization: `Bearer ${secretOf(credential)}`, ...headers } };
}

/** "self_serve_pro" becomes "Self serve pro". */
export function title(value: unknown): string | null {
  const words = text(value)?.replace(/[_-]+/g, " ").toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : null;
}
