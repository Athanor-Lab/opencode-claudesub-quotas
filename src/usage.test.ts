import { describe, expect, test } from "bun:test";
import { formatResetCountdown, renderPanel } from "./format.js";
import { planName } from "./plan.js";
import { parseReply, parseUsage } from "./usage.js";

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
    expect(rows?.map((row) => [row.label, row.percent, row.severity, row.isSingleModel])).toEqual([
      ["Weekly \u00b7 all models", 77, "warning", undefined],
      ["Weekly \u00b7 Fable", 0, "normal", true],
    ]);
  });

  test("adds the 5-hour window when the list leaves it out", () => {
    const rows = parseUsage({
      five_hour: { utilization: 12, resets_at: null },
      limits: [{ kind: "weekly_all", group: "weekly", percent: 5, resets_at: RESET }],
    });
    expect(rows?.map((row) => row.label)).toEqual(["5-hour limit", "Weekly \u00b7 all models"]);
  });

  test("puts the 5-hour limit first wherever it comes", () => {
    const limit = (kind: string, group: string) => ({ kind, group, percent: 1, resets_at: RESET });
    const rows = parseUsage({
      limits: [limit("weekly_all", "weekly"), limit("weekly_scoped", "weekly"), limit("session", "session")],
    });
    expect(rows?.map((row) => row.label)).toEqual(["5-hour limit", "Weekly · all models", "Weekly scoped"]);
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

  test("knows how long each window is, and leaves it out when it doesn't", () => {
    const limit = (kind: string, group: string) => ({ kind, group, percent: 1, resets_at: RESET });
    const listed = parseUsage({
      limits: [limit("session", "session"), limit("weekly_all", "weekly"), limit("odd", "monthly")],
    });
    const hour = 3_600_000;
    expect(listed?.map((row) => row.windowMs)).toEqual([5 * hour, 7 * 24 * hour, undefined]);
    const bucket = { utilization: 1, resets_at: RESET };
    const buckets = parseUsage({ five_hour: bucket, seven_day_opus: bucket });
    expect(buckets?.map((row) => row.windowMs)).toEqual([5 * hour, 7 * 24 * hour]);
    expect(buckets?.map((row) => row.isSingleModel)).toEqual([undefined, true]);
  });

  test("rejects responses without a known limit", () => {
    expect(parseUsage(null)).toBeNull();
    expect(parseUsage({ five_hour: null, limits: [] })).toBeNull();
  });
});

test("a failed first fetch shows the error, not 0%", () => {
  const panel = renderPanel({ name: "Claude", rows: [], plan: null, fetchedAtMs: null, error: "no_credentials" }, 0);
  expect(panel).toBe("Not signed in: claude auth login");
});

test("planName uses the current names", () => {
  expect(planName("max", "default_claude_max_20x")).toBe("Ultra");
  expect(planName("max", "default_claude_max_5x")).toBe("Max");
  expect(planName("pro", "default_claude_ai")).toBe("Pro");
  expect(planName("mystery", undefined)).toBe("mystery");
  expect(planName(undefined, undefined)).toBeNull();
});

test("formatResetCountdown shows two units, rounded down", () => {
  const now = new Date(RESET).getTime();
  const at = (minutes: number) => formatResetCountdown(new Date(now + minutes * 60_000).toISOString(), now);
  const HOUR = 60;
  const DAY = 24 * HOUR;
  expect([at(0.2), at(5), at(59.8)]).toEqual(["1m", "5m", "59m"]);
  expect([at(HOUR), at(2 * HOUR + 0.9), at(2 * HOUR + 10), at(DAY - 0.1)]).toEqual(["1h", "2h", "2h 10m", "23h 59m"]);
  expect([at(DAY), at(6 * DAY + 59), at(6 * DAY + 16.9 * HOUR)]).toEqual(["1d", "6d", "6d 16h"]);
  expect([at(0), at(-5), formatResetCountdown(null, now), formatResetCountdown("soon", now)]).toEqual([
    "now",
    "now",
    "--",
    "--",
  ]);
});

describe("the limits that come with a reply", () => {
  const RESET = 1_799_146_800;
  const RESET_TEXT = new Date(RESET * 1000).toISOString();

  test("have the same names as the others", () => {
    const window = (utilization: number) => ({ utilization, resetsAt: RESET, status: "allowed" });
    const rows = parseReply({ status: "allowed", rateLimitType: "seven_day", resetsAt: RESET, unifiedWindows: { five_hour: window(0.985), seven_day: window(0.28), something_new: window(1) } });
    expect(rows.map(({ label, percent, resetsAt }) => [label, percent, resetsAt])).toEqual([
      ["5-hour limit", 98.5, RESET_TEXT],
      ["Weekly \u00b7 all models", 28, RESET_TEXT],
    ]);
  });

  test("an older Claude Code tells only the nearest one", () => {
    expect(parseReply({ status: "allowed_warning", rateLimitType: "five_hour", utilization: 0.9, resetsAt: RESET })).toMatchObject([{ label: "5-hour limit", percent: 90, resetsAt: RESET_TEXT }]);
  });

  test("survives any shape", () => {
    for (const value of [undefined, null, 1, "x", [], {}, { unifiedWindows: 1 }, { unifiedWindows: { seven_day: null } }, { unifiedWindows: { seven_day: { utilization: "1" } } }, { rateLimitType: "overage", utilization: 1 }])
      expect(parseReply(value)).toEqual([]);
    expect(parseReply({ unifiedWindows: { seven_day: { utilization: 0.5, resetsAt: "soon" } } })).toMatchObject([{ percent: 50, resetsAt: null }]);
  });
});
