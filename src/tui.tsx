/** @jsxImportSource @opentui/solid */
import { Plugin } from "@opencode/plugin/tui";
import { createSignal } from "solid-js";
import { ActivityCard } from "./activity-card.js";
import { createActivityTracker } from "./activity.js";
import { refresh } from "./cache.js";
import { PlanCard, SessionCard } from "./cards.js";
import { renderPanel } from "./format.js";
import { loadPrices, type Prices } from "./session.js";
import type { QuotaState } from "./types.js";

const TICK_MS = 5_000;
const MESSAGE_MODE_POLL_MS = 5 * 60_000;
const MESSAGE_MODE_MIN_AGE_MS = 15_000;

const REFRESH_OPTIONS = [
  { title: "After every reply", value: 0 },
  { title: "Every 30 seconds", value: 30 },
  { title: "Every 60 seconds", value: 60 },
  { title: "Every 90 seconds (default)", value: 90 },
  { title: "Every 2 minutes", value: 120 },
  { title: "Every 5 minutes", value: 300 },
];

export default Plugin.define({
  id: "opencode-claudesub-quotas",
  setup(context) {
    // 0 seconds means "after every reply".
    const [settings, updateSettings] = context.storage.store("settings", {
      initial: { refreshSeconds: 90 },
    });
    const [state, setState] = createSignal<QuotaState>({ rows: [], plan: null, fetchedAtMs: null, error: null });
    const [now, setNow] = createSignal(Date.now());
    const [prices, setPrices] = createSignal<Prices>(new Map());

    async function update(maxAgeMs: number) {
      setState(await refresh(maxAgeMs));
      setNow(Date.now());
    }

    function poll() {
      const seconds = settings.refreshSeconds;
      void update(seconds === 0 ? MESSAGE_MODE_POLL_MS : seconds * 1000);
    }

    void loadPrices().then(setPrices);
    poll();
    const timer = setInterval(poll, TICK_MS);
    const tracker = createActivityTracker();
    const unsubscribe = context.data.listen(({ details }) => {
      tracker.handle(details, Date.now());
      if (details.type === "session.execution.succeeded" && settings.refreshSeconds === 0) {
        void update(MESSAGE_MODE_MIN_AGE_MS);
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
            poll();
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
