/** @jsxImportSource @opentui/solid */
import { usePlugin } from "@opencode/plugin/tui";
import { createMemo, createSignal, Index, onCleanup, Show } from "solid-js";
import { estimateTokens, pathOf, speedOf, targetOf, type ActivityTracker, type ToolCall } from "./activity.js";
import { Card, labelColor, Row, SCROLL_WIDTH } from "./cards.js";
import { formatElapsed, formatNumber, truncateEnd, truncateStart } from "./format.js";
import { sparkline, spinner } from "./graphics.js";
import { sumTokens } from "./session.js";

const FRAME_MS = 125;
const MAX_TOOLS = 3;
const SPEED_WIDTH = 18;

type Tone = "info" | "warning" | "success" | "error" | "label";

interface Line {
  icon: string;
  tone: Tone;
  text: string;
  right: string;
  rightTone: Tone;
  /** Keeps the end of the text when it doesn't fit, for paths. */
  path?: boolean;
  /** The subagent to open on click. */
  agentID?: string;
}

/** Shows what the session and its subagents are doing, live. */
export function ActivityCard(props: { sessionID: string; tracker: ActivityTracker }) {
  const context = usePlugin();
  const { session: sessions } = context.data;
  const [now, setNow] = createSignal(Date.now());
  const [hoveredID, setHoveredID] = createSignal<string>();

  // Turns are not enough: a background agent that finishes starts a new one.
  const lastPromptMs = createMemo(
    () => sessions.message.list(props.sessionID).findLast((message) => message.type === "user")?.time.created ?? Infinity,
  );
  const isRunning = (id: string) => sessions.status(id) === "running";
  const agents = createMemo(() => {
    now();
    return descendants(props.sessionID);
  });

  // Redraws only while something runs, plus once more to show how it ended.
  let wasRunning = true;
  const timer = setInterval(() => {
    const running = isRunning(props.sessionID) || descendants(props.sessionID).some(isRunning);
    if (running || wasRunning) setNow(Date.now());
    wasRunning = running;
  }, FRAME_MS);
  onCleanup(() => clearInterval(timer));

  function descendants(rootID: string): string[] {
    const family = sessions.family(rootID);
    const below = (id: string): boolean => {
      const parentID = sessions.get(id)?.parentID;
      return parentID !== undefined && (parentID === rootID || (family.includes(parentID) && below(parentID)));
    };
    return family.filter((id) => id !== rootID && below(id));
  }

  const lines = createMemo(() => [...sessionLines(now()), ...agentLines(now())]);

  function sessionLines(time: number): Line[] {
    const activity = props.tracker.get(props.sessionID);
    const result: Line[] = [];

    if (isRunning(props.sessionID)) {
      const tools = activity?.tools.filter((tool) => tool.name !== "subagent") ?? [];
      const speed = activity ? sparkline(speedOf(activity, SPEED_WIDTH, time), SPEED_WIDTH) : "";
      for (const tool of tools.slice(0, MAX_TOOLS)) {
        const elapsed = `${spinner(time)} ${formatElapsed(time - tool.sinceMs)}`;
        result.push({ ...toolLine(tool), right: elapsed, rightTone: "info" });
        if (!tool.input && tool.chars > 0) result.push(speedLine(speed, tool.chars));
      }
      if (tools.length > MAX_TOOLS) result.push(note(`+${tools.length - MAX_TOOLS} more`));

      if (activity?.stream) {
        const { kind, chars, sinceMs } = activity.stream;
        const icon = kind === "reasoning" ? "\u2726" : "\u00b6";
        const right = `${spinner(time)} ${formatElapsed(time - sinceMs)}`;
        result.push({ icon, tone: "info", text: kind, right, rightTone: "info" });
        if (chars > 0) result.push(speedLine(speed, chars));
      } else if (tools.length === 0) {
        const since = activity?.lastEventMs ?? sessions.get(props.sessionID)?.time.busy ?? time;
        const right = `${spinner(time)} ${formatElapsed(time - since)}`;
        result.push({ icon: "\u25cc", tone: "label", text: "working", right, rightTone: "info" });
      }
    }

    for (const file of activity?.files ?? []) {
      if (file.atMs < lastPromptMs()) continue;
      result.push({
        icon: file.failed ? "\u2717" : "\u2713",
        tone: file.failed ? "error" : "success",
        text: relative(file.path),
        right: `~${formatNumber(file.tokens)} tok`,
        rightTone: "label",
        path: true,
      });
    }
    return result;
  }

  function agentLines(time: number): Line[] {
    const shown = agents().filter((id) => {
      const times = sessions.get(id)?.time;
      return isRunning(id) || (times !== undefined && (times.idle ?? times.updated) >= lastPromptMs());
    });
    const ordered = [...shown.filter(isRunning), ...shown.filter((id) => !isRunning(id)).reverse()];

    return ordered.flatMap((id): Line[] => {
      const session = sessions.get(id);
      if (!session) return [];
      const running = isRunning(id);
      const { busy, idle, created, updated } = session.time;
      const elapsed = formatElapsed((running ? time : (idle ?? updated)) - (busy ?? created));
      const failed = session.outcome === "failed" || session.outcome === "interrupted";
      const totals = sumTokens([{ modelName: "", tokens: session.tokens, cost: 0 }]);
      return [
        {
          agentID: id,
          icon: "\u2699",
          tone: "warning",
          text: session.title ?? "subagent",
          right: `${running ? spinner(time) : failed ? "\u2717" : "\u2713"} ${elapsed}`,
          rightTone: running ? "info" : failed ? "error" : "success",
        },
        {
          agentID: id,
          icon: " ",
          tone: "label",
          text: [session.agent, running ? currentStep(id) : failed ? session.outcome : "done"].filter(Boolean).join(" \u00b7 "),
          right: `\u03a3 ${formatNumber(totals.input + totals.output + totals.cacheWrite + totals.cacheRead)}`,
          rightTone: "label",
        },
      ];
    });
  }

  function currentStep(id: string): string {
    const activity = props.tracker.get(id);
    const tool = activity?.tools.at(-1);
    return tool ? toolLine(tool).text : (activity?.stream?.kind ?? "working");
  }

  function toolLine(tool: ToolCall): Pick<Line, "icon" | "tone" | "text" | "path"> {
    const path = pathOf(tool);
    if (path && tool.name !== "read") return { icon: "\u270e", tone: "error", text: relative(path), path: true };
    const target = path ? relative(path) : targetOf(tool);
    return { icon: "\u25b8", tone: "info", text: `${tool.name} ${target}`.trim() };
  }

  function relative(path: string): string {
    const directory = sessions.get(props.sessionID)?.location.directory;
    return directory && path.startsWith(`${directory}/`) ? path.slice(directory.length + 1) : context.ui.format.path(path);
  }

  function speedLine(speed: string, chars: number): Line {
    const tokens = `~${formatNumber(estimateTokens(chars))} tok`;
    return { icon: " ", tone: "label", text: speed, right: tokens, rightTone: "label" };
  }

  function note(text: string): Line {
    return { icon: " ", tone: "label", text, right: "", rightTone: "label" };
  }

  function color(tone: Tone) {
    return tone === "label" ? labelColor(context.theme) : context.theme.text.feedback[tone].base;
  }

  function fit(line: Line): string {
    const width = SCROLL_WIDTH - 2 - (line.right ? line.right.length + 1 : 0);
    return line.path ? truncateStart(line.text, width) : truncateEnd(line.text, width);
  }

  // Same as clicking a subagent in the transcript: selecting text doesn't open it.
  function open(agentID: string | undefined) {
    if (!agentID || context.renderer.getSelection()?.getSelectedText()) return;
    context.ui.router.navigate({ type: "session", sessionID: agentID });
  }

  return (
    <Show when={lines().length > 0}>
      <Card title="Activity">
        <Index each={lines()}>
          {(line) => {
            const hovered = () => line().agentID !== undefined && line().agentID === hoveredID();
            return (
              <box
                backgroundColor={hovered() ? context.theme.background.raised.max : "transparent"}
                onMouseOver={() => setHoveredID(line().agentID)}
                onMouseOut={() => setHoveredID(undefined)}
                onMouseUp={() => open(line().agentID)}
              >
                <Row
                  left={
                    <text fg={hovered() ? context.theme.text.base : labelColor(context.theme)}>
                      <span style={{ fg: color(line().tone) }}>{line().icon}</span>
                      {` ${fit(line())}`}
                    </text>
                  }
                  right={<text fg={color(line().rightTone)}>{line().right}</text>}
                />
              </box>
            );
          }}
        </Index>
      </Card>
    </Show>
  );
}
