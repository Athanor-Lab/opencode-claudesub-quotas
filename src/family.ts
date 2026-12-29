import type { Data } from "@opencode/client/solid";

/**
 * The subagents of a session, however deep. OpenCode's family is everyone under the same
 * root, also when it is asked for a subagent.
 */
export function descendants(sessions: Pick<Data["session"], "family" | "get">, sessionID: string): string[] {
  const family = sessions.family(sessionID);
  const isBelow = (id: string): boolean => {
    const parentID = sessions.get(id)?.parentID;
    return parentID !== undefined && (parentID === sessionID || (family.includes(parentID) && isBelow(parentID)));
  };
  return family.filter((id) => id !== sessionID && isBelow(id));
}
