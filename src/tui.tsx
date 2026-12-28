/** @jsxImportSource @opentui/solid */
import { Plugin } from "@opencode/plugin/tui";
import { createSignal } from "solid-js";
import { ActivityCard } from "./activity-card.js";
import { createActivityTracker, createReplyWatcher } from "./activity.js";
import { readShared, refresh } from "./cache.js";
import { PlanCard, SessionCard } from "./cards.js";
import { renderPanel } from "./format.js";
import { loadPrices, type Prices } from "./session.js";
import type { QuotaState } from "./types.js";

const TICK_MS = 5_000;
const STARTUP_MAX_AGE_MS = 5 * 60_000;
const REPLY_MIN_AGE_MS = 15_000;

const REFRESH_OPTIONS = [
  { title: "After every reply (default)", value: 0 },
  { title: "Every 30 seconds", value: 30 },
  { title: "Every 60 seconds", value: 60 },
  { title: "Every 90 seconds", value: 90 },
  { title: "Every 2 minutes", value: 120 },
  { title: "Every 5 minutes", value: 300 },
];

export default Plugin.define({
  id: "opencode-claudesub-quotas",
  setup(context) {
    // 0 seconds means "after every reply".
    const [settings, updateSettings] = context.storage.store("settings", {
      initial: { refreshSeconds: 0 },
    });
    const [state, setState] = createSignal<QuotaState>({ rows: [], plan: null, fetchedAtMs: null, error: null });
    const [now, setNow] = createSignal(Date.now());
    const [prices, setPrices] = createSignal<Prices>(new Map());

    async function update(maxAgeMs: number) {
      setState(await refresh(maxAgeMs));
      setNow(Date.now());
    }

    async function tick() {
      if (settings.refreshSeconds > 0) return update(settings.refreshSeconds * 1000);
      // Only picks up what another terminal fetched.
      setState(await readShared());
      setNow(Date.now());
    }

    void loadPrices().then(setPrices);
    void update(STARTUP_MAX_AGE_MS);
    const timer = setInterval(() => void tick(), TICK_MS);
    const tracker = createActivityTracker();
    const { session: sessions } = context.data;
    const endsReply = createReplyWatcher(
      (id) => sessions.get(id),
      (id) => sessions.message.list(id).findLast((message) => message.type === "user")?.id,
    );
    const unsubscribe = context.data.listen(({ details }) => {
      tracker.handle(details, Date.now());
      if (settings.refreshSeconds === 0 && endsReply(details)) {
        void update(REPLY_MIN_AGE_MS);
      }
    });

    context.ui.slot({
      append: "sidebar.content",
      render: (input) => (
        <box flexDirection="column">
          <SessionCard sessionID={input.sessionID} prices={prices()} />
          <ActivityCard sessionID={input.sessionID} tracker={tracker} />
        </box>
      ),
    });
    context.ui.slot({
      prepend: "sidebar.footer",
      render: () => <PlanCard state={state()} now={now()} />,
    });

    function showPanel(title: string, duration: number) {
      const current = state();
      context.ui.toast.show({
        title,
        message: renderPanel(current, Date.now()),
        variant: current.error ? "warning" : "info",
        duration,
      });
    }

    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "quota.show",
          title: "Claude plan: show limits",
          group: "Quota",
          palette: true,
          slash: { name: "quota" },
          run: () => showPanel("Claude plan", 8000),
        },
        {
          id: "quota.now",
          title: "Claude plan: refresh now",
          group: "Quota",
          palette: true,
          slash: { name: "quota-now" },
          run: async () => {
            await update(0);
            showPanel(state().error ? "Refresh failed" : "Limits refreshed", 5000);
          },
        },
        {
          id: "quota.refresh",
          title: "Claude plan: set refresh interval",
          group: "Quota",
          palette: true,
          slash: { name: "quota-refresh" },
          run: async () => {
            const seconds = await context.ui.dialog.select({
              title: "Refresh the Claude plan limits",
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
      ],
    }));

    return () => {
      clearInterval(timer);
      unsubscribe();
    };
  },
});
