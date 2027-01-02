/** @jsxImportSource @opentui/solid */
import { afterEach, expect, test } from "bun:test";
import { createRoot } from "solid-js";
import { createLimits } from "./limits.js";
import { createLimitsReader } from "./reader.js";
import { createContext, draw, FOOTER_WIDTH, tokens, type PretendedContext } from "./test-sidebar.js";
import plugin from "./tui.js";
import type { QuotaState } from "./types.js";

const LIMITS: QuotaState = {
  name: "Claude",
  rows: [{ id: "week", label: "Weekly \u00b7 all models", percent: 77, resetsAt: null, severity: "warning" }],
  plan: "Ultra",
  fetchedAtMs: Date.now(),
  error: null,
};

const stops: Array<() => void> = [];
afterEach(() => stops.splice(0).forEach((stop) => stop()));

/** Starts the plugin, with a session on screen unless it is left out. */
async function start(pretended: PretendedContext, sessionID: string | null = "main") {
  if (sessionID) {
    pretended.addSession({ id: sessionID });
    pretended.setRoute({ type: "session", sessionID });
  }
  createRoot((dispose) => {
    const { setup } = plugin as unknown as { setup: (context: unknown) => () => void };
    const stop = setup(pretended.context);
    stops.push(() => (stop(), dispose()));
  });
  await Bun.sleep(5);
}

test("puts the plan at the bottom and the session above", async () => {
  const pretended = createContext();
  pretended.server.limits = () => LIMITS;
  await start(pretended);
  expect(pretended.server.asked).toEqual([{ id: "claude-agent", maxAgeMs: 300_000 }]);

  const content = await draw(pretended, () => pretended.slots["sidebar.content"]!({ sessionID: "main" }));
  expect(await content.title()).toBe("Session");
  const footer = await draw(pretended, () => pretended.slots["sidebar.footer"]!({ sessionID: "main" }), FOOTER_WIDTH);
  expect(await footer.title()).toBe("Claude plan");
  expect(await footer.rows()).toHaveLength(4);
});

test("says when opencode-pitstop lets the work go on, from the start and after a change", async () => {
  const pretended = createContext();
  const stop = { limit: { label: "5-hour limit", percent: 98 }, sinceMs: Date.now(), untilMs: Date.now() + 7_830_000, sessions: ["main"] };
  pretended.server.pitstop = { stops: [stop] };
  await start(pretended);
  pretended.setStore("active", "main", true);
  const content = await draw(pretended, () => pretended.slots["sidebar.content"]!({ sessionID: "main" }));
  const text = async () => {
    await content.screen.renderOnce();
    return content.screen.captureCharFrame();
  };
  expect(await text()).toMatch(/\u2016 stopped +5-hour 98% . *\n. +resumes at .+ in 2h 10m/);
  expect(await text()).not.toContain("working");
  pretended.emit("rpc.opencode-pitstop.changed", { stops: [] });
  expect(await text()).not.toContain("stopped");
  expect(await text()).toContain("working");
});

test("has no plan's card for a provider without limits", async () => {
  const pretended = createContext();
  await start(pretended);
  const footer = await draw(pretended, () => pretended.slots["sidebar.footer"]!({ sessionID: "main" }), FOOTER_WIDTH);
  expect(await footer.rows()).toEqual([]);
});

test("fetches once per prompt, when the reply ends", async () => {
  const pretended = createContext();
  await start(pretended);
  pretended.setStore("messages", "main", [{ id: "prompt-1", type: "user", time: { created: 1 } }] as never);
  pretended.server.asked.length = 0;
  pretended.emit("session.tool.success", { sessionID: "main", id: "a" });
  pretended.emit("session.execution.succeeded", { sessionID: "main" });
  pretended.emit("session.execution.succeeded", { sessionID: "main" });
  expect(pretended.server.asked).toEqual([{ id: "claude-agent", maxAgeMs: 15_000 }]);
});

test("/quota shows the limits in a notification", async () => {
  const pretended = createContext();
  pretended.server.limits = () => LIMITS;
  await start(pretended);
  pretended.run("quota");
  expect(pretended.toasts[0]).toMatchObject({ title: "Claude plan", variant: "info" });
  expect(pretended.toasts[0]!.message).toContain("77%");
});

test("/quota and the sidebar follow a custom Meridian session, /quota-now refreshes it", async () => {
  const pretended = createContext();
  const context = {
    integration: { connection: { active: async () => undefined, resolve: async () => undefined } },
    options: { meridian: ["team-proxy"] },
    provider: { get: async () => ({ data: { settings: { baseURL: "https://proxy.example.com/v1", apiKey: "x" } } }) },
  };
  const read = createLimitsReader(context, createLimits({ file: null }));
  const rpc = pretended.context.client.rpc;
  pretended.context.data.location.provider.list = () => [{ id: "team-proxy", integrationID: "shared-login" }];
  pretended.context.client.rpc = (input) => ({
    ...rpc(input),
    limits: ({ id, maxAgeMs, providerID }) => read(id, maxAgeMs, providerID),
  });
  const realFetch = globalThis.fetch;
  let utilization = 0.42;
  globalThis.fetch = (async () => Response.json({ buckets: [{ type: "five_hour", utilization }] })) as unknown as typeof fetch;
  try {
    pretended.addSession({ id: "main", model: { id: "claude-opus-5-6", providerID: "team-proxy" } });
    pretended.setRoute({ type: "session", sessionID: "main" });
    await start(pretended, null);
    utilization = 0.73;
    pretended.run("quota");
    expect(pretended.toasts[0]?.message).toContain("42%");
    const footer = await draw(pretended, () => pretended.slots["sidebar.footer"]!({ sessionID: "main" }), FOOTER_WIDTH);
    expect(await footer.title()).toBe("Meridian");
    await pretended.run("quota-now");
    expect(pretended.toasts[1]?.message).toContain("73%");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("switching folders asks for the new session's quota even when both use the same provider ID", async () => {
  const app = createContext();
  const model = { providerID: "team-proxy", id: "claude-fable-5-2" };
  app.addSession({ id: "one", model, location: { directory: "/one" } });
  app.addSession({ id: "two", model, location: { directory: "/two" } });
  app.context.data.location.provider.list = ({ directory }) =>
    directory === "/opened-here" ? [] : [{ id: "team-proxy", integrationID: "shared-login" }];
  const rpc = app.context.client.rpc;
  app.context.client.rpc = (input) => ({
    ...rpc(input),
    limits: async ({ id }, options) => {
      const directory = options?.location.directory;
      const percent = directory === "/one" ? 42 : 73;
      return { state: id === "shared-login" ? { ...LIMITS, rows: [{ ...LIMITS.rows[0]!, percent }] } : null };
    },
  });
  app.setRoute({ type: "session", sessionID: "one" });
  await start(app, null);
  app.run("quota");
  expect(app.toasts[0]?.message).toContain("42%");
  app.setRoute({ type: "session", sessionID: "two" });
  app.run("quota");
  expect(app.toasts[1]?.message).toContain("on their way");
  await Bun.sleep(5);
  app.run("quota");
  expect(app.toasts[2]?.message).toContain("73%");
});

test("a session whose folder was deleted has the limits of the window's folder", async () => {
  const app = createContext();
  app.addSession({ id: "main", model: { id: "gpt", providerID: "team" }, location: { directory: "/deleted" } });
  // OpenCode knows nothing of a folder that isn't there.
  app.context.data.location.provider.list = (({ directory }: { directory: string }) =>
    directory === "/deleted" ? undefined : [{ id: "team", integrationID: "shared-login" }]) as never;
  const asked: unknown[] = [];
  const rpc = app.context.client.rpc;
  app.context.client.rpc = (input) => ({
    ...rpc(input),
    limits: async ({ id }, options) => {
      asked.push([id, options?.location?.directory]);
      if (options?.location) throw { _tag: "LocationNotFoundError", message: "Location not found: /deleted" };
      return { state: LIMITS };
    },
  });
  await start(app, null);
  app.setRoute({ type: "session", sessionID: "main" });
  await Bun.sleep(5);
  app.run("quota");
  expect(app.toasts[0]?.message).toContain("77%");
  expect(asked).toEqual([
    ["shared-login", "/deleted"],
    ["shared-login", undefined],
  ]);
});

test("a folder that is only starting isn't asked about elsewhere", async () => {
  const app = createContext();
  const folders: unknown[] = [];
  const rpc = app.context.client.rpc;
  app.context.client.rpc = (input) => ({
    ...rpc(input),
    limits: async (_, options) => {
      folders.push(options?.location?.directory);
      throw { _tag: "RpcError", type: "rpc.unavailable" };
    },
  });
  await start(app);
  expect(folders).toEqual(["/project"]);
});

test("a provider named constructor has no reading until the server answers", async () => {
  const app = createContext();
  await start(app, null);
  app.addSession({ id: "main", model: { id: "opus", providerID: "constructor" } });
  app.setRoute({ type: "session", sessionID: "main" });
  app.run("quota");
  expect(app.toasts[0]?.message).toContain("on their way");
});

test("/quota says why there is nothing to show", async () => {
  const pretended = createContext();
  await start(pretended, null);
  pretended.run("quota");
  pretended.addSession({ id: "main" });
  pretended.setRoute({ type: "session", sessionID: "main" });
  // The answer comes a moment later, and then says that there are no limits.
  pretended.run("quota");
  await Bun.sleep(5);
  pretended.run("quota");
  expect(pretended.toasts.map((toast) => toast.message)).toEqual([
    "Open a session to see its limits",
    "The limits are on their way, try again in a moment",
    "This provider doesn't tell its limits",
  ]);
});

test("the commands are grouped like their titles", async () => {
  const pretended = createContext();
  await start(pretended);
  expect(pretended.commands.map(({ group, slash }) => [group, slash.name])).toEqual([
    ["Limits", "quota"],
    ["Limits", "quota-now"],
    ["Limits", "quota-session"],
    ["Limits", "quota-refresh"],
    ["Limits", "quota-tokens"],
  ]);
  let options: string[] = [];
  pretended.context.ui.dialog.select = async (dialog) => void (options = dialog.options.map((option) => option.title));
  await pretended.run("quota-refresh");
  expect(options[0]).toBe("After every prompt (default)");
});

test("/quota-tokens holds in every window", async () => {
  const pretended = createContext();
  await start(pretended);
  pretended.addSession({ id: "main", tokens: tokens(524_454) });
  const card = await draw(pretended, () => pretended.slots["sidebar.content"]!({ sessionID: "main" }));
  const input = async () => {
    await card.screen.renderOnce();
    return /input +(\S+)/.exec(card.screen.captureCharFrame())?.[1];
  };
  expect(await input()).toBe("524K");

  const choose = (value: unknown) => (pretended.context.ui.dialog.select = async () => value);
  choose(true);
  await pretended.run("quota-tokens");
  expect(pretended.server.settings).toEqual({ fullTokens: true });
  expect(await input()).toBe("524,454");
  // Another window changes it back.
  pretended.emit("rpc.opencode-gauges.settings", { fullTokens: false });
  expect(await input()).toBe("524K");
  // Closed without choosing.
  choose(undefined);
  await pretended.run("quota-tokens");
  expect(await input()).toBe("524K");

  expect(pretended.toasts).toEqual([]);
  pretended.server.isBroken = true;
  choose(true);
  await pretended.run("quota-tokens");
  expect(await input()).toBe("524K");
  expect(pretended.toasts).toHaveLength(1);
});

test("the session's details open in the middle of the screen", async () => {
  const pretended = createContext();
  const placed: object[] = [];
  pretended.context.ui.dialog.set = (options) => void placed.push(options);
  await start(pretended);
  pretended.addSession({ id: "main" });
  pretended.setRoute({ type: "session", sessionID: "main" });
  await pretended.run("quota-session");
  expect(pretended.dialogs).toHaveLength(1);
  expect(placed).toEqual([{ size: "large", centered: true }]);
});
