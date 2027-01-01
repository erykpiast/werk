// #ui-measure-fold: a row of the fold times is one fold, or a summary of `n` folds of one hour
// whose `ms` is their median. So each count and median weighs a row by the folds it holds.

/** The card whose metric kill criterion sets the limit of the fold gauge and panel. */
export const FOLD_CARD = 'map-fold-replay'
/** The card that the heading of the fold panel links to. */
export const FOLD_PANEL_CARD = 'ui-measure-fold'

/** @typedef {{ ms: number, n?: number }} FoldRow */

/** @param {FoldRow[]} rows */
export const foldCount = (rows) => rows.reduce((sum, r) => sum + (r.n ?? 1), 0)

/**
 * The median fold time, or null with no row.
 * @param {FoldRow[]} rows
 */
export function foldMedian(rows) {
  const sorted = [...rows].sort((a, b) => a.ms - b.ms)
  const total = foldCount(sorted)
  /** The time of the fold at this place, counted from 0. */
  const at = (/** @type {number} */ place) => {
    let seen = 0
    for (const r of sorted) {
      seen += r.n ?? 1
      if (seen > place) return r.ms
    }
    return 0
  }
  return total ? (at(Math.floor((total - 1) / 2)) + at(Math.floor(total / 2))) / 2 : null
}
