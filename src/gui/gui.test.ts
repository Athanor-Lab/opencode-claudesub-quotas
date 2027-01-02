import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { buildGui, OUTPUT } from "../../scripts/build-gui.js";
import type { LimitsInput } from "../rpc.js";
import type { QuotaState } from "../types.js";

const ROOT = join(import.meta.dir, "..", "..");

describe("the desktop bundle", () => {
  test("is up to date: run `bun run build:gui` after changing src", async () => {
    expect(await readFile(OUTPUT, "utf-8")).toBe(await buildGui());
  });

  test("stays within what the app loads", async () => {
    const code = await readFile(OUTPUT, "utf-8");
    expect(code.length).toBeLessThan(2 * 1024 * 1024);
    expect([...code.matchAll(/require\("([^"]+)"\)/g)].map((match) => match[1])).toEqual([
      "@opencode/plugin",
      "@opencode/ui",
    ]);
    expect(code).not.toMatch(/static \{|this\.#/);
  });

  test("is what the package offers, asking only to call the server part", async () => {
    const manifest = JSON.parse(await readFile(join(ROOT, "package.json"), "utf-8"));
    expect(manifest.exports["./gui-experimental"]).toBe("./gui/plugin.toml");
    expect(manifest.files).toContain("gui");
    const plugin = Bun.TOML.parse(await readFile(join(ROOT, "gui", "plugin.toml"), "utf-8"));
    expect(plugin).toMatchObject({ capabilities: ["server-rpc"], stores: [{ name: "column-hidden" }] });
  });

  test("has the version of the package", async () => {
    const { version } = JSON.parse(await readFile(join(ROOT, "package.json"), "utf-8"));
    expect(Bun.TOML.parse(await readFile(join(ROOT, "gui", "plugin.toml"), "utf-8"))).toMatchObject({ version });
  });
});

interface Node {
  type: string;
  props: Record<string, any>;
  children: Node[];
}

const ui = new Proxy(
  {},
  {
    // Text and icons take what they show first, then their props.
    get: (_, type: string) => (first?: unknown, second?: unknown) =>
      typeof first === "string"
        ? { type, props: { ...(second as object), [type === "text" ? "text" : "name"]: first }, children: [] }
        : { type, props: { ...(first as object) }, children: (second as Node[] | undefined) ?? [] },
  },
);

const all = (node: Node | null): Node[] => (node ? [node, ...node.children.flatMap(all)] : []);
const texts = (node: Node | null) =>
  all(node).flatMap((item) => (item.type === "text" || item.type === "badge" ? [String(item.props["text"])] : []));
/** The words of one card. */
const card = (column: Node | null, title: string) =>
  texts(all(column).find((item) => item.props["key"] === title) ?? null);

function signal<T extends unknown[]>() {
  const callbacks: Array<(...args: T) => void> = [];
  return {
    Connect: (callback: (...args: T) => void) => void callbacks.push(callback),
    fire: (...args: T) => callbacks.forEach((callback) => callback(...args)),
  };
}

const settle = async () => {
  for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setTimeout(resolve, 0));
};

const tokens = (input: number, output: number, read: number, write = 0) => ({
  input,
  output,
  reasoning: 0,
  cache: { read, write },
});

const NOW = Date.now();
const DIRECTORY = "/work/project";
const OPUS = { providerID: "claude-agent", id: "claude-opus-5-6" };
const REPLY = { id: "m", type: "assistant", model: OPUS, time: { created: NOW } };

function session(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    cost: 0,
    tokens: tokens(10_000, 2_000, 500_000, 300),
    time: { created: NOW - 60_000, updated: NOW, idle: NOW },
    location: { directory: DIRECTORY },
    title: id,
    model: { ...OPUS, variant: "high" },
    ...extra,
  };
}

const LIMITS: QuotaState = {
  name: "Claude",
  plan: "Ultra",
  fetchedAtMs: NOW,
  error: null,
  rows: [
    {
      id: "w",
      label: "Weekly",
      percent: 77,
      resetsAt: new Date(NOW + 13 * 3_600_000 + 50_000).toISOString(),
      severity: "warning",
    },
    {
      id: "x",
      label: "Extra usage",
      percent: null,
      amount: { value: 1234.5, unit: "USD" },
      resetsAt: null,
      severity: "normal",
    },
  ],
};

/** Loads the bundle the way the app does, without the globals its runtime lacks. */
async function start(
  options: {
    sessionId?: string | null;
    narrow?: boolean;
    limits?: QuotaState | null;
    limitsFor?: (directory: string) => Promise<QuotaState>;
    /** The session's folder isn't there any more. */
    isFolderDeleted?: boolean;
    serverPart?: boolean;
    /** The sessions used no tokens yet. */
    isNew?: boolean;
    /** Messages of the subagents that work since `busyMs`, newest first. */
    working?: Record<string, object[]>;
    busyMs?: number;
    /** What OpenCode answers about the context. An older one doesn't. */
    context?: object;
    /** What a session asks the user when the window opens. */
    questions?: Record<string, object[]>;
    /** What opencode-pitstop says when the window opens. */
    pitstop?: object;
  } = {},
) {
  const sessions: Record<string, any> = {
    root: session("root"),
    child: session("child", { parentID: "root", agent: "general", title: "Review the change" }),
    other: session("other", { model: { providerID: "openai", id: "gpt-5" } }),
  };
  const prompts: Record<string, string> = { root: "msg_1", other: "msg_9" };
  const asked: LimitsInput[] = [];
  const opened: unknown[] = [];
  const pages: string[] = [];
  const paths: string[] = [];
  if (options.isNew) for (const item of Object.values(sessions)) item.tokens = tokens(0, 0, 0);
  for (const id of Object.keys(options.working ?? {})) sessions[id].time.busy = options.busyMs;
  const events = signal<[{ type: string; data: unknown }]>();
  const routes = signal<[unknown]>();
  const focus = signal<[boolean]>();
  const later: Array<{ seconds: number; run: () => void }> = [];
  let route =
    options.sessionId === null
      ? { kind: "home" }
      : { kind: "session", sessionId: options.sessionId ?? "root", server: "local" };
  let fired = 0;
  let hidden = false;
  const hiddenChanged = signal<[boolean]>();
  let button: any;
  const commands: Record<string, () => void> = {};
  const settings = { fullTokens: false };
  let slot: any;
  let dialog: any;
  let isDialogOpen = false;
  const context = options.context;

  function get(path: string): unknown {
    paths.push(path);
    if (path.startsWith("/api/experimental/")) return context && { data: context };
    const question = /^\/api\/session\/(\w+)\/form$/.exec(path);
    if (question) return { data: options.questions?.[question[1]!] ?? [] };
    if (path === "/api/session/active") return { data: options.working ?? {} };
    const history = /^\/api\/session\/(\w+)\/message\?(?:order=desc&)?limit=\d+(?:&cursor=(\d+))?$/.exec(path);
    if (history) {
      const [, id = "", cursor = "0"] = history;
      pages.push(`${id} ${cursor}`);
      const from = Number(cursor);
      return { data: options.working?.[id]?.slice(from, from + 2) ?? [], cursor: { next: String(from + 2) } };
    }
    const parent = /^\/api\/session\?parentID=(\w+)/.exec(path);
    if (parent) return { data: Object.values(sessions).filter((item) => item.parentID === parent[1]) };
    const message = /^\/api\/session\/(\w+)\/message\?type=(\w+)/.exec(path);
    if (message?.[2] === "user") {
      const id = prompts[message[1]!];
      return { data: id ? [{ id, time: { created: NOW - 30_000 } }] : [] };
    }
    if (message)
      return {
        data: [500, 900].map((output) => ({ ...REPLY, tokens: tokens(0, output, 0) })),
      };
    return { data: sessions[path.split("/").at(-1)!] };
  }

  const services: Record<string, unknown> = {
    App: { Route: () => route, RouteChanged: routes },
    Server: {
      RequestAsync: async (_: string, path: string) => ({ ok: true, status: 200, json: get(path) }),
      RpcAsync: async (rpc: string, method: string, input: any, location: { directory: string }) => {
        if (rpc === "opencode-pitstop") {
          expect([method, input]).toEqual(["status", {}]);
          // Not everyone has it.
          return options.pitstop ? { ok: true, status: 200, json: { output: options.pitstop } } : { ok: false, status: 404 };
        }
        expect(rpc).toBe("opencode-gauges");
        if (method === "limits") asked.push(input);
        if (options.serverPart === false) return { ok: false, status: 404 };
        if (options.isFolderDeleted && location.directory) return { ok: false, status: 404, json: { _tag: "LocationNotFoundError" } };
        if (method === "limits" && options.limitsFor) {
          const state = await options.limitsFor(location.directory);
          return { ok: true, status: 200, json: { output: { state } } };
        }
        if (method === "settings") Object.assign(settings, input);
        const output =
          method === "settings"
            ? { ...settings }
            : method === "prices"
              ? {
                  prices: {
                    "claude-opus-5-6": { input: 0.000004, output: 0.00002, cacheWrite: 0.000005, cacheRead: 2e-7 },
                  },
                }
              : {
                  state: input.id === "claude-agent" ? (options.limits === undefined ? LIMITS : options.limits) : null,
                };
        return { ok: true, status: 200, json: { output } };
      },
      OnEvent: (prefix: string) => ({
        Connect: (run: (event: { type: string; data: unknown }) => void) =>
          events.Connect((event) => event.type.startsWith(prefix) && run(event)),
      }),
      Connected: signal(),
    },
    Models: {
      Get: (_: string, id: string) => ({ modelName: id === "claude-opus-5-6" ? "Claude Opus 5.6" : id }),
      List: () => [{ providerId: "team-proxy", integration: "shared-login" }],
      Changed: signal(),
    },
    Store: {
      Value: () => ({
        Get: () => hidden,
        Set: (value: boolean) => {
          hidden = value;
          hiddenChanged.fire(value);
        },
        Changed: hiddenChanged,
      }),
    },
    Layout: { Narrow: () => options.narrow === true },
    Tabs: { Open: (spec: unknown) => void opened.push(spec) },
    Dialog: { Open: () => void (isDialogOpen = true), IsOpen: () => isDialogOpen },
  };

  const module: { exports?: any } = {};
  const task = {
    delay: (seconds: number, run: () => void) => later.push({ seconds, run }),
    cancel: () => {},
    defer: (run: () => void) => queueMicrotask(run),
  };
  const load = new Function("require", "module", "task", "Intl", "process", await readFile(OUTPUT, "utf-8"));
  load((name: string) => (name === "@opencode/ui" ? ui : { defineWindow: (setup: unknown) => setup }), module, task);
  module.exports({
    CreateSignal: () => ({ Fire: () => void fired++, Version: () => fired, Connect: () => {} }),
    GetService: (name: string) => services[name],
    AddCommand: (spec: { id: string; run: () => void }) => (commands[spec.id] = spec.run),
    AddTitlebarItem: (spec: unknown) => ((button = spec), { Refresh: () => {} }),
    AddSlot: (spec: unknown) => (slot = spec),
    AddDialog: (spec: unknown) => (dialog = spec),
    FocusChanged: focus,
    Disposing: signal(),
  });
  await settle();

  return {
    sessions,
    prompts,
    asked,
    opened,
    pages,
    paths,
    fired: () => fired,
    draw: (width = 1440): Node | null =>
      slot.render({ Memo: (_: string, __: string, build: () => Node) => build() }, { width }),
    /** The open dialog, or null. */
    drawDialog: (): Node | null =>
      isDialogOpen ? dialog.render({ Memo: (_: string, __: string, build: () => Node) => build() }) : null,
    closeDialog: () => void (isDialogOpen = false),
    button: () => button.show(),
    toggle: () => commands["toggle"]!(),
    showDetails: () => commands["session"]!(),
    async toggleTokens() {
      commands["tokens"]!();
      await settle();
    },
    settings,
    focus: focus.fire,
    /** The server has a new session from now on. */
    create: (id: string) => void (sessions[id] = session(id)),
    events: (type: string, data: Record<string, unknown>) => void events.fire({ type, data }),
    async emit(type: string, data: Record<string, unknown>) {
      events.fire({ type, data });
      await settle();
    },
    open(sessionId: string) {
      route = { kind: "session", sessionId, server: "local" };
      routes.fire(route);
      return settle();
    },
    /** Runs what was scheduled, once. */
    async tick() {
      for (const item of later.splice(0)) item.run();
      await settle();
    },
  };
}

const ended = (sessionID: string) => ["session.execution.succeeded", { sessionID }] as const;

describe("the session's details", () => {
  const CONTEXT = {
    compactionCount: 0,
    estimatedTotal: 100,
    window: { measured: 187_420, limit: 1_000_000, compactionTrigger: 850_000, lastOutput: 1_284, lastReasoning: 312 },
    cache: { last: { input: 6, cacheRead: 184_902, cacheWrite: 2_512 } },
    buckets: [
      { id: "shell", tokens: 75 },
      { id: "chat", tokens: 25 },
    ],
  };
  const asks = (paths: string[]) => paths.filter((path) => path.startsWith("/api/experimental/"));

  test("open with a click on the card, and only then ask what fills the context", async () => {
    const app = await start({ context: CONTEXT });
    expect(app.drawDialog()).toBeNull();
    expect(asks(app.paths)).toEqual([]);
    all(app.draw()).find((item) => item.props["key"] === "Session")!.props["onPress"]();
    expect(texts(app.drawDialog())).toContain("Reading the context\u2026");
    await settle();
    expect(asks(app.paths)).toEqual(["/api/experimental/session/root/context/usage?topItems=1"]);
    const words = texts(app.drawDialog()).join(" | ");
    expect(all(app.drawDialog()).find((item) => item.type === "dialogHeader")!.props).toEqual({
      title: "Session",
      description: "root \u00b7 Claude Opus 5.6",
    });
    expect(words).toStartWith("Claude plan | \u2726 Ultra | Weekly | 77% | 23% left \u00b7 resets in ");
    expect(words).toContain("Context | compacts at 850K | 187K / 1.0M | 18.7% | What fills it");
    expect(words).toContain("Shell | ~75 | 75.0% | Messages | ~25 | 25.0% | Last request | Input | 6 | Output | 1.3K");
    expect(words).toContain("In 1 subagent | 12K | By model | Claude Opus 5.6 | 25K tokens | \u2248 $0.36");
    expect(words).not.toContain("Reading");
  });

  test("follow the session while they are open", async () => {
    const app = await start({ context: CONTEXT });
    app.showDetails();
    await settle();
    await app.emit("session.step.ended", { sessionID: "root" });
    await app.emit("session.step.ended", { sessionID: "child" });
    expect(asks(app.paths)).toHaveLength(2);
    app.closeDialog();
    await app.emit("session.step.ended", { sessionID: "root" });
    expect(asks(app.paths)).toHaveLength(2);
  });

  test("say what an older OpenCode can't tell", async () => {
    const app = await start();
    app.showDetails();
    await settle();
    const words = texts(app.drawDialog());
    expect(words).toContain("This version of OpenCode doesn't tell what fills the context");
    expect(words).toContain("Whole session");
    expect(words).not.toContain("Last request");
  });

  test("have nothing to show without a session", async () => {
    const app = await start({ sessionId: null });
    app.showDetails();
    expect(app.drawDialog()).toBeNull();
  });
});

describe("the column", () => {
  test("adds up the session and its subagents, with cache reads out of the total", async () => {
    const app = await start();
    expect(card(app.draw(), "Session")).toEqual([
      "Session",
      "Claude Opus 5.6",
      "high",
      "Input",
      "20K",
      "Output",
      "4.0K",
      "Cache write",
      "600",
      "Total",
      "25K",
      "Cache read",
      "1.0M",
      "List price",
      "\u2248 $0.36",
      "Output per reply",
      "max 900",
    ]);
    const chart = all(app.draw()).find((item) => item.type === "chart");
    expect(chart?.props["series"][0].values).toEqual([900, 500]);
  });

  test("writes all the digits when asked, here or in another window", async () => {
    const app = await start();
    const total = () => card(app.draw(), "Session")[10];
    expect(total()).toBe("25K");
    await app.toggleTokens();
    expect(app.settings).toEqual({ fullTokens: true });
    expect(total()).toBe("24,600");
    await app.emit("rpc.opencode-gauges.settings", { fullTokens: false });
    expect(total()).toBe("25K");
  });

  test("after a change of model, tokens keep the price of the model that used them", async () => {
    const app = await start();
    const cost = () => card(app.draw(), "Session")[14];
    expect(cost()).toBe("\u2248 $0.36");
    // The next step is by a model without a price, and what Opus used still has its own.
    await app.emit("session.step.started", { sessionID: "root", model: { providerID: "claude-agent", id: "new" } });
    expect(cost()).toBe("\u2265 $0.21");
  });

  test("has no cost before the first token", async () => {
    const app = await start({ isNew: true });
    const words = card(app.draw(), "Session");
    expect(words).toContain("Total");
    expect(words.filter((word) => /cost|price|\$/i.test(word))).toEqual([]);
  });

  test("shows the plan with a progress bar per limit and amounts in full", async () => {
    const app = await start();
    const words = card(app.draw(), "Claude plan");
    expect(words).toContain("\u2726 Ultra");
    expect(words).toContain("77%");
    expect(words).toContain("$1,234.50");
    expect(words).toContain("Resets in 13h");
    const bars = all(app.draw()).filter((item) => item.type === "progressBar");
    expect(bars.map((bar) => [bar.props["value"], bar.props["tone"]])).toEqual([[77, "warning"]]);
  });

  test("marks how much of the window is gone, over the bar", async () => {
    const hour = 3_600_000;
    const at = (hours: number) => new Date(NOW + hours * hour + 50_000).toISOString();
    const row = { id: "a", percent: 40, severity: "normal" as const, windowMs: 5 * hour };
    const rows = [
      { ...row, label: "Half", resetsAt: at(2.5) },
      { ...row, label: "Start", resetsAt: at(5) },
      { ...row, label: "Past", resetsAt: at(-1) },
      { ...row, label: "Unknown", resetsAt: at(1), windowMs: undefined },
    ];
    const app = await start({ limits: { ...LIMITS, rows: rows as never } });
    const markOf = (label: string) => {
      const item = all(app.draw()).find((node) => node.props["key"] === label)!;
      // The bar itself stays the app's.
      expect(all(item).filter((node) => node.type === "progressBar")).toHaveLength(1);
      return all(item).find((node) => node.props["pin"])?.props["pin"].left;
    };
    const width = 249;
    expect(markOf("Half")).toBe(Math.floor(width / 2) - 1);
    expect(markOf("Start")).toBe(1);
    expect(markOf("Past")).toBe(width - 2);
    expect(markOf("Unknown")).toBeUndefined();
  });

  test("reads as many replies as the terminal's chart draws", async () => {
    const app = await start();
    expect(app.paths.filter((path) => path.includes("root/message?type=assistant&order=desc&limit=33"))).toHaveLength(
      1,
    );
  });

  test("tells other models, old numbers and unused limits like the terminal", async () => {
    const rows = [
      { id: "a", label: "Weekly", percent: 99.7, resetsAt: null, severity: "critical" as const },
      {
        id: "b",
        label: "Weekly \u00b7 Fable",
        percent: 0,
        resetsAt: null,
        severity: "normal" as const,
        isSingleModel: true,
      },
    ];
    const app = await start({ limits: { ...LIMITS, rows, fetchedAtMs: NOW - 14 * 60_000 } });
    const words = card(app.draw(), "Claude plan");
    expect(words[0]).toBe("Claude plan \u00b7 14m ago");
    expect(words).toContain("99%");
    expect(all(app.draw()).filter((item) => item.type === "progressBar")).toHaveLength(2);
    expect(card(app.draw(), "Session")).not.toContain("+1");
    await app.emit("session.model.selected", {
      sessionID: "child",
      model: { providerID: "claude-agent", id: "haiku" },
    });
    expect(card(app.draw(), "Session")).toContain("+1");
  });

  test("leaves the plan out when the provider doesn't tell its limits", async () => {
    const app = await start({ sessionId: "other" });
    expect(card(app.draw(), "Claude plan")).toEqual([]);
    expect(card(app.draw(), "Session")).toContain("Total");
  });

  test("fills in when the session on screen is only now being created", async () => {
    // The app goes to a new session a moment before the server has it.
    const app = await start({ sessionId: "fresh" });
    expect(card(app.draw(), "Session")).toEqual([]);
    app.create("fresh");
    await app.emit("session.created", { sessionID: "fresh" });
    expect(card(app.draw(), "Session")).toContain("Claude Opus 5.6");
    expect(card(app.draw(), "Activity")).toContain("Idle");
    await app.emit("session.execution.started", { sessionID: "fresh" });
    expect(card(app.draw(), "Activity")).toContain("Working");
  });

  test("looks again by itself when nothing happens in the session, but not forever", async () => {
    const app = await start({ sessionId: "fresh" });
    app.create("fresh");
    await app.tick();
    expect(card(app.draw(), "Session")).toContain("Claude Opus 5.6");

    const gone = await start({ sessionId: "gone" });
    for (let i = 0; i < 10; i++) await gone.tick();
    expect(gone.paths.filter((path) => path === "/api/session/gone")).toHaveLength(3);
  });

  test("fills in also when it missed the creation, and asks once at a time", async () => {
    const app = await start({ sessionId: "fresh" });
    const asked = () => app.paths.filter((path) => path === "/api/session/fresh").length;
    const before = asked();
    // Still not there.
    await app.emit("session.step.started", { sessionID: "fresh", model: { providerID: "claude-agent", id: "claude-opus-5-6" } });
    expect(card(app.draw(), "Session")).toEqual([]);
    expect(asked()).toBe(before + 1);
    app.create("fresh");
    app.events("session.tool.called", { sessionID: "fresh", id: "a", input: {} });
    app.events("session.tool.success", { sessionID: "fresh", id: "a" });
    await app.tick();
    expect(asked()).toBe(before + 2);
    expect(card(app.draw(), "Session")).toContain("Claude Opus 5.6");
    // And never again.
    await app.emit("session.tool.called", { sessionID: "fresh", id: "b", input: {} });
    expect(asked()).toBe(before + 2);
  });

  test("is empty without a session, when hidden and in a narrow window", async () => {
    const home = await start({ sessionId: null });
    expect(home.draw()).toBeNull();
    expect(home.button()).toBeNull();
    expect(home.asked).toEqual([]);

    const narrow = await start({ narrow: true });
    expect(narrow.draw()).toBeNull();
    expect(narrow.button()).toBeNull();

    const app = await start();
    expect(app.draw(900)).toBeNull();
    expect(app.draw()).not.toBeNull();
    expect(app.button()).toMatchObject({ pressed: true, icon: "layout-right-partial" });
    app.toggle();
    expect(app.draw()).toBeNull();
    expect(app.button()).toMatchObject({ pressed: false, icon: "layout-right" });
    app.toggle();
    expect(app.draw()).not.toBeNull();
  });
});

describe("activity", () => {
  test("says that it is idle while nothing works", async () => {
    const app = await start();
    expect(card(app.draw(), "Activity")).toEqual(["Activity", "Idle", ""]);
    const loaders = () => all(app.draw()).filter((item) => item.type === "loader").length;
    // Nothing works, so nothing spins.
    expect(loaders()).toBe(0);
    await app.emit("session.execution.started", { sessionID: "child" });
    expect(card(app.draw(), "Activity")).not.toContain("Idle");
    await app.emit("session.execution.succeeded", { sessionID: "child" });
    expect(card(app.draw(), "Activity")).toContain("Idle");
  });

  test("stands still while a session waits for the user", async () => {
    const app = await start();
    const loaders = () => all(app.draw()).filter((item) => item.type === "loader").length;
    await app.emit("session.execution.started", { sessionID: "root" });
    await app.emit("session.execution.started", { sessionID: "child" });
    expect(loaders()).toBe(2);
    await app.emit("form.created", { form: { id: "frm_1", sessionID: "root" } });
    expect(card(app.draw(), "Activity")).toContain("Waiting for you");
    expect(loaders()).toBe(1);
    await app.emit("permission.asked", { id: "per_1", sessionID: "child" });
    expect(card(app.draw(), "Activity")).toContain("general \u00b7 waiting for you");
    expect(loaders()).toBe(0);
    await app.emit("permission.replied", { requestID: "per_1", sessionID: "child" });
    await app.emit("form.cancelled", { id: "frm_1", sessionID: "root" });
    expect(card(app.draw(), "Activity")).not.toContain("Waiting for you");
    expect(loaders()).toBe(2);
  });

  test("says when opencode-pitstop lets the work go on, and stands still", async () => {
    const stop = { limit: { label: "5-hour limit", percent: 98 }, sinceMs: NOW, untilMs: NOW + 7_830_000, sessions: ["child"] };
    const app = await start({ pitstop: { stops: [stop] }, working: { child: [] }, busyMs: NOW });
    const loaders = () => all(app.draw()).filter((item) => item.type === "loader").length;
    await app.emit("session.execution.started", { sessionID: "root" });
    await app.emit("session.tool.input.started", { sessionID: "root", id: "call_1", name: "subagent" });
    const words = card(app.draw(), "Activity");
    expect(words.slice(1, 3)).toEqual(["Stopped", "5-hour 98%"]);
    expect(words[3]).toStartWith("Resumes at ");
    expect(words).toContain("in 2h 10m");
    expect(words).toContain("general \u00b7 stopped");
    expect(words).not.toContain("Working");
    expect(loaders()).toBe(0);

    await app.emit("rpc.opencode-pitstop.changed", { stops: [{ ...stop, sessions: ["root", "child"] }] });
    expect(card(app.draw(), "Activity")).toContain("2 agents wait");
    await app.emit("rpc.opencode-pitstop.changed", { stops: [] });
    expect(card(app.draw(), "Activity")).toContain("Working");
    expect(loaders()).toBe(2);
  });

  test("knows what was asked before the window opened", async () => {
    const app = await start({ working: { child: [] }, busyMs: NOW, questions: { child: [{ id: "frm_1" }] } });
    expect(card(app.draw(), "Activity")).toContain("general \u00b7 waiting for you");
  });

  test("shows what runs, the files written and the subagents, which open on click", async () => {
    const app = await start();
    const data = { sessionID: "root", id: "call_1" };
    await app.emit("session.execution.started", { sessionID: "root" });
    await app.emit("session.tool.input.started", { ...data, name: "write" });
    await app.emit("session.tool.called", {
      ...data,
      input: { path: `${DIRECTORY}/notes/a.txt`, content: "x".repeat(8_000) },
    });
    expect(card(app.draw(), "Activity")).toContain("write notes/a.txt");

    await app.emit("session.tool.success", data);
    await app.emit("session.text.delta", { sessionID: "root", delta: "word ".repeat(100) });
    const words = card(app.draw(), "Activity");
    expect(words).toContain("Writing the reply");
    expect(words).toContain("~125 tok");
    expect(words).toContain("notes/a.txt");
    expect(words).toContain("~2.0K tok");
    // It has already finished.
    expect(words).not.toContain("Review the change");

    await app.emit("session.execution.started", { sessionID: "child" });
    const running = card(app.draw(), "Activity");
    expect(running).toContain("Review the change");
    expect(running).toContain("general \u00b7 working");
    // Its earlier rounds don't count.
    const steps = async (id: string, output: number) =>
      app.emit("session.step.ended", { sessionID: "child", assistantMessageID: id, tokens: tokens(0, output, 900) });
    await steps("msg_a", 1_200);
    await steps("msg_b", 300);
    expect(card(app.draw(), "Activity")).toContain("1.5K tok");
    const row = all(app.draw()).find((item) => item.props["key"] === "agent-child")!;
    row.props["onPress"]();
    expect(app.opened).toEqual([{ sessionId: "child", server: "local" }]);

    await app.emit("session.execution.succeeded", { sessionID: "child" });
    expect(card(app.draw(), "Activity")).not.toContain("Review the change");
  });

  test("reads what a subagent did in its round before the window was there", async () => {
    const reply = (id: string, created: number, output: number) => ({
      ...REPLY,
      id,
      time: { created },
      tokens: tokens(0, output, 0),
    });
    const messages = [
      reply("old", NOW - 50_000, 90_000),
      reply("one", NOW - 8_000, 4_000),
      reply("two", NOW - 5_000, 3_000),
    ];
    const app = await start({ working: { child: messages.toReversed() }, busyMs: NOW - 9_000 });
    const words = card(app.draw(), "Activity");
    expect(words).toContain("general \u00b7 working");
    expect(words).toContain("7.0K tok");
    // Only as far back as it needs to.
    expect(app.pages).toEqual(["child 0", "child 2"]);
  });

  test("redraws by the clock only while something runs and the window has focus", async () => {
    const app = await start();
    await app.tick();
    const idle = app.fired();
    await app.tick();
    expect(app.fired()).toBe(idle);

    await app.emit("session.execution.started", { sessionID: "child" });
    const running = app.fired();
    await app.tick();
    expect(app.fired()).toBe(running + 1);

    app.focus(false);
    await app.tick();
    expect(app.fired()).toBe(running + 1);
  });
});

describe("fetching the limits", () => {
  test("idle Meridian cards and details drop expired readings, including after regaining focus", async () => {
    const now = Date.now;
    const hour = 3_600_000;
    const limits: QuotaState = {
      ...LIMITS,
      name: "Meridian",
      plan: null,
      rows: [
        { ...LIMITS.rows[0]!, resetsAt: new Date(NOW + 60_000).toISOString() },
        {
          ...LIMITS.rows[0]!,
          id: "session",
          label: "5-hour limit",
          percent: 42,
          windowMs: 5 * hour,
          resetsAt: null,
          observedAtMs: NOW - 3 * hour,
        },
      ],
    };
    try {
      Date.now = () => NOW;
      const app = await start({ limits });
      app.showDetails();
      await app.tick();
      const shown = () => card(app.draw(), "Meridian");
      const details = () => texts(app.drawDialog());
      expect(shown()).toContain("77%");
      expect(details()).toContain("77%");
      const before = app.fired();
      Date.now = () => NOW + 60_000;
      await app.tick();
      expect(app.fired()).toBeGreaterThan(before);
      expect(shown()).not.toContain("77%");
      expect(details()).not.toContain("77%");
      expect(shown()).toContain("42%");
      expect(details()).toContain("42%");
      app.focus(false);
      Date.now = () => NOW + 2 * hour;
      app.focus(true);
      expect(shown()).toEqual([]);
      expect(details()).not.toContain("42%");
      expect(app.asked).toHaveLength(1);
    } finally {
      Date.now = now;
    }
  });

  test("a reply in another folder updates the idle card only for a shared account", async () => {
    for (const shared of [true, false]) {
      let visible = 77;
      const app = await start({
        limitsFor: async (directory) => {
          if (directory === "/other" && shared) visible = 93;
          const percent = directory === DIRECTORY ? visible : 93;
          return { ...LIMITS, rows: [{ ...LIMITS.rows[0]!, percent }] };
        },
      });
      app.sessions.other.model = OPUS;
      app.sessions.other.location = { directory: "/other" };
      expect(card(app.draw(), "Claude plan")).toContain("77%");
      app.asked.length = 0;
      await app.emit(...ended("other"));
      expect(card(app.draw(), "Claude plan")).toContain(shared ? "93%" : "77%");
      expect(app.asked).toEqual([
        { id: "claude-agent", maxAgeMs: 15_000 },
        { id: "claude-agent", maxAgeMs: null },
      ]);
    }
  });

  test("a session whose folder was deleted has the limits all the same", async () => {
    const app = await start({ isFolderDeleted: true });
    expect(card(app.draw(), "Claude plan")).toContain("77%");
  });

  test("keeps the cached card visible while reopening a known session", async () => {
    const app = await start();
    await app.open("other");
    const loading = app.open("root");
    expect(card(app.draw(), "Claude plan")).toContain("77%");
    await loading;
    expect(card(app.draw(), "Claude plan")).toContain("77%");
  });

  test("a late reply cannot replace another folder's quota for the same provider", async () => {
    const first = Promise.withResolvers<QuotaState>();
    const quota = (percent: number) => ({ ...LIMITS, name: "Proxy", rows: [{ ...LIMITS.rows[0]!, percent }] });
    const app = await start({
      sessionId: null,
      limitsFor: async (directory) => directory === DIRECTORY ? first.promise : quota(73),
    });
    const model = { providerID: "team-proxy", id: "claude-opus-5-6" };
    app.sessions.root.model = model;
    app.sessions.other.model = model;
    app.sessions.other.location = { directory: "/other" };
    await app.open("root");
    await app.open("other");
    expect(card(app.draw(), "Proxy")).toContain("73%");
    first.resolve(quota(42));
    await settle();
    expect(card(app.draw(), "Proxy")).toContain("73%");
    expect(app.asked).toEqual([
      { id: "shared-login", providerID: "team-proxy", maxAgeMs: 300_000 },
      { id: "shared-login", providerID: "team-proxy", maxAgeMs: 300_000 },
    ]);
  });

  test("once when a session is opened, then once per prompt when its reply ends", async () => {
    const app = await start();
    expect(app.asked).toEqual([{ id: "claude-agent", maxAgeMs: 300_000 }]);
    app.asked.length = 0;

    // Tool calls, text and subagents don't count.
    await app.emit("session.step.ended", { sessionID: "root" });
    await app.emit("session.tool.success", { sessionID: "root", id: "call_1" });
    await app.emit("session.text.delta", { sessionID: "root", delta: "word" });
    await app.emit(...ended("child"));
    expect(app.asked).toEqual([]);

    await app.emit(...ended("root"));
    expect(app.asked).toEqual([{ id: "claude-agent", maxAgeMs: 15_000 }]);
    // The turn that starts when a subagent reports back.
    await app.emit(...ended("root"));
    expect(app.asked).toHaveLength(1);

    app.prompts["root"] = "msg_2";
    await app.emit("session.execution.failed", { sessionID: "root" });
    expect(app.asked).toHaveLength(2);
  });

  test("again when the model moves to another provider", async () => {
    const app = await start();
    app.asked.length = 0;
    await app.emit("session.model.selected", { sessionID: "root", model: { providerID: "claude-agent", id: "other" } });
    expect(app.asked).toEqual([]);
    await app.emit("session.model.selected", { sessionID: "root", model: { providerID: "openai", id: "gpt-5" } });
    expect(app.asked).toEqual([{ id: "openai", maxAgeMs: 300_000 }]);
    expect(card(app.draw(), "Claude plan")).toEqual([]);
  });

  test("when another session is opened", async () => {
    const app = await start();
    app.asked.length = 0;
    await app.open("other");
    expect(app.asked).toEqual([{ id: "openai", maxAgeMs: 300_000 }]);
  });

  test("looks at what is already known every few seconds while a reply is on, also when it waits", async () => {
    const options = { limits: LIMITS };
    const app = await start(options);
    app.asked.length = 0;
    for (let i = 0; i < 10; i++) await app.tick();
    expect(app.asked).toEqual([]);

    await app.emit("session.execution.started", { sessionID: "root" });
    await app.emit("form.created", { form: { id: "frm_1", sessionID: "root" } });
    // opencode-pitstop asked again before the next request, and stopped it.
    options.limits = { ...LIMITS, rows: [{ ...LIMITS.rows[0]!, percent: 98 }], fetchedAtMs: NOW };
    for (let i = 0; i < 5; i++) await app.tick();
    // Null never makes a request to the provider.
    expect(app.asked).toEqual([{ id: "claude-agent", maxAgeMs: null }]);
    expect(card(app.draw(), "Claude plan")).toContain("98%");

    // The same numbers don't draw again, once the clock has caught up with the new ones.
    await app.tick();
    const fired = app.fired();
    for (let i = 0; i < 5; i++) await app.tick();
    expect(app.asked).toHaveLength(2);
    expect(app.fired()).toBe(fired);

    app.focus(false);
    for (let i = 0; i < 10; i++) await app.tick();
    expect(app.asked).toHaveLength(2);
  });

  test("says that the server part is missing after three tries", async () => {
    const app = await start({ serverPart: false });
    expect(card(app.draw(), "Limits")).toEqual([]);
    await app.tick();
    await app.tick();
    expect(app.asked).toHaveLength(3);
    expect(card(app.draw(), "Limits")).toEqual(["Limits", "Add the plugin to opencode.jsonc"]);
    await app.tick();
    expect(app.asked).toHaveLength(3);
  });
});
