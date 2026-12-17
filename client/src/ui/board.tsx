import { planCards } from '@werk/headless'
import type { BoardView, BuildOffer, PlanDetail, TicketDetail } from '@werk/wire'
import { BoardColumns, type ColumnActions } from './board-columns.tsx'
import { BoardDrawer, type DrawerActions } from './board-drawer.tsx'
import { PlanDrawer } from './plan-drawer.tsx'
import { type PlanActions, PlanRow } from './plan-card.tsx'

export interface BoardPageProps {
  board: BoardView
  /** The ticket whose drawer is open, by its full id. */
  openId?: string
  /** The plan whose drawer is open, by its id. */
  openPlan?: string
  /** The drawer's detail. It is undefined while it loads. */
  detail?: TicketDetail
  planDetail?: PlanDetail
  /** What the Build or Resume control of each plan card's subtree offers, by subtree. */
  offers?: Record<string, BuildOffer>
  /** A line above the board: a ticket that is not there, or the reason a control was refused. */
  message?: string
  railFolded: boolean
  /** The log of a building ticket hides the rail and stands twice as high. */
  logWide?: boolean
  actions: ColumnActions & DrawerActions & PlanActions
}

/** The board view: a message line, the row of plan cards, the five columns, and under them the drawer of the open plan or ticket (#ui-board, #ui-board-plan). */
export function BoardPage({ board, openId, openPlan, detail, planDetail, offers = {}, message, railFolded, logWide, actions }: BoardPageProps) {
  const open = openId === undefined ? undefined : board.tickets.find((ticket) => ticket.id === openId)
  const cards = planCards(board)
  const plan = openPlan === undefined ? undefined : cards.find((card) => card.plan.id === openPlan)
  return (
    <div data-page="board" className="flex min-h-full flex-col">
      {message && (
        <p role="alert" data-text="message" className="mx-3 mt-3 rounded-md border border-stale/40 bg-stale/10 px-3 py-1.5 text-sm">
          {message}
        </p>
      )}
      <PlanRow cards={cards} offers={offers} actions={actions} />
      <BoardColumns board={board} actions={actions} compact={open !== undefined || plan !== undefined} />
      {plan ? (
        <PlanDrawer card={plan} detail={planDetail} {...(actions.onClose ? { onClose: actions.onClose } : {})} />
      ) : (
        open && <BoardDrawer board={board} ticket={open} detail={detail} railFolded={railFolded} logWide={logWide ?? false} actions={actions} />
      )}
    </div>
  )
}
