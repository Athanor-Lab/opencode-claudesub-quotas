/** What the details of a session say, in the terminal and in the desktop app. No UI here. */
import { errorOf, errorText, formatAmount, formatPercent, formatResetCountdown, formatResetDay, formatTokens, isUnusedModel, planTitle } from "./format.js";
import { goneShare } from "./graphics.js";
import { costOf, costText, modelKey, newTokens, sumTokens, type Prices, type SessionUsage, type Tokens } from "./session.js";
import type { QuotaRow, QuotaState } from "./types.js";

/** The parts used of what OpenCode answers about a session's context. */
export interface ContextUsage {
  compactionCount: number;
  estimatedTotal: number;
  window: {
    /** What the last request sent, as the provider counted it. */
    measured: number;
    /** 0 when the model's limit isn't known. */
    limit: number;
    compactionTrigger?: number;
    lastOutput: number;
    lastReasoning: number;
  };
  cache: { last: { input: number; cacheRead: number; cacheWrite: number } };
  /** OpenCode's estimate of what the context is made of. */
  buckets: ReadonlyArray<{ id: string; tokens: number }>;
}

/** What a number counts. Each has its own icon and color, the same as in the card. */
export type Kind = "input" | "output" | "reasoning" | "cacheWrite" | "cacheRead" | "hits" | "total" | "cost" | "subagents";

export interface Detail {
  label: string;
  value: string;
}

export interface Count extends Detail {
  kind: Kind;
}

/** A limit of the plan, told in words too. */
export interface PlanLimit extends Detail {
  row: QuotaRow;
  /** "77% left \u00b7 resets in 4d 16h (Tue 12:00)", or empty when there is nothing to add. */
  left: string;
  /** "34% of the time is gone", or empty when it isn't known. */
  gone: string;
  /** Used so fast that it would end before the reset. */
  isFast: boolean;
}

export interface PlanDetails {
  title: string;
  plan: string | null;
  limits: PlanLimit[];
  error: string | null;
}

export interface Details {
  context: {
    value: string;
    /** How full it is, or null when the limit isn't known. */
    percent: number | null;
    share: string;
    /** Where OpenCode makes room by itself, on the same scale. */
    compactsAt: number | null;
    note: string;
  } | null;
  /** The last request of the session, without its subagents. */
  last: Count[];
  parts: Array<Detail & { percent: number; share: string }>;
  /** The session with its subagents, like the card. */
  session: Count[];
  models: Array<Detail & { tokens: string }>;
}

/** Several names of OpenCode's can share one, and then they are added up. */
const PARTS: Record<string, string> = {
  chat: "Messages",
  reasoning: "Reasoning",
  shell: "Shell",
  files: "Files",
  agents: "Subagents",
  codemode: "Other tools",
  media: "Images",
  compaction: "Compaction summary",
  skills: "Skills",
  agents_global: "Instructions",
  agents_local: "Instructions",
  mcp: "MCP servers",
  cm_catalog: "Tool definitions",
  baseline: "System prompt",
  notices: "Notices",
};

export function detailsOf(input: {
  /** Null while it isn't known. */
  context: ContextUsage | null;
  /** What the session and each of its subagents used, by model. */
  usage: readonly SessionUsage[];
  subagents: { count: number; usage: readonly SessionUsage[] };
  prices: Prices;
  fullTokens: boolean;
}): Details {
  const { context, subagents, prices } = input;
  const count = (value: number) => formatTokens(value, input.fullTokens);
  const usage = [...input.usage, ...subagents.usage];
  const totals = sumTokens(usage);
  const reasoning = usage.reduce((sum, { tokens }) => sum + tokens.reasoning, 0);
  const cost = costOf(usage, prices);
  const below = newTokens(sumTokens(subagents.usage));
  return {
    ...contextOf(context, count),
    session: [
      { kind: "input", label: "Input", value: count(totals.input) },
      { kind: "output", label: "Output", value: count(totals.output - reasoning) },
      { kind: "reasoning", label: "Reasoning", value: count(reasoning) },
      { kind: "cacheWrite", label: "Cache write", value: count(totals.cacheWrite) },
      { kind: "total", label: "Total", value: count(newTokens(totals)) },
      { kind: "cacheRead", label: "Cache read", value: count(totals.cacheRead) },
      { kind: "hits", label: "Cache hits", value: hits(totals) },
      ...(cost ? [{ kind: "cost" as const, label: cost.estimated ? "List price" : "Cost", value: costText(cost) }] : []),
      ...(subagents.count > 0
        ? [{ kind: "subagents" as const, label: subagents.count === 1 ? "In 1 subagent" : `In ${subagents.count} subagents`, value: count(below) }]
        : []),
    ],
    models: modelsOf(usage, prices, count),
  };
}

function contextOf(context: ContextUsage | null, count: (value: number) => string): Pick<Details, "context" | "last" | "parts"> {
  if (!context || context.window.measured === 0) return { context: null, last: [], parts: [] };
  const { measured, limit, compactionTrigger, lastOutput, lastReasoning } = context.window;
  const { last } = context.cache;
  const times = context.compactionCount;
  const notes = [
    ...(limit > 0 && compactionTrigger ? [`compacts at ${count(compactionTrigger)}`] : []),
    ...(times > 0 ? [`compacted ${times === 1 ? "once" : `${times} times`}`] : []),
  ];
  const sizes = new Map<string, number>();
  for (const { id, tokens } of context.buckets) {
    const label = PARTS[id] ?? id;
    sizes.set(label, (sizes.get(label) ?? 0) + tokens);
  }
  const estimated = [...sizes.values()].reduce((sum, tokens) => sum + tokens, 0);
  return {
    context: {
      value: limit > 0 ? `${count(measured)} / ${count(limit)}` : count(measured),
      percent: limit > 0 ? Math.min(100, (measured / limit) * 100) : null,
      share: limit > 0 ? shareOf(measured, limit) : "",
      compactsAt: limit > 0 && compactionTrigger ? Math.min(100, (compactionTrigger / limit) * 100) : null,
      note: notes.join(" \u00b7 "),
    },
    last: [
      { kind: "input", label: "Input", value: count(last.input) },
      { kind: "output", label: "Output", value: count(lastOutput) },
      { kind: "reasoning", label: "Reasoning", value: count(lastReasoning) },
      { kind: "cacheWrite", label: "Cache write", value: count(last.cacheWrite) },
      { kind: "cacheRead", label: "Cache read", value: count(last.cacheRead) },
      { kind: "hits", label: "Cache hits", value: hits(last) },
    ],
    parts: [...sizes]
      .filter(([, tokens]) => tokens > 0)
      .sort(([, left], [, right]) => right - left)
      .map(([label, tokens]) => ({
        label,
        value: `~${count(tokens)}`,
        percent: (tokens / estimated) * 100,
        share: shareOf(tokens, estimated),
      })),
  };
}

/** The limits of the provider's plan. Null when it doesn't tell them. */
export function planOf(state: QuotaState | null | undefined, now: number): PlanDetails | null {
  if (!state) return null;
  const error = errorOf(state, now);
  const { name, age } = planTitle(state, now);
  return {
    title: name + age,
    plan: state.plan,
    limits: state.rows.map((row) => limitOf(row, now)),
    error: error && errorText({ name: state.name, error }),
  };
}

function limitOf(row: QuotaRow, now: number): PlanLimit {
  const { percent, resetsAt, amount } = row;
  const value = percent === null ? (amount ? formatAmount(amount) : "") : formatPercent(percent);
  if (percent === null || isUnusedModel(row)) return { row, label: row.label, value, left: "", gone: "", isFast: false };
  const gone = goneShare(resetsAt, row.windowMs, now);
  const reset = resetsAt && `resets in ${formatResetCountdown(resetsAt, now)} (${formatResetDay(resetsAt)})`;
  return {
    row,
    label: row.label,
    value,
    left: [`${formatPercent(100 - percent)} left`, reset].filter(Boolean).join(" \u00b7 "),
    gone: gone === null ? "" : `${formatPercent(gone * 100)} of the time is gone`,
    // The first percents say nothing yet.
    isFast: gone !== null && percent >= 10 && percent > gone * 100,
  };
}

function modelsOf(usage: readonly SessionUsage[], prices: Prices, count: (value: number) => string): Details["models"] {
  const models = new Map<string, SessionUsage[]>();
  for (const used of usage) {
    const key = used.model ? modelKey(used.model) : used.modelName;
    models.set(key, [...(models.get(key) ?? []), used]);
  }
  return [...models.values()]
    .map((all) => ({ name: all[0]!.modelName || "Unknown model", tokens: newTokens(sumTokens(all)), all }))
    .filter(({ tokens, all }) => tokens > 0 || all.some((used) => read(used.tokens) > 0))
    .sort((left, right) => right.tokens - left.tokens)
    .map(({ name, tokens, all }) => {
      const cost = costOf(all, prices);
      return { label: name, tokens: `${count(tokens)} tokens`, value: cost ? costText(cost) : "" };
    });
}

const read = (tokens: Tokens) => tokens.cache.read;

/** How much of what was sent came from the cache. */
function hits({ input, cacheRead, cacheWrite }: { input: number; cacheRead: number; cacheWrite: number }): string {
  return shareOf(cacheRead, input + cacheRead + cacheWrite);
}

/** "73.4%". Only nothing is 0%, and only everything is 100%. */
export function shareOf(value: number, total: number): string {
  if (value <= 0 || total <= 0) return "0%";
  if (value >= total) return "100%";
  const percent = (value / total) * 100;
  if (percent < 0.1) return "<0.1%";
  return `${Math.min(99.9, Math.round(percent * 10) / 10).toFixed(1)}%`;
}
