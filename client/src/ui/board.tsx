import type { BoardView, TicketDetail } from '@werk/wire'
import { BoardColumns, type ColumnActions } from './board-columns.tsx'
import { BoardDrawer, type DrawerActions } from './board-drawer.tsx'

export interface BoardPageProps {
  board: BoardView
  /** The ticket whose drawer is open, by its full id. */
  openId?: string
  /** The drawer's detail. It is undefined while it loads. */
  detail?: TicketDetail
  /** A line above the board: a ticket that is not there, or the reason a control was refused. */
  message?: string
  railFolded: boolean
  /** The log of a building ticket hides the rail and stands twice as high. */
  logWide?: boolean
  actions: ColumnActions & DrawerActions
}

/** The board view: a message line, the five columns, and under them the drawer of the open ticket (#ui-board). */
export function BoardPage({ board, openId, detail, message, railFolded, logWide, actions }: BoardPageProps) {
  const open = openId === undefined ? undefined : board.tickets.find((ticket) => ticket.id === openId)
  return (
    <div data-page="board" className="flex min-h-full flex-col">
      {message && (
        <p role="alert" data-text="message" className="mx-3 mt-3 rounded-md border border-stale/40 bg-stale/10 px-3 py-1.5 text-sm">
          {message}
        </p>
      )}
      <BoardColumns board={board} actions={actions} compact={open !== undefined} />
      {open && <BoardDrawer board={board} ticket={open} detail={detail} railFolded={railFolded} logWide={logWide ?? false} actions={actions} />}
    </div>
  )
}
