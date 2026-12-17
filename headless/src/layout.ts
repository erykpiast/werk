/** The left pane keeps this much width, and the chat pane keeps this much (#ui-layout-resize). */
export const MIN_LEFT_WIDTH = 480
export const MIN_CHAT_WIDTH = 320
export const DEFAULT_CHAT_WIDTH = 384
/** Both panes at their minimum. A window narrower than this scrolls sideways. */
export const MIN_TOTAL_WIDTH = MIN_LEFT_WIDTH + MIN_CHAT_WIDTH

/** The chat width that keeps both panes at their minimum inside a window of this width. */
export function clampChatWidth(width: number, total: number): number {
  const most = Math.max(MIN_CHAT_WIDTH, total - MIN_LEFT_WIDTH)
  return Math.round(Math.min(Math.max(width, MIN_CHAT_WIDTH), most))
}

/** The chat width after a drag: the border follows the pointer, so a move to the left makes the chat pane wider. */
export function chatWidthAfterDrag(drag: { startWidth: number; startX: number; x: number; total: number }): number {
  return clampChatWidth(drag.startWidth + (drag.startX - drag.x), drag.total)
}

/** The chat width that the browser stored, or the default when the stored text is not a width. */
export function storedChatWidth(raw: string | null): number {
  const width = raw === null ? Number.NaN : Number(raw)
  return Number.isFinite(width) && width > 0 ? width : DEFAULT_CHAT_WIDTH
}
