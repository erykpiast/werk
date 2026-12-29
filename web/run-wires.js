// The lines of the run map (#ui-board): the order of the stages, the order of the steps inside
// them, and the way back of the follow-up loop. Drawn after the page lays out, because a line
// joins two boxes where they really are. Not pure: it reads the layout, so the e2e specs look
// at the result.

/** @type {Array<[string, string]>} */
const DOWN = [
  ['plan.spec', 'plan.outline'],
  ['plan.outline', 'plan.bodies'],
  ['plan.bodies', 'plan.review'],
  ['plan.review', 'plan.checks'],
  ['build.tickets', 'build.merge'],
  ['build.merge', 'build.full'],
  ['val.freshen', 'val.bind'],
  ['val.bind', 'val.run'],
  ['val.run', 'val.rebind'],
  ['judge.judge', 'judge.causes'],
  ['end.collect', 'end.review'],
  ['end.review', 'end.digest'],
  ['end.g2', 'end.g3'],
]

/** @param {Element} root */
export function drawWires(root) {
  const map = root.querySelector('.runmap')
  const svg = map?.querySelector('svg.wires')
  if (!map || !svg) return
  const r0 = map.getBoundingClientRect()
  /** Where an element the map always draws is, from the map's corner. */
  const box = (/** @type {string} */ sel) => {
    const r = /** @type {Element} */ (map.querySelector(sel)).getBoundingClientRect()
    const l = r.left - r0.left
    const t = r.top - r0.top
    return { l, t, r: l + r.width, b: t + r.height, cx: l + r.width / 2, cy: t + r.height / 2 }
  }
  const node = (/** @type {string} */ id) => box(`[data-node="${id}"]`)
  const stage = (/** @type {string} */ id) => box(`[data-stg="${id}"]`)
  let out = ''
  const path = (/** @type {string} */ d, cls = '') => {
    out += `<path class="${cls}" d="${d}" marker-end="url(#wire-head)"/>`
  }
  let from = stage('plan')
  for (const id of ['build', 'val', 'judge', 'end', 'gates']) {
    const to = stage(id)
    // On a narrow map a stage starts a new row: the line goes down, or is left out where it
    // would cross other boxes.
    if (to.l > from.r) path(`M${from.r} ${from.t + 21}H${to.l - 1}`)
    else if (to.t > from.b && to.l < from.r && from.l < to.r) path(`M${from.cx} ${from.b}V${to.t - 1}`)
    from = to
  }
  for (const [a, b] of DOWN) {
    const x = node(a)
    path(`M${x.l + 14} ${x.b}V${node(b).t - 1}`)
  }
  const tickets = node('build.tickets')
  const over = node('build.overseer')
  const full = node('build.full')
  const monitor = node('build.monitor')
  path(`M${over.l} ${over.cy}H${tickets.r + 1}`, 'dash')
  path(`M${full.r} ${full.cy}H${monitor.l - 1}`)
  const loop = stage('loop')
  const judge = stage('judge')
  const build = stage('build')
  path(`M${judge.cx} ${judge.b}V${loop.t - 1}`, 'back')
  path(`M${full.cx} ${full.b}V${loop.t - 1}`, 'back')
  path(`M${monitor.cx} ${monitor.b}V${loop.t - 1}`, 'back')
  path(`M${loop.l} ${loop.cy}H${build.l - 9}V${tickets.cy}H${tickets.l - 1}`, 'back')
  svg.innerHTML = `<defs><marker id="wire-head" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L8 4L0 8z"/></marker></defs>${out}`
}
