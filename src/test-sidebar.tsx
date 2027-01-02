/** @jsxImportSource @opentui/solid */
/** Draws the cards as OpenCode does, with pretended sessions. Import it before the cards. */
import type { OpenCodeEvent, SessionInfo, SessionMessageInfo } from "@opencode/client";
import { RGBA } from "@opentui/core";
import { testRender, type JSX } from "@opentui/solid";
import { afterEach, expect, mock } from "bun:test";
import { EventEmitter } from "node:events";
import { createSignal } from "solid-js";
import { createStore, produce } from "solid-js/store";
import type { LimitsInput } from "./rpc.js";
import type { QuotaState, Settings } from "./types.js";

/** The room OpenCode leaves in its sidebar. The part that scrolls keeps a column for the scrollbar. */
export const FOOTER_WIDTH = 38;
export const CONTENT_WIDTH = 37;

// Every screen leaves a listener on OpenTUI's console, and Node warns after ten.
EventEmitter.defaultMaxListeners = 0;

let current: unknown;
mock.module("@opencode/plugin/tui", () => ({
  usePlugin: () => current,
  Plugin: { define: (plugin: unknown) => plugin },
}));

const color = RGBA.fromHex;
export const THEME = {
  text: {
    base: color("#eeeeee"),
    muted: color("#808080"),
    feedback: {
      info: { base: color("#0000f1") },
      success: { base: color("#00f200") },
      warning: { base: color("#f3f300") },
      error: { base: color("#f40000") },
    },
  },
  background: { raised: { max: color("#333333") } },
  hue: { accent: { 200: color("#f500f5") } },
  categorical: ["#f6a000", "#a000f6", "#0000f6", "#f6f600"].map((hex) => ({ 200: color(hex) })),
};

export interface PretendedSession {
  id: string;
  parentID?: string;
  running?: boolean;
  messages?: object[];
  [key: string]: unknown;
}

export const tokens = (input = 0, output = 0, write = 0, read = 0) => ({
  input,
  output,
  reasoning: 0,
  cache: { read, write },
});

/** What OpenCode gives a plugin. Only the parts the cards use. */
export function createContext(options: Record<string, unknown> = {}) {
  const [store, setStore] = createStore({
    info: {} as Record<string, SessionInfo>,
    messages: {} as Record<string, SessionMessageInfo[]>,
    active: {} as Record<string, boolean>,
    /** Questions and permissions that wait for the user, by session. */
    forms: {} as Record<string, object[]>,
    permissions: {} as Record<string, object[]>,
    models: [{ id: "opus", providerID: "claude-agent", name: "Claude Opus 5.6" }] as object[],
  });
  const listeners = { focus: new Set<() => void>(), blur: new Set<() => void>() };
  const opened: unknown[] = [];
  const toasts: Array<{ title?: string; message: string; variant?: string }> = [];
  const slots: Record<string, (input: { sessionID: string }) => JSX.Element> = {};
  const commands: Array<{ title: string; group: string; slash: { name: string }; run: () => unknown }> = [];
  const [route, setRoute] = createSignal<{ type: string; sessionID?: string }>({ type: "home" });
  const events = new Set<(event: { details: OpenCodeEvent }) => void>();
  /** Answers of the server part, and what was asked. */
  const server = {
    limits: (_id: string): QuotaState | null => null,
    asked: [] as LimitsInput[],
    settings: { fullTokens: false } as Settings,
    isBroken: false,
    pitstop: null as object | null,
    /** What fills a session's context. An older OpenCode can't tell. */
    contextUsage: async (_input: { sessionID: string }): Promise<object> => Promise.reject(new Error("HTTP 404")),
  };
  const dialogs: Array<() => JSX.Element> = [];

  /** Messages of a session as the server has them, when OpenCode didn't load them all. */
  const stored: Record<string, SessionMessageInfo[]> = {};
  const reads: string[] = [];

  const root = (id: string): string => {
    const parentID = store.info[id]?.parentID;
    return parentID ? root(parentID) : id;
  };
  const context = {
    options,
    theme: THEME,
    themeMode: "dark",
    // The folder the window was opened in, which needn't be the session's.
    location: { directory: "/opened-here" },
    renderer: {
      on: (event: "focus" | "blur", run: () => void) => listeners[event].add(run),
      off: (event: "focus" | "blur", run: () => void) => listeners[event].delete(run),
      getSelection: () => null,
    },
    data: {
      listen: (listener: (event: { details: OpenCodeEvent }) => void) => {
        events.add(listener);
        return () => events.delete(listener);
      },
      session: {
        get: (id: string) => store.info[id],
        status: (id: string) => (store.active[id] ? "running" : "idle"),
        form: { list: (id: string) => store.forms[id] },
        permission: { list: (id: string) => store.permissions[id] },
        // Everyone under the same root, whichever of them is asked for.
        family: (id: string) => Object.keys(store.info).filter((other) => root(other) === root(id)),
        message: {
          list: (id: string) => store.messages[id] ?? [],
          sync: async (id: string) => {
            reads.push(`sync ${id}`);
            await Bun.sleep(1);
            if (stored[id]) setStore("messages", id, stored[id].slice(-2));
          },
        },
      },
      location: {
        // OpenCode has the models of the folders it loaded, and nothing for the others.
        model: { list: (ref?: { directory: string }) => (ref?.directory === "/project" ? store.models : undefined) },
        provider: { list: (_location: { directory: string }): { id: string; integrationID: string }[] => [] },
      },
    },
    ui: {
      format: { path: (path: string) => path },
      router: { current: route, navigate: (route: unknown) => opened.push(route) },
      toast: { show: (toast: (typeof toasts)[number]) => toasts.push(toast) },
      dialog: {
        select: async (_options: { options: Array<{ title: string; value: number }> }): Promise<unknown> => undefined,
        show: (render: () => JSX.Element) => void dialogs.push(render),
        set: (_options: { size?: string; centered?: boolean }) => {},
        clear: () => void dialogs.pop(),
      },
      slot: ({ append, prepend, render }: { append?: string; prepend?: string; render: (typeof slots)[string] }) =>
        (slots[(append ?? prepend)!] = render),
    },
    client: {
      experimental: { session: { contextUsage: (input: { sessionID: string }) => server.contextUsage(input) } },
      message: {
        list: async (input: { sessionID: string; cursor?: string }) => {
          reads.push(`list ${input.sessionID}`);
          await Bun.sleep(1);
          // Two at a time, newest first.
          const from = Number(input.cursor ?? 0);
          const all = (stored[input.sessionID] ?? []).toReversed();
          return { data: all.slice(from, from + 2), cursor: { next: from + 2 < all.length ? String(from + 2) : null } };
        },
      },
      rpc: ({ id }: { id: string }) => ({
        // opencode-pitstop, which not everyone has.
        status: async () => {
          if (id !== "opencode-pitstop" || !server.pitstop) throw new Error("rpc.not_found");
          return server.pitstop;
        },
        limits: async (input: LimitsInput, _options?: { location: { directory: string } }) => {
          server.asked.push(input);
          return { state: server.limits(input.id) };
        },
        settings: async (change: Partial<Settings>) => {
          if (server.isBroken) throw new Error("unavailable");
          return { ...Object.assign(server.settings, change) };
        },
      }),
    },
    storage: {
      store: (_key: string, { initial }: { initial: object }) => {
        const [settings, setSettings] = createStore({ ...initial });
        return [settings, async (change: (draft: object) => void) => setSettings(produce(change))];
      },
    },
    keymap: { layer: (layer: () => { commands: typeof commands }) => commands.push(...layer().commands) },
  };

  function addSession({ id, running = false, messages = [], ...info }: PretendedSession): void {
    const known = {
      id,
      title: id,
      cost: 0,
      tokens: tokens(),
      model: { id: "opus", providerID: "claude-agent" },
      time: { created: 0, updated: 0 },
      location: { directory: "/project" },
    };
    setStore("info", id, { ...known, ...info } as unknown as SessionInfo);
    setStore("messages", id, messages as SessionMessageInfo[]);
    setStore("active", id, running);
  }

  const emit = (type: string, data: object) => {
    const details = { type, data, created: Date.now() } as unknown as OpenCodeEvent;
    for (const listener of events) listener({ details });
  };
  const run = (slash: string) => commands.find((command) => command.slash.name === slash)!.run();

  return {
    context,
    store,
    setStore,
    stored,
    reads,
    listeners,
    opened,
    toasts,
    dialogs,
    slots,
    commands,
    server,
    setRoute,
    emit,
    run,
    addSession,
  };
}

export type PretendedContext = ReturnType<typeof createContext>;

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const clean of cleanups.splice(0)) await clean();
});

/** Tells how many timers are going, of one pace or of any, from now to the end of the test. */
export function watchTimers(paceMs?: number): () => number {
  const going = new Set<unknown>();
  const { setInterval, clearInterval } = globalThis;
  globalThis.setInterval = ((run: () => void, ms: number) => {
    const timer = setInterval(run, ms);
    if (paceMs === undefined || ms === paceMs) going.add(timer);
    return timer;
  }) as typeof globalThis.setInterval;
  globalThis.clearInterval = ((timer: Timer) => {
    going.delete(timer);
    clearInterval(timer);
  }) as typeof globalThis.clearInterval;
  cleanups.push(() => void Object.assign(globalThis, { setInterval, clearInterval }));
  return () => going.size;
}

/** Draws a card in the given width. */
export async function draw({ context }: PretendedContext, card: () => JSX.Element, width = CONTENT_WIDTH, screenWidth = width + 4, height = 60) {
  current = context;
  const node = () => (
    <box width={width} flexDirection="column">
      {card()}
    </box>
  );
  const screen = await testRender(node, { width: screenWidth, height, consoleMode: "disabled" });
  cleanups.push(async () => {
    await screen.dispose();
    screen.renderer.destroy();
  });
  await screen.renderOnce();

  return {
    screen,
    /** The rows of the only card on screen, without its frame. */
    async rows(): Promise<string[]> {
      await screen.renderOnce();
      return rowsOf(screen.captureCharFrame());
    },
    async title(): Promise<string> {
      await screen.renderOnce();
      return /^\u256d\u2500 (.*?) \u2500*\u256e/.exec(screen.captureCharFrame())?.[1] ?? "";
    },
    /** The colors of the first run of text that contains some words. */
    async styleOf(words: string) {
      await screen.renderOnce();
      const spans = screen.captureSpans().lines.flatMap((line) => line.spans);
      return spans.find((span) => span.text.includes(words));
    },
  };
}

/** Reads the rows inside a frame, and checks that its sides are straight. */
function rowsOf(frame: string): string[] {
  const lines = frame.split("\n").map((line) => line.trimEnd());
  const end = lines.findIndex((line) => line.startsWith("\u2570"));
  const card = lines.slice(0, end + 1);
  expect(lines.slice(end + 1).join("")).toBe("");
  if (card.length === 0) return [];
  const width = Bun.stringWidth(card[0]!);
  expect(card.map((line) => Bun.stringWidth(line))).toEqual(card.map(() => width));
  expect(card.at(0)).toMatch(/^\u256d.*\u256e$/);
  expect(card.at(-1)).toMatch(/^\u2570\u2500+\u256f$/);
  return card.slice(1, -1).map((line) => {
    expect(line).toMatch(/^\u2502 .* \u2502$/);
    return line.slice(2, -2);
  });
}
