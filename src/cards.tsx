/** @jsxImportSource @opentui/solid */
import { usePlugin } from "@opencode/plugin/tui";
import type { ResolvedTheme } from "@opencode/theme/tui";
import { RGBA } from "@opentui/core";
import type { JSX } from "@opentui/solid";
import { createEffect, createMemo, createSignal, For, Index, onCleanup, Show } from "solid-js";
import type { Kind } from "./details.js";
import { descendants } from "./family.js";
import { columnsOf, truncateEnd } from "./columns.js";
import {
  errorOf,
  errorText,
  formatAmount,
  formatPercent,
  formatTokens,
  formatResetCountdown,
  formatResetDay,
  isUnusedModel,
  planTitle,
} from "./format.js";
import {
  barCells,
  EMPTY,
  effortDots,
  FULL,
  MAX_REPLIES,
  PACE,
  paceCell,
  ROUND_END,
  ROUND_START,
  sparkline,
} from "./graphics.js";
import { planStyle, plasmaColor, type RGB } from "./plasma.js";
import { createEarlierReader } from "./models-reader.js";
import { createSessionUsage, type EarlierReader } from "./session-usage.js";
import { costOf, costText, countOtherModels, newTokens, sumTokens, type Prices } from "./session.js";
import type { QuotaRow, QuotaState } from "./types.js";

// The sidebar is 38 columns wide inside its padding. Its scrolling part keeps one for the
// scrollbar, and the cards at the bottom do the same to line up. Border and padding take 4.
export const WIDTH = 33;
const PLASMA_FRAME_MS = 100;

export function Card(props: { title: string; children: JSX.Element; onOpen?: () => void }) {
  const context = usePlugin();
  const [isHovered, setHovered] = createSignal(false);
  const isLit = () => props.onOpen !== undefined && isHovered();
  // The theme's border color is too close to the sidebar background.
  const borderColor = () => mix(context.theme.text.muted, context.theme.text.base, isLit() ? 1 : 0.35);
  function open(): void {
    // Selecting text doesn't open it.
    if (!context.renderer.getSelection()?.getSelectedText()) props.onOpen?.();
  }
  return (
    <box
      border
      borderStyle="rounded"
      borderColor={borderColor()}
      title={` ${props.title} `}
      bottomTitle={isLit() ? " click for details " : ""}
      bottomTitleAlignment="right"
      onMouseOver={() => setHovered(true)}
      onMouseOut={() => setHovered(false)}
      onMouseUp={open}
      width={WIDTH + 4}
      flexDirection="column"
      paddingLeft={1}
      paddingRight={1}
    >
      {props.children}
    </box>
  );
}

export function Row(props: { left: JSX.Element; right: JSX.Element }) {
  return (
    <box flexDirection="row" justifyContent="space-between">
      {props.left}
      {props.right}
    </box>
  );
}

/** The columns left of a row's right text, which always fits whole. Also an empty text takes one. */
export function roomBeside(right: string, width: number): number {
  return width - columnsOf(right) - 1;
}

function fitLeft(left: string, right: string, width: number): string {
  return truncateEnd(left, roomBeside(right, width));
}

/** A pill that fills from green to yellow to red, with a mark on one cell. Both ends stay round at any percentage. */
export function LimitBar(props: { percent: number; pace: number | null; width?: number }) {
  const context = usePlugin();
  const width = () => props.width ?? WIDTH;
  const track = () => mix(context.theme.background.raised.max, context.theme.text.muted, 0.12);
  const colors = createMemo(() => {
    const { success, warning, error } = context.theme.text.feedback;
    return Array.from({ length: width() }, (_, cell) => {
      const position = (cell / (width() - 1)) * 2;
      return position < 1 ? mix(success.base, warning.base, position) : mix(warning.base, error.base, position - 1);
    });
  });
  const cells = createMemo(() => {
    const rounded = context.options["rounded"] !== false;
    return barCells(props.percent, width()).map((text, index) => {
      const color = colors()[index]!;
      if (rounded && index === 0) return { text: ROUND_START, fg: text === EMPTY ? track() : color };
      if (index === props.pace) {
        return { text: PACE, fg: context.theme.text.base, bg: text === EMPTY ? track() : color };
      }
      if (rounded && index === width() - 1) return { text: ROUND_END, fg: text === FULL ? color : track() };
      return { text, fg: text === EMPTY ? context.theme.text.muted : color, bg: track() };
    });
  });
  return (
    <text>
      <Index each={cells()}>
        {(cell) => <span style={{ fg: cell().fg, bg: cell().bg ?? "transparent" }}>{cell().text}</span>}
      </Index>
    </text>
  );
}

/** Slightly lighter than the theme's muted text, which is hard to read here. */
export function labelColor(theme: ResolvedTheme): RGBA {
  return mix(theme.text.muted, theme.text.base, 0.25);
}

export const ICONS: Record<Kind, string> = {
  input: "\u2191",
  output: "\u2193",
  reasoning: "\u25cb",
  cacheWrite: "\u25c6",
  total: "\u03a3",
  cacheRead: "\u25c7",
  hits: "%",
  cost: "$",
  subagents: "+",
};

export function kindColor(theme: ResolvedTheme, kind: Kind): RGBA {
  const { feedback, base } = theme.text;
  switch (kind) {
    case "input":
      return feedback.info.base;
    case "output":
      return theme.hue.accent[200];
    case "reasoning":
      return mix(theme.hue.accent[200], base, 0.5);
    case "cacheWrite":
      return feedback.warning.base;
    case "hits":
    case "cost":
      return feedback.success.base;
    case "total":
      return base;
    default:
      return labelColor(theme);
  }
}

export function percentColor(theme: ResolvedTheme, row: QuotaRow): RGBA {
  const { feedback, base } = theme.text;
  if (row.severity === "critical") return feedback.error.base;
  return row.severity === "warning" ? feedback.warning.base : base;
}

/** The theme's own colors that tell things apart, darker the second time around. */
export function seriesColor(theme: ResolvedTheme, index: number): RGBA {
  const { categorical } = theme;
  const color = categorical[index % categorical.length]![200];
  return index < categorical.length ? color : mix(color, theme.background.raised.max, 0.45);
}

export function mix(from: RGBA, to: RGBA, amount: number): RGBA {
  const [start, end] = [from.toInts(), to.toInts()];
  const channel = (index: 0 | 1 | 2) => Math.round(start[index] + (end[index] - start[index]) * amount);
  return RGBA.fromInts(channel(0), channel(1), channel(2));
}

/** The plan's name in Anthropic's colors, or the theme's for other providers. They flow while the terminal has focus. */
export function PlanName(props: { plan: string; isClaude: boolean }) {
  const context = usePlugin();
  const [time, setTime] = createSignal(Date.now());
  const style = createMemo(() => {
    if (props.isClaude) return planStyle(props.plan, context.themeMode);
    const rgb = (color: RGBA) => color.toInts().slice(0, 3) as unknown as RGB;
    const accent = rgb(context.theme.hue.accent[200]);
    return { symbol: "\u25c6", palette: [accent, accent, rgb(context.theme.text.base)] };
  });

  const [focused, setFocused] = createSignal(true);
  const onFocus = () => setFocused(true);
  const onBlur = () => setFocused(false);
  context.renderer.on("focus", onFocus);
  context.renderer.on("blur", onBlur);
  createEffect(() => {
    if (!focused() || context.options["animate"] === false || style().palette.length < 2) return;
    const timer = setInterval(() => setTime(Date.now()), PLASMA_FRAME_MS);
    onCleanup(() => clearInterval(timer));
  });
  onCleanup(() => {
    context.renderer.off("focus", onFocus);
    context.renderer.off("blur", onBlur);
  });

  return (
    <text>
      <b>
        <For each={[...`${style().symbol} ${props.plan}`]}>
          {(letter, index) => (
            <span style={{ fg: RGBA.fromInts(...plasmaColor(style().palette, index(), time())) }}>{letter}</span>
          )}
        </For>
      </b>
    </text>
  );
}

/** Leaves room for "Plan" and the symbol. */
const fitPlan = (plan: string) => truncateEnd(plan, WIDTH - "Plan ".length - 2);

export function PlanCard(props: { state: QuotaState; now: number }) {
  const context = usePlugin();
  const label = () => labelColor(context.theme);
  const title = () => {
    const { name, age } = planTitle(props.state, props.now);
    // The border keeps a space and a line on each side of the title.
    return truncateEnd(name, WIDTH - 2 - columnsOf(age)) + age;
  };
  // Limits that reset together share one line at the bottom.
  const sharedReset = createMemo(() => {
    const [first, ...others] = props.state.rows.filter((row) => row.percent !== null);
    return first?.resetsAt && others.every((row) => row.resetsAt === first.resetsAt) ? first.resetsAt : null;
  });
  const countdownOf = (row: QuotaRow) =>
    sharedReset() || !row.resetsAt ? "" : ` \u21bb ${formatResetCountdown(row.resetsAt, props.now)}`;
  const valueOf = (row: QuotaRow) =>
    row.percent === null ? (row.amount ? formatAmount(row.amount) : "") : formatPercent(row.percent);
  const error = createMemo(() => errorOf(props.state, props.now));
  return (
    <Card title={title()}>
      <Show when={props.state.plan}>
        {(plan) => (
          <box paddingBottom={1}>
            <Row
              left={<text fg={label()}>Plan</text>}
              right={<PlanName plan={fitPlan(plan())} isClaude={props.state.name === "Claude"} />}
            />
          </box>
        )}
      </Show>
      <For each={props.state.rows}>
        {(row) => (
          <box flexDirection="column">
            <Row
              left={
                <text fg={context.theme.text.base}>
                  {fitLeft(row.label, countdownOf(row) + valueOf(row), WIDTH)}
                  <span style={{ fg: label() }}>{countdownOf(row)}</span>
                </text>
              }
              right={
                <text fg={percentColor(context.theme, row)}>
                  <b>{valueOf(row)}</b>
                </text>
              }
            />
            <Show when={row.percent !== null && !isUnusedModel(row)}>
              <LimitBar percent={row.percent!} pace={paceCell(row.resetsAt, row.windowMs, props.now, WIDTH)} />
            </Show>
          </box>
        )}
      </For>
      <Show when={sharedReset()}>
        {(resetsAt) => (
          <box paddingTop={1}>
            <Row
              left={<text fg={label()}>{`\u21bb resets in ${formatResetCountdown(resetsAt(), props.now)}`}</text>}
              right={<text fg={label()}>{formatResetDay(resetsAt())}</text>}
            />
          </box>
        )}
      </Show>
      <Show when={error()}>
        {(reason) => (
          <text fg={context.theme.text.feedback.warning.base}>
            {truncateEnd(errorText({ name: props.state.name, error: reason() }), WIDTH)}
          </text>
        )}
      </Show>
      <Show when={!props.state.error && props.state.rows.length === 0}>
        <text fg={label()}>Loading...</text>
      </Show>
    </Card>
  );
}

export function SessionCard(props: {
  sessionID: string;
  prices: Prices;
  fullTokens: boolean;
  /** Shared with the details, so the replies are read once. */
  earlierOf?: EarlierReader;
  onOpen?: () => void;
}) {
  const context = usePlugin();
  const data = context.data;
  const { modelName, usageOf } = createSessionUsage(props.earlierOf ?? createEarlierReader(context.client.message));

  const model = createMemo(() => {
    const ref = data.session.get(props.sessionID)?.model;
    // "default" is the model's own effort: there is nothing to say about it.
    return ref && { name: modelName(ref), effort: ref.variant === "default" ? undefined : ref.variant };
  });

  /** The effort's dots and its name. */
  const effort = (name = ""): [string, string] => [effortDots(name) ?? "", name && ` ${name}`];

  const subagents = createMemo(() => descendants(data.session, props.sessionID));
  const usage = createMemo(() => [props.sessionID, ...subagents()].flatMap(usageOf));
  /** " +1" when the subagents used another model. */
  const otherModels = createMemo(() => {
    const infos = subagents().flatMap((id) => data.session.get(id) ?? []);
    const count = countOtherModels(data.session.get(props.sessionID)?.model, infos);
    return count > 0 ? ` +${count}` : "";
  });
  const totals = createMemo(() => sumTokens(usage()));
  const cost = createMemo(() => costOf(usage(), props.prices));
  /** The output of the last replies, as many as the chart shows. */
  const replies = createMemo(() =>
    data.session.message
      .list(props.sessionID)
      .flatMap((message) =>
        message.type === "assistant" && message.tokens ? [message.tokens.output + message.tokens.reasoning] : [],
      )
      .slice(-MAX_REPLIES),
  );

  const lines = createMemo(() => {
    const { input, output, cacheWrite, cacheRead } = totals();
    // Cache reads come after the total because they are not part of it.
    const counts: Array<{ kind: Kind; label: string; value: number }> = [
      { kind: "input", label: "input", value: input },
      { kind: "output", label: "output", value: output },
      { kind: "cacheWrite", label: "cache write", value: cacheWrite },
      { kind: "total", label: "total", value: newTokens(totals()) },
      { kind: "cacheRead", label: "cache read", value: cacheRead },
    ];
    return counts.map((count) => ({ ...count, icon: ICONS[count.kind], color: kindColor(context.theme, count.kind) }));
  });

  return (
    <Card title="Session" onOpen={props.onOpen}>
      <Show when={model()}>
        {(current) => (
          <Row
            left={
              <text fg={context.theme.text.base}>
                <b>{fitLeft(current().name, otherModels() + effort(current().effort).join(""), WIDTH)}</b>
                <span style={{ fg: labelColor(context.theme) }}>{otherModels()}</span>
              </text>
            }
            right={
              <text fg={labelColor(context.theme)}>
                <span style={{ fg: context.theme.hue.accent[200] }}>{effort(current().effort)[0]}</span>
                {effort(current().effort)[1]}
              </text>
            }
          />
        )}
      </Show>
      <For each={lines()}>
        {(line) => (
          <Row
            left={
              <text fg={labelColor(context.theme)}>
                <span style={{ fg: line.color }}>{line.icon}</span>
                {` ${line.label}`}
              </text>
            }
            right={<text fg={line.color}>{formatTokens(line.value, props.fullTokens)}</text>}
          />
        )}
      </For>
      <Show when={cost()}>
        {(current) => (
          <Row
            left={<text fg={labelColor(context.theme)}>{current().estimated ? "$ list price" : "$ cost"}</text>}
            right={
              <text fg={context.theme.text.base}>
                <b>{costText(current())}</b>
              </text>
            }
          />
        )}
      </Show>
      <Show when={replies().length > 1}>
        <text fg={context.theme.hue.accent[200]}>{sparkline(replies(), MAX_REPLIES)}</text>
        <Row
          left={<text fg={labelColor(context.theme)}>output per reply</text>}
          right={
            <text
              fg={labelColor(context.theme)}
            >{`max ${formatTokens(Math.max(...replies()), props.fullTokens)}`}</text>
          }
        />
      </Show>
    </Card>
  );
}
