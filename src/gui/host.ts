/**
 * The parts of OpenCode Desktop's plugin API (contract 1.22) that the window half uses. The
 * app ships the full types, but the `@opencode/plugin` this repo builds against doesn't.
 */

export type UiNode = unknown;
export type UiProps = Record<string, unknown>;

export interface Ui {
  /** Its children stack on top of each other. */
  box(props: UiProps, children?: UiNode[]): UiNode;
  col(props: UiProps, children?: UiNode[]): UiNode;
  row(props: UiProps, children?: UiNode[]): UiNode;
  text(content: string, props?: UiProps): UiNode;
  icon(name: string, props?: UiProps): UiNode;
  badge(props: UiProps): UiNode;
  loader(props?: UiProps): UiNode;
  progressBar(props: UiProps): UiNode;
  chart(props: UiProps): UiNode;
  divider(props?: UiProps): UiNode;
  /** Has the button that closes the dialog. */
  dialogHeader(props: UiProps): UiNode;
}

export interface Signal<T extends unknown[] = []> {
  Connect(callback: (...args: T) => void): unknown;
}

export interface ScriptSignal extends Signal {
  Fire(): void;
  Version(): number;
}

export interface View {
  Memo(key: string, version: string, build: () => UiNode): UiNode;
}

export interface Route {
  kind: string;
  server?: string;
  sessionId?: string;
}

export interface ServerResponse {
  ok: boolean;
  status: number;
  json?: unknown;
}

export interface Services {
  App: { Route(): Route; RouteChanged: Signal<[Route]> };
  Server: {
    RequestAsync(method: "GET", path: string): Promise<ServerResponse>;
    RpcAsync(id: string, method: string, input: object, options?: { directory?: string }): Promise<ServerResponse>;
    OnEvent(prefix: string): Signal<[{ type: string; data: unknown }]>;
    Connected: Signal<[boolean]>;
  };
  Models: {
    Get(providerId: string, modelId: string): { modelName?: string } | null | undefined;
    List(): Array<{ providerId: string; integration?: string }>;
    Changed: Signal<[]>;
  };
  Store: { Value<T>(name: string, initial: T): { Get(): T; Set(value: T): void; Changed: Signal<[T]> } };
  Layout: { Narrow(): boolean };
  Tabs: { Open(spec: { sessionId: string; server?: string }): unknown };
  Dialog: { Open(id: string): void; IsOpen(id: string): boolean };
}

export interface WindowContext {
  CreateSignal(): ScriptSignal;
  GetService<Name extends keyof Services>(name: Name): Services[Name];
  AddCommand(spec: { id: string; title: string; group?: string; run: () => void }): unknown;
  AddTitlebarItem(spec: {
    id: string;
    alwaysInTitlebar?: boolean;
    show: () => { label: string; title?: string; icon?: string; pressed?: boolean } | null;
    run: () => void;
  }): { Refresh(): void };
  AddSlot(spec: {
    id: string;
    at: "window.right";
    render: (view: View, props: { width?: number; height?: number }) => UiNode;
  }): unknown;
  AddDialog(spec: {
    id: string;
    title?: string;
    size?: "normal" | "tall" | "large" | "x-large";
    render: (view: View) => UiNode;
  }): unknown;
  FocusChanged: Signal<[boolean]>;
  Disposing: Signal<[]>;
}

/** The host's cooperative scheduler. Waiting costs nothing. */
export interface Task {
  delay(seconds: number, run: () => void): unknown;
  /** At the end of the current handler or render batch. */
  defer(run: () => void): unknown;
  cancel(handle: unknown): void;
}
