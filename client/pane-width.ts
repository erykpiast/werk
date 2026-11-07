// The width of the chat pane: its limits, the clamp of a drag, and the stored value.
// See #ui-layout-resize.

export const LEFT_MIN = 480;
export const CHAT_MIN = 320;
export const CHAT_DEFAULT = 384;
export const WIDTH_KEY = "werk.chat-width";

/** The chat width a drag may reach: the chat pane keeps its minimum, and the left pane keeps its own. */
export function clampChat(width: number, total: number): number {
  const most = Math.max(CHAT_MIN, total - LEFT_MIN);
  return Math.round(Math.min(most, Math.max(CHAT_MIN, width)));
}

/** The stored chat width, or the default when nothing usable is stored. */
export function storedChat(raw: string | null): number {
  const n = raw === null ? Number.NaN : Number(raw);
  return Number.isFinite(n) ? Math.max(CHAT_MIN, Math.round(n)) : CHAT_DEFAULT;
}
