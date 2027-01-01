import { expect, test } from "bun:test";
import { isHeld, pauseRows, readPauses, type Pause } from "./pause.js";

const NOW = new Date(2026, 11, 31, 12, 0).getTime();
const HOUR = 3_600_000;
const pause = (changes: Partial<Pause> = {}): Pause => ({
  limit: { label: "5-hour limit", percent: 98 },
  sinceMs: NOW,
  untilMs: NOW + 2 * HOUR + 600_000,
  sessions: ["main"],
  ...changes,
});
const rows = (one: Pause, ids = ["main"], now = NOW) => pauseRows([one], ids, now).map(({ text, right }) => [text, right].filter(Boolean).join(" | "));

test("says why it stopped, when it resumes and how many wait", () => {
  expect(rows(pause())).toEqual(["Stopped | 5-hour 98%", "Resumes at 14:10 | in 2h 10m"]);
  expect(rows(pause({ sessions: ["main", "child", "other"] }), ["main", "child"])).toEqual(["Stopped | 5-hour 98%", "Resumes at 14:10 | in 2h 10m", "2 agents wait"]);
  expect(rows(pause({ limit: { label: "Weekly \u00b7 all models", percent: 97 }, untilMs: NOW + 20 * HOUR }))).toEqual(["Stopped | weekly 97%", "Resumes at Fri 08:00 | in 20h"]);
  expect(rows(pause({ limit: { label: "Weekly \u00b7 Fable", percent: 97 } }))[0]).toBe("Stopped | weekly Fable 97%");
  expect(rows(pause(), ["main"], NOW + 3 * HOUR)[1]).toBe("Resumes in a moment");
  expect(rows(pause({ limit: null, untilMs: null }))).toEqual(["Stopped by you | since 12:00", "Until you let it go on"]);
  expect(rows(pause(), ["elsewhere"])).toEqual([]);
});

test("reads what opencode-pitstop says, and survives anything else", () => {
  const stop = { key: "claude-agent/five", limit: { provider: "Claude", label: "5-hour limit", percent: 98 }, sinceMs: 1, untilMs: 2, sessions: ["main"] };
  const read = readPauses({ stops: [stop, { ...stop, limit: null, untilMs: null, sessions: [] }] });
  expect(read).toEqual([
    { limit: { label: "5-hour limit", percent: 98 }, sinceMs: 1, untilMs: 2, sessions: ["main"] },
    { limit: null, sinceMs: 1, untilMs: null, sessions: [] },
  ]);
  expect([isHeld(read, "main"), isHeld(read, "child")]).toEqual([true, false]);
  for (const status of [undefined, null, 3, {}, { stops: "x" }, { stops: [null, 3, {}, { sinceMs: 1 }, { sinceMs: "1", sessions: [] }] }]) expect(readPauses(status)).toEqual([]);
});
