// The lines between the stage boxes of a pass (#ui-board-pipeline). They are drawn on the page
// after it lays out, because a line joins two boxes at the place they really are. Not pure:
// it reads the layout, so it has no test of its own; the e2e specs look at the result.

/** Draw, in each pass's own svg, one curve from every box of a group to every box of the next. */
export function drawLines(root) {
  for (const lane of root.querySelectorAll('.lane')) {
    const svg = lane.querySelector('svg')
    const r0 = lane.getBoundingClientRect()
    const groups = [...lane.querySelectorAll('.grp')]
    let out = ''
    for (let i = 0; i < groups.length - 1; i++) {
      const left = [...groups[i].querySelectorAll('.box')]
      const right = [...groups[i + 1].querySelectorAll('.box')]
      for (const a of left)
        for (const b of right) {
          const ra = a.getBoundingClientRect()
          const rb = b.getBoundingClientRect()
          const x1 = ra.right - r0.left
          const y1 = ra.top + ra.height / 2 - r0.top
          const x2 = rb.left - r0.left
          const y2 = rb.top + rb.height / 2 - r0.top
          const xm = (x1 + x2) / 2
          const dy = Math.sign(y2 - y1) * 8
          // A line is green when the box before it passed and the box after it started.
          const on = a.classList.contains('st-pass') && !b.classList.contains('st-idle')
          out += `<path class="${on ? 'on' : ''}" d="M${x1} ${y1} H${xm - 8} Q${xm} ${y1} ${xm} ${y1 + dy} V${y2 - dy} Q${xm} ${y2} ${xm + 8} ${y2} H${x2}"/>`
        }
      for (const a of left) out += dot(a, 'right', r0)
      for (const b of right) out += dot(b, 'left', r0)
    }
    svg.innerHTML = out
  }
}

function dot(box, side, r0) {
  const r = box.getBoundingClientRect()
  return `<circle cx="${(side === 'right' ? r.right : r.left) - r0.left}" cy="${r.top + r.height / 2 - r0.top}" r="3"/>`
}
