import type { ViewDef } from '@werk/headless'

/** The board: the home at /board and a ticket's drawer at /board/<subtree id>/<NN> (#ui-routes). It draws and redraws itself in the browser. */
export const BOARD_VIEW: ViewDef = { id: 'board', label: 'Board', addresses: 'tickets', island: true }
