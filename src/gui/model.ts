/** What the three cards say. No UI here, so it can be tested on its own. */
import { agentState, estimateTokens, pathOf, speedOf, targetOf, type AgentState, type ToolCall } from "../activity.js";
import {
  errorOf,
  errorText,
  formatAmount,
  formatElapsed,
  formatPercent,
  formatResetCountdown,
  formatResetDay,
  formatTokens,
  planTitle,
} from "../format.js";
import { detailsOf, planOf, type Details, type PlanDetails } from "../details.js";
import { costOf, costText, countOtherModels, newTokens, sumTokens } from "../session.js";
import { paceCell } from "../graphics.js";
import { lastRound } from "../round.js";
import type { QuotaState, Severity } from "../types.js";
import type { ModelRef, SessionInfo, Store } from "./store.js";

const MAX_TOOLS = 3;
const SPEED_SLOTS = 18;
/** Longer paths lose their start, so the file name stays. */
const PATH_CHARS = 30;
/** In points. The mark on a bar needs to know it. */
export const BAR_WIDTH = 249;

export type ModelName = (ref: ModelRef) => string;

export interface SessionCard {
  model: string | null;
  /** "+1" when the subagents used another model. */
  otherModels: string | null;
  effort: string | null;
  tokens: Array<{ label: string; value: string }>;
  total: string;
  cacheRead: string;
  cost: { label: string; value: string } | null;
  /** Output of each reply, when there are at least two. */
  replies: number[];
  longestReply: string;
}

export type Tone = "running" | "asking" | "paused" | "success" | "danger" | "muted";

export interface Line {
  kind: "tool" | "reply" | "reasoning" | "working" | "asking" | "paused" | "idle" | "file" | "more" | "agent";
  tone: Tone;
  text: string;
  right: string;
  /** How fast the model writes, with the tokens written so far. */
  speed?: { values: number[]; tokens: string };
  /** The second row of a subagent. */
  detail?: { text: string; right: string };
  /** The subagent to open on click. */
  agentID?: string;
}

export interface PlanCard {
  title: string;
  /** How old the numbers are, or nothing while they are recent. */
  age: string;
  plan: string | null;
  isClaude: boolean;
  rows: Array<{
    label: string;
    value: string;
    percent: number | null;
    /** Where on the bar the gone part of the window ends, in points. */
    pace: number | null;
    severity: Severity;
    reset: string | null;
  }>;
  /** Limits that reset together share this line. */
  reset: { left: string; right: string } | null;
  error: string | null;
  loading: boolean;
}

/** "default" is the model's own effort: there is nothing to say about it. */
function effortOf(model: ModelRef | undefined): string | null {
  return model?.variant && model.variant !== "default" ? model.variant : null;
}

export function sessionCard(store: Store, modelName: ModelName): SessionCard | null {
  const root = store.routed();
  const session = root ? store.session(root) : undefined;
  if (!root || !session) return null;

  const model = store.model(root);
  const usage = [session, ...store.descendants(root)].flatMap(store.usage).map((used) => ({
    ...used,
    modelName: used.model ? modelName(used.model) : "",
  }));
  const totals = sumTokens(usage);
  const subagents = store.descendants(root).map(({ id, tokens }) => ({ model: store.model(id), tokens }));
  const others = countOtherModels(model, subagents);
  const cost = costOf(usage, store.prices());
  const replies = store.replies(root);
  return {
    model: model ? modelName(model) : null,
    otherModels: others > 0 ? `+${others}` : null,
    effort: effortOf(model),
    tokens: [
      { label: "Input", value: formatTokens(totals.input, store.fullTokens()) },
      { label: "Output", value: formatTokens(totals.output, store.fullTokens()) },
      { label: "Cache write", value: formatTokens(totals.cacheWrite, store.fullTokens()) },
    ],
    total: formatTokens(newTokens(totals), store.fullTokens()),
    cacheRead: formatTokens(totals.cacheRead, store.fullTokens()),
    cost: cost && {
      label: cost.estimated ? "List price" : "Cost",
      value: costText(cost),
    },
    replies: replies.length > 1 ? replies : [],
    longestReply: `max ${formatTokens(Math.max(0, ...replies), store.fullTokens())}`,
  };
}

export interface SessionDetails extends Details {
  /** The session's title and its model. */
  subtitle: string;
  /** What OpenCode answered about the context. */
  state: "loading" | "missing" | "known";
  /** Null when the provider doesn't tell its limits. */
  plan: (PlanDetails & { isClaude: boolean }) | null;
}

export function sessionDetails(store: Store, modelName: ModelName, now: number): SessionDetails | null {
  const root = store.routed();
  const session = root ? store.session(root) : undefined;
  if (!root || !session) return null;
  const named = (item: SessionInfo) =>
    store.usage(item).map((used) => ({ ...used, modelName: used.model ? modelName(used.model) : "" }));
  const below = store.descendants(root);
  const model = store.model(root);
  const context = store.context();
  const limits = store.limits();
  const plan = planOf(limits, now);
  return {
    ...detailsOf({
      context: context ?? null,
      usage: named(session),
      subagents: { count: below.length, usage: below.flatMap(named) },
      prices: store.prices(),
      fullTokens: store.fullTokens(),
    }),
    subtitle: [session.title, model && modelName(model)].filter(Boolean).join(" \u00b7 "),
    state: context === undefined ? "loading" : context === null ? "missing" : "known",
    plan: plan && { ...plan, isClaude: limits?.name === "Claude" },
  };
}

export function activityLines(store: Store, now: number): Line[] {
  const root = store.routed();
  if (!root || !store.session(root)) return [];
  const idle: Line[] = !store.idle() ? [] : [{ kind: "idle", tone: "muted", text: "Idle", right: "" }];
  return [...idle, ...pauseLines(store, now), ...sessionLines(store, root, now), ...agentLines(store, root, now)];
}

/** Why everything stands still, and when it goes on. */
function pauseLines(store: Store, now: number): Line[] {
  return store.pauses(now).map(({ text, right }) => ({ kind: "paused", tone: text.startsWith("Stopped") ? "paused" : "muted", text, right }));
}

function sessionLines(store: Store, root: string, now: number): Line[] {
  const activity = store.tracker.get(root);
  const lines: Line[] = [];

  if (store.isAsking(root)) {
    lines.push({ kind: "asking", tone: "asking", text: "Waiting for you", right: "" });
  } else if (store.isAtWork(root)) {
    const tools = activity?.tools.filter((tool) => tool.name !== "subagent") ?? [];
    const speed = (chars: number) => ({
      values: activity ? speedOf(activity, SPEED_SLOTS, now) : [],
      tokens: `~${formatTokens(estimateTokens(chars), store.fullTokens())} tok`,
    });
    for (const tool of tools.slice(0, MAX_TOOLS)) {
      lines.push({
        kind: "tool",
        tone: "running",
        text: toolText(store, root, tool),
        right: formatElapsed(now - tool.sinceMs),
        ...(!tool.input && tool.chars > 0 ? { speed: speed(tool.chars) } : {}),
      });
    }
    if (tools.length > MAX_TOOLS) {
      lines.push({ kind: "more", tone: "muted", text: `+${tools.length - MAX_TOOLS} more`, right: "" });
    }

    if (activity?.stream) {
      const { kind, chars, sinceMs } = activity.stream;
      lines.push({
        kind,
        tone: "running",
        text: kind === "reply" ? "Writing the reply" : "Thinking",
        right: formatElapsed(now - sinceMs),
        ...(chars > 0 ? { speed: speed(chars) } : {}),
      });
    } else if (tools.length === 0) {
      const since = activity?.lastEventMs ?? store.session(root)?.time.busy ?? now;
      lines.push({ kind: "working", tone: "running", text: "Working", right: formatElapsed(now - since) });
    }
  }

  for (const file of activity?.files ?? []) {
    if (file.atMs < store.lastPromptMs(root)) continue;
    lines.push({
      kind: "file",
      tone: file.failed ? "danger" : "success",
      text: fileName(store, root, file.path),
      right: `~${formatTokens(file.tokens, store.fullTokens())} tok`,
    });
  }
  return lines;
}

/** Subagents at work first, then those that failed since the last prompt, newest first. */
function agentLines(store: Store, root: string, now: number): Line[] {
  const shown = store.descendants(root).flatMap((agent) => {
    const hasRunningAgents = store.descendants(agent.id).some((item) => store.isRunning(item.id));
    const state = agentState(agent, store.isRunning(agent.id), hasRunningAgents, store.lastPromptMs(root));
    return state ? [{ agent, state }] : [];
  });
  const ordered = [
    ...shown.filter(({ state }) => state !== "failed"),
    ...shown.filter(({ state }) => state === "failed").reverse(),
  ];
  return ordered.map(({ agent, state }) => agentLine(store, agent, state, now));
}

function agentLine(store: Store, agent: SessionInfo, state: AgentState, now: number): Line {
  const failed = state === "failed";
  const round = lastRound(agent.time, store.tracker.get(agent.id), failed ? null : now);
  const used = store.roundTokens(agent.id);
  const tokens = used && newTokens(sumTokens(used.map((tokens) => ({ tokens }))));
  const step = failed
    ? agent.outcome
    : store.isAsking(agent.id)
      ? "waiting for you"
      : store.isStopped(agent.id)
        ? "stopped"
        : state === "waiting"
          ? state
          : currentStep(store, agent.id);
  // Nothing moves while everything below waits for the user, or is stopped.
  const isStill = !failed && !store.isMoving(agent.id);
  return {
    kind: "agent",
    agentID: agent.id,
    tone: failed ? "danger" : !isStill ? "running" : store.isAsking(agent.id) || store.pauses(now).length === 0 ? "asking" : "paused",
    text: agent.title ?? "Subagent",
    right: isStill ? "" : formatElapsed(round.endMs - round.startMs),
    detail: {
      text: [agent.agent, step].filter(Boolean).join(" \u00b7 "),
      right: tokens ? `${formatTokens(tokens, store.fullTokens())} tok` : "",
    },
  };
}

function currentStep(store: Store, id: string): string {
  const activity = store.tracker.get(id);
  const tool = activity?.tools.at(-1);
  return tool ? toolText(store, id, tool) : (activity?.stream?.kind ?? "working");
}

function toolText(store: Store, id: string, tool: ToolCall): string {
  const path = pathOf(tool);
  const target = path ? fileName(store, id, path) : targetOf(tool);
  return `${tool.name} ${target}`.trim();
}

/** The end of a path, so the file's name stays. */
function fileName(store: Store, id: string, path: string): string {
  const letters = [...relative(store, id, path)];
  return letters.length <= PATH_CHARS ? letters.join("") : `\u2026${letters.slice(1 - PATH_CHARS).join("")}`;
}

function relative(store: Store, id: string, path: string): string {
  const directory = store.session(id)?.location.directory;
  return directory && path.startsWith(`${directory}/`) ? path.slice(directory.length + 1) : path;
}

export function planCard(state: QuotaState, now: number): PlanCard {
  const [first, ...others] = state.rows.filter((row) => row.percent !== null);
  const shared = first?.resetsAt && others.every((row) => row.resetsAt === first.resetsAt) ? first.resetsAt : null;
  const reason = errorOf(state, now);
  const title = planTitle(state, now);
  return {
    title: title.name,
    age: title.age,
    plan: state.plan,
    isClaude: state.name === "Claude",
    rows: state.rows.map((row) => ({
      label: row.label,
      value: row.percent === null ? (row.amount ? formatAmount(row.amount) : "") : formatPercent(row.percent),
      percent: row.percent,
      pace: paceCell(row.resetsAt, row.windowMs, now, BAR_WIDTH),
      severity: row.severity,
      reset: shared || !row.resetsAt ? null : `Resets in ${formatResetCountdown(row.resetsAt, now)}`,
    })),
    reset: shared ? { left: `Resets in ${formatResetCountdown(shared, now)}`, right: formatResetDay(shared) } : null,
    error: reason ? errorText({ name: state.name, error: reason }) : null,
    loading: !state.error && state.rows.length === 0,
  };
}

/** Changes when something on screen changes only because time passed. */
export function clockKey(state: QuotaState | null, now: number): string {
  if (!state) return "";
  const card = planCard(state, now);
  return [card.age, card.error, card.reset?.left, ...card.rows.flatMap((row) => [row.reset, row.pace])].join("|");
}
