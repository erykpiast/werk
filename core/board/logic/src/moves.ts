import type { Column, Maker } from './state.ts'

/** The table of allowed moves, with what makes each (#pipe-ticket-moves). A done ticket has no row, so it never moves. */
const TABLE: Record<string, readonly Maker[]> = {
  'blocked>ready': ['agent', 'merge-loop'],
  'ready>blocked': ['agent', 'set-check', 'watch', 'builder-loop'],
  'ready>building': ['trigger'],
  'building>merging': ['builder-loop'],
  'building>ready': ['builder-loop'],
  'merging>ready': ['builder-loop', 'merge-loop'],
  'building>blocked': ['builder-loop'],
  'merging>building': ['merge-loop'],
  'merging>done': ['merge-loop'],
}

export const moveAllowed = (from: Column, to: Column, maker: Maker): boolean => TABLE[`${from}>${to}`]?.includes(maker) ?? false

/** A column from which a ticket can be archived: a merging or done ticket cannot. */
export const canArchive = (column: Column): boolean => column === 'ready' || column === 'blocked' || column === 'building'
