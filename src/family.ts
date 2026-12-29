interface Sessions {
  /** Everyone under the same root. */
  family(sessionID: string): string[];
  get(sessionID: string): { parentID?: string } | undefined;
}

/**
 * The subagents of a session, however deep. OpenCode's family is everyone under the same
 * root, also when it is asked for a subagent.
 */
export function descendants(sessions: Sessions, sessionID: string): string[] {
  const family = sessions.family(sessionID);
  const isBelow = (id: string): boolean => {
    const parentID = sessions.get(id)?.parentID;
    return parentID !== undefined && (parentID === sessionID || (family.includes(parentID) && isBelow(parentID)));
  };
  return family.filter((id) => id !== sessionID && isBelow(id));
}
