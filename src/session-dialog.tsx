/** @jsxImportSource @opentui/solid */
import { usePlugin } from "@opencode/plugin/tui";
import type { ScrollBoxRenderable } from "@opentui/core";
import { useTerminalDimensions } from "@opentui/solid";
import { createMemo, createSignal, For, Index, onCleanup, Show, type JSX } from "solid-js";
import { ICONS, kindColor, labelColor, LimitBar, mix, percentColor, PlanName, Row, seriesColor } from "./cards.js";
import { columnsOf, truncateEnd } from "./columns.js";
import { detailsOf, planOf, type ContextUsage, type Count, type PlanLimit } from "./details.js";
import { descendants } from "./family.js";
import { FULL, PACE, paceCell, ROUND_END, ROUND_START, splitCells } from "./graphics.js";
import { createSessionUsage, type EarlierReader } from "./session-usage.js";
import type { Prices } from "./session.js";
import type { QuotaState } from "./types.js";

/** What OpenCode gives a large dialog, with its margins. */
const MAX_WIDTH = 88;
const PADDING = 2;
/** The padding when there is room for it. */
const WIDE_PADDING = 4;
/** Between two columns of numbers. */
const GAP = 4;
/** The columns of a share, with the space before it. */
const SHARE = 7;
/** The color of a part of the context, in the bar and beside its name. */
const SWATCH = "\u25a0";
/** The rows of the title and of the margins, inside and outside the dialog. */
const AROUND = 10;
/** The height of a terminal with room for empty rows inside the sections. */
const TALL = 52;
/** What changes the context of a session. */
const CHANGES = new Set(["session.step.ended", "session.compaction.ended", "session.revert.committed", "session.model.selected"]);

/** Everything about a session's tokens, over the conversation. Esc closes it, and OpenCode takes care of that. */
export function SessionDialog(props: {
  sessionID: string;
  prices: Prices;
  fullTokens: boolean;
  earlierOf: EarlierReader;
  /** The limits of the session's provider, when it tells them. */
  limits?: QuotaState | null;
  now: number;
}) {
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

  const plan = createMemo(() => planOf(props.limits, props.now));
  const planName = createMemo(() => plan()?.plan);
  /** Made once, because its colors flow. The symbol and a space come before the name. */
  const badge = createMemo(() => {
    const name = planName();
    if (!name) return undefined;
    return { columns: columnsOf(name) + 2, node: <PlanName plan={name} isClaude={props.limits?.name === "Claude"} /> };
  });

  const screen = useTerminalDimensions();
  const padding = () => (screen().width - 2 >= MAX_WIDTH ? WIDE_PADDING : PADDING);
  const width = () => Math.max(30, Math.min(MAX_WIDTH, screen().width - 2) - 2 * padding());
  /** The empty rows inside a section. */
  const space = () => (screen().height >= TALL ? 1 : 0);
  const isWide = () => width() >= 60;
  const columnWidth = () => (isWide() ? Math.floor((width() - GAP) / 2) : width());
  const subtitle = () => {
    const session = sessions.get(props.sessionID);
    return [session?.title, session?.model && modelName(session.model, props.sessionID)].filter(Boolean).join(" \u00b7 ");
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

  const accent = () => context.theme.hue.accent[200];
  const line = () => mix(context.theme.background.raised.max, theme().muted, 0.45);

  /** A title, sometimes with a badge, a thin line and a note. */
  function Section(section: { title: string; badge?: { columns: number; node: JSX.Element }; note?: string; children: JSX.Element }) {
    const rule = () => {
      const texts = [columnsOf(section.title), section.badge?.columns ?? 0, columnsOf(section.note ?? "")].filter(Boolean);
      return "\u2500".repeat(Math.max(0, texts.reduce((room, columns) => room - columns - 1, width())));
    };
    return (
      <box flexDirection="column" gap={space()}>
        <box flexDirection="row" gap={1}>
          <text fg={accent()}>
            <b>{section.title}</b>
          </text>
          {section.badge?.node}
          <text fg={line()}>{rule()}</text>
          <Show when={section.note}>{(note) => <text fg={label()}>{note()}</text>}</Show>
        </box>
        <box flexDirection="column">{section.children}</box>
      </box>
    );
  }

  /** Two columns, read from top to bottom, or one when there is no room. */
  function Columns<T>(list: { rows: readonly T[]; children: (row: T, index: number) => JSX.Element }) {
    const lines = createMemo(() => {
      const rows = list.rows.map((row, index) => ({ row, index }));
      if (!isWide()) return rows.map((row) => [row]);
      const half = Math.ceil(rows.length / 2);
      return rows.slice(0, half).map((row, index) => [row, ...rows.slice(half + index, half + index + 1)]);
    });
    return (
      <For each={lines()}>
        {(cells) => (
          <box flexDirection="row" gap={GAP}>
            <For each={cells}>{({ row, index }) => <box width={columnWidth()}>{list.children(row, index)}</box>}</For>
          </box>
        )}
      </For>
    );
  }

  function Counts(counts: { rows: readonly Count[] }) {
    return (
      <Columns rows={counts.rows}>
        {(row) => {
          const color = () => kindColor(context.theme, row.kind);
          return (
            <Row
              left={
                <text fg={label()}>
                  <span style={{ fg: color() }}>{ICONS[row.kind]}</span>
                  {` ${row.label}`}
                </text>
              }
              right={
                <text fg={color()}>
                  <Show when={row.kind === "total" || row.kind === "cost"} fallback={row.value}>
                    <b>{row.value}</b>
                  </Show>
                </text>
              }
            />
          );
        }}
      </Columns>
    );
  }

  /** One bar for all the parts of the context, each in its color. */
  function PartsBar() {
    const cells = createMemo(() => {
      const isRound = context.options["rounded"] !== false;
      const colors = splitCells(details().parts.map((part) => part.percent), width()).flatMap((count, index) =>
        Array.from({ length: count }, () => seriesColor(context.theme, index)),
      );
      return colors.map((color, index) => ({
        color,
        text: isRound && index === 0 ? ROUND_START : isRound && index === colors.length - 1 ? ROUND_END : FULL,
      }));
    });
    return (
      <text>
        <Index each={cells()}>{(cell) => <span style={{ fg: cell().color }}>{cell().text}</span>}</Index>
      </text>
    );
  }

  function Limit(limit: { of: PlanLimit }) {
    const { feedback } = theme();
    const { row, label: name, value, left, gone, isFast } = limit.of;
    const goneText = () => (
      <text fg={label()}>
        <span style={{ fg: theme().base }}>{PACE}</span>
        {` ${gone}`}
      </text>
    );
    return (
      <box flexDirection="column">
        <Row
          left={<text fg={theme().base}>{truncateEnd(name, width() - columnsOf(value) - 2)}</text>}
          right={
            <text fg={percentColor(context.theme, row)}>
              <b>{value}</b>
            </text>
          }
        />
        <Show when={left}>
          <LimitBar percent={row.percent!} pace={paceCell(row.resetsAt, row.windowMs, props.now, width())} width={width()} />
          <Row
            left={<text fg={isFast ? feedback.warning.base : feedback.success.base}>{truncateEnd(left, width())}</text>}
            right={<Show when={gone && isWide()}>{goneText()}</Show>}
          />
          <Show when={gone && !isWide()}>{goneText()}</Show>
        </Show>
      </box>
    );
  }

  const cellAt = (percent: number | null) =>
    percent === null || percent >= 100 ? null : Math.min(width() - 1, Math.floor((percent / 100) * width()));

  return (
    <box flexDirection="column" paddingLeft={padding()} paddingRight={padding()} paddingBottom={1} gap={1}>
      <box flexDirection="column">
        <Row
          left={
            <text fg={theme().base}>
              <span style={{ fg: accent() }}>{"\u25cf "}</span>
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
          <Show when={plan()}>
            {(known) => (
              <Section title={known().title} badge={badge()}>
                <box flexDirection="column" gap={space()}>
                  <For each={known().limits}>{(limit) => <Limit of={limit} />}</For>
                </box>
                <Show when={known().error}>{(error) => <text fg={theme().feedback.warning.base}>{error()}</text>}</Show>
              </Section>
            )}
          </Show>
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
              <box paddingBottom={space()}>
                <PartsBar />
              </box>
              <Columns rows={details().parts}>
                {(part, index) => (
                  <Row
                    left={
                      <text fg={label()}>
                        <span style={{ fg: seriesColor(context.theme, index) }}>{SWATCH}</span>
                        {` ${truncateEnd(part.label, columnWidth() - columnsOf(part.value) - SHARE - 3)}`}
                      </text>
                    }
                    right={
                      <text>
                        <span style={{ fg: theme().base }}>{part.value}</span>
                        <span style={{ fg: label() }}>{part.share.padStart(SHARE)}</span>
                      </text>
                    }
                  />
                )}
              </Columns>
            </Section>
          </Show>
          <Show when={details().last.length > 0}>
            <Section title="Last request">
              <Counts rows={details().last} />
            </Section>
          </Show>
          <Show when={answer() === undefined}>
            <text fg={label()}>Reading the context...</text>
          </Show>
          <Show when={answer() === null}>
            <text fg={label()}>This version of OpenCode doesn't tell what fills the context</text>
          </Show>
          <Section title="Whole session">
            <Counts rows={details().session} />
          </Section>
          <Show when={details().models.length > 0}>
            <Section title="By model">
              <For each={details().models}>
                {(model) => {
                  const cost = () => (model.value ? ` \u00b7 ${model.value}` : "");
                  const room = () => width() - columnsOf(model.tokens + cost()) - 2;
                  return (
                    <Row
                      left={<text fg={theme().base}>{truncateEnd(model.label, room())}</text>}
                      right={
                        <text fg={label()}>
                          {model.tokens}
                          <span style={{ fg: theme().feedback.success.base }}>{cost()}</span>
                        </text>
                      }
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
