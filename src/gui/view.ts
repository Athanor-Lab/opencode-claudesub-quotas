/** The three cards and the details as native nodes. Text only has semantic colors, so it follows the theme. */
import { effortDots } from "../graphics.js";
import { planStyle } from "../plasma.js";
import type { Severity } from "../types.js";
import type { Ui, UiNode, UiProps } from "./host.js";
import type { Count, Kind, PlanLimit } from "../details.js";
import { goneShare } from "../graphics.js";
import { BAR_WIDTH, type Line, type PlanCard, type SessionCard, type SessionDetails } from "./model.js";

/** Around a card's content, and at the right of the column. */
const PAD = 12;
const MARGIN = 7;
export const COLUMN_WIDTH = BAR_WIDTH + 2 * PAD + MARGIN;

const CARD: UiProps = { fill: "bg-base", border: "border-weak", radius: 10, pad: PAD, gap: 8 };
const LABEL: UiProps = { size: 12, color: "text-weak", noWrap: true };
const VALUE: UiProps = { size: 12, color: "text-base", tabular: true, noWrap: true };
const HINT: UiProps = { size: 11, color: "text-weaker", tabular: true, noWrap: true };
/** As large as the text beside it, so both sit on one line. */
const ASIDE: UiProps = { ...VALUE, color: "text-weaker" };
/** Text that takes the room left in a row and ends with an ellipsis. */
const FILL: UiProps = { grow: 1, shrink: true, minW: 0, truncate: true };

const BAR_HEIGHT = 6;
/** The bars of the details, which are wider. */
const DETAIL_BAR = 8;
/** A little taller than the bar, so it shows over any color. */
const PACE_MARK: UiProps = { w: 2, h: BAR_HEIGHT + 4, radius: 1, fill: "text-strong" };

const SEVERITY: Record<Severity, { tone: string; color: string }> = {
  normal: { tone: "success", color: "text-strong" },
  warning: { tone: "warning", color: "status-warning" },
  critical: { tone: "danger", color: "status-danger" },
};

/** Colors that tell things apart on a light and on a dark background. The app has none that are this clear. */
const [ORANGE, PURPLE, BLUE, YELLOW, RED, GREEN, PINK, CYAN] = [
  "#f59e42",
  "#a78bfa",
  "#60a5fa",
  "#eab308",
  "#f87171",
  "#4ade80",
  "#f472b6",
  "#22d3ee",
] as const;
const SERIES = [ORANGE, PURPLE, BLUE, YELLOW, RED, GREEN, PINK, CYAN, "#a8a29e", "#c08457", "#818cf8", "#2dd4bf", "#facc15"];
const seriesColor = (index: number) => SERIES[index % SERIES.length]!;

const COUNTS: Record<Kind, { mark: string; color: string }> = {
  input: { mark: BLUE, color: "status-info" },
  output: { mark: PURPLE, color: "text-base" },
  reasoning: { mark: PINK, color: "text-base" },
  cacheWrite: { mark: YELLOW, color: "status-warning" },
  total: { mark: "text-strong", color: "text-strong" },
  cacheRead: { mark: "text-weaker", color: "text-weak" },
  hits: { mark: GREEN, color: "status-success" },
  cost: { mark: GREEN, color: "status-success" },
  subagents: { mark: "text-weaker", color: "text-weak" },
};

export interface Cards {
  session: SessionCard | null;
  activity: Line[];
  plan: PlanCard | null;
}

export function createView(ui: Ui) {
  const row = (children: UiNode[], props: UiProps = {}) =>
    ui.row({ w: "full", gap: 8, align: "center", ...props }, children);
  const pair = (left: string, right: string, leftStyle = LABEL, rightStyle = VALUE) =>
    row([ui.text(left, { ...leftStyle, ...FILL }), ui.text(right, rightStyle)]);
  const card = (title: string, children: UiNode[], extra?: UiNode, age = "", props: UiProps = {}) =>
    ui.col({ key: title, w: "full", ...CARD, ...props }, [
      row(
        [
          ui.text(title + age, { size: 12, weight: "medium", color: "text-strong", ...FILL }),
          ...(extra ? [extra] : []),
        ],
        {
          h: 18,
        },
      ),
      ...children,
    ]);

  function effort(level: string): UiNode[] {
    const dots = effortDots(level);
    return [
      ...(dots
        ? [
            ui.row(
              { gap: 2, align: "center", label: `Effort: ${level}` },
              [...dots].map((dot, index) =>
                ui.col({ key: `dot-${index}`, w: 5, h: 5, radius: 3, fill: dot === "\u25cf" ? "accent" : "surface-4" }),
              ),
            ),
          ]
        : []),
      ui.text(level, LABEL),
    ];
  }

  function sessionCard(data: SessionCard, onDetails: () => void): UiNode {
    const rows = [
      ...(data.model
        ? [
            row([
              ui.text(data.model, { size: 13, weight: "medium", color: "text-strong", ...FILL }),
              ...(data.otherModels ? [ui.text(data.otherModels, LABEL)] : []),
              ...(data.effort ? effort(data.effort) : []),
            ]),
          ]
        : []),
      ui.col(
        { w: "full", gap: 4 },
        data.tokens.map((line) => pair(line.label, line.value)),
      ),
      ui.divider(),
      ui.col({ w: "full", gap: 4 }, [
        pair(
          "Total",
          data.total,
          { ...LABEL, color: "text-strong" },
          { ...VALUE, weight: "semibold", color: "text-strong" },
        ),
        // After the total because it is not part of it.
        pair("Cache read", data.cacheRead, { ...LABEL, color: "text-weaker" }, { ...VALUE, color: "text-weak" }),
        ...(data.cost ? [pair(data.cost.label, data.cost.value)] : []),
      ]),
      ...(data.replies.length
        ? [
            ui.col({ w: "full", gap: 2 }, [
              ui.chart({
                kind: "sparkline",
                w: "full",
                h: 24,
                height: 24,
                series: [{ values: data.replies, color: "accent" }],
              }),
              pair("Output per reply", data.longestReply, HINT, HINT),
            ]),
          ]
        : []),
    ];
    return card("Session", rows, undefined, "", {
      hover: "surface-hover",
      press: "surface-press",
      focusable: true,
      cursor: "pointer",
      role: "button",
      label: "Show the session's details",
      onPress: onDetails,
    });
  }

  /** A small round mark in front of a name. */
  const dot = (fill: string) => ui.col({ w: 8, h: 8, radius: 4, fill });
  const badgeOf = (plan: string, isClaude: boolean) => {
    const style = isClaude ? planStyle(plan, "dark") : null;
    return ui.badge({ text: style ? `${style.symbol} ${plan}` : plan, variant: "accent" });
  };

  /** A bar as wide as the dialog, with a mark at a point from 0 to 1. */
  function markedBar(label: string, percent: number, tone: string, at: number | null): UiNode {
    return ui.box({ w: "full", h: DETAIL_BAR }, [
      ui.progressBar({ w: "full", value: percent, max: 100, height: DETAIL_BAR, tone, label }),
      ...(at === null || at >= 1
        ? []
        : [
            ui.row({ pin: { left: 0, right: 0, top: -2 } }, [
              ui.col({ key: "before", grow: at, minW: 0 }),
              ui.col({ ...PACE_MARK, key: "mark", h: DETAIL_BAR + 4 }),
              ui.col({ key: "after", grow: 1 - at, minW: 0 }),
            ]),
          ]),
    ]);
  }

  /** A dialog's body: the plan, the context, what fills it, and what was used. */
  function details(data: SessionDetails, now: number): UiNode {
    const section = (title: string, note: string, children: UiNode[], extra: UiNode[] = []) =>
      ui.col({ key: title, w: "full", gap: 11 }, [
        row([
          ui.text(title, { size: 13, weight: "semibold", color: "text-strong", noWrap: true }),
          ...extra,
          ui.col({ grow: 1, minW: 0, h: 1, fill: "border-weak" }),
          ...(note ? [ui.text(note, HINT)] : []),
        ]),
        ...children,
      ]);
    /** Two columns, read from top to bottom. */
    const columns = (rows: UiNode[]) => {
      const half = Math.ceil(rows.length / 2);
      const column = (part: UiNode[]) => ui.col({ w: "46%", gap: 8 }, part);
      return ui.row({ w: "full", justify: "between", align: "start" }, [column(rows.slice(0, half)), column(rows.slice(half))]);
    };
    const counts = (rows: Count[]) =>
      columns(
        rows.map(({ kind, label, value }) => {
          const weight = kind === "total" || kind === "cost" ? { weight: "semibold" } : {};
          const { mark, color } = COUNTS[kind];
          return row([dot(mark), ui.text(label, { ...LABEL, ...FILL }), ui.text(value, { ...VALUE, ...weight, color })]);
        }),
      );
    const limitOf = ({ row: limit, label, value, left, gone, isFast }: PlanLimit) =>
      ui.col({ key: label, w: "full", gap: 7 }, [
        pair(label, value, VALUE, { ...VALUE, weight: "semibold", color: SEVERITY[limit.severity].color }),
        ...(left
          ? [
              markedBar(label, limit.percent!, SEVERITY[limit.severity].tone, goneShare(limit.resetsAt, limit.windowMs, now)),
              pair(left, gone, { ...HINT, color: isFast ? "status-warning" : "status-success" }, HINT),
            ]
          : []),
      ]);
    const { context, plan } = data;
    const body = ui.col({ w: "full", gap: 28, px: 16, pt: 8, pb: 24 }, [
      ...(plan
        ? [
            section(
              plan.title,
              "",
              [
                ui.col({ w: "full", gap: 16 }, plan.limits.map(limitOf)),
                ...(plan.error ? [ui.text(plan.error, { size: 12, color: "status-warning", wrap: true })] : []),
              ],
              plan.plan ? [badgeOf(plan.plan, plan.isClaude)] : [],
            ),
          ]
        : []),
      ...(context
        ? [
            section("Context", context.note, [
              pair(context.value, context.share, VALUE, { ...VALUE, weight: "semibold", color: "text-strong" }),
              ...(context.percent === null
                ? []
                : [
                    markedBar(
                      "Context",
                      context.percent,
                      context.compactsAt !== null && context.percent >= context.compactsAt * 0.9 ? "warning" : "success",
                      context.compactsAt === null ? null : context.compactsAt / 100,
                    ),
                  ]),
            ]),
          ]
        : []),
      ...(data.parts.length
        ? [
            section("What fills it", "estimated by OpenCode", [
              ui.row(
                { w: "full", h: DETAIL_BAR, clip: DETAIL_BAR / 2, gap: 1 },
                data.parts.map((part, index) =>
                  ui.col({ key: part.label, grow: part.percent, minW: 1, h: DETAIL_BAR, fill: seriesColor(index) }),
                ),
              ),
              columns(
                data.parts.map((part, index) =>
                  row([
                    dot(seriesColor(index)),
                    ui.text(part.label, { ...LABEL, ...FILL }),
                    ui.text(part.value, VALUE),
                    ui.text(part.share, { ...ASIDE, w: 40, textAlign: "end" }),
                  ]),
                ),
              ),
            ]),
          ]
        : []),
      ...(data.last.length ? [section("Last request", "", [counts(data.last)])] : []),
      ...(data.state === "loading" ? [row([ui.loader({ size: 12 }), ui.text("Reading the context\u2026", LABEL)])] : []),
      ...(data.state === "missing"
        ? [ui.text("This version of OpenCode doesn't tell what fills the context", LABEL)]
        : []),
      section("Whole session", "", [counts(data.session)]),
      ...(data.models.length
        ? [
            section(
              "By model",
              "",
              data.models.map((model) =>
                row([
                  ui.text(model.label, { ...VALUE, ...FILL }),
                  ui.text(model.tokens, ASIDE),
                  ...(model.value ? [ui.text(model.value, { ...VALUE, color: "status-success" })] : []),
                ]),
              ),
            ),
          ]
        : []),
    ]);
    return ui.col({ w: "full", shrink: true, minH: 0 }, [
      ui.dialogHeader({ title: "Session", description: data.subtitle }),
      ui.col({ w: "full", shrink: true, minH: 0, scrollY: true }, [body]),
    ]);
  }

  function mark(line: Line): UiNode {
    const icon =
      line.tone === "success"
        ? ui.icon("check", { size: 14, color: "status-success" })
        : line.tone === "danger"
          ? ui.icon("circle-x", { size: 14, color: "status-danger" })
          : line.tone === "asking"
            ? ui.icon("speech-bubble", { size: 14, color: "status-warning" })
            : line.tone === "paused"
              ? ui.icon("clock", { size: 14, color: "status-warning" })
              : line.tone === "running"
                ? ui.loader({ size: 12 })
                : null;
    return ui.col({ w: 14, h: 16, center: true }, icon ? [icon] : []);
  }

  function activityLine(line: Line, index: number, open: (sessionID: string) => void): UiNode {
    const head = row([mark(line), ui.text(line.text, { ...VALUE, ...FILL }), ui.text(line.right, ASIDE)], { gap: 6 });
    const below: UiNode[] = [];
    if (line.detail) {
      below.push(
        row([ui.text(line.detail.text, { ...HINT, ...FILL }), ui.text(line.detail.right, HINT)], { pl: 20, gap: 6 }),
      );
    }
    if (line.speed) {
      below.push(
        row(
          [
            ui.chart({
              kind: "sparkline",
              grow: 1,
              h: 16,
              height: 16,
              series: [{ values: line.speed.values, color: "accent" }],
            }),
            ui.text(line.speed.tokens, HINT),
          ],
          { pl: 20, gap: 6 },
        ),
      );
    }
    const agentID = line.agentID;
    return ui.col(
      {
        key: agentID ? `agent-${agentID}` : `line-${index}`,
        w: "full",
        gap: 2,
        // The hover fill reaches past the text, so the text stays aligned with the other lines.
        mx: -4,
        px: 4,
        py: 2,
        radius: 6,
        ...(agentID
          ? {
              hover: "surface-hover",
              press: "surface-press",
              focusable: true,
              cursor: "pointer",
              role: "button",
              label: `Open ${line.text}`,
              onPress: () => open(agentID),
            }
          : {}),
      },
      [head, ...below],
    );
  }

  function planCard(data: PlanCard): UiNode {
    const badge = data.plan ? badgeOf(data.plan, data.isClaude) : undefined;
    return card(
      data.title,
      [
        ...data.rows.map((item) =>
          ui.col({ key: item.label, w: "full", gap: 4 }, [
            pair(item.label, item.value, LABEL, { ...VALUE, weight: "semibold", color: SEVERITY[item.severity].color }),
            ...(item.percent === null
              ? []
              : [
                  ui.box({ w: BAR_WIDTH, h: BAR_HEIGHT }, [
                    ui.progressBar({
                      w: BAR_WIDTH,
                      value: item.percent,
                      max: 100,
                      height: BAR_HEIGHT,
                      tone: SEVERITY[item.severity].tone,
                      label: item.label,
                    }),
                    ...(item.pace === null ? [] : [ui.col({ ...PACE_MARK, pin: { left: item.pace, top: -2 } })]),
                  ]),
                ]),
            ...(item.reset ? [ui.text(item.reset, HINT)] : []),
          ]),
        ),
        ...(data.reset ? [pair(data.reset.left, data.reset.right, HINT, HINT)] : []),
        ...(data.error ? [ui.text(data.error, { size: 12, color: "status-warning", wrap: true })] : []),
        ...(data.loading ? [row([ui.loader({ size: 12 }), ui.text("Loading\u2026", LABEL)], { gap: 6 })] : []),
      ],
      badge,
      data.age,
    );
  }

  function column(cards: Cards, open: (sessionID: string) => void, onDetails: () => void): UiNode {
    const content = [
      ...(cards.session ? [sessionCard(cards.session, onDetails)] : []),
      ...(cards.activity.length
        ? [
            card("Activity", [
              ui.col(
                { w: "full", gap: 2 },
                cards.activity.map((line, index) => activityLine(line, index, open)),
              ),
            ]),
          ]
        : []),
      ...(cards.plan ? [planCard(cards.plan)] : []),
    ];
    return ui.col({ w: COLUMN_WIDTH, h: "full", pr: MARGIN, pb: MARGIN }, [
      ui.col({ w: "full", h: "full", gap: 8, scrollY: true }, content),
    ]);
  }

  return { column, details };
}
