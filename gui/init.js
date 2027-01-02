// Built from src/gui by `bun run build:gui`. Don't edit.
// src/format.ts
var OLD_MS = 5 * 60000;
var RECENT_MS = 10 * 60000;
function formatNumber(value) {
  return group(String(value));
}
function group(digits) {
  const [whole, fraction] = digits.split(".");
  return whole.replace(/\B(?=(\d{3})+$)/g, ",") + (fraction ? `.${fraction}` : "");
}
function formatTokens(value, isFull) {
  if (isFull || value < 1000)
    return formatNumber(value);
  if (value < 9950)
    return `${(Math.round(value / 100) / 10).toFixed(1)}K`;
  if (value < 999500)
    return `${Math.round(value / 1000)}K`;
  if (value < 99950000)
    return `${(Math.round(value / 1e5) / 10).toFixed(1)}M`;
  return `${Math.round(value / 1e6)}M`;
}
function formatDollars(value) {
  return `$${formatCents(value)}`;
}
function formatPercent(percent) {
  if (percent > 0 && percent < 1)
    return "<1%";
  return `${percent < 100 ? Math.min(99, Math.round(percent)) : 100}%`;
}
function formatAmount({ value, unit }) {
  if (!/^[A-Z]{3}$/.test(unit))
    return `${formatNumber(Math.round(value * 100) / 100)} ${unit}`;
  const symbol = { USD: "$", EUR: "€", GBP: "£", CNY: "¥" }[unit] ?? `${unit} `;
  return `${value < 0 ? "-" : ""}${symbol}${formatCents(Math.abs(value))}`;
}
function formatCents(value) {
  return group(value.toFixed(2));
}
function errorText({ name, error }) {
  const isClaude = name === "Claude";
  const service = isClaude ? "Anthropic" : name;
  switch (error) {
    case "meridian_provider":
      return "Check the Meridian provider ID";
    case "meridian_url":
      return "Check baseURL (HTTPS or loopback)";
    case "meridian_key":
      return "Set the Meridian provider's apiKey";
    case "no_credentials":
      return isClaude ? "Not signed in: claude auth login" : "Not signed in: use /connect";
    case "expired":
      return isClaude ? "Signed out: claude auth login" : `${name} refused the login`;
    case "rate_limited":
      return "Rate limited, retrying later";
    case "unread":
      return `${name} has no numbers yet`;
    case "network":
      return `Can't reach ${service}`;
    case "format":
      return `Unknown response from ${service}`;
    case "no_server":
      return "Add the plugin to opencode.jsonc";
    case null:
      return "";
    default:
      return `HTTP ${error.slice("http_".length)} from ${service}`;
  }
}
function errorOf({ error, fetchedAtMs }, nowMs) {
  const isRecent = fetchedAtMs !== null && nowMs - fetchedAtMs < RECENT_MS;
  return (error === "rate_limited" || error === "unread") && isRecent ? null : error;
}
function planTitle({ name, fetchedAtMs, rows }, nowMs) {
  if (name === "Meridian" && fetchedAtMs !== null) {
    for (const row of rows)
      fetchedAtMs = Math.min(fetchedAtMs, row.observedAtMs ?? fetchedAtMs);
  }
  const ageMs = fetchedAtMs === null ? 0 : nowMs - fetchedAtMs;
  return {
    name: name === "Claude" ? "Claude plan" : name,
    age: ageMs > OLD_MS ? ` · ${formatSpan(ageMs)} ago` : ""
  };
}
function formatResetCountdown(resetsAt, nowMs) {
  const deltaMs = resetsAt === null ? NaN : new Date(resetsAt).getTime() - nowMs;
  if (!Number.isFinite(deltaMs))
    return "--";
  if (deltaMs <= 0)
    return "now";
  return formatSpan(deltaMs);
}
function formatSpan(ms) {
  const minutes = Math.max(1, Math.floor(ms / 60000));
  const hours = Math.floor(minutes / 60);
  const [big, small] = hours >= 24 ? [`${Math.floor(hours / 24)}d`, hours % 24 && `${hours % 24}h`] : [hours && `${hours}h`, minutes % 60 && `${minutes % 60}m`];
  return [big, small].filter(Boolean).join(" ");
}
function formatElapsed(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60)
    return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60)
    return `${minutes}m ${pad(seconds % 60)}s`;
  return `${Math.floor(minutes / 60)}h ${pad(minutes % 60)}m`;
}
function pad(value) {
  return String(value).padStart(2, "0");
}
var WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function formatResetDay(resetsAt) {
  const time = new Date(resetsAt);
  if (Number.isNaN(time.getTime()))
    return "--";
  return `${WEEKDAYS[time.getDay()]} ${pad(time.getHours())}:${pad(time.getMinutes())}`;
}

// src/pause.ts
var PITSTOP_ID = "opencode-pitstop";
var PITSTOP_EVENT = `rpc.${PITSTOP_ID}.changed`;
function readPauses(status) {
  const { stops } = objectOf(status);
  if (!Array.isArray(stops))
    return [];
  return stops.flatMap((stop) => {
    const { limit, sinceMs, untilMs, sessions } = objectOf(stop);
    const { label, percent } = objectOf(limit);
    if (typeof sinceMs !== "number" || !Array.isArray(sessions))
      return [];
    return [
      {
        limit: typeof label === "string" && typeof percent === "number" ? { label, percent } : null,
        sinceMs,
        untilMs: typeof untilMs === "number" ? untilMs : null,
        sessions: sessions.filter((id) => typeof id === "string")
      }
    ];
  });
}
var objectOf = (value) => typeof value === "object" && value !== null ? value : {};
var isHeld = (pauses, sessionID) => pauses.some(({ sessions }) => sessions.includes(sessionID));
function pauseRows(pauses, sessionIDs, nowMs) {
  return pauses.flatMap(({ limit, sinceMs, untilMs, sessions }) => {
    const waiting = sessionIDs.filter((id) => sessions.includes(id)).length;
    if (waiting === 0)
      return [];
    const isOver = untilMs !== null && untilMs <= nowMs;
    return [
      limit ? { text: "Stopped", right: `${nameOf(limit.label)} ${formatPercent(limit.percent)}` } : { text: "Stopped by you", right: `since ${clockOf(sinceMs, nowMs)}` },
      untilMs === null ? { text: "Until you let it go on", right: "" } : isOver ? { text: "Resumes in a moment", right: "" } : { text: `Resumes at ${clockOf(untilMs, nowMs)}`, right: `in ${formatResetCountdown(new Date(untilMs).toISOString(), nowMs)}` },
      ...waiting > 1 ? [{ text: `${waiting} agents wait`, right: "" }] : []
    ];
  });
}
function nameOf(label) {
  const [first = "", ...others] = label.split("·").map((part) => part.trim());
  const name = first.replace(/ ?limit\b/i, "").replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase());
  return [name, ...others.filter((part) => part !== "all models")].join(" ");
}
function clockOf(ms, nowMs) {
  const day = formatResetDay(new Date(ms).toISOString());
  return new Date(ms).toDateString() === new Date(nowMs).toDateString() ? day.slice(4) : day;
}

// src/types.ts
var RPC_ID = "opencode-gauges";
var CLAUDE_ID = "claude-agent";
var SETTINGS_EVENT = `rpc.${RPC_ID}.settings`;
var DEFAULT_SETTINGS = { fullTokens: false };

// src/session.ts
function quotaTarget(directory, providerID, id = providerID) {
  return {
    key: JSON.stringify([directory, providerID, id]),
    directory,
    ids: id === providerID ? { id } : { id, providerID }
  };
}
function isFolderGone(answer) {
  return answer?._tag === "LocationNotFoundError";
}
function sumTokens(sessions) {
  const totals = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 };
  for (const { tokens } of sessions) {
    totals.input += tokens.input;
    totals.output += tokens.output + tokens.reasoning;
    totals.cacheWrite += tokens.cache.write;
    totals.cacheRead += tokens.cache.read;
  }
  return totals;
}
function newTokens(totals) {
  return totals.input + totals.output + totals.cacheWrite;
}
function countOtherModels(own, subagents) {
  const others = subagents.flatMap(({ model, tokens }) => {
    const used = sumTokens([{ tokens }]);
    return model && !isSameModel(model, own) && newTokens(used) + used.cacheRead > 0 ? [modelKey(model)] : [];
  });
  return new Set(others).size;
}
var modelKey = ({ providerID, id }) => `${providerID}/${id}`;
var isSameModel = (one, other) => other !== undefined && modelKey(one) === modelKey(other);
function costOf(sessions, prices) {
  let dollars = 0;
  let known = 0;
  let unknown = 0;
  let estimated = false;
  for (const session of sessions) {
    if (session.cost > 0) {
      dollars += session.cost;
      known++;
      continue;
    }
    const used = sumTokens([session]);
    if (used.input + used.output + used.cacheWrite + used.cacheRead === 0)
      continue;
    const price = prices.get(session.model?.id ?? "") ?? prices.get(priceKey(session.modelName));
    if (!price) {
      unknown++;
      continue;
    }
    known++;
    estimated = true;
    dollars += used.input * price.input + used.output * price.output + used.cacheWrite * cacheWritePrice(session.model, price) + used.cacheRead * price.cacheRead;
  }
  return known === 0 ? null : { dollars, estimated, isPartial: unknown > 0 };
}
function cacheWritePrice(model, price) {
  return model?.providerID === CLAUDE_ID ? 2 * price.input : price.cacheWrite;
}
function costText({ dollars, estimated, isPartial }) {
  return `${isPartial ? "≥ " : estimated ? "≈ " : ""}${formatDollars(dollars)}`;
}
function priceKey(modelName) {
  const name = modelName.toLowerCase().replace(/^claude\s+/, "");
  return `claude-${name.replace(/[\s.]+/g, "-")}`;
}

// src/activity.ts
var CHARS_PER_TOKEN = 4;
var SAMPLE_MS = 500;
var SPEED_SAMPLES = 18;
var MAX_FILES = 3;
var MAX_RAW = 2000;
var FILE_TOOLS = new Set(["write", "edit", "patch"]);
function createReplyWatcher(getSession, lastPromptID) {
  const answered = new Map;
  return (event) => {
    switch (event.type) {
      case "session.execution.succeeded":
      case "session.execution.failed":
      case "session.execution.interrupted": {
        const { sessionID } = event.data;
        const session = getSession(sessionID);
        const promptID = lastPromptID(sessionID);
        if (!session || session.parentID || !promptID || answered.get(sessionID) === promptID)
          return false;
        answered.set(sessionID, promptID);
        return true;
      }
      default:
        return false;
    }
  };
}
function createActivityTracker() {
  const sessions = new Map;
  function handle(event, nowMs) {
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
        if (activity.stream?.kind !== kind)
          activity.stream = { kind, chars: 0, sinceMs: nowMs };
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
        if (!tool)
          return;
        tool.chars += event.data.delta.length;
        if (tool.raw.length < MAX_RAW)
          tool.raw += event.data.delta;
        sample(activity, event.data.delta.length, nowMs);
        return;
      }
      case "session.tool.called": {
        const tool = activityOf(event.data.sessionID, nowMs).tools.find((item) => item.id === event.data.id);
        if (!tool)
          return;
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
        if (!tool || !path)
          return;
        activity.files = [
          ...activity.files.filter((file) => file.path !== path),
          { path, tokens: inputTokens(tool), failed: event.type === "session.tool.failed", atMs: nowMs }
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
  function activityOf(sessionID, nowMs) {
    const activity = sessions.get(sessionID) ?? empty(nowMs);
    sessions.set(sessionID, activity);
    activity.lastEventMs = nowMs;
    return activity;
  }
  return { handle, get: (sessionID) => sessions.get(sessionID) };
}
function empty(nowMs) {
  return { stream: null, tools: [], files: [], lastEventMs: nowMs, startedMs: null, endedMs: null, samples: [] };
}
function sample(activity, chars, nowMs) {
  const slot = Math.floor(nowMs / SAMPLE_MS);
  const last = activity.samples.at(-1);
  if (last?.slot === slot)
    last.chars += chars;
  else
    activity.samples = [...activity.samples, { slot, chars }].slice(-SPEED_SAMPLES);
}
function speedOf(activity, count, nowMs) {
  const bySlot = new Map(activity.samples.map((item) => [item.slot, item.chars]));
  const current = Math.floor(nowMs / SAMPLE_MS);
  return Array.from({ length: count }, (_, index) => bySlot.get(current - count + 1 + index) ?? 0);
}
function estimateTokens(chars) {
  return Math.ceil(chars / CHARS_PER_TOKEN);
}
function pathOf(tool) {
  if (tool.input) {
    const path = tool.input["path"] ?? tool.input["filePath"];
    if (typeof path === "string")
      return path;
    const patch = Object.values(tool.input).find((value) => typeof value === "string");
    return typeof patch === "string" ? patchedFile(patch) : null;
  }
  const match = /"(?:path|filePath)"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(tool.raw);
  if (!match)
    return patchedFile(tool.raw);
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}
function patchedFile(patch) {
  return /\*\*\* (?:Add|Update|Delete) File: (.+?)(?:\\n|\n|$)/.exec(patch)?.[1] ?? null;
}
function inputTokens(tool) {
  const text = Object.entries(tool.input ?? {}).filter(([key]) => key !== "path" && key !== "filePath" && key !== "oldString").map(([, value]) => typeof value === "string" ? value : "").join("");
  return estimateTokens(text.length);
}
function targetOf(tool) {
  const path = pathOf(tool);
  if (path)
    return path;
  if (!tool.input || tool.name === "execute")
    return "";
  const target = ["description", "command", "pattern", "query", "url", "id"].map((key) => tool.input[key]).find((value) => typeof value === "string") ?? "";
  return target.replace(/\s+/g, " ").trim();
}
var hasFailed = (agent) => agent.outcome === "failed" || agent.outcome === "interrupted";
function agentState(agent, isRunning, hasRunningAgents, lastPromptMs) {
  if (isRunning)
    return "running";
  if (hasRunningAgents)
    return "waiting";
  return hasFailed(agent) && (agent.time.idle ?? agent.time.updated) >= lastPromptMs ? "failed" : null;
}

// src/graphics.ts
var MAX_REPLIES = 33;
var EFFORTS = ["low", "medium", "high", "xhigh", "max"];
function goneShare(resetsAt, windowMs, nowMs) {
  const leftMs = resetsAt === null || !windowMs ? NaN : new Date(resetsAt).getTime() - nowMs;
  return Number.isFinite(leftMs) ? Math.max(0, Math.min(1, 1 - leftMs / windowMs)) : null;
}
function paceCell(resetsAt, windowMs, nowMs, width) {
  const gone = goneShare(resetsAt, windowMs, nowMs);
  if (gone === null)
    return null;
  return Math.max(1, Math.min(width - 2, Math.floor(gone * width)));
}
function effortDots(effort) {
  const level = EFFORTS.indexOf(effort) + 1;
  return level === 0 ? null : "●".repeat(level) + "○".repeat(EFFORTS.length - level);
}

// src/details.ts
var PARTS = {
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
  notices: "Notices"
};
function detailsOf(input) {
  const { context, subagents, prices } = input;
  const count = (value) => formatTokens(value, input.fullTokens);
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
      ...cost ? [{ kind: "cost", label: cost.estimated ? "List price" : "Cost", value: costText(cost) }] : [],
      ...subagents.count > 0 ? [{ kind: "subagents", label: subagents.count === 1 ? "In 1 subagent" : `In ${subagents.count} subagents`, value: count(below) }] : []
    ],
    models: modelsOf(usage, prices, count)
  };
}
function contextOf(context, count) {
  if (!context || context.window.measured === 0)
    return { context: null, last: [], parts: [] };
  const { measured, limit, compactionTrigger, lastOutput, lastReasoning } = context.window;
  const { last } = context.cache;
  const times = context.compactionCount;
  const notes = [
    ...limit > 0 && compactionTrigger ? [`compacts at ${count(compactionTrigger)}`] : [],
    ...times > 0 ? [`compacted ${times === 1 ? "once" : `${times} times`}`] : []
  ];
  const sizes = new Map;
  for (const { id, tokens } of context.buckets) {
    const label = PARTS[id] ?? id;
    sizes.set(label, (sizes.get(label) ?? 0) + tokens);
  }
  const estimated = [...sizes.values()].reduce((sum, tokens) => sum + tokens, 0);
  return {
    context: {
      value: limit > 0 ? `${count(measured)} / ${count(limit)}` : count(measured),
      percent: limit > 0 ? Math.min(100, measured / limit * 100) : null,
      share: limit > 0 ? shareOf(measured, limit) : "",
      compactsAt: limit > 0 && compactionTrigger ? Math.min(100, compactionTrigger / limit * 100) : null,
      note: notes.join(" · ")
    },
    last: [
      { kind: "input", label: "Input", value: count(last.input) },
      { kind: "output", label: "Output", value: count(lastOutput) },
      { kind: "reasoning", label: "Reasoning", value: count(lastReasoning) },
      { kind: "cacheWrite", label: "Cache write", value: count(last.cacheWrite) },
      { kind: "cacheRead", label: "Cache read", value: count(last.cacheRead) },
      { kind: "hits", label: "Cache hits", value: hits(last) }
    ],
    parts: [...sizes].filter(([, tokens]) => tokens > 0).sort(([, left], [, right]) => right - left).map(([label, tokens]) => ({
      label,
      value: `~${count(tokens)}`,
      percent: tokens / estimated * 100,
      share: shareOf(tokens, estimated)
    }))
  };
}
function planOf(state, now) {
  if (!state)
    return null;
  const error = errorOf(state, now);
  const { name, age } = planTitle(state, now);
  return {
    title: name + age,
    plan: state.plan,
    limits: state.rows.map((row) => limitOf(row, now)),
    error: error && errorText({ name: state.name, error })
  };
}
function limitOf(row, now) {
  const { percent, resetsAt, amount } = row;
  const value = percent === null ? amount ? formatAmount(amount) : "" : formatPercent(percent);
  if (percent === null)
    return { row, label: row.label, value, left: "", gone: "", isFast: false };
  const gone = goneShare(resetsAt, row.windowMs, now);
  const reset = resetsAt && `resets in ${formatResetCountdown(resetsAt, now)} (${formatResetDay(resetsAt)})`;
  return {
    row,
    label: row.label,
    value,
    left: [`${formatPercent(100 - percent)} left`, reset].filter(Boolean).join(" · "),
    gone: gone === null ? "" : `${formatPercent(gone * 100)} of the time is gone`,
    isFast: gone !== null && percent >= 10 && percent > gone * 100
  };
}
function modelsOf(usage, prices, count) {
  const models = new Map;
  for (const used of usage) {
    const key = used.model ? modelKey(used.model) : used.modelName;
    models.set(key, [...models.get(key) ?? [], used]);
  }
  return [...models.values()].map((all) => ({ name: all[0].modelName || "Unknown model", tokens: newTokens(sumTokens(all)), all })).filter(({ tokens, all }) => tokens > 0 || all.some((used) => read(used.tokens) > 0)).sort((left, right) => right.tokens - left.tokens).map(({ name, tokens, all }) => {
    const cost = costOf(all, prices);
    return { label: name, tokens: `${count(tokens)} tokens`, value: cost ? costText(cost) : "" };
  });
}
var read = (tokens) => tokens.cache.read;
function hits({ input, cacheRead, cacheWrite }) {
  return shareOf(cacheRead, input + cacheRead + cacheWrite);
}
function shareOf(value, total) {
  if (value <= 0 || total <= 0)
    return "0%";
  if (value >= total)
    return "100%";
  const percent = value / total * 100;
  if (percent < 0.1)
    return "<0.1%";
  return `${Math.min(99.9, Math.round(percent * 10) / 10).toFixed(1)}%`;
}

// src/round.ts
var SLACK_MS = 250;
function lastRound(time, seen, nowMs) {
  const startMs = Math.max(time.busy ?? time.created, seen?.startedMs ?? 0);
  const endMs = nowMs ?? Math.max(time.idle ?? time.updated, seen?.endedMs ?? 0);
  return { startMs, endMs: Math.max(startMs, endMs) };
}
function roundTokens(messages, { startMs }, isAll = false) {
  if (!isAll && !messages.some((message) => message.time.created <= startMs + SLACK_MS))
    return null;
  return messages.flatMap(({ type, time, tokens }) => type === "assistant" && tokens && time.created >= startMs ? [tokens] : []);
}

// src/gui/model.ts
var MAX_TOOLS = 3;
var SPEED_SLOTS = 18;
var PATH_CHARS = 30;
var BAR_WIDTH = 249;
function effortOf(model) {
  return model?.variant && model.variant !== "default" ? model.variant : null;
}
function sessionCard(store, modelName) {
  const root = store.routed();
  const session = root ? store.session(root) : undefined;
  if (!root || !session)
    return null;
  const model = store.model(root);
  const usage = [session, ...store.descendants(root)].flatMap(store.usage).map((used) => ({
    ...used,
    modelName: used.model ? modelName(used.model) : ""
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
      { label: "Cache write", value: formatTokens(totals.cacheWrite, store.fullTokens()) }
    ],
    total: formatTokens(newTokens(totals), store.fullTokens()),
    cacheRead: formatTokens(totals.cacheRead, store.fullTokens()),
    cost: cost && {
      label: cost.estimated ? "List price" : "Cost",
      value: costText(cost)
    },
    replies: replies.length > 1 ? replies : [],
    longestReply: `max ${formatTokens(Math.max(0, ...replies), store.fullTokens())}`
  };
}
function sessionDetails(store, modelName, now) {
  const root = store.routed();
  const session = root ? store.session(root) : undefined;
  if (!root || !session)
    return null;
  const named = (item) => store.usage(item).map((used) => ({ ...used, modelName: used.model ? modelName(used.model) : "" }));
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
      fullTokens: store.fullTokens()
    }),
    subtitle: [session.title, model && modelName(model)].filter(Boolean).join(" · "),
    state: context === undefined ? "loading" : context === null ? "missing" : "known",
    plan: plan && { ...plan, isClaude: limits?.name === "Claude" }
  };
}
function activityLines(store, now) {
  const root = store.routed();
  if (!root || !store.session(root))
    return [];
  const idle = !store.idle() ? [] : [{ kind: "idle", tone: "muted", text: "Idle", right: "" }];
  return [...idle, ...pauseLines(store, now), ...sessionLines(store, root, now), ...agentLines(store, root, now)];
}
function pauseLines(store, now) {
  return store.pauses(now).map(({ text, right }) => ({ kind: "paused", tone: text.startsWith("Stopped") ? "paused" : "muted", text, right }));
}
function sessionLines(store, root, now) {
  const activity = store.tracker.get(root);
  const lines = [];
  if (store.isAsking(root)) {
    lines.push({ kind: "asking", tone: "asking", text: "Waiting for you", right: "" });
  } else if (store.isAtWork(root)) {
    const tools = activity?.tools.filter((tool) => tool.name !== "subagent") ?? [];
    const speed = (chars) => ({
      values: activity ? speedOf(activity, SPEED_SLOTS, now) : [],
      tokens: `~${formatTokens(estimateTokens(chars), store.fullTokens())} tok`
    });
    for (const tool of tools.slice(0, MAX_TOOLS)) {
      lines.push({
        kind: "tool",
        tone: "running",
        text: toolText(store, root, tool),
        right: formatElapsed(now - tool.sinceMs),
        ...!tool.input && tool.chars > 0 ? { speed: speed(tool.chars) } : {}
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
        ...chars > 0 ? { speed: speed(chars) } : {}
      });
    } else if (tools.length === 0) {
      const since = activity?.lastEventMs ?? store.session(root)?.time.busy ?? now;
      lines.push({ kind: "working", tone: "running", text: "Working", right: formatElapsed(now - since) });
    }
  }
  for (const file of activity?.files ?? []) {
    if (file.atMs < store.lastPromptMs(root))
      continue;
    lines.push({
      kind: "file",
      tone: file.failed ? "danger" : "success",
      text: fileName(store, root, file.path),
      right: `~${formatTokens(file.tokens, store.fullTokens())} tok`
    });
  }
  return lines;
}
function agentLines(store, root, now) {
  const shown = store.descendants(root).flatMap((agent) => {
    const hasRunningAgents = store.descendants(agent.id).some((item) => store.isRunning(item.id));
    const state = agentState(agent, store.isRunning(agent.id), hasRunningAgents, store.lastPromptMs(root));
    return state ? [{ agent, state }] : [];
  });
  const ordered = [
    ...shown.filter(({ state }) => state !== "failed"),
    ...shown.filter(({ state }) => state === "failed").reverse()
  ];
  return ordered.map(({ agent, state }) => agentLine(store, agent, state, now));
}
function agentLine(store, agent, state, now) {
  const failed = state === "failed";
  const round = lastRound(agent.time, store.tracker.get(agent.id), failed ? null : now);
  const used = store.roundTokens(agent.id);
  const tokens = used && newTokens(sumTokens(used.map((tokens) => ({ tokens }))));
  const step = failed ? agent.outcome : store.isAsking(agent.id) ? "waiting for you" : store.isStopped(agent.id) ? "stopped" : state === "waiting" ? state : currentStep(store, agent.id);
  const isStill = !failed && !store.isMoving(agent.id);
  return {
    kind: "agent",
    agentID: agent.id,
    tone: failed ? "danger" : !isStill ? "running" : store.isAsking(agent.id) || store.pauses(now).length === 0 ? "asking" : "paused",
    text: agent.title ?? "Subagent",
    right: isStill ? "" : formatElapsed(round.endMs - round.startMs),
    detail: {
      text: [agent.agent, step].filter(Boolean).join(" · "),
      right: tokens ? `${formatTokens(tokens, store.fullTokens())} tok` : ""
    }
  };
}
function currentStep(store, id) {
  const activity = store.tracker.get(id);
  const tool = activity?.tools.at(-1);
  return tool ? toolText(store, id, tool) : activity?.stream?.kind ?? "working";
}
function toolText(store, id, tool) {
  const path = pathOf(tool);
  const target = path ? fileName(store, id, path) : targetOf(tool);
  return `${tool.name} ${target}`.trim();
}
function fileName(store, id, path) {
  const letters = [...relative(store, id, path)];
  return letters.length <= PATH_CHARS ? letters.join("") : `…${letters.slice(1 - PATH_CHARS).join("")}`;
}
function relative(store, id, path) {
  const directory = store.session(id)?.location.directory;
  return directory && path.startsWith(`${directory}/`) ? path.slice(directory.length + 1) : path;
}
function planCard(state, now) {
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
      value: row.percent === null ? row.amount ? formatAmount(row.amount) : "" : formatPercent(row.percent),
      percent: row.percent,
      pace: paceCell(row.resetsAt, row.windowMs, now, BAR_WIDTH),
      severity: row.severity,
      reset: shared || !row.resetsAt ? null : `Resets in ${formatResetCountdown(row.resetsAt, now)}`
    })),
    reset: shared ? { left: `Resets in ${formatResetCountdown(shared, now)}`, right: formatResetDay(shared) } : null,
    error: reason ? errorText({ name: state.name, error: reason }) : null,
    loading: !state.error && state.rows.length === 0
  };
}
function clockKey(state, now) {
  if (!state)
    return "";
  const card = planCard(state, now);
  return [card.age, card.error, card.reset?.left, ...card.rows.flatMap((row) => [row.reset, row.pace])].join("|");
}

// src/models.ts
var PAGE_SIZE = 100;
async function readEarlierUsage(session, last, readPage) {
  const usage = new Map;
  let cursor;
  do {
    const page = await readPage(cursor);
    if (!page)
      return null;
    for (const { model, time, tokens, cost = 0 } of page.data) {
      if (time.created < session.time.created)
        return [...usage.values()];
      if (!tokens || isSameModel(model, last))
        continue;
      const known = usage.get(modelKey(model)) ?? { model, tokens: NONE, cost: 0 };
      usage.set(modelKey(model), { model, tokens: combine(known.tokens, tokens, 1), cost: known.cost + cost });
    }
    cursor = page.cursor?.next ?? undefined;
  } while (cursor);
  return [...usage.values()];
}
function splitByModel(session, last, earlier) {
  let { tokens, cost } = session;
  for (const usage of earlier) {
    tokens = combine(tokens, usage.tokens, -1);
    cost -= usage.cost;
  }
  const { input, output, reasoning, cache } = tokens;
  if (Math.min(input, output, reasoning, cache.read, cache.write) < 0)
    return [{ model: last, ...pick(session) }];
  return [...earlier, { model: last, tokens, cost: cost < 0.000000001 ? 0 : cost }];
}
var NONE = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };
var pick = ({ tokens, cost }) => ({ tokens, cost });
function combine(left, right, sign) {
  return {
    input: left.input + sign * right.input,
    output: left.output + sign * right.output,
    reasoning: left.reasoning + sign * right.reasoning,
    cache: {
      read: left.cache.read + sign * right.cache.read,
      write: left.cache.write + sign * right.cache.write
    }
  };
}

// src/providers/helpers.ts
var HOUR = 3600;
var DAY = 24 * HOUR;

// src/usage.ts
var HOUR_MS = 3600000;
var WEEK_MS = 7 * 24 * HOUR_MS;

// src/providers/meridian.ts
var APP_WINDOWS = new Set(["seven_day_oauth_apps", "seven_day_cowork", "seven_day_omelette"]);
function isCurrent(row, now, fetchedAtMs = now) {
  if (row.resetsAt)
    return Date.parse(row.resetsAt) > now;
  if (!row.windowMs)
    return true;
  if (fetchedAtMs === null)
    return false;
  const observedAtMs = Math.min(row.observedAtMs ?? fetchedAtMs, fetchedAtMs);
  return now - observedAtMs < row.windowMs;
}
function meridianState(state, now) {
  const rows = state.rows.filter((row) => isCurrent(row, now, state.fetchedAtMs));
  if (!rows.length && state.fetchedAtMs !== null && !state.error)
    return null;
  return rows.length === state.rows.length ? state : { ...state, rows };
}

// src/gui/store.ts
var STARTUP_MAX_AGE_MS = 5 * 60000;
var REPLY_MIN_AGE_MS = 15000;
var PATIENCE = 3;
var RETRY_S = 5;
var MAX_ROUND_PAGES = 15;
var EMPTY = { name: "Limits", rows: [], plan: null, fetchedAtMs: null, error: null };
function createStore(host) {
  const sessions = new Map;
  const running = new Set;
  const questions = new Map;
  let pauses = [];
  const turns = new Map;
  const answered = new Map;
  const prompts = new Map;
  const replies = new Map;
  const work = new Map;
  const earlier = new Map;
  const limits = new Map;
  let context;
  let prices = new Map;
  let askedPrices = false;
  let settings = DEFAULT_SETTINGS;
  let failures = 0;
  let routed;
  let server;
  let shownProvider;
  let loading;
  let misses = 0;
  const tracker = createActivityTracker();
  const endsReply = createReplyWatcher((id) => sessions.get(id), (id) => prompts.get(id)?.id);
  const directoryOf = (id) => id ? sessions.get(id)?.location.directory : undefined;
  const modelOf = (id) => sessions.get(id)?.model ?? answered.get(id);
  function providerOf(id) {
    const providerID = modelOf(id)?.providerID;
    const directory = directoryOf(id);
    if (!providerID || !directory)
      return;
    return quotaTarget(directory, providerID, host.integrationOf(providerID));
  }
  function inFamily(id) {
    const seen = new Set;
    while (id !== undefined && !seen.has(id)) {
      if (id === routed)
        return true;
      seen.add(id);
      id = sessions.get(id)?.parentID;
    }
    return false;
  }
  async function loadSession(id) {
    const answer = await host.api.get(`/api/session/${id}`);
    if (answer?.data)
      sessions.set(id, answer.data);
    await loadModel(id);
    return sessions.get(id);
  }
  async function loadModel(id) {
    if (!sessions.has(id) || modelOf(id))
      return;
    const answer = await host.api.get(`/api/session/${id}/message?type=assistant&order=desc&limit=1`);
    const model = answer?.data[0]?.model;
    if (model)
      answered.set(id, model);
  }
  async function loadDescendants(id) {
    const children = [];
    let path = `/api/session?parentID=${id}&order=asc&limit=${PAGE_SIZE}`;
    while (path) {
      const page = await host.api.get(path);
      children.push(...page?.data ?? []);
      const next = page?.data.length === PAGE_SIZE ? page.cursor?.next : undefined;
      path = next ? `/api/session?limit=${PAGE_SIZE}&cursor=${encodeURIComponent(next)}` : "";
    }
    for (const child of children)
      sessions.set(child.id, child);
    await Promise.all(children.flatMap((child) => [loadModel(child.id), loadDescendants(child.id)]));
  }
  async function loadRunning() {
    const before = new Map(turns);
    const answer = await host.api.get("/api/session/active");
    if (!answer?.data)
      return;
    for (const id of sessions.keys()) {
      if (turns.get(id) !== before.get(id))
        continue;
      if (id in answer.data)
        running.add(id);
      else
        running.delete(id);
    }
  }
  async function loadQuestions(id) {
    for (const kind of ["form", "permission"]) {
      const answer = await host.api.get(`/api/session/${id}/${kind}`);
      if (Array.isArray(answer?.data))
        for (const { id: question } of answer.data)
          questions.set(question, id);
    }
  }
  async function loadPrompt(id) {
    const answer = await host.api.get(`/api/session/${id}/message?type=user&order=desc&limit=1`);
    const message = answer?.data[0];
    if (message)
      prompts.set(id, { id: message.id, createdMs: message.time.created });
  }
  async function loadReplies(id) {
    const answer = await host.api.get(`/api/session/${id}/message?type=assistant&order=desc&limit=${MAX_REPLIES}`);
    if (!answer)
      return;
    const latest = answer.data[0]?.model;
    if (latest)
      answered.set(id, latest);
    const written = answer.data.flatMap((message) => message.tokens ? [message.tokens.output + message.tokens.reasoning] : []);
    replies.set(id, written.reverse());
  }
  async function loadWork(agent) {
    const mine = workOf(agent.id);
    if (mine.isWhole)
      return;
    const { busy, created, updated } = agent.time;
    const round = { startMs: busy ?? created, endMs: updated };
    const messages = [];
    let path = `/api/session/${agent.id}/message?order=desc&limit=${PAGE_SIZE}`;
    for (let count = 0;count < MAX_ROUND_PAGES && path; count++) {
      const page = await host.api.get(path);
      if (!page)
        return;
      messages.push(...page.data);
      const next = page.cursor?.next;
      path = next ? `/api/session/${agent.id}/message?limit=${PAGE_SIZE}&cursor=${encodeURIComponent(next)}` : "";
      if (!roundTokens(messages, round, !path))
        continue;
      for (const { id, type, time, tokens } of messages)
        if (type === "assistant" && tokens && time.created >= round.startMs)
          mine.replies.set(id, tokens);
      mine.isWhole = true;
      return;
    }
  }
  const lastModelOf = (id) => answered.get(id) ?? sessions.get(id)?.model;
  async function loadEarlier(id) {
    const session = sessions.get(id);
    const last = lastModelOf(id);
    if (!session || !last)
      return;
    const path = `/api/session/${id}/message?type=assistant&limit=${PAGE_SIZE}`;
    const usage = await readEarlierUsage(session, last, (cursor) => host.api.get(path + (cursor ? `&cursor=${encodeURIComponent(cursor)}` : "&order=desc")));
    if (usage)
      earlier.set(id, { lastKey: modelKey(last), usage });
  }
  function workOf(id) {
    const known = work.get(id) ?? { isWhole: false, replies: new Map };
    work.set(id, known);
    return known;
  }
  async function refreshLimits(target, maxAgeMs) {
    const { ids, directory, key } = target;
    const shown = shownProvider;
    const output = await host.api.rpc("limits", { ...ids, maxAgeMs }, directory);
    if (!shown || shown !== shownProvider)
      return;
    if (shown.key !== key) {
      if (shown.ids.id === ids.id && output?.state !== undefined)
        await lookAtLimits();
      return;
    }
    if (output && output.state !== undefined) {
      failures = 0;
      limits.set(key, output.state);
    } else {
      if (++failures < PATIENCE)
        return host.later(RETRY_S, () => {
          if (shown === shownProvider)
            refreshLimits(target, maxAgeMs);
        });
      limits.set(key, { ...limits.get(key) ?? EMPTY, error: "no_server" });
    }
    host.changed();
  }
  async function lookAtLimits() {
    const target = shownProvider;
    if (!target)
      return;
    const output = await host.api.rpc("limits", { ...target.ids, maxAgeMs: null }, target.directory);
    if (target !== shownProvider || output?.state === undefined || isDeepEqual(output.state, limits.get(target.key)))
      return;
    limits.set(target.key, output.state);
    host.changed();
  }
  async function loadContext() {
    const id = routed;
    if (!id)
      return;
    const answer = await host.api.get(`/api/experimental/session/${id}/context/usage?topItems=1`);
    if (routed !== id)
      return;
    if (answer?.data || context?.id !== id)
      context = { id, usage: answer?.data ?? null };
    host.changed();
  }
  async function loadPrices(directory) {
    if (askedPrices)
      return;
    askedPrices = true;
    const output = await host.api.rpc("prices", {}, directory);
    if (!output?.prices) {
      askedPrices = false;
      return;
    }
    prices = new Map(Object.entries(output.prices));
    host.changed();
  }
  async function syncSettings(change = {}) {
    settings = await host.api.rpc("settings", change, directoryOf(routed)) ?? settings;
    host.changed();
  }
  function followProvider() {
    const next = routed ? providerOf(routed) : undefined;
    if (next?.key === shownProvider?.key)
      return;
    shownProvider = next;
    failures = 0;
    if (next)
      refreshLimits(next, STARTUP_MAX_AGE_MS);
  }
  async function open(id, serverKey) {
    if (serverKey !== server) {
      for (const map of [sessions, answered, prompts, replies, work, earlier, limits, turns, running, questions])
        map.clear();
      askedPrices = false;
      server = serverKey;
    }
    routed = id;
    shownProvider = undefined;
    host.changed();
    misses = 0;
    if (id)
      await loadRouted(id);
  }
  async function loadRouted(id) {
    if (loading?.id === id) {
      loading.isLate = true;
      return;
    }
    const mine = loading = { id, isLate: false };
    do {
      mine.isLate = false;
      await loadSession(id);
    } while (mine.isLate && !sessions.has(id) && routed === id);
    if (loading === mine)
      loading = undefined;
    if (routed !== id)
      return;
    misses = sessions.has(id) ? 0 : misses + 1;
    if (misses > 0 && misses < PATIENCE)
      host.later(1, () => {
        if (routed === id && !sessions.has(id))
          loadRouted(id);
      });
    host.changed();
    followProvider();
    loadPrices(directoryOf(id));
    syncSettings();
    await Promise.all([loadDescendants(id), loadPrompt(id), loadReplies(id)]);
    followProvider();
    await loadRunning();
    await Promise.all([id, ...descendants(id).map((agent) => agent.id)].filter((item) => running.has(item)).map(loadQuestions));
    host.changed();
    const shown = descendants(id).filter((agent) => running.has(agent.id) || hasFailed(agent));
    for (const agent of shown)
      await loadWork(agent);
    if (shown.length > 0)
      host.changed();
    for (const item of [id, ...descendants(id).map((agent) => agent.id)]) {
      if (routed !== id)
        return;
      await loadEarlier(item);
    }
    host.changed();
  }
  async function settle(event, id) {
    const session = await loadSession(id);
    if (!session)
      return;
    if (!session.parentID) {
      await loadPrompt(id);
      const provider = providerOf(id);
      if (endsReply(event) && provider)
        refreshLimits(provider, REPLY_MIN_AGE_MS);
      if (id === routed)
        await loadReplies(id);
    }
    if (inFamily(id))
      host.changed();
  }
  function handle(type, data) {
    if (type === PITSTOP_EVENT) {
      pauses = readPauses(data);
      host.changed();
      return;
    }
    if (type === SETTINGS_EVENT) {
      settings = data;
      host.changed();
      return;
    }
    const event = { type, data };
    tracker.handle(event, host.now());
    const details = data;
    if (type.startsWith("form.") || type.startsWith("permission."))
      return handleQuestion(type, data);
    const id = details.sessionID;
    if (!id)
      return;
    const session = sessions.get(id);
    if (!session && id === routed && type !== "session.deleted")
      loadRouted(id);
    switch (type) {
      case "session.created":
        if (inFamily(details.parentID))
          loadSession(id).then(() => host.changed());
        return;
      case "session.execution.started":
        turns.set(id, (turns.get(id) ?? 0) + 1);
        running.add(id);
        work.set(id, { isWhole: true, replies: new Map });
        if (session) {
          session.time.busy = host.now();
          delete session.outcome;
        }
        break;
      case "session.execution.succeeded":
      case "session.execution.failed":
      case "session.execution.interrupted":
        turns.set(id, (turns.get(id) ?? 0) + 1);
        running.delete(id);
        if (session) {
          session.time.idle = host.now();
          session.outcome = type.slice("session.execution.".length);
        }
        settle(event, id);
        break;
      case "session.usage.updated":
        if (session && details.tokens) {
          session.tokens = details.tokens;
          session.cost = details.cost ?? session.cost;
        }
        break;
      case "session.renamed":
        if (session && details.title)
          session.title = details.title;
        break;
      case "session.step.started":
        if (details.model) {
          const isChange = !isSameModel(details.model, lastModelOf(id));
          answered.set(id, details.model);
          if (isChange && inFamily(id))
            loadEarlier(id).then(() => host.changed());
        }
        followProvider();
        break;
      case "session.model.selected":
      case "session.agent.selected":
        if (session && details.model)
          session.model = details.model;
        if (session && details.agent)
          session.agent = details.agent;
        followProvider();
        break;
      case "session.inbox.delivered":
        if (id === routed || session && !session.parentID)
          loadPrompt(id).then(() => host.changed());
        return;
      case "session.step.ended":
        if (details.assistantMessageID && details.tokens)
          workOf(id).replies.set(details.assistantMessageID, details.tokens);
        if (id === routed)
          loadReplies(id).then(() => host.changed());
        return;
      case "session.deleted":
        sessions.delete(id);
        running.delete(id);
        break;
      case "session.text.delta":
      case "session.reasoning.delta":
      case "session.tool.input.delta":
        return;
    }
    if (inFamily(id))
      host.changed();
  }
  function handleQuestion(type, data) {
    const { form, id, requestID, sessionID } = data;
    const question = form?.id ?? requestID ?? id;
    const asker = form?.sessionID ?? sessionID;
    if (!question || !asker)
      return;
    if (type === "form.created" || type === "permission.asked")
      questions.set(question, asker);
    else
      questions.delete(question);
    if (inFamily(asker))
      host.changed();
  }
  const isAsking = (id) => running.has(id) && [...questions.values()].includes(id);
  const isStopped = (id) => running.has(id) && isHeld(pauses, id);
  const isParked = (id) => {
    const below = descendants(id).map((item) => item.id).filter((item) => running.has(item));
    const { stream, tools = [] } = tracker.get(id) ?? {};
    return below.some(isStopped) && !below.some(isAtWork) && !stream && tools.every((tool) => tool.name === "subagent");
  };
  const isAtWork = (id) => running.has(id) && !isAsking(id) && !isStopped(id) && !isParked(id);
  const family = (id) => [id, ...descendants(id).map((item) => item.id)];
  function descendants(rootID) {
    const below = (parentID, seen) => [...sessions.values()].filter((session) => session.parentID === parentID && !seen.has(session.id)).flatMap((session) => [session, ...below(session.id, seen.add(session.id))]);
    return below(rootID, new Set([rootID])).sort((left, right) => left.time.created - right.time.created);
  }
  return {
    open,
    handle,
    followProvider,
    tracker,
    descendants,
    routed: () => routed,
    session: (id) => sessions.get(id),
    model: modelOf,
    usage(session) {
      const last = lastModelOf(session.id);
      const found = earlier.get(session.id);
      return splitByModel(session, last, last && found?.lastKey === modelKey(last) ? found.usage : []);
    },
    isRunning: (id) => running.has(id),
    isAsking,
    isStopped,
    isAtWork,
    pauses: (nowMs) => routed ? pauseRows(pauses, family(routed).filter(isStopped), nowMs) : [],
    isMoving: (id) => family(id).some(isAtWork),
    busy: () => routed !== undefined && family(routed).some(isAtWork),
    idle: () => routed === undefined || !family(routed).some((id) => running.has(id)),
    lastPromptMs: (id) => prompts.get(id)?.createdMs ?? Infinity,
    replies: (id) => replies.get(id) ?? [],
    roundTokens(id) {
      const known = work.get(id);
      return known?.isWhole ? [...known.replies.values()] : null;
    },
    prices: () => prices,
    fullTokens: () => settings.fullTokens,
    toggleFullTokens: () => syncSettings({ fullTokens: !settings.fullTokens }),
    loadContext,
    lookAtLimits,
    context: () => context && context.id === routed ? context.usage : undefined,
    limits: () => {
      const provider = routed ? providerOf(routed) : undefined;
      const state = provider ? limits.get(provider.key) ?? null : null;
      return state?.name === "Meridian" ? meridianState(state, host.now()) : state;
    }
  };
}
var isDeepEqual = (one, other) => JSON.stringify(one) === JSON.stringify(other);

// src/plasma.ts
var DARK = [20, 20, 19];
var LIGHT = [250, 249, 245];
var GRAY = [176, 174, 165];
var ORANGE = [217, 119, 87];
var BLUE = [106, 155, 204];
var GREEN = [120, 140, 93];
function planStyle(plan, mode) {
  const shine = mode === "dark" ? LIGHT : DARK;
  switch (plan) {
    case "Pro":
      return { symbol: "◇", palette: [BLUE, BLUE, shine] };
    case "Team":
      return { symbol: "◇", palette: [GREEN, BLUE, shine] };
    case "Max":
      return { symbol: "◆", palette: [ORANGE, ORANGE, shine] };
    case "Ultra":
    case "Enterprise":
      return { symbol: "✦", palette: [GREEN, BLUE, ORANGE, shine, ORANGE] };
    default:
      return { symbol: "○", palette: [GRAY] };
  }
}

// src/gui/view.ts
var PAD = 12;
var MARGIN = 7;
var COLUMN_WIDTH = BAR_WIDTH + 2 * PAD + MARGIN;
var CARD = { fill: "bg-base", border: "border-weak", radius: 10, pad: PAD, gap: 8 };
var LABEL = { size: 12, color: "text-weak", noWrap: true };
var VALUE = { size: 12, color: "text-base", tabular: true, noWrap: true };
var HINT = { size: 11, color: "text-weaker", tabular: true, noWrap: true };
var ASIDE = { ...VALUE, color: "text-weaker" };
var FILL = { grow: 1, shrink: true, minW: 0, truncate: true };
var BAR_HEIGHT = 6;
var DETAIL_BAR = 8;
var PACE_MARK = { w: 2, h: BAR_HEIGHT + 4, radius: 1, fill: "text-strong" };
var SEVERITY = {
  normal: { tone: "success", color: "text-strong" },
  warning: { tone: "warning", color: "status-warning" },
  critical: { tone: "danger", color: "status-danger" }
};
var [ORANGE2, PURPLE, BLUE2, YELLOW, RED, GREEN2, PINK, CYAN] = [
  "#f59e42",
  "#a78bfa",
  "#60a5fa",
  "#eab308",
  "#f87171",
  "#4ade80",
  "#f472b6",
  "#22d3ee"
];
var SERIES = [ORANGE2, PURPLE, BLUE2, YELLOW, RED, GREEN2, PINK, CYAN, "#a8a29e", "#c08457", "#818cf8", "#2dd4bf", "#facc15"];
var seriesColor = (index) => SERIES[index % SERIES.length];
var COUNTS = {
  input: { mark: BLUE2, color: "status-info" },
  output: { mark: PURPLE, color: "text-base" },
  reasoning: { mark: PINK, color: "text-base" },
  cacheWrite: { mark: YELLOW, color: "status-warning" },
  total: { mark: "text-strong", color: "text-strong" },
  cacheRead: { mark: "text-weaker", color: "text-weak" },
  hits: { mark: GREEN2, color: "status-success" },
  cost: { mark: GREEN2, color: "status-success" },
  subagents: { mark: "text-weaker", color: "text-weak" }
};
function createView(ui) {
  const row = (children, props = {}) => ui.row({ w: "full", gap: 8, align: "center", ...props }, children);
  const pair = (left, right, leftStyle = LABEL, rightStyle = VALUE) => row([ui.text(left, { ...leftStyle, ...FILL }), ui.text(right, rightStyle)]);
  const card = (title, children, extra, age = "", props = {}) => ui.col({ key: title, w: "full", ...CARD, ...props }, [
    row([
      ui.text(title + age, { size: 12, weight: "medium", color: "text-strong", ...FILL }),
      ...extra ? [extra] : []
    ], {
      h: 18
    }),
    ...children
  ]);
  function effort(level) {
    const dots = effortDots(level);
    return [
      ...dots ? [
        ui.row({ gap: 2, align: "center", label: `Effort: ${level}` }, [...dots].map((dot, index) => ui.col({ key: `dot-${index}`, w: 5, h: 5, radius: 3, fill: dot === "●" ? "accent" : "surface-4" })))
      ] : [],
      ui.text(level, LABEL)
    ];
  }
  function sessionCard(data, onDetails) {
    const rows = [
      ...data.model ? [
        row([
          ui.text(data.model, { size: 13, weight: "medium", color: "text-strong", ...FILL }),
          ...data.otherModels ? [ui.text(data.otherModels, LABEL)] : [],
          ...data.effort ? effort(data.effort) : []
        ])
      ] : [],
      ui.col({ w: "full", gap: 4 }, data.tokens.map((line) => pair(line.label, line.value))),
      ui.divider(),
      ui.col({ w: "full", gap: 4 }, [
        pair("Total", data.total, { ...LABEL, color: "text-strong" }, { ...VALUE, weight: "semibold", color: "text-strong" }),
        pair("Cache read", data.cacheRead, { ...LABEL, color: "text-weaker" }, { ...VALUE, color: "text-weak" }),
        ...data.cost ? [pair(data.cost.label, data.cost.value)] : []
      ]),
      ...data.replies.length ? [
        ui.col({ w: "full", gap: 2 }, [
          ui.chart({
            kind: "sparkline",
            w: "full",
            h: 24,
            height: 24,
            series: [{ values: data.replies, color: "accent" }]
          }),
          pair("Output per reply", data.longestReply, HINT, HINT)
        ])
      ] : []
    ];
    return card("Session", rows, undefined, "", {
      hover: "surface-hover",
      press: "surface-press",
      focusable: true,
      cursor: "pointer",
      role: "button",
      label: "Show the session's details",
      onPress: onDetails
    });
  }
  const dot = (fill) => ui.col({ w: 8, h: 8, radius: 4, fill });
  const badgeOf = (plan, isClaude) => {
    const style = isClaude ? planStyle(plan, "dark") : null;
    return ui.badge({ text: style ? `${style.symbol} ${plan}` : plan, variant: "accent" });
  };
  function markedBar(label, percent, tone, at) {
    return ui.box({ w: "full", h: DETAIL_BAR }, [
      ui.progressBar({ w: "full", value: percent, max: 100, height: DETAIL_BAR, tone, label }),
      ...at === null || at >= 1 ? [] : [
        ui.row({ pin: { left: 0, right: 0, top: -2 } }, [
          ui.col({ key: "before", grow: at, minW: 0 }),
          ui.col({ ...PACE_MARK, key: "mark", h: DETAIL_BAR + 4 }),
          ui.col({ key: "after", grow: 1 - at, minW: 0 })
        ])
      ]
    ]);
  }
  function details(data, now) {
    const section = (title, note, children, extra = []) => ui.col({ key: title, w: "full", gap: 11 }, [
      row([
        ui.text(title, { size: 13, weight: "semibold", color: "text-strong", noWrap: true }),
        ...extra,
        ui.col({ grow: 1, minW: 0, h: 1, fill: "border-weak" }),
        ...note ? [ui.text(note, HINT)] : []
      ]),
      ...children
    ]);
    const columns = (rows) => {
      const half = Math.ceil(rows.length / 2);
      const column = (part) => ui.col({ w: "46%", gap: 8 }, part);
      return ui.row({ w: "full", justify: "between", align: "start" }, [column(rows.slice(0, half)), column(rows.slice(half))]);
    };
    const counts = (rows) => columns(rows.map(({ kind, label, value }) => {
      const weight = kind === "total" || kind === "cost" ? { weight: "semibold" } : {};
      const { mark, color } = COUNTS[kind];
      return row([dot(mark), ui.text(label, { ...LABEL, ...FILL }), ui.text(value, { ...VALUE, ...weight, color })]);
    }));
    const limitOf = ({ row: limit, label, value, left, gone, isFast }) => ui.col({ key: label, w: "full", gap: 7 }, [
      pair(label, value, VALUE, { ...VALUE, weight: "semibold", color: SEVERITY[limit.severity].color }),
      ...left ? [
        markedBar(label, limit.percent, SEVERITY[limit.severity].tone, goneShare(limit.resetsAt, limit.windowMs, now)),
        pair(left, gone, { ...HINT, color: isFast ? "status-warning" : "status-success" }, HINT)
      ] : []
    ]);
    const { context, plan } = data;
    const body = ui.col({ w: "full", gap: 28, px: 16, pt: 8, pb: 24 }, [
      ...plan ? [
        section(plan.title, "", [
          ui.col({ w: "full", gap: 16 }, plan.limits.map(limitOf)),
          ...plan.error ? [ui.text(plan.error, { size: 12, color: "status-warning", wrap: true })] : []
        ], plan.plan ? [badgeOf(plan.plan, plan.isClaude)] : [])
      ] : [],
      ...context ? [
        section("Context", context.note, [
          pair(context.value, context.share, VALUE, { ...VALUE, weight: "semibold", color: "text-strong" }),
          ...context.percent === null ? [] : [
            markedBar("Context", context.percent, context.compactsAt !== null && context.percent >= context.compactsAt * 0.9 ? "warning" : "success", context.compactsAt === null ? null : context.compactsAt / 100)
          ]
        ])
      ] : [],
      ...data.parts.length ? [
        section("What fills it", "estimated by OpenCode", [
          ui.row({ w: "full", h: DETAIL_BAR, clip: DETAIL_BAR / 2, gap: 1 }, data.parts.map((part, index) => ui.col({ key: part.label, grow: part.percent, minW: 1, h: DETAIL_BAR, fill: seriesColor(index) }))),
          columns(data.parts.map((part, index) => row([
            dot(seriesColor(index)),
            ui.text(part.label, { ...LABEL, ...FILL }),
            ui.text(part.value, VALUE),
            ui.text(part.share, { ...ASIDE, w: 40, textAlign: "end" })
          ])))
        ])
      ] : [],
      ...data.last.length ? [section("Last request", "", [counts(data.last)])] : [],
      ...data.state === "loading" ? [row([ui.loader({ size: 12 }), ui.text("Reading the context…", LABEL)])] : [],
      ...data.state === "missing" ? [ui.text("This version of OpenCode doesn't tell what fills the context", LABEL)] : [],
      section("Whole session", "", [counts(data.session)]),
      ...data.models.length ? [
        section("By model", "", data.models.map((model) => row([
          ui.text(model.label, { ...VALUE, ...FILL }),
          ui.text(model.tokens, ASIDE),
          ...model.value ? [ui.text(model.value, { ...VALUE, color: "status-success" })] : []
        ])))
      ] : []
    ]);
    return ui.col({ w: "full", shrink: true, minH: 0 }, [
      ui.dialogHeader({ title: "Session", description: data.subtitle }),
      ui.col({ w: "full", shrink: true, minH: 0, scrollY: true }, [body])
    ]);
  }
  function mark(line) {
    const icon = line.tone === "success" ? ui.icon("check", { size: 14, color: "status-success" }) : line.tone === "danger" ? ui.icon("circle-x", { size: 14, color: "status-danger" }) : line.tone === "asking" ? ui.icon("speech-bubble", { size: 14, color: "status-warning" }) : line.tone === "paused" ? ui.icon("clock", { size: 14, color: "status-warning" }) : line.tone === "running" ? ui.loader({ size: 12 }) : null;
    return ui.col({ w: 14, h: 16, center: true }, icon ? [icon] : []);
  }
  function activityLine(line, index, open) {
    const head = row([mark(line), ui.text(line.text, { ...VALUE, ...FILL }), ui.text(line.right, ASIDE)], { gap: 6 });
    const below = [];
    if (line.detail) {
      below.push(row([ui.text(line.detail.text, { ...HINT, ...FILL }), ui.text(line.detail.right, HINT)], { pl: 20, gap: 6 }));
    }
    if (line.speed) {
      below.push(row([
        ui.chart({
          kind: "sparkline",
          grow: 1,
          h: 16,
          height: 16,
          series: [{ values: line.speed.values, color: "accent" }]
        }),
        ui.text(line.speed.tokens, HINT)
      ], { pl: 20, gap: 6 }));
    }
    const agentID = line.agentID;
    return ui.col({
      key: agentID ? `agent-${agentID}` : `line-${index}`,
      w: "full",
      gap: 2,
      mx: -4,
      px: 4,
      py: 2,
      radius: 6,
      ...agentID ? {
        hover: "surface-hover",
        press: "surface-press",
        focusable: true,
        cursor: "pointer",
        role: "button",
        label: `Open ${line.text}`,
        onPress: () => open(agentID)
      } : {}
    }, [head, ...below]);
  }
  function planCard(data) {
    const badge = data.plan ? badgeOf(data.plan, data.isClaude) : undefined;
    return card(data.title, [
      ...data.rows.map((item) => ui.col({ key: item.label, w: "full", gap: 4 }, [
        pair(item.label, item.value, LABEL, { ...VALUE, weight: "semibold", color: SEVERITY[item.severity].color }),
        ...item.percent === null ? [] : [
          ui.box({ w: BAR_WIDTH, h: BAR_HEIGHT }, [
            ui.progressBar({
              w: BAR_WIDTH,
              value: item.percent,
              max: 100,
              height: BAR_HEIGHT,
              tone: SEVERITY[item.severity].tone,
              label: item.label
            }),
            ...item.pace === null ? [] : [ui.col({ ...PACE_MARK, pin: { left: item.pace, top: -2 } })]
          ])
        ],
        ...item.reset ? [ui.text(item.reset, HINT)] : []
      ])),
      ...data.reset ? [pair(data.reset.left, data.reset.right, HINT, HINT)] : [],
      ...data.error ? [ui.text(data.error, { size: 12, color: "status-warning", wrap: true })] : [],
      ...data.loading ? [row([ui.loader({ size: 12 }), ui.text("Loading…", LABEL)], { gap: 6 })] : []
    ], badge, data.age);
  }
  function column(cards, open, onDetails) {
    const content = [
      ...cards.session ? [sessionCard(cards.session, onDetails)] : [],
      ...cards.activity.length ? [
        card("Activity", [
          ui.col({ w: "full", gap: 2 }, cards.activity.map((line, index) => activityLine(line, index, open)))
        ])
      ] : [],
      ...cards.plan ? [planCard(cards.plan)] : []
    ];
    return ui.col({ w: COLUMN_WIDTH, h: "full", pr: MARGIN, pb: MARGIN }, [
      ui.col({ w: "full", h: "full", gap: 8, scrollY: true }, content)
    ]);
  }
  return { column, details };
}

// src/gui/init.ts
var TICK_S = 1;
var LOOK_TICKS = 5;
var MIN_WINDOW = 960;
var DETAILS = "session";
var CHANGES = new Set(["session.step.ended", "session.compaction.ended", "session.revert.committed", "session.model.selected"]);
var plugin = require("@opencode/plugin");
var ui = require("@opencode/ui");
module.exports = plugin.defineWindow((ctx) => {
  const app = ctx.GetService("App");
  const server = ctx.GetService("Server");
  const models = ctx.GetService("Models");
  const layout = ctx.GetService("Layout");
  const tabs = ctx.GetService("Tabs");
  const hidden = ctx.GetService("Store").Value("column-hidden", false);
  const changed = ctx.CreateSignal();
  const dialog = ctx.GetService("Dialog");
  const { column, details } = createView(ui);
  let roomy = true;
  const store = createStore({
    api: {
      async get(path) {
        const response = await server.RequestAsync("GET", path);
        return response.ok ? response.json ?? null : null;
      },
      async rpc(method, input, directory) {
        let response = await server.RpcAsync(RPC_ID, method, input, directory ? { directory } : {});
        if (!response.ok && isFolderGone(response.json))
          response = await server.RpcAsync(RPC_ID, method, input, {});
        return response.ok ? response.json?.output ?? null : null;
      }
    },
    integrationOf: (providerID) => models.List().find((model) => model.providerId === providerID)?.integration || providerID,
    changed: () => changed.Fire(),
    later: (seconds, run) => void task.delay(seconds, run),
    now: () => Date.now()
  });
  const modelName = (ref) => models.Get(ref.providerID, ref.id)?.modelName ?? ref.id;
  function sessionOnScreen() {
    const route = app.Route();
    return route.kind === "session" && route.sessionId ? { id: route.sessionId, server: route.server } : null;
  }
  function follow() {
    const route = app.Route();
    store.open(sessionOnScreen()?.id, route.server ?? undefined);
  }
  for (const prefix of ["session.", "form.", "permission.", SETTINGS_EVENT, PITSTOP_EVENT])
    server.OnEvent(prefix).Connect((event) => {
      store.handle(event.type, event.data);
      const { sessionID } = event.data;
      if (CHANGES.has(event.type) && sessionID === store.routed() && dialog.IsOpen(DETAILS))
        store.loadContext();
    });
  async function loadPauses() {
    const { ok, json } = await server.RpcAsync(PITSTOP_ID, "status", {});
    if (ok)
      store.handle(PITSTOP_EVENT, json?.output);
  }
  server.Connected.Connect((up) => {
    if (!up)
      return;
    follow();
    loadPauses();
  });
  models.Changed.Connect(() => {
    store.followProvider();
    changed.Fire();
  });
  const button = ctx.AddTitlebarItem({
    id: "toggle",
    alwaysInTitlebar: true,
    show: () => sessionOnScreen() && roomy ? {
      label: "Limits",
      title: "Show or hide the session's limits",
      icon: hidden.Get() ? "layout-right" : "layout-right-partial",
      pressed: !hidden.Get()
    } : null,
    run: () => toggle()
  });
  function toggle() {
    hidden.Set(!hidden.Get());
    changed.Fire();
  }
  hidden.Changed.Connect(() => {
    button.Refresh();
    changed.Fire();
  });
  app.RouteChanged.Connect(() => {
    follow();
    button.Refresh();
  });
  ctx.AddCommand({ id: "toggle", title: "Limits: show or hide the column", group: "Limits", run: toggle });
  ctx.AddCommand({
    id: "tokens",
    title: "Limits: short or full token numbers",
    group: "Limits",
    run: () => void store.toggleFullTokens()
  });
  function showDetails() {
    if (!sessionOnScreen())
      return;
    store.loadContext();
    dialog.Open(DETAILS);
  }
  ctx.AddCommand({ id: "session", title: "Limits: show the session's details", group: "Limits", run: showDetails });
  ctx.AddDialog({
    id: DETAILS,
    title: "Session",
    size: "tall",
    render: (view) => view.Memo("details", `${store.routed()}:${changed.Version()}`, () => {
      const data = sessionDetails(store, modelName, Date.now());
      return data ? details(data, Date.now()) : ui.col({});
    })
  });
  ctx.AddSlot({
    id: "column",
    at: "window.right",
    render: (view, props) => {
      const shown = sessionOnScreen();
      const fits = !layout.Narrow() && (props.width ?? MIN_WINDOW) >= MIN_WINDOW;
      if (fits !== roomy) {
        roomy = fits;
        task.defer(() => button.Refresh());
      }
      if (!shown || hidden.Get() || !fits)
        return null;
      return view.Memo("column", `${shown.id}:${changed.Version()}`, () => {
        const now = Date.now();
        const limits = store.limits();
        return column({
          session: sessionCard(store, modelName),
          activity: activityLines(store, now),
          plan: limits ? planCard(limits, now) : null
        }, (sessionID) => tabs.Open({ sessionId: sessionID, ...shown.server ? { server: shown.server } : {} }), showDetails);
      });
    }
  });
  let focused = true;
  let drawnClock = "";
  let timer;
  let ticks = 0;
  function tick() {
    timer = task.delay(TICK_S, tick);
    if (!focused || hidden.Get() || !sessionOnScreen())
      return;
    if (store.idle())
      ticks = 0;
    else if (++ticks % LOOK_TICKS === 0)
      store.lookAtLimits();
    const clock = [clockKey(store.limits(), Date.now()), ...store.pauses(Date.now()).map(({ right }) => right)].join("|");
    if (!store.busy() && clock === drawnClock)
      return;
    drawnClock = clock;
    changed.Fire();
  }
  ctx.FocusChanged.Connect((now) => {
    focused = now;
    if (now)
      changed.Fire();
  });
  ctx.Disposing.Connect(() => task.cancel(timer));
  follow();
  loadPauses();
  tick();
});
