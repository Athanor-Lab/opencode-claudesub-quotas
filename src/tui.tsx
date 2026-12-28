/** @jsxImportSource @opentui/solid */
import { Plugin } from "@opencode/plugin/tui";
import { createSignal, For, Show } from "solid-js";
import { refresh } from "./cache.js";
import { errorText, formatResetCountdown, renderBar, renderPanel } from "./format.js";
import type { QuotaRow, QuotaState } from "./types.js";

const TICK_MS = 5_000;
const MESSAGE_MODE_POLL_MS = 5 * 60_000;
const MESSAGE_MODE_MIN_AGE_MS = 15_000;
const BAR_WIDTH = 28;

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
    const [state, setState] = createSignal<QuotaState>({ rows: [], fetchedAtMs: null, error: null });
    const [now, setNow] = createSignal(Date.now());

    async function update(maxAgeMs: number) {
      setState(await refresh(maxAgeMs));
      setNow(Date.now());
    }

    function poll() {
      const seconds = settings.refreshSeconds;
      void update(seconds === 0 ? MESSAGE_MODE_POLL_MS : seconds * 1000);
    }

    poll();
    const timer = setInterval(poll, TICK_MS);
    const unsubscribe = context.data.on("session.execution.succeeded", () => {
      if (settings.refreshSeconds === 0) void update(MESSAGE_MODE_MIN_AGE_MS);
    });

    function color(row: QuotaRow) {
      const { feedback, muted } = context.theme.text;
      if (row.severity === "critical") return feedback.error.base;
      return row.severity === "warning" ? feedback.warning.base : muted;
    }

    context.ui.slot({
      prepend: "sidebar.footer",
      render: () => (
        <box flexDirection="column" paddingBottom={1}>
          <text fg={context.theme.text.base}>
            <b>Claude plan</b>
          </text>
          <For each={state().rows}>
            {(row) => (
              <box flexDirection="column">
                <box flexDirection="row" justifyContent="space-between">
                  <text fg={context.theme.text.base}>{row.label}</text>
                  <text fg={context.theme.text.muted}>{formatResetCountdown(row.resetsAt, now())}</text>
                </box>
                <text fg={color(row)}>
                  {`${renderBar(row.percent, BAR_WIDTH)} ${Math.round(row.percent)}%`}
                </text>
              </box>
            )}
          </For>
          <Show when={state().error} fallback={<Show when={state().rows.length === 0}><text fg={context.theme.text.muted}>Loading...</text></Show>}>
            {(error) => <text fg={context.theme.text.feedback.warning.base}>{errorText(error())}</text>}
          </Show>
        </box>
      ),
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
