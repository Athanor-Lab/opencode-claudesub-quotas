import { describe, expect, test } from "bun:test";
import { formatResetCountdown, formatShares, renderPanel } from "./format.js";
import { planName } from "./plan.js";
import { parseUsage } from "./usage.js";

const RESET = "2026-12-29T11:00:00+00:00";

describe("parseUsage", () => {
  test("reads the limits list when five_hour is null", () => {
    const rows = parseUsage({
      five_hour: null,
      seven_day: { utilization: 77, resets_at: RESET },
      limits: [
        { kind: "weekly_all", group: "weekly", percent: 77, severity: "warning", resets_at: RESET, scope: null },
        {
          kind: "weekly_scoped",
          group: "weekly",
          percent: 0,
          severity: "normal",
          resets_at: RESET,
          scope: { model: { id: null, display_name: "Fable" }, surface: null },
        },
      ],
    });
    expect(rows?.map((row) => [row.label, row.percent, row.severity])).toEqual([
      ["Weekly \u00b7 all models", 77, "warning"],
      ["Weekly \u00b7 Fable", 0, "normal"],
    ]);
  });

  test("adds the 5-hour window when the list leaves it out", () => {
    const rows = parseUsage({
      five_hour: { utilization: 12, resets_at: null },
      limits: [{ kind: "weekly_all", group: "weekly", percent: 5, resets_at: RESET }],
    });
    expect(rows?.map((row) => row.label)).toEqual(["5-hour limit", "Weekly \u00b7 all models"]);
  });

  test("falls back to the per-window fields without a list", () => {
    const rows = parseUsage({
      five_hour: { utilization: 95, resets_at: RESET },
      seven_day: { utilization: 40, resets_at: RESET },
      seven_day_sonnet: null,
    });
    expect(rows?.map((row) => [row.label, row.severity])).toEqual([
      ["5-hour limit", "critical"],
      ["Weekly \u00b7 all models", "normal"],
    ]);
  });

  test("rejects responses without a known limit", () => {
    expect(parseUsage(null)).toBeNull();
    expect(parseUsage({ five_hour: null, limits: [] })).toBeNull();
  });
});

test("a failed first fetch shows the error, not 0%", () => {
  const panel = renderPanel({ rows: [], plan: null, fetchedAtMs: null, error: "no_credentials" }, 0);
  expect(panel).toBe("Not signed in: claude auth login");
});

test("splits the weekly limit by product and hides unused ones", () => {
  const share = (display_name: string, percent_of_limit: number) => ({ display_name, percent_of_limit });
  const rows = parseUsage({
    limits: [{ kind: "weekly_all", group: "weekly", percent: 77, resets_at: RESET }],
    seven_day_breakdown: { rows: [share("Chats", 22), share("Claude Code", 55), share("Cowork", 0)] },
  });
  expect(formatShares(rows![0]!.shares)).toBe("Claude Code 55% \u00b7 Chats 22%");
});

test("planName uses the current names", () => {
  expect(planName("max", "default_claude_max_20x")).toBe("Ultra");
  expect(planName("max", "default_claude_max_5x")).toBe("Max");
  expect(planName("pro", "default_claude_ai")).toBe("Pro");
  expect(planName("mystery", undefined)).toBe("mystery");
  expect(planName(undefined, undefined)).toBeNull();
});

test("formatResetCountdown picks the unit", () => {
  const now = new Date(RESET).getTime();
  const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
  expect([at(5), at(59.8), at(90), at(23.9 * 60), at(60 * 60), RESET, null].map((time) => formatResetCountdown(time, now)))
    .toEqual(["5m", "1h", "2h", "1d", "3d", "now", "--"]);
});
