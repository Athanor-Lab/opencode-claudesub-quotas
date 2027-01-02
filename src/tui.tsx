/** @jsxImportSource @opentui/solid */
import { Plugin } from "@opencode/plugin/tui";
import { createEffect, createMemo, createSignal, on, Show } from "solid-js";
import { ActivityCard } from "./activity-card.js";
import { createActivityTracker, createReplyWatcher } from "./activity.js";
import { PlanCard, SessionCard } from "./cards.js";
import { planTitle, renderPanel } from "./format.js";
import { createEarlierReader } from "./models-reader.js";
import { PITSTOP_EVENT, readPauses, type Pause } from "./pause.js";
import { PitStop, Quotas, type LimitsOutput, type SettingsInput } from "./rpc.js";
import { loadPrices } from "./pricing.js";
import { SessionDialog } from "./session-dialog.js";
import { isFolderGone, quotaTarget, type Prices, type QuotaTarget } from "./session.js";
import { SETTINGS_EVENT, type QuotaState, type Settings } from "./types.js";

const TICK_MS = 5_000;
const STARTUP_MAX_AGE_MS = 5 * 60_000;
const REPLY_MIN_AGE_MS = 15_000;
/** Failed questions in a row before saying that the server part is missing. */
const PATIENCE = 3;

const EMPTY: QuotaState = { name: "Limits", rows: [], plan: null, fetchedAtMs: null, error: null };

const REFRESH_OPTIONS = [
  { title: "After every prompt (default)", value: 0 },
  { title: "Every 30 seconds", value: 30 },
  { title: "Every 60 seconds", value: 60 },
  { title: "Every 90 seconds", value: 90 },
  { title: "Every 2 minutes", value: 120 },
  { title: "Every 5 minutes", value: 300 },
];

const TOKEN_OPTIONS = [
  { title: "524K (default)", value: false },
  { title: "524,454", value: true },
];

export default Plugin.define({
  id: "opencode-gauges",
  setup(context) {
    // 0 seconds means "after every prompt".
    const [settings, updateSettings] = context.storage.store("settings", {
      initial: { refreshSeconds: 0 },
    });
    // By folder and provider. Null is a provider that has no limits to show.
    const [states, setStates] = createSignal<Record<string, QuotaState | null>>({});
    const [now, setNow] = createSignal(Date.now());
    // Null until the server part tells it.
    const [pauses, setPauses] = createSignal<readonly Pause[]>([]);
    const [fullTokens, setFullTokens] = createSignal<boolean | null>(null);
    const [prices, setPrices] = createSignal<Prices>(new Map());
    const { session: sessions } = context.data;
    const quotas = context.client.rpc(Quotas);

    function providerOf(sessionID: string): QuotaTarget | undefined {
      const session = sessions.get(sessionID);
      if (!session?.model) return;
      const { location, model: { providerID } } = session;
      const { provider } = context.data.location;
      const providers = provider.list(location) ?? provider.list(context.location);
      return quotaTarget(location.directory, providerID, providers?.find((provider) => provider.id === providerID)?.integrationID);
    }
    const current = createMemo<QuotaTarget | undefined>(() => {
      const route = context.ui.router.current();
      return route.type === "session" ? providerOf(route.sessionID) : undefined;
    }, undefined, { equals: (a, b) => a?.key === b?.key });
    const stateOf = (target: QuotaTarget | undefined) => target && states()[target.key];

    let failures = 0;
    /** Null only looks at what is already known, also from other windows. */
    async function update(target: QuotaTarget | undefined, maxAgeMs: number | null) {
      if (!target) return;
      const { key, directory, ids } = target;
      const input = { ...ids, maxAgeMs };
      try {
        const { state } = (await quotas.limits(input, { location: { directory } }).catch((error: unknown) => {
          // The window's folder is still there.
          if (isFolderGone(error)) return quotas.limits(input);
          throw error;
        })) as unknown as LimitsOutput;
        failures = 0;
        setStates((all) => ({ ...all, [key]: state }));
      } catch {
        // The server part starts a little after the sidebar.
        if (++failures < PATIENCE) return;
        setStates((all) => ({ ...all, [key]: { ...(all[key] ?? EMPTY), error: "no_server" } }));
      }
      setNow(Date.now());
    }

    /** Reads the settings, after changing the given ones. They hold in every window. */
    async function syncSettings(change: SettingsInput = {}): Promise<boolean> {
      try {
        setFullTokens(((await quotas.settings(change)) as Settings).fullTokens);
        return true;
      } catch {
        return false;
      }
    }

    function tick() {
      // The server part starts a little after the sidebar.
      if (fullTokens() === null) void syncSettings();
      const target = current();
      if (settings.refreshSeconds > 0) return update(target, settings.refreshSeconds * 1000);
      const known = stateOf(target);
      const isSettled = known === null || Boolean(known?.fetchedAtMs);
      return update(target, isSettled ? null : STARTUP_MAX_AGE_MS);
    }

    void loadPrices().then(setPrices);
    // Only what it says from now on is an event.
    const pitstop = context.client.rpc(PitStop);
    void pitstop.status({}).then((status) => setPauses(readPauses(status)), () => {});
    void syncSettings();
    // Also when the session changes to a model of another provider.
    createEffect(on(current, (target) => void update(target, STARTUP_MAX_AGE_MS)));
    const timer = setInterval(() => void tick(), TICK_MS);
    const tracker = createActivityTracker();
    const endsReply = createReplyWatcher(
      (id) => sessions.get(id),
      (id) => sessions.message.list(id).findLast((message) => message.type === "user")?.id,
    );
    const unsubscribe = context.data.listen(({ details }) => {
      tracker.handle(details, Date.now());
      if (details.type === PITSTOP_EVENT) setPauses(readPauses(details.data));
      if (details.type === SETTINGS_EVENT) setFullTokens((details.data as Settings).fullTokens);
      if (settings.refreshSeconds === 0 && endsReply(details)) {
        void update(providerOf((details.data as { sessionID: string }).sessionID), REPLY_MIN_AGE_MS);
      }
    });

    // Reads a long session once, for the card and for the details.
    const earlierOf = createEarlierReader(context.client.message);
    function showDetails(sessionID: string): void {
      context.ui.dialog.show(() => (
        <SessionDialog
          sessionID={sessionID}
          prices={prices()}
          fullTokens={fullTokens() === true}
          earlierOf={earlierOf}
          limits={stateOf(providerOf(sessionID))}
          now={now()}
        />
      ));
      context.ui.dialog.set({ size: "large", centered: true });
    }

    context.ui.slot({
      append: "sidebar.content",
      render: (input) => (
        <box flexDirection="column">
          <SessionCard
            sessionID={input.sessionID}
            prices={prices()}
            fullTokens={fullTokens() === true}
            earlierOf={earlierOf}
            onOpen={() => showDetails(input.sessionID)}
          />
          <ActivityCard sessionID={input.sessionID} tracker={tracker} fullTokens={fullTokens() === true} pauses={pauses()} />
        </box>
      ),
    });
    context.ui.slot({
      prepend: "sidebar.footer",
      render: (input) => (
        <Show when={stateOf(providerOf(input.sessionID))}>
          {(state) => <PlanCard state={state()} now={now()} />}
        </Show>
      ),
    });

    /** Null is a provider without limits, and undefined one that hasn't answered yet. */
    function whyNoLimits(state: null | undefined): string {
      if (context.ui.router.current().type !== "session") return "Open a session to see its limits";
      if (state === null) return "This provider doesn't tell its limits";
      return "The limits are on their way, try again in a moment";
    }

    function showPanel(title: string | null, duration: number) {
      const state = stateOf(current());
      if (!state) return context.ui.toast.show({ message: whyNoLimits(state), variant: "info" });
      context.ui.toast.show({
        title: title ?? planTitle(state, Date.now()).name,
        message: renderPanel(state, Date.now()),
        variant: state.error ? "warning" : "info",
        duration,
      });
    }

    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "quota.show",
          title: "Limits: show limits",
          group: "Limits",
          palette: true,
          slash: { name: "quota" },
          run: () => showPanel(null, 8000),
        },
        {
          id: "quota.now",
          title: "Limits: refresh now",
          group: "Limits",
          palette: true,
          slash: { name: "quota-now" },
          run: async () => {
            const target = current();
            await update(target, 0);
            if (current() === target) showPanel(stateOf(target)?.error ? "Refresh failed" : "Limits refreshed", 5000);
          },
        },
        {
          id: "quota.session",
          title: "Limits: show the session's details",
          group: "Limits",
          palette: true,
          slash: { name: "quota-session" },
          run: () => {
            const route = context.ui.router.current();
            if (route.type === "session") return showDetails(route.sessionID);
            context.ui.toast.show({ message: "Open a session to see its details", variant: "info" });
          },
        },
        {
          id: "quota.refresh",
          title: "Limits: set refresh interval",
          group: "Limits",
          palette: true,
          slash: { name: "quota-refresh" },
          run: async () => {
            const seconds = await context.ui.dialog.select({
              title: "Refresh the limits",
              current: settings.refreshSeconds,
              options: REFRESH_OPTIONS,
            });
            if (seconds === undefined) return;
            await updateSettings((draft) => {
              draft.refreshSeconds = seconds;
            });
            void tick();
          },
        },
        {
          id: "quota.tokens",
          title: "Limits: short or full token numbers",
          group: "Limits",
          palette: true,
          slash: { name: "quota-tokens" },
          run: async () => {
            const isFull = await context.ui.dialog.select({
              title: "Write tokens as",
              current: fullTokens() === true,
              options: TOKEN_OPTIONS,
            });
            if (isFull === undefined || (await syncSettings({ fullTokens: isFull }))) return;
            context.ui.toast.show({ message: "The setting couldn't be saved", variant: "warning" });
          },
        },
      ],
    }));

    return () => {
      clearInterval(timer);
      unsubscribe();
    };
  },
});
