import type { SessionInfo } from "@opencode/client";
import { expect, test } from "bun:test";
import { descendants } from "./family.js";

test("descendants are only the sessions below, however deep", () => {
  const parents: Record<string, string | undefined> = { main: undefined, a: "main", b: "main", a1: "a", a2: "a1" };
  const sessions = {
    family: () => Object.keys(parents),
    get: (id: string) => ({ parentID: parents[id] }) as SessionInfo,
  };
  expect(descendants(sessions, "main")).toEqual(["a", "b", "a1", "a2"]);
  expect(descendants(sessions, "a")).toEqual(["a1", "a2"]);
  expect(descendants(sessions, "a2")).toEqual([]);
  // A session whose parent isn't known yet.
  expect(descendants({ ...sessions, family: () => ["main", "a2"] }, "main")).toEqual([]);
});
