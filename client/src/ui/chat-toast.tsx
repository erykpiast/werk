/** The toast at the bottom of the pane. It names the error and fades by itself (#chat-pane-refused). */
export function ChatToast({ text }: { text: string }) {
  return (
    <div
      role="status"
      data-toast=""
      className="pointer-events-none absolute inset-x-3 bottom-28 animate-[werk-toast_4s_forwards] rounded-md border bg-background px-3 py-2 text-xs shadow-xs"
    >
      <span className="text-status-open">⚠</span> {text}
    </div>
  )
}
