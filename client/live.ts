// The page's side of the live channel. See #map-views-read, #chat-stream, #chat-approval and
// #how-dev-loop.
export type LiveHandlers = {
  /** The channel connected, on the first load and after every restart of the server. */
  onConnect: () => void;
  /** The channel broke. It reconnects on its own, and the next connect reads again. */
  onDisconnect?: () => void;
  /** The server says the log grew. The signal carries no data. */
  onChange: () => void;
  /** The server says the board log grew. The signal carries no data. */
  onBoardChange?: () => void;
  /** The server says an edit of the client needs a page load. */
  onReload: () => void;
  /** A chat event of the named kind, with its data parsed from JSON. */
  onChat?: (kind: string, data: unknown) => void;
};

export type Source = {
  onopen: ((event: never) => void) | null;
  onerror?: ((event: never) => void) | null;
  addEventListener: (kind: string, listener: (event: { data?: string }) => void) => void;
  close: () => void;
};

export const LIVE_PATH = "/api/live";

/** The kinds of chat event on the live channel. */
export const CHAT_KINDS = [
  "chat-turn-start",
  "chat-turn-end",
  "chat-status",
  "chat-token",
  "chat-block",
  "chat-dead",
  "chat-alive",
  "chat-settings",
  "chat-cleared",
  "chat-tasks",
  "chat-ask",
  "chat-ask-closed",
] as const;

/** Connects, and returns the function that closes the connection. */
export function connectLive(
  handlers: LiveHandlers,
  create: (url: string) => Source = (url) => new EventSource(url),
): () => void {
  const source = create(LIVE_PATH);
  source.onopen = () => handlers.onConnect();
  source.onerror = () => handlers.onDisconnect?.();
  source.addEventListener("map-changed", () => handlers.onChange());
  source.addEventListener("board-changed", () => handlers.onBoardChange?.());
  source.addEventListener("reload", () => handlers.onReload());
  for (const kind of CHAT_KINDS) {
    source.addEventListener(kind, (event) => {
      let data: unknown;
      try {
        data = JSON.parse(event.data ?? "");
      } catch {
        return;
      }
      handlers.onChat?.(kind, data);
    });
  }
  return () => source.close();
}
