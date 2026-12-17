import { BOARD_COLUMNS, columnsOf } from '@werk/headless'
import type { BoardView, Column } from '@werk/wire'
import { cn } from '../lib/cn.ts'
import { BoardCard, type CardActions } from './board-card.tsx'

export interface ColumnActions extends CardActions {
  /** A ticket dropped on a column, before a ticket of it or at its end. */
  onDrop?: (dragged: string, target: { column: Column; before?: string }) => void
}

const dropId = (event: React.DragEvent) => event.dataTransfer.getData('text/plain')

/** The five columns side by side, each at least 200 pixels wide. They share any extra width and scroll sideways when they do not fit (#ui-board-columns). */
export function BoardColumns({ board, actions, compact }: { board: BoardView; actions: ColumnActions; compact: boolean }) {
  const columns = columnsOf(board)
  const draggable = actions.onDrop !== undefined
  return (
    <div data-board="columns" className="grid auto-cols-[minmax(200px,1fr)] grid-flow-col gap-3 overflow-x-auto p-3">
      {BOARD_COLUMNS.map((column) => (
        <section
          key={column}
          data-column-box={column}
          aria-label={column}
          onDragOver={(event) => draggable && event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault()
            actions.onDrop?.(dropId(event), { column })
          }}
          className="flex min-w-0 flex-col gap-2 rounded-md bg-muted/50 p-2"
        >
          <h2 className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground uppercase">
            {column}
            <span data-count-of={column} className="font-normal">
              {columns[column].length}
            </span>
          </h2>
          {/* While the drawer is open each column holds two cards and scrolls (#ui-board-drawer). */}
          <div data-column-cards={column} className={cn('flex min-h-12 flex-col gap-2', compact && 'max-h-36 overflow-y-auto')}>
            {columns[column].map((ticket) => (
              // biome-ignore lint/a11y/noStaticElementInteractions: a drop target for a dragged ticket; the same moves have buttons and the command line.
              <div
                key={ticket.id}
                onDragOver={(event) => draggable && ticket.column === 'ready' && event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  actions.onDrop?.(dropId(event), { column, before: ticket.id })
                }}
              >
                <BoardCard board={board} ticket={ticket} actions={actions} drag={draggable} />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
