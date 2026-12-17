import {
  archiveTicket,
  dropOf,
  parseAddress,
  readBoard,
  readTicket,
  reorderTicket,
  subscribeLive,
  ticketAddress,
  triggerTicket,
  viewPath,
} from '@werk/headless'
import type { BoardView, TicketDetail } from '@werk/wire'
import { useCallback, useEffect, useRef, useState } from 'react'
import { BOARD_VIEW } from '../views/board-def.ts'
import { BoardPage } from '../ui/board.tsx'

export interface BoardIslandProps {
  board: BoardView
  /** The ticket of the address, by its full id. */
  openId?: string
  /** What the server read for it: the drawer's detail, or null when the board holds no such ticket. */
  detail?: TicketDetail | null
}

/** How often the board reads itself again, so that the pulse of a builder that died stops (#ui-board). */
export const POLL_MS = 3000
const RAIL_KEY = 'werk:board-rail'
const LOG_KEY = 'werk:board-log'

/** The ticket that the address in the browser names, or undefined for the board alone. */
function addressedTicket(): string | undefined {
  const route = parseAddress(location.pathname, [BOARD_VIEW])
  return route.kind === 'ticket' ? route.id : undefined
}

const stored = (key: string, on: string): boolean => {
  try {
    return localStorage.getItem(key) === on
  } catch {
    return false
  }
}

/**
 * The board in the browser. It reads the board again on the board log's change signal and every few seconds, opens a ticket's drawer inside the page,
 * and sends the person's three controls to the core (#ui-board, #ui-board-control).
 */
export function BoardIsland(props: BoardIslandProps) {
  const [board, setBoard] = useState(props.board)
  const [openId, setOpenId] = useState(props.openId)
  const [detail, setDetail] = useState<TicketDetail | undefined>(props.detail ?? undefined)
  const [message, setMessage] = useState(props.openId !== undefined && props.detail === null ? `The ticket ${props.openId} is not there.` : undefined)
  const [railFolded, setRailFolded] = useState(false)
  const [logWide, setLogWide] = useState(false)
  const latest = useRef({ openId, board })
  latest.current = { openId, board }

  // The stored choice is read after the first draw, so the draw of the server and of the browser agree.
  useEffect(() => {
    setRailFolded(stored(RAIL_KEY, 'folded'))
    setLogWide(stored(LOG_KEY, 'wide'))
  }, [])

  const refresh = useCallback(async () => {
    try {
      const next = await readBoard()
      setBoard(next)
      const id = latest.current.openId
      if (id === undefined) return
      if (!next.tickets.some((ticket) => ticket.id === id)) {
        setDetail(undefined)
        return setMessage(`The ticket ${id} is not there.`)
      }
      setDetail(await readTicket(id))
    } catch {
      // The server is away: the poll and the live channel read again when it is back.
    }
  }, [])

  useEffect(() => {
    const stops = [subscribeLive('board', () => void refresh()), subscribeLive('open', () => void refresh())]
    const timer = setInterval(() => void refresh(), POLL_MS)
    const onPop = () => {
      if (parseAddress(location.pathname, [BOARD_VIEW]).kind === 'not-found') return
      const id = addressedTicket()
      setOpenId(id)
      setDetail(undefined)
      setMessage(undefined)
      latest.current.openId = id
      void refresh()
    }
    addEventListener('popstate', onPop)
    return () => {
      for (const stop of stops) stop()
      clearInterval(timer)
      removeEventListener('popstate', onPop)
    }
  }, [refresh])

  const open = (id: string) => {
    history.pushState(null, '', ticketAddress(BOARD_VIEW.id, id))
    setOpenId(id)
    setDetail(undefined)
    setMessage(undefined)
    latest.current.openId = id
    void refresh()
  }
  const close = () => {
    history.pushState(null, '', viewPath(BOARD_VIEW))
    setOpenId(undefined)
    setDetail(undefined)
    setMessage(undefined)
  }
  /** Runs one control. A refusal of the core is shown above the board, and the board is read again either way. */
  const control = async (run: () => Promise<unknown>) => {
    try {
      await run()
      setMessage(undefined)
    } catch (error) {
      setMessage((error as Error).message)
    }
    await refresh()
  }

  return (
    <BoardPage
      board={board}
      openId={openId}
      detail={detail}
      message={message}
      railFolded={railFolded}
      logWide={logWide}
      actions={{
        onOpen: open,
        onClose: close,
        onTrigger: (id) => void control(() => triggerTicket(id)),
        onArchive: (id, reason) => void control(() => archiveTicket(id, reason)),
        onFoldRail: () => {
          const next = !railFolded
          setRailFolded(next)
          try {
            localStorage.setItem(RAIL_KEY, next ? 'folded' : 'open')
          } catch {
            // A browser that refuses storage keeps no choice.
          }
        },
        onWideLog: () => {
          const next = !logWide
          setLogWide(next)
          try {
            localStorage.setItem(LOG_KEY, next ? 'wide' : 'normal')
          } catch {
            // A browser that refuses storage keeps no choice.
          }
        },
        onDrop: (dragged, target) => {
          const ticket = latest.current.board.tickets.find((candidate) => candidate.id === dragged)
          if (!ticket) return
          const drop = dropOf(latest.current.board, ticket, target)
          if (drop.kind === 'reorder') void control(() => reorderTicket(dragged, drop.before))
          else if (drop.kind === 'trigger') void control(() => triggerTicket(dragged))
        },
      }}
    />
  )
}
