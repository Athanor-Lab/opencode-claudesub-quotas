/** @jsxImportSource @opentui/solid */
import { usePlugin } from "@opencode/plugin/tui";
import { createEffect, createMemo, createSignal, Index, onCleanup, Show } from "solid-js";
import {
  agentState,
  estimateTokens,
  pathOf,
  SPEED_SAMPLES,
  speedOf,
  targetOf,
  type ActivityTracker,
  type ToolCall,
} from "./activity.js";
import { Card, labelColor, roomBeside, Row, WIDTH } from "./cards.js";
import { truncateEnd, truncateStart } from "./columns.js";
import { descendants } from "./family.js";
import { formatElapsed, formatTokens } from "./format.js";
import { FRAME_MS, sparkline, spinner } from "./graphics.js";
import { isHeld, pauseRows, type Pause } from "./pause.js";
import { lastRound } from "./round.js";
import { createRoundReader } from "./round-reader.js";
import { newTokens, sumTokens } from "./session.js";

const MAX_TOOLS = 3;
const ASKING = "waiting for you";
const HELD = "stopped";
/** While opencode-pitstop holds everything, only the time left changes. */
const HELD_TICK_MS = 10_000;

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
export function ActivityCard(props: { sessionID: string; tracker: ActivityTracker; fullTokens: boolean; pauses?: readonly Pause[] }) {
  const context = usePlugin();
  const { session: sessions } = context.data;
  const [now, setNow] = createSignal(Date.now());
  const [hoveredID, setHoveredID] = createSignal<string>();

  // Turns are not enough: a background agent that finishes starts a new one.
  const lastPromptMs = createMemo(
    () =>
      sessions.message.list(props.sessionID).findLast((message) => message.type === "user")?.time.created ?? Infinity,
  );
  const tokensOf = createRoundReader(sessions.message, context.client.message);
  const isRunning = (id: string) => sessions.status(id) === "running";
  /** For OpenCode a session still runs while a question or a permission waits for the user. */
  const isAsking = (id: string) =>
    isRunning(id) && Boolean(sessions.form.list(id)?.length || sessions.permission.list(id)?.length);
  const isStopped = (id: string) => isRunning(id) && isHeld(props.pauses ?? [], id);
  /** A session that only waits for its subagents, when they are stopped. */
  const isParked = (id: string) => {
    const below = descendants(sessions, id).filter(isRunning);
    const { stream, tools = [] } = props.tracker.get(id) ?? {};
    return below.some(isStopped) && !below.some(isAtWork) && !stream && tools.every((tool) => tool.name === "subagent");
  };
  const isAtWork = (id: string): boolean => isRunning(id) && !isAsking(id) && !isStopped(id) && !isParked(id);
  const agents = createMemo(() => descendants(sessions, props.sessionID));
  const isIdle = createMemo(() => ![props.sessionID, ...agents()].some(isRunning));

  // Redraws only while something works, plus once more to show how it ended.
  const isWorking = createMemo(() => [props.sessionID, ...agents()].some(isAtWork));
  let timer: Timer | undefined;
  createEffect(() => {
    if (!isWorking()) return;
    timer ??= setInterval(() => {
      setNow(Date.now());
      if (!isWorking()) stopTimer();
    }, FRAME_MS);
  });
  function stopTimer() {
    clearInterval(timer);
    timer = undefined;
  }
  onCleanup(stopTimer);
  const isPaused = createMemo(() => [props.sessionID, ...agents()].some(isStopped));
  createEffect(() => {
    if (!isPaused()) return;
    setNow(Date.now());
    const slow = setInterval(() => setNow(Date.now()), HELD_TICK_MS);
    onCleanup(() => clearInterval(slow));
  });

  const lines = createMemo(() => [...pauseLines(now()), ...sessionLines(now()), ...agentLines(now())]);

  function pauseLines(time: number): Line[] {
    const held = [props.sessionID, ...agents()].filter(isStopped);
    return pauseRows(props.pauses ?? [], held, time).map(({ text, right }, index) => ({
      icon: index === 0 ? "\u2016" : " ",
      tone: "warning",
      text: text.toLowerCase(),
      right,
      rightTone: index === 0 ? "warning" : "label",
    }));
  }

  function sessionLines(time: number): Line[] {
    const activity = props.tracker.get(props.sessionID);
    const result: Line[] = [];

    if (isAsking(props.sessionID)) {
      result.push({ icon: "?", tone: "warning", text: ASKING, right: "", rightTone: "label" });
    } else if (isAtWork(props.sessionID)) {
      const tools = activity?.tools.filter((tool) => tool.name !== "subagent") ?? [];
      const speed = activity ? sparkline(speedOf(activity, SPEED_SAMPLES, time), SPEED_SAMPLES) : "";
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
        right: `~${formatTokens(file.tokens, props.fullTokens)} tok`,
        rightTone: "label",
        path: true,
      });
    }
    return result;
  }

  function agentLines(time: number): Line[] {
    const shown = agents().flatMap((id) => {
      const session = sessions.get(id);
      const state =
        session && agentState(session, isRunning(id), descendants(sessions, id).some(isRunning), lastPromptMs());
      return state ? [{ id, session, state }] : [];
    });
    const ordered = [
      ...shown.filter((agent) => agent.state !== "failed"),
      ...shown.filter((agent) => agent.state === "failed").reverse(),
    ];

    return ordered.flatMap(({ id, session, state }): Line[] => {
      const failed = state === "failed";
      const round = lastRound(session.time, props.tracker.get(id), failed ? null : time);
      const elapsed = formatElapsed(round.endMs - round.startMs);
      const step = failed ? session.outcome : isAsking(id) ? ASKING : isStopped(id) ? HELD : state === "waiting" ? state : currentStep(id);
      // Nothing moves while everything below waits for the user, or is stopped.
      const isStill = !failed && ![id, ...descendants(sessions, id)].some(isAtWork);
      const used = tokensOf(id, round);
      const tokens = used && newTokens(sumTokens(used.map((tokens) => ({ tokens }))));
      return [
        {
          agentID: id,
          icon: "\u2699",
          tone: "warning",
          text: session.title ?? "subagent",
          right: isStill ? (isAsking(id) || !isPaused() ? "?" : "\u2016") : `${failed ? "\u2717" : spinner(time)} ${elapsed}`,
          rightTone: failed ? "error" : isStill ? "warning" : "info",
        },
        {
          agentID: id,
          icon: " ",
          tone: "label",
          text: [session.agent, step].filter(Boolean).join(" \u00b7 "),
          // A step tells its tokens when it ends, so at first they aren't known either.
          right: tokens ? `${formatTokens(tokens, props.fullTokens)} tok` : "",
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
    if (path && tool.name !== "read") return { icon: "\u270e", tone: "info", text: relative(path), path: true };
    const target = path ? relative(path) : targetOf(tool);
    return { icon: "\u25b8", tone: "info", text: `${tool.name} ${target}`.trim() };
  }

  function relative(path: string): string {
    const directory = sessions.get(props.sessionID)?.location.directory;
    return directory && path.startsWith(`${directory}/`)
      ? path.slice(directory.length + 1)
      : context.ui.format.path(path);
  }

  function speedLine(speed: string, chars: number): Line {
    const tokens = `~${formatTokens(estimateTokens(chars), props.fullTokens)} tok`;
    return { icon: " ", tone: "label", text: speed, right: tokens, rightTone: "label" };
  }

  function note(text: string): Line {
    return { icon: " ", tone: "label", text, right: "", rightTone: "label" };
  }

  function color(tone: Tone) {
    return tone === "label" ? labelColor(context.theme) : context.theme.text.feedback[tone].base;
  }

  function fit(line: Line): string {
    // The icon and a space come first. A second space keeps "sleep 20" apart from "8K tok".
    const width = roomBeside(line.right, WIDTH) - 2 - (line.right ? 1 : 0);
    return line.path ? truncateStart(line.text, width) : truncateEnd(line.text, width);
  }

  // Same as clicking a subagent in the transcript: selecting text doesn't open it.
  function open(agentID: string | undefined) {
    if (!agentID || context.renderer.getSelection()?.getSelectedText()) return;
    context.ui.router.navigate({ type: "session", sessionID: agentID });
  }

  return (
    <Card title="Activity">
      <Show when={isIdle()}>
        <text fg={labelColor(context.theme)}>{"\u25cc Idle"}</text>
      </Show>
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
  );
}
