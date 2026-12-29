import { expect, test } from "bun:test";
import { planStyle, plasmaColor } from "./plasma.js";

const colors = (plan: string, timeMs: number) =>
  Array.from({ length: 7 }, (_, letter) => plasmaColor(planStyle(plan, "dark").palette, letter, timeMs));

test("plans with one color stay still and the others move", () => {
  expect(colors("Free", 0)).toEqual(colors("Free", 5_000));
  expect(colors("Ultra", 0)).not.toEqual(colors("Ultra", 1_000));
});

test("colors stay inside the palette at any time", () => {
  for (let time = 0; time < 120_000; time += 370) {
    for (const color of colors("Ultra", time).flat()) {
      expect(color).toBeGreaterThanOrEqual(0);
      expect(color).toBeLessThanOrEqual(255);
    }
  }
});

test("a light theme gets a dark shine", () => {
  expect(planStyle("Max", "light").palette.at(-1)).toEqual([20, 20, 19]);
});
