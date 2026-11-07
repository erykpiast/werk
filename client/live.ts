// The page's side of the live channel. See #map-views-read and #how-dev-loop.
export type LiveHandlers = {
  /** The channel connected, on the first load and after every restart of the server. */
  onConnect: () => void;
  /** The server says the log grew. The signal carries no data. */
  onChange: () => void;
  /** The server says an edit of the client needs a page load. */
  onReload: () => void;
};

export type Source = {
  onopen: ((event: never) => void) | null;
  addEventListener: (kind: string, listener: () => void) => void;
  close: () => void;
};

export const LIVE_PATH = "/api/live";

/** Connects, and returns the function that closes the connection. */
export function connectLive(
  handlers: LiveHandlers,
  create: (url: string) => Source = (url) => new EventSource(url),
): () => void {
  const source = create(LIVE_PATH);
  source.onopen = () => handlers.onConnect();
  source.addEventListener("map-changed", () => handlers.onChange());
  source.addEventListener("reload", () => handlers.onReload());
  return () => source.close();
}
