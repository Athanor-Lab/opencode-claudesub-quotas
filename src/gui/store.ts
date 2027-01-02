import type { OpenCodeEvent } from "@opencode/client";
import { createActivityTracker, createReplyWatcher, hasFailed } from "../activity.js";
import type { ContextUsage } from "../details.js";
import type { LimitsOutput, PricesOutput, SettingsInput } from "../rpc.js";
import { MAX_REPLIES } from "../graphics.js";
import { isHeld, pauseRows, PITSTOP_EVENT, readPauses, type Pause } from "../pause.js";
import { PAGE_SIZE as PAGE, readEarlierUsage, splitByModel, type ModelUsage } from "../models.js";
import { meridianState } from "../providers/meridian.js";
import { roundTokens, type Round } from "../round.js";
import { isSameModel, modelKey, quotaTarget, type Prices, type QuotaTarget, type Tokens } from "../session.js";
import { DEFAULT_SETTINGS, SETTINGS_EVENT, type QuotaState, type Settings } from "../types.js";

export const STARTUP_MAX_AGE_MS = 5 * 60_000;
export const REPLY_MIN_AGE_MS = 15_000;
/** Failed questions in a row before saying that the server part is missing. */
const PATIENCE = 3;
const RETRY_S = 5;
/** Rounds with more messages than this show no tokens. */
const MAX_ROUND_PAGES = 15;

const EMPTY: QuotaState = { name: "Limits", rows: [], plan: null, fetchedAtMs: null, error: null };

export interface ModelRef {
  id: string;
  providerID: string;
  variant?: string;
}

/** A session as `GET /api/session` answers it. The app's own list has no token totals. */
export interface SessionInfo {
  id: string;
  parentID?: string;
  agent?: string;
  model?: ModelRef;
  cost: number;
  tokens: Tokens;
  outcome?: string;
  title?: string;
  time: { created: number; updated: number; busy?: number; idle?: number };
  location: { directory: string };
}

export interface Api {
  /** The JSON answer of a GET, or null when it failed. */
  get<T>(path: string): Promise<T | null>;
  /** The answer of the server part, or null when it isn't there. */
  rpc<T>(method: "limits" | "prices" | "settings", input: object, directory: string | undefined): Promise<T | null>;
}

export interface StoreHost {
  api: Api;
  /** The integration that signs in to a provider. */
  integrationOf(providerID: string): string;
  /** What is on screen changed. */
  changed(): void;
  later(seconds: number, run: () => void): void;
  now(): number;
}

type Page<T> = { data: T[]; cursor?: { next?: string } };
type Message = {
  id: string;
  time: { created: number };
  model: ModelRef;
  type: string;
  cost?: number;
  tokens?: Tokens;
};

/** The replies of a subagent's last round, by message. */
interface Work {
  /** Its start was seen or read. Until then some replies may be missing. */
  isWhole: boolean;
  replies: Map<string, Tokens>;
}

/** Follows the session on screen, its subagents and the limits of its provider. */
export function createStore(host: StoreHost) {
  const sessions = new Map<string, SessionInfo>();
  const running = new Set<string>();
  /** Questions and permissions that wait for the user: their ID, and the session that asked. */
  const questions = new Map<string, string>();
  let pauses: Pause[] = [];
  /** Counts turns that started or ended, so a late answer doesn't undo them. */
  const turns = new Map<string, number>();
  /** The model that answered last, for sessions that never chose one. */
  const answered = new Map<string, ModelRef>();
  const prompts = new Map<string, { id: string; createdMs: number }>();
  const replies = new Map<string, number[]>();
  const work = new Map<string, Work>();
  /** What sessions used before their last change of model, with the last model. */
  const earlier = new Map<string, { lastKey: string; usage: ModelUsage[] }>();
  /** By folder and provider. Null is a provider that has no limits to show. */
  const limits = new Map<string, QuotaState | null>();
  /** What fills the context of the session in the details. Null when OpenCode can't tell. */
  let context: { id: string; usage: ContextUsage | null } | undefined;
  let prices: Prices = new Map();
  let askedPrices = false;
  let settings = DEFAULT_SETTINGS;
  let failures = 0;
  let routed: string | undefined;
  let server: string | undefined;
  let shownProvider: QuotaTarget | undefined;
  /** The session on screen while the server is asked for it, and whether something happened in it since. */
  let loading: { id: string; isLate: boolean } | undefined;
  /** How many times in a row the session on screen wasn't there. */
  let misses = 0;

  const tracker = createActivityTracker();
  const endsReply = createReplyWatcher(
    (id) => sessions.get(id),
    (id) => prompts.get(id)?.id,
  );

  const directoryOf = (id: string | undefined) => (id ? sessions.get(id)?.location.directory : undefined);

  const modelOf = (id: string): ModelRef | undefined => sessions.get(id)?.model ?? answered.get(id);

  function providerOf(id: string): QuotaTarget | undefined {
    const providerID = modelOf(id)?.providerID;
    const directory = directoryOf(id);
    if (!providerID || !directory) return;
    return quotaTarget(directory, providerID, host.integrationOf(providerID));
  }

  /** Whether a session is the one on screen or one of its subagents. */
  function inFamily(id: string | undefined): boolean {
    const seen = new Set<string>();
    while (id !== undefined && !seen.has(id)) {
      if (id === routed) return true;
      seen.add(id);
      id = sessions.get(id)?.parentID;
    }
    return false;
  }

  async function loadSession(id: string): Promise<SessionInfo | undefined> {
    const answer = await host.api.get<{ data: SessionInfo }>(`/api/session/${id}`);
    if (answer?.data) sessions.set(id, answer.data);
    await loadModel(id);
    return sessions.get(id);
  }

  async function loadModel(id: string): Promise<void> {
    if (!sessions.has(id) || modelOf(id)) return;
    const answer = await host.api.get<Page<Message>>(`/api/session/${id}/message?type=assistant&order=desc&limit=1`);
    const model = answer?.data[0]?.model;
    if (model) answered.set(id, model);
  }

  async function loadDescendants(id: string): Promise<void> {
    const children: SessionInfo[] = [];
    let path = `/api/session?parentID=${id}&order=asc&limit=${PAGE}`;
    while (path) {
      const page = await host.api.get<Page<SessionInfo>>(path);
      children.push(...(page?.data ?? []));
      const next = page?.data.length === PAGE ? page.cursor?.next : undefined;
      path = next ? `/api/session?limit=${PAGE}&cursor=${encodeURIComponent(next)}` : "";
    }
    for (const child of children) sessions.set(child.id, child);
    await Promise.all(children.flatMap((child) => [loadModel(child.id), loadDescendants(child.id)]));
  }

  async function loadRunning(): Promise<void> {
    const before = new Map(turns);
    const answer = await host.api.get<{ data: Record<string, unknown> }>("/api/session/active");
    if (!answer?.data) return;
    for (const id of sessions.keys()) {
      if (turns.get(id) !== before.get(id)) continue;
      if (id in answer.data) running.add(id);
      else running.delete(id);
    }
  }

  /** What a session that runs is asking, for a window that opens in the meantime. */
  async function loadQuestions(id: string): Promise<void> {
    for (const kind of ["form", "permission"]) {
      const answer = await host.api.get<{ data: unknown }>(`/api/session/${id}/${kind}`);
      if (Array.isArray(answer?.data)) for (const { id: question } of answer.data as Array<{ id: string }>) questions.set(question, id);
    }
  }

  async function loadPrompt(id: string): Promise<void> {
    const answer = await host.api.get<Page<Message>>(`/api/session/${id}/message?type=user&order=desc&limit=1`);
    const message = answer?.data[0];
    if (message) prompts.set(id, { id: message.id, createdMs: message.time.created });
  }

  async function loadReplies(id: string): Promise<void> {
    const answer = await host.api.get<Page<Message>>(
      `/api/session/${id}/message?type=assistant&order=desc&limit=${MAX_REPLIES}`,
    );
    if (!answer) return;
    const latest = answer.data[0]?.model;
    if (latest) answered.set(id, latest);
    const written = answer.data.flatMap((message) =>
      message.tokens ? [message.tokens.output + message.tokens.reasoning] : [],
    );
    replies.set(id, written.reverse());
  }

  /** Reads the replies of a round that started before the window saw it. */
  async function loadWork(agent: SessionInfo): Promise<void> {
    const mine = workOf(agent.id);
    if (mine.isWhole) return;
    const { busy, created, updated } = agent.time;
    const round: Round = { startMs: busy ?? created, endMs: updated };
    const messages: Message[] = [];
    let path = `/api/session/${agent.id}/message?order=desc&limit=${PAGE}`;
    for (let count = 0; count < MAX_ROUND_PAGES && path; count++) {
      const page = await host.api.get<Page<Message>>(path);
      if (!page) return;
      messages.push(...page.data);
      const next = page.cursor?.next;
      path = next ? `/api/session/${agent.id}/message?limit=${PAGE}&cursor=${encodeURIComponent(next)}` : "";
      if (!roundTokens(messages, round, !path)) continue;
      for (const { id, type, time, tokens } of messages)
        if (type === "assistant" && tokens && time.created >= round.startMs) mine.replies.set(id, tokens);
      mine.isWhole = true;
      return;
    }
  }

  /** The model that wrote the last reply. The session's own is the one chosen for the next. */
  const lastModelOf = (id: string): ModelRef | undefined => answered.get(id) ?? sessions.get(id)?.model;

  async function loadEarlier(id: string): Promise<void> {
    const session = sessions.get(id);
    const last = lastModelOf(id);
    if (!session || !last) return;
    const path = `/api/session/${id}/message?type=assistant&limit=${PAGE}`;
    const usage = await readEarlierUsage(session, last, (cursor) =>
      host.api.get<Page<Message>>(path + (cursor ? `&cursor=${encodeURIComponent(cursor)}` : "&order=desc")),
    );
    if (usage) earlier.set(id, { lastKey: modelKey(last), usage });
  }

  function workOf(id: string): Work {
    const known = work.get(id) ?? { isWhole: false, replies: new Map<string, Tokens>() };
    work.set(id, known);
    return known;
  }

  /** `maxAgeMs` 0 always fetches. The server shares one request between all the windows. */
  async function refreshLimits(target: QuotaTarget, maxAgeMs: number): Promise<void> {
    const { ids, directory, key } = target;
    const shown = shownProvider;
    const output = await host.api.rpc<LimitsOutput>("limits", { ...ids, maxAgeMs }, directory);
    if (!shown || shown !== shownProvider) return;
    if (shown.key !== key) {
      // Another folder may share this account. Only the server knows, so read our folder's cache.
      if (shown.ids.id === ids.id && output?.state !== undefined) await lookAtLimits();
      return;
    }
    if (output && output.state !== undefined) {
      failures = 0;
      limits.set(key, output.state);
    } else {
      // The server part starts a little after the window.
      if (++failures < PATIENCE) return host.later(RETRY_S, () => {
        if (shown === shownProvider) void refreshLimits(target, maxAgeMs);
      });
      limits.set(key, { ...(limits.get(key) ?? EMPTY), error: "no_server" });
    }
    host.changed();
  }

  /** Takes what the server already knows, because another window or plugin can have asked. Makes no request to the provider. */
  async function lookAtLimits(): Promise<void> {
    const target = shownProvider;
    if (!target) return;
    const output = await host.api.rpc<LimitsOutput>("limits", { ...target.ids, maxAgeMs: null }, target.directory);
    if (target !== shownProvider || output?.state === undefined || isDeepEqual(output.state, limits.get(target.key))) return;
    limits.set(target.key, output.state);
    host.changed();
  }

  /** Asks what fills the context of the session on screen. Only the details need it. */
  async function loadContext(): Promise<void> {
    const id = routed;
    if (!id) return;
    const answer = await host.api.get<{ data: ContextUsage }>(`/api/experimental/session/${id}/context/usage?topItems=1`);
    if (routed !== id) return;
    // What is on screen is better than nothing.
    if (answer?.data || context?.id !== id) context = { id, usage: answer?.data ?? null };
    host.changed();
  }

  async function loadPrices(directory: string | undefined): Promise<void> {
    if (askedPrices) return;
    askedPrices = true;
    const output = await host.api.rpc<PricesOutput>("prices", {}, directory);
    if (!output?.prices) {
      askedPrices = false;
      return;
    }
    prices = new Map(Object.entries(output.prices));
    host.changed();
  }

  /** Reads the settings, after changing the given ones. They hold in every window. */
  async function syncSettings(change: SettingsInput = {}): Promise<void> {
    settings = (await host.api.rpc<Settings>("settings", change, directoryOf(routed))) ?? settings;
    host.changed();
  }

  /** Fetches the limits when the session on screen moves to another provider. */
  function followProvider(): void {
    const next = routed ? providerOf(routed) : undefined;
    if (next?.key === shownProvider?.key) return;
    shownProvider = next;
    failures = 0;
    if (next) void refreshLimits(next, STARTUP_MAX_AGE_MS);
  }

  /** The window shows another session, or none. */
  async function open(id: string | undefined, serverKey: string | undefined): Promise<void> {
    if (serverKey !== server) {
      for (const map of [sessions, answered, prompts, replies, work, earlier, limits, turns, running, questions]) map.clear();
      askedPrices = false;
      server = serverKey;
    }
    routed = id;
    shownProvider = undefined;
    host.changed();
    misses = 0;
    if (id) await loadRouted(id);
  }

  /** The app goes to a new session a moment before the server has it, so an event of that session asks again. */
  async function loadRouted(id: string): Promise<void> {
    if (loading?.id === id) {
      loading.isLate = true;
      return;
    }
    const mine = (loading = { id, isLate: false });
    do {
      mine.isLate = false;
      await loadSession(id);
    } while (mine.isLate && !sessions.has(id) && routed === id);
    if (loading === mine) loading = undefined;
    if (routed !== id) return;
    misses = sessions.has(id) ? 0 : misses + 1;
    // Also when nothing happens in it.
    if (misses > 0 && misses < PATIENCE)
      host.later(1, () => {
        if (routed === id && !sessions.has(id)) void loadRouted(id);
      });
    host.changed();
    followProvider();
    void loadPrices(directoryOf(id));
    void syncSettings();
    await Promise.all([loadDescendants(id), loadPrompt(id), loadReplies(id)]);
    followProvider();
    await loadRunning();
    await Promise.all([id, ...descendants(id).map((agent) => agent.id)].filter((item) => running.has(item)).map(loadQuestions));
    host.changed();
    // The others left the card.
    const shown = descendants(id).filter((agent) => running.has(agent.id) || hasFailed(agent));
    for (const agent of shown) await loadWork(agent);
    if (shown.length > 0) host.changed();
    for (const item of [id, ...descendants(id).map((agent) => agent.id)]) {
      if (routed !== id) return;
      await loadEarlier(item);
    }
    host.changed();
  }

  /** A turn ended. Reads what it cost, and fetches the limits if it answered a prompt. */
  async function settle(event: OpenCodeEvent, id: string): Promise<void> {
    const session = await loadSession(id);
    if (!session) return;
    if (!session.parentID) {
      await loadPrompt(id);
      const provider = providerOf(id);
      if (endsReply(event) && provider) void refreshLimits(provider, REPLY_MIN_AGE_MS);
      if (id === routed) await loadReplies(id);
    }
    if (inFamily(id)) host.changed();
  }

  function handle(type: string, data: unknown): void {
    if (type === PITSTOP_EVENT) {
      pauses = readPauses(data);
      host.changed();
      return;
    }
    if (type === SETTINGS_EVENT) {
      settings = data as Settings;
      host.changed();
      return;
    }
    const event = { type, data } as OpenCodeEvent;
    tracker.handle(event, host.now());
    const details = data as Partial<SessionInfo> & { sessionID?: string; assistantMessageID?: string };
    if (type.startsWith("form.") || type.startsWith("permission.")) return handleQuestion(type, data);
    const id = details.sessionID;
    if (!id) return;
    const session = sessions.get(id);
    if (!session && id === routed && type !== "session.deleted") void loadRouted(id);

    switch (type) {
      case "session.created":
        if (inFamily(details.parentID)) void loadSession(id).then(() => host.changed());
        return;
      case "session.execution.started":
        turns.set(id, (turns.get(id) ?? 0) + 1);
        running.add(id);
        work.set(id, { isWhole: true, replies: new Map() });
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
        void settle(event, id);
        break;
      case "session.usage.updated":
        if (session && details.tokens) {
          session.tokens = details.tokens;
          session.cost = details.cost ?? session.cost;
        }
        break;
      case "session.renamed":
        if (session && details.title) session.title = details.title;
        break;
      case "session.step.started":
        if (details.model) {
          const isChange = !isSameModel(details.model, lastModelOf(id));
          answered.set(id, details.model);
          if (isChange && inFamily(id)) void loadEarlier(id).then(() => host.changed());
        }
        followProvider();
        break;
      case "session.model.selected":
      case "session.agent.selected":
        if (session && details.model) session.model = details.model;
        if (session && details.agent) session.agent = details.agent;
        followProvider();
        break;
      case "session.inbox.delivered":
        // The session on screen may still be loading, when it was just created.
        if (id === routed || (session && !session.parentID)) void loadPrompt(id).then(() => host.changed());
        return;
      case "session.step.ended":
        if (details.assistantMessageID && details.tokens)
          workOf(id).replies.set(details.assistantMessageID, details.tokens);
        if (id === routed) void loadReplies(id).then(() => host.changed());
        return;
      case "session.deleted":
        sessions.delete(id);
        running.delete(id);
        break;
      case "session.text.delta":
      case "session.reasoning.delta":
      case "session.tool.input.delta":
        // Many a second: the clock redraws them.
        return;
    }
    if (inFamily(id)) host.changed();
  }

  function handleQuestion(type: string, data: unknown): void {
    const { form, id, requestID, sessionID } = data as {
      form?: { id: string; sessionID: string };
      id?: string;
      requestID?: string;
      sessionID?: string;
    };
    const question = form?.id ?? requestID ?? id;
    const asker = form?.sessionID ?? sessionID;
    if (!question || !asker) return;
    if (type === "form.created" || type === "permission.asked") questions.set(question, asker);
    else questions.delete(question);
    if (inFamily(asker)) host.changed();
  }

  /** For OpenCode a session still runs while it waits for the user. */
  const isAsking = (id: string) => running.has(id) && [...questions.values()].includes(id);
  const isStopped = (id: string) => running.has(id) && isHeld(pauses, id);
  /** A session that only waits for its subagents, when they are stopped. */
  const isParked = (id: string) => {
    const below = descendants(id).map((item) => item.id).filter((item) => running.has(item));
    const { stream, tools = [] } = tracker.get(id) ?? {};
    return below.some(isStopped) && !below.some(isAtWork) && !stream && tools.every((tool) => tool.name === "subagent");
  };
  const isAtWork = (id: string): boolean => running.has(id) && !isAsking(id) && !isStopped(id) && !isParked(id);
  const family = (id: string) => [id, ...descendants(id).map((item) => item.id)];

  /** The subagents of a session, however deep, oldest first. */
  function descendants(rootID: string): SessionInfo[] {
    const below = (parentID: string, seen: Set<string>): SessionInfo[] =>
      [...sessions.values()]
        .filter((session) => session.parentID === parentID && !seen.has(session.id))
        .flatMap((session) => [session, ...below(session.id, seen.add(session.id))]);
    return below(rootID, new Set([rootID])).sort((left, right) => left.time.created - right.time.created);
  }

  return {
    open,
    handle,
    followProvider,
    tracker,
    descendants,
    routed: () => routed,
    session: (id: string) => sessions.get(id),
    model: modelOf,
    /** What a session used, by model. */
    usage(session: SessionInfo): ModelUsage[] {
      const last = lastModelOf(session.id);
      const found = earlier.get(session.id);
      return splitByModel(session, last, last && found?.lastKey === modelKey(last) ? found.usage : []);
    },
    isRunning: (id: string) => running.has(id),
    isAsking,
    isStopped,
    isAtWork,
    /** What opencode-pitstop holds of the session on screen. */
    pauses: (nowMs: number) => (routed ? pauseRows(pauses, family(routed).filter(isStopped), nowMs) : []),
    /** Whether something moves: a session or one of its subagents that works, and doesn't wait for the user. */
    isMoving: (id: string) => family(id).some(isAtWork),
    /** The same for the session on screen. */
    busy: () => routed !== undefined && family(routed).some(isAtWork),
    idle: () => routed === undefined || !family(routed).some((id) => running.has(id)),
    lastPromptMs: (id: string) => prompts.get(id)?.createdMs ?? Infinity,
    replies: (id: string) => replies.get(id) ?? [],
    /** The tokens of each reply in a subagent's last round, or null while they aren't all known. */
    roundTokens(id: string): Tokens[] | null {
      const known = work.get(id);
      return known?.isWhole ? [...known.replies.values()] : null;
    },
    prices: () => prices,
    fullTokens: () => settings.fullTokens,
    toggleFullTokens: () => syncSettings({ fullTokens: !settings.fullTokens }),
    loadContext,
    lookAtLimits,
    /** Undefined until OpenCode answers. */
    context: () => (context && context.id === routed ? context.usage : undefined),
    limits: () => {
      // The session can already be cached while open() waits for its latest details.
      const provider = routed ? providerOf(routed) : undefined;
      const state = provider ? (limits.get(provider.key) ?? null) : null;
      return state?.name === "Meridian" ? meridianState(state, host.now()) : state;
    },
  };
}

export type Store = ReturnType<typeof createStore>;

const isDeepEqual = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);
