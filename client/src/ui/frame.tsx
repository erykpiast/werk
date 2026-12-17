import type { ReactNode } from 'react'

/** The two panes (#ui-layout): the left pane with a two-row sticky header over a body, and one full-height slot on the right for the chat. */
export function Frame({
  crumbs,
  tabs,
  search,
  counts,
  handle,
  chat,
  children,
}: {
  /** Header row 1: the scope, the breadcrumbs alone. */
  crumbs: ReactNode
  /** The right side of header row 2: the view tabs. */
  tabs: ReactNode
  /** The right side of header row 2, after the tabs: the search box. */
  search: ReactNode
  /** The left side of header row 2: the counts of the open card. */
  counts?: ReactNode
  /** The drag handle on the border between the panes. */
  handle: ReactNode
  /** The chat pane, which fills the right pane (#chat-pane-layout). */
  chat: ReactNode
  children: ReactNode
}) {
  return (
    <div data-frame="" className="flex h-dvh min-w-[800px]">
      <div data-pane="left" className="@container flex min-h-0 min-w-[480px] flex-1 flex-col">
        <header className="sticky top-0 z-10 shrink-0 border-b bg-background">
          <div data-header-row="1" className="flex h-8 items-stretch px-3">
            {crumbs}
          </div>
          <div data-header-row="2" className="flex h-9 items-center gap-2 border-t px-3">
            <div data-header-side="left" className="min-w-0 flex-1">
              {counts}
            </div>
            <div data-header-side="right" className="flex shrink-0 items-center gap-2">
              {tabs}
              {search}
            </div>
          </div>
        </header>
        {/* A warning of a write that failed, which the page shows for a few seconds (#ui-page-writes). */}
        <div
          data-slot="map-warning"
          role="alert"
          hidden
          className="mx-3 mt-2 shrink-0 rounded-md border border-stale/40 bg-stale/10 px-3 py-1.5 text-stale"
        />
        <main data-slot="view" className="min-h-0 flex-1 overflow-y-auto">
          {children}
        </main>
      </div>
      {handle}
      <aside
        data-pane="right"
        aria-label="Chat"
        className="h-full w-[var(--chat-width,384px)] max-w-[calc(100vw-480px)] min-w-[320px] relative shrink-0 border-l bg-card"
      >
        {chat}
      </aside>
    </div>
  )
}
