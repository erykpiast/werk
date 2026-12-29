// A redraw replaces elements, and a new element starts at its top. The board redraws every few
// seconds, so it reads the scroll positions first and puts them back after (#ui-board).

/** Every box of the board and its drawer that can scroll. */
const BOXES = ['.bcols', '.bcards', '.td-log', '.pipe', 'pre', '.body table', '.ho-grid', '.ho-list']

/**
 * Read where the boxes under `root` are scrolled. The function returned puts them back into
 * `root`, or into the element that took its place. A box is known by its kind and its place among
 * that kind, so hold only across a redraw of the same thing. A log read at its end stays at its
 * end. A box that is not shown has no position to read.
 * @param {Element} root
 * @param {string[]} [kinds]
 * @returns {(into?: Element) => void}
 */
export function holdBoxes(root, kinds = BOXES) {
  const held = kinds.flatMap((kind) =>
    [...root.querySelectorAll(kind)].flatMap((el, i) => {
      if (!el.clientHeight) return []
      const end = kind === '.td-log' && el.scrollTop > 0 && el.scrollHeight - el.scrollTop - el.clientHeight < 2
      return [{ kind, i, top: el.scrollTop, left: el.scrollLeft, end }]
    }),
  )
  return (into = root) => {
    for (const { kind, i, top, left, end } of held) {
      const el = into.querySelectorAll(kind)[i]
      if (!el) continue
      el.scrollTop = end ? el.scrollHeight : top
      el.scrollLeft = left
    }
  }
}

/**
 * The same for a redraw: the boxes under `root`, and the page that holds `root`.
 * @param {Element} root
 * @param {string[]} [kinds]
 * @returns {() => void}
 */
export function holdScroll(root, kinds) {
  const page = root.closest('.left')
  const at = page && { top: page.scrollTop, left: page.scrollLeft }
  const boxes = holdBoxes(root, kinds)
  return () => {
    boxes()
    // Last: the page is only as tall as it was once everything in it is drawn.
    if (at) {
      page.scrollTop = at.top
      page.scrollLeft = at.left
    }
  }
}
