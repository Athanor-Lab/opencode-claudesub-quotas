/** @jsxImportSource @opentui/solid */
import { usePlugin } from "@opencode/plugin/tui";
import type { ScrollBoxRenderable } from "@opentui/core";
import { useTerminalDimensions } from "@opentui/solid";
import { createMemo, createSignal, For, onCleanup, Show, type JSX } from "solid-js";
import { labelColor, LimitBar, mix, Row } from "./cards.js";
import { columnsOf, truncateEnd } from "./columns.js";
import { detailsOf, type ContextUsage, type Detail } from "./details.js";
import { descendants } from "./family.js";
import { barCells, EMPTY } from "./graphics.js";
import { createSessionUsage, type EarlierReader } from "./session-usage.js";
import type { Prices } from "./session.js";

/** What OpenCode gives a large dialog, with its margins. */
const MAX_WIDTH = 88;
const PADDING = 2;
/** Between two columns of numbers. */
const GAP = 4;
/** The columns of a part of the context: its name, its tokens and its share. The bar takes what is left. */
const PART = { name: 18, tokens: 10, share: 6, gap: 2 };
const MIN_BAR = 4;
/** The rows of the title and of the margins, inside and outside the dialog. */
const AROUND = 10;
/** What changes the context of a session. */
const CHANGES = new Set(["session.step.ended", "session.compaction.ended", "session.revert.committed", "session.model.selected"]);

/** Everything about a session's tokens, over the conversation. Esc closes it, and OpenCode takes care of that. */
export function SessionDialog(props: { sessionID: string; prices: Prices; fullTokens: boolean; earlierOf: EarlierReader }) {
  const context = usePlugin();
  const { session: sessions } = context.data;
  const { modelName, usageOf } = createSessionUsage(props.earlierOf);
  const theme = () => context.theme.text;
  const label = () => labelColor(context.theme);

  /** Undefined until OpenCode answers, and null when it can't. */
  const [answer, setAnswer] = createSignal<ContextUsage | null>();
  let isAsking = false;
  let isOld = false;
  let isGone = false;
  async function ask(): Promise<void> {
    isOld = isAsking;
    if (isAsking) return;
    isAsking = true;
    const next = await context.client.experimental.session
      .contextUsage({ sessionID: props.sessionID, topItems: 1 })
      .catch(() => null);
    isAsking = false;
    if (isGone) return;
    // What is on screen is better than nothing.
    if (next || !answer()) setAnswer(next);
    if (isOld) void ask();
  }
  void ask();
  const stopListening = context.data.listen(({ details }) => {
    if (CHANGES.has(details.type) && (details.data as { sessionID?: string }).sessionID === props.sessionID) void ask();
  });
  onCleanup(() => {
    isGone = true;
    stopListening();
  });

  const details = createMemo(() => {
    const below = descendants(sessions, props.sessionID);
    return detailsOf({
      context: answer() ?? null,
      usage: usageOf(props.sessionID),
      subagents: { count: below.length, usage: below.flatMap(usageOf) },
      prices: props.prices,
      fullTokens: props.fullTokens,
    });
  });

  const screen = useTerminalDimensions();
  const width = () => Math.max(30, Math.min(MAX_WIDTH, screen().width - 2) - 2 * PADDING);
  const isWide = () => width() >= 60;
  const barWidth = () => width() - PART.name - PART.tokens - PART.share - 3 * PART.gap;
  const subtitle = () => {
    const session = sessions.get(props.sessionID);
    return [session?.title, session?.model && modelName(session.model)].filter(Boolean).join(" \u00b7 ");
  };

  let scroll: ScrollBoxRenderable | undefined;
  const move = (bind: string, title: string, run: (box: ScrollBoxRenderable) => void) => ({
    bind,
    title,
    group: "Dialog",
    run: () => void (scroll && run(scroll)),
  });
  context.keymap.layer(() => ({
    mode: "modal",
    commands: [
      move("up", "Scroll up", (box) => box.scrollBy(-1)),
      move("down", "Scroll down", (box) => box.scrollBy(1)),
      move("pageup", "Page up", (box) => box.scrollBy(-10)),
      move("pagedown", "Page down", (box) => box.scrollBy(10)),
      move("home", "Go to the top", (box) => box.scrollTo(0)),
      move("end", "Go to the bottom", (box) => box.scrollTo(Infinity)),
    ],
  }));

  function Section(section: { title: string; note?: string; children: JSX.Element }) {
    return (
      <box flexDirection="column">
        <Row
          left={
            <text fg={theme().base}>
              <b>{section.title}</b>
            </text>
          }
          right={<text fg={label()}>{section.note ?? ""}</text>}
        />
        {section.children}
      </box>
    );
  }

  /** Rows of a name and its value, in two columns when there is room. */
  function Numbers(numbers: { rows: Detail[] }) {
    const column = () => (isWide() ? Math.floor((width() - GAP) / 2) : width());
    const lines = createMemo(() => {
      const { rows } = numbers;
      if (!isWide()) return rows.map((row) => [row]);
      const half = Math.ceil(rows.length / 2);
      return rows.slice(0, half).map((row, index) => [row, ...rows.slice(half + index, half + index + 1)]);
    });
    return (
      <For each={lines()}>
        {(line) => (
          <box flexDirection="row" gap={GAP}>
            <For each={line}>
              {(row) => (
                <box width={column()}>
                  <Row left={<text fg={label()}>{row.label}</text>} right={<text fg={theme().base}>{row.value}</text>} />
                </box>
              )}
            </For>
          </box>
        )}
      </For>
    );
  }

  function PartBar(bar: { percent: number }) {
    const track = () => mix(context.theme.background.raised.max, theme().muted, 0.12);
    return (
      <text bg={track()} fg={context.theme.hue.accent[500]}>
        {barCells(bar.percent, barWidth())
          .map((cell) => (cell === EMPTY ? " " : cell))
          .join("")}
      </text>
    );
  }

  const cellAt = (percent: number | null) =>
    percent === null || percent >= 100 ? null : Math.min(width() - 1, Math.floor((percent / 100) * width()));

  return (
    <box flexDirection="column" paddingLeft={PADDING} paddingRight={PADDING} paddingBottom={1} gap={1}>
      <box flexDirection="column">
        <Row
          left={
            <text fg={theme().base}>
              <b>Session</b>
            </text>
          }
          right={
            <text fg={label()} onMouseUp={() => context.ui.dialog.clear()}>
              esc
            </text>
          }
        />
        <text fg={label()}>{truncateEnd(subtitle(), width())}</text>
      </box>
      <scrollbox
        ref={(box: ScrollBoxRenderable) => (scroll = box)}
        maxHeight={Math.max(5, screen().height - AROUND)}
        contentOptions={{ minHeight: 0 }}
        scrollbarOptions={{ visible: false }}
      >
        <box flexDirection="column" gap={1}>
          <Show when={details().context}>
            {(full) => (
              <Section title="Context" note={full().note}>
                <Row
                  left={<text fg={theme().base}>{full().value}</text>}
                  right={
                    <text fg={theme().base}>
                      <b>{full().share}</b>
                    </text>
                  }
                />
                <Show when={full().percent !== null}>
                  <LimitBar percent={full().percent!} pace={cellAt(full().compactsAt)} width={width()} />
                </Show>
              </Section>
            )}
          </Show>
          <Show when={details().parts.length > 0}>
            <Section title="What fills it" note="estimated by OpenCode">
              <For each={details().parts}>
                {(part) => (
                  <box flexDirection="row" justifyContent="space-between">
                    <text fg={label()}>{truncateEnd(part.label, PART.name).padEnd(PART.name)}</text>
                    <Show when={barWidth() >= MIN_BAR}>
                      <PartBar percent={part.percent} />
                    </Show>
                    <text>
                      <span style={{ fg: theme().base }}>{part.value.padStart(PART.tokens)}</span>
                      <span style={{ fg: label() }}>{part.share.padStart(PART.gap + PART.share)}</span>
                    </text>
                  </box>
                )}
              </For>
            </Section>
          </Show>
          <Show when={details().last.length > 0}>
            <Section title="Last request">
              <Numbers rows={details().last} />
            </Section>
          </Show>
          <Show when={answer() === undefined}>
            <text fg={label()}>Reading the context...</text>
          </Show>
          <Show when={answer() === null}>
            <text fg={label()}>This version of OpenCode doesn't tell what fills the context</text>
          </Show>
          <Section title="Whole session">
            <Numbers rows={details().session} />
          </Section>
          <Show when={details().models.length > 0}>
            <Section title="By model">
              <For each={details().models}>
                {(model) => {
                  const right = () => [model.tokens, model.value].filter(Boolean).join(" \u00b7 ");
                  return (
                    <Row
                      left={<text fg={label()}>{truncateEnd(model.label, width() - columnsOf(right()) - 2)}</text>}
                      right={<text fg={theme().base}>{right()}</text>}
                    />
                  );
                }}
              </For>
            </Section>
          </Show>
        </box>
      </scrollbox>
    </box>
  );
}
