/** What opencode-pitstop says about the requests it holds, for who uses it too. No UI here. */
import { formatPercent, formatResetCountdown, formatResetDay } from "./format.js";

export const PITSTOP_ID = "opencode-pitstop";
/** Its data is the same as the answer of `status`. */
export const PITSTOP_EVENT = `rpc.${PITSTOP_ID}.changed`;

export interface Pause {
  /** Null when the user stopped the sessions by hand. */
  limit: { label: string; percent: number } | null;
  sinceMs: number;
  /** When they go on by themselves. Null is when the user says so. */
  untilMs: number | null;
  sessions: string[];
}

/** Reads the status, which can be of another version. */
export function readPauses(status: unknown): Pause[] {
  const { stops } = objectOf(status);
  if (!Array.isArray(stops)) return [];
  return stops.flatMap((stop): Pause[] => {
    const { limit, sinceMs, untilMs, sessions } = objectOf(stop);
    const { label, percent } = objectOf(limit);
    if (typeof sinceMs !== "number" || !Array.isArray(sessions)) return [];
    return [
      {
        limit: typeof label === "string" && typeof percent === "number" ? { label, percent } : null,
        sinceMs,
        untilMs: typeof untilMs === "number" ? untilMs : null,
        sessions: sessions.filter((id) => typeof id === "string"),
      },
    ];
  });
}

const objectOf = (value: unknown) => (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;

export const isHeld = (pauses: readonly Pause[], sessionID: string): boolean => pauses.some(({ sessions }) => sessions.includes(sessionID));

export interface PauseRow {
  text: string;
  right: string;
}

/** Why the given sessions stand still, and when they go on. Empty when none of them is held. */
export function pauseRows(pauses: readonly Pause[], sessionIDs: readonly string[], nowMs: number): PauseRow[] {
  return pauses.flatMap(({ limit, sinceMs, untilMs, sessions }) => {
    const waiting = sessionIDs.filter((id) => sessions.includes(id)).length;
    if (waiting === 0) return [];
    const isOver = untilMs !== null && untilMs <= nowMs;
    return [
      limit ? { text: "Stopped", right: `${nameOf(limit.label)} ${formatPercent(limit.percent)}` } : { text: "Stopped by you", right: `since ${clockOf(sinceMs, nowMs)}` },
      untilMs === null
        ? { text: "Until you let it go on", right: "" }
        : isOver
          ? { text: "Resumes in a moment", right: "" }
          : { text: `Resumes at ${clockOf(untilMs, nowMs)}`, right: `in ${formatResetCountdown(new Date(untilMs).toISOString(), nowMs)}` },
      ...(waiting > 1 ? [{ text: `${waiting} agents wait`, right: "" }] : []),
    ];
  });
}

/** "5-hour limit" is "5-hour", "Weekly · all models" is "weekly", and "Weekly · Fable" is "weekly Fable". */
function nameOf(label: string): string {
  const [first = "", ...others] = label.split("\u00b7").map((part) => part.trim());
  const name = first.replace(/ ?limit\b/i, "").replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase());
  return [name, ...others.filter((part) => part !== "all models")].join(" ");
}

/** "14:00", or "Fri 14:00" on another day. */
function clockOf(ms: number, nowMs: number): string {
  const day = formatResetDay(new Date(ms).toISOString());
  return new Date(ms).toDateString() === new Date(nowMs).toDateString() ? day.slice(4) : day;
}
