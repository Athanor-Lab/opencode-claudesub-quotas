import type { OpenCodeEvent } from "@opencode/client";

const CHARS_PER_TOKEN = 4;
const SAMPLE_MS = 500;
/** How many samples the card draws. Older ones are dropped. */
export const SPEED_SAMPLES = 18;
const MAX_FILES = 3;
/** Enough of a streamed input to find the file path, which comes first. */
const MAX_RAW = 2_000;
const FILE_TOOLS = new Set(["write", "edit", "patch"]);

type Input = Record<string, unknown>;

export interface ToolCall {
  id: string;
  name: string;
  /** Null while the model is still writing the input. */
  input: Input | null;
  raw: string;
  chars: number;
  sinceMs: number;
}

export interface FileWrite {
  path: string;
  tokens: number;
  failed: boolean;
  atMs: number;
}

export interface SessionActivity {
  /** What the model is writing now, besides tool inputs. */
  stream: { kind: "reasoning" | "reply"; chars: number; sinceMs: number } | null;
  tools: ToolCall[];
  /** The last files written, oldest first. */
  files: FileWrite[];
  /** When the model last did something visible. */
  lastEventMs: number;
  /** When the last round started and ended, by the server's clock. Null when it wasn't seen. */
  startedMs: number | null;
  endedMs: number | null;
  samples: Array<{ slot: number; chars: number }>;
}

/**
 * Tells when a reply to the user ends, once per prompt. Tool calls and subagents
 * don't count, and neither do the turns that start when a subagent reports back.
 */
export function createReplyWatcher(
  getSession: (sessionID: string) => { parentID?: string } | undefined,
  lastPromptID: (sessionID: string) => string | undefined,
) {
  const answered = new Map<string, string>();
  return (event: OpenCodeEvent): boolean => {
    switch (event.type) {
      case "session.execution.succeeded":
      case "session.execution.failed":
      case "session.execution.interrupted": {
        const { sessionID } = event.data;
        const session = getSession(sessionID);
        const promptID = lastPromptID(sessionID);
        if (!session || session.parentID || !promptID || answered.get(sessionID) === promptID) return false;
        answered.set(sessionID, promptID);
        return true;
      }
      default:
        return false;
    }
  };
}

/** Follows what every session is doing from the server's events. */
export function createActivityTracker() {
  const sessions = new Map<string, SessionActivity>();

  function handle(event: OpenCodeEvent, nowMs: number): void {
    if (event.type === "session.deleted") {
      sessions.delete(event.data.sessionID);
      return;
    }

    switch (event.type) {
      case "session.reasoning.started":
      case "session.text.started": {
        const kind = event.type === "session.text.started" ? "reply" : "reasoning";
        activityOf(event.data.sessionID, nowMs).stream = { kind, chars: 0, sinceMs: nowMs };
        return;
      }
      case "session.reasoning.delta":
      case "session.text.delta": {
        const activity = activityOf(event.data.sessionID, nowMs);
        const kind = event.type === "session.text.delta" ? "reply" : "reasoning";
        if (activity.stream?.kind !== kind) activity.stream = { kind, chars: 0, sinceMs: nowMs };
        activity.stream.chars += event.data.delta.length;
        sample(activity, event.data.delta.length, nowMs);
        return;
      }
      case "session.reasoning.ended":
      case "session.text.ended":
        activityOf(event.data.sessionID, nowMs).stream = null;
        return;
      case "session.tool.input.started": {
        const { id, name, sessionID } = event.data;
        const activity = activityOf(sessionID, nowMs);
        activity.stream = null;
        activity.tools.push({ id, name, input: null, raw: "", chars: 0, sinceMs: nowMs });
        return;
      }
      case "session.tool.input.delta": {
        const activity = activityOf(event.data.sessionID, nowMs);
        const tool = activity.tools.find((item) => item.id === event.data.id);
        if (!tool) return;
        tool.chars += event.data.delta.length;
        if (tool.raw.length < MAX_RAW) tool.raw += event.data.delta;
        sample(activity, event.data.delta.length, nowMs);
        return;
      }
      case "session.tool.called": {
        const tool = activityOf(event.data.sessionID, nowMs).tools.find((item) => item.id === event.data.id);
        if (!tool) return;
        tool.input = event.data.input;
        tool.sinceMs = nowMs;
        return;
      }
      case "session.tool.success":
      case "session.tool.failed": {
        const activity = activityOf(event.data.sessionID, nowMs);
        const tool = activity.tools.find((item) => item.id === event.data.id);
        activity.tools = activity.tools.filter((item) => item !== tool);
        const path = tool && FILE_TOOLS.has(tool.name) ? pathOf(tool) : null;
        if (!tool || !path) return;
        activity.files = [
          ...activity.files.filter((file) => file.path !== path),
          { path, tokens: inputTokens(tool), failed: event.type === "session.tool.failed", atMs: nowMs },
        ].slice(-MAX_FILES);
        return;
      }
      case "session.execution.started":
      case "session.execution.succeeded":
      case "session.execution.failed":
      case "session.execution.interrupted": {
        const activity = activityOf(event.data.sessionID, nowMs);
        activity.stream = null;
        activity.tools = [];
        activity[event.type === "session.execution.started" ? "startedMs" : "endedMs"] = event.created ?? nowMs;
      }
    }
  }

  function activityOf(sessionID: string, nowMs: number): SessionActivity {
    const activity = sessions.get(sessionID) ?? empty(nowMs);
    sessions.set(sessionID, activity);
    activity.lastEventMs = nowMs;
    return activity;
  }

  return { handle, get: (sessionID: string) => sessions.get(sessionID) };
}

export type ActivityTracker = ReturnType<typeof createActivityTracker>;

function empty(nowMs: number): SessionActivity {
  return { stream: null, tools: [], files: [], lastEventMs: nowMs, startedMs: null, endedMs: null, samples: [] };
}

function sample(activity: SessionActivity, chars: number, nowMs: number): void {
  const slot = Math.floor(nowMs / SAMPLE_MS);
  const last = activity.samples.at(-1);
  if (last?.slot === slot) last.chars += chars;
  else activity.samples = [...activity.samples, { slot, chars }].slice(-SPEED_SAMPLES);
}

/** Characters written in each of the last `count` half seconds. */
export function speedOf(activity: SessionActivity, count: number, nowMs: number): number[] {
  const bySlot = new Map(activity.samples.map((item) => [item.slot, item.chars]));
  const current = Math.floor(nowMs / SAMPLE_MS);
  return Array.from({ length: count }, (_, index) => bySlot.get(current - count + 1 + index) ?? 0);
}

/** A rough count: the exact one only arrives when the step ends. */
export function estimateTokens(chars: number): number {
  return Math.ceil(chars / CHARS_PER_TOKEN);
}

/** The file a tool call works on, also while its input is still streaming. */
export function pathOf(tool: ToolCall): string | null {
  if (tool.input) {
    const path = tool.input["path"] ?? tool.input["filePath"];
    if (typeof path === "string") return path;
    const patch = Object.values(tool.input).find((value) => typeof value === "string");
    return typeof patch === "string" ? patchedFile(patch) : null;
  }
  const match = /"(?:path|filePath)"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(tool.raw);
  if (!match) return patchedFile(tool.raw);
  try {
    return JSON.parse(match[1]!) as string;
  } catch {
    // Models sometimes leave a backslash alone.
    return null;
  }
}

function patchedFile(patch: string): string | null {
  return /\*\*\* (?:Add|Update|Delete) File: (.+?)(?:\\n|\n|$)/.exec(patch)?.[1] ?? null;
}

function inputTokens(tool: ToolCall): number {
  const text = Object.entries(tool.input ?? {})
    .filter(([key]) => key !== "path" && key !== "filePath" && key !== "oldString")
    .map(([, value]) => (typeof value === "string" ? value : ""))
    .join("");
  return estimateTokens(text.length);
}

/** The part of a tool's input that says what it does, such as the command. */
export function targetOf(tool: ToolCall): string {
  const path = pathOf(tool);
  if (path) return path;
  if (!tool.input || tool.name === "execute") return "";
  const target =
    ["description", "command", "pattern", "query", "url", "id"]
      .map((key) => tool.input![key])
      .find((value) => typeof value === "string") ?? "";
  return (target as string).replace(/\s+/g, " ").trim();
}

export const hasFailed = (agent: { outcome?: string }): boolean =>
  agent.outcome === "failed" || agent.outcome === "interrupted";

export type AgentState = "running" | "waiting" | "failed";

/**
 * What the card says of a subagent, or null when it has nothing left to say: one that finished
 * goes away, and one that failed stays until the next prompt, to be noticed. One that waits for
 * subagents of its own hasn't finished.
 */
export function agentState(
  agent: { outcome?: string; time: { idle?: number; updated: number } },
  isRunning: boolean,
  hasRunningAgents: boolean,
  lastPromptMs: number,
): AgentState | null {
  if (isRunning) return "running";
  if (hasRunningAgents) return "waiting";
  return hasFailed(agent) && (agent.time.idle ?? agent.time.updated) >= lastPromptMs ? "failed" : null;
}
