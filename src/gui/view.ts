/** The three cards as native nodes. Only semantic colors, so they follow the theme. */
import { effortDots } from "../graphics.js";
import { planStyle } from "../plasma.js";
import type { Severity } from "../types.js";
import type { Ui, UiNode, UiProps } from "./host.js";
import type { Detail } from "../details.js";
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
/** A little taller than the bar, so it shows over any color. */
const PACE_MARK: UiProps = { w: 2, h: BAR_HEIGHT + 4, radius: 1, fill: "text-strong" };

const SEVERITY: Record<Severity, { tone: string; color: string }> = {
  normal: { tone: "success", color: "text-strong" },
  warning: { tone: "warning", color: "status-warning" },
  critical: { tone: "danger", color: "status-danger" },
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

  /** A dialog's body: the context, what fills it, and what was used. */
  function details(data: SessionDetails): UiNode {
    const section = (title: string, note: string, children: UiNode[]) =>
      ui.col({ key: title, w: "full", gap: 6 }, [
        row([
          ui.text(title, { size: 13, weight: "medium", color: "text-strong", ...FILL }),
          ...(note ? [ui.text(note, HINT)] : []),
        ]),
        ...children,
      ]);
    /** Two columns, read from top to bottom. */
    const numbers = (rows: Detail[]) => {
      const half = Math.ceil(rows.length / 2);
      const column = (part: Detail[]) =>
        ui.col(
          { w: "47%", gap: 4 },
          part.map((item) => pair(item.label, item.value)),
        );
      return ui.row({ w: "full", justify: "between", align: "start" }, [column(rows.slice(0, half)), column(rows.slice(half))]);
    };
    const { context } = data;
    const body = ui.col({ w: "full", gap: 18, px: 16, pt: 4, pb: 20 }, [
      ...(context
        ? [
            section("Context", context.note, [
              pair(context.value, context.share, VALUE, { ...VALUE, weight: "semibold", color: "text-strong" }),
              ...(context.percent === null
                ? []
                : [
                    ui.progressBar({
                      w: "full",
                      value: context.percent,
                      max: 100,
                      height: BAR_HEIGHT,
                      tone: context.compactsAt !== null && context.percent >= context.compactsAt * 0.9 ? "warning" : "success",
                      label: "Context",
                    }),
                  ]),
            ]),
          ]
        : []),
      ...(data.parts.length
        ? [
            section(
              "What fills it",
              "estimated by OpenCode",
              data.parts.map((part) =>
                row(
                  [
                    ui.text(part.label, { ...LABEL, w: 130 }),
                    ui.progressBar({ grow: 1, value: part.percent, max: 100, height: BAR_HEIGHT, tone: "accent", label: part.label }),
                    ui.text(part.value, { ...VALUE, w: 72, textAlign: "end" }),
                    ui.text(part.share, { ...ASIDE, w: 44, textAlign: "end" }),
                  ],
                  { key: part.label },
                ),
              ),
            ),
          ]
        : []),
      ...(data.last.length ? [section("Last request", "", [numbers(data.last)])] : []),
      ...(data.state === "loading" ? [row([ui.loader({ size: 12 }), ui.text("Reading the context\u2026", LABEL)])] : []),
      ...(data.state === "missing"
        ? [ui.text("This version of OpenCode doesn't tell what fills the context", LABEL)]
        : []),
      section("Whole session", "", [numbers(data.session)]),
      ...(data.models.length
        ? [
            section(
              "By model",
              "",
              data.models.map((model) => pair(model.label, [model.tokens, model.value].filter(Boolean).join(" \u00b7 "))),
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
    const style = data.plan && data.isClaude ? planStyle(data.plan, "dark") : null;
    const badge = data.plan
      ? ui.badge({ text: style ? `${style.symbol} ${data.plan}` : data.plan, variant: "accent" })
      : undefined;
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
