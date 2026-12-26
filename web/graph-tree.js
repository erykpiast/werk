// The Graph view: a 2D tree centred on the selected card. See #ui-graph-tree and
// #ui-graph-tree-links.
//
// Refines edges make the tree: the chain of parents above the selected card, its children in a
// row below, its siblings beside it. The other link types have no place in a single-parent
// tree, so they sit in two side columns: what the card depends on on the left; what depends
// on it, its sources and its options on the right. A click on any box selects that card and
// the layout moves for 300 ms, so the eye can follow the box it clicked.
//
// A box is drawn with the map's own card classes, so it carries the same status edge, stale
// tint, postponed stripes and proposal look as a tile anywhere else (#ui-marks).

const SVG = 'http://www.w3.org/2000/svg'
const DURATION = 300
const TOP = 40 // room for the legend
const PAD = 12
const COL_W = 220
const COL_GAP = 22
const MORE_W = 74
// A box has a fixed width per role and the smallest height that shows its whole title, never
// less than the height given here.
const SIZE = {
  focus: [300, 70],
  anc: [260, 40],
  sib: [180, 44],
  child: [200, 44],
  col: [COL_W, 34],
}

// The column groups. `type` names the edge style as well as the link: the arrow of a
// depends_on edge always ends at the card that is depended on.
// An option or a source hangs off no tree, so the card it belongs to comes first on the left:
// a reader who opened it can always go back.
const LEFT = [
  ['Option of', 'alternative_to', 'out', 'alt-out'],
  ['Supports', 'supported_by', 'in', 'sup-in'],
  ['Depends on', 'depends_on', 'out', 'dep-out'],
]
const RIGHT = [
  ['Depended on by', 'depends_on', 'in', 'dep-in'],
  ['Sources', 'supported_by', 'out', 'sup-out'],
  ['Options', 'alternative_to', 'in', 'alt-in'],
]

const EDGE_STYLE = {
  refines: { stroke: 'var(--line2)', w: 1.5 },
  'dep-out': { stroke: 'var(--graph-out)', w: 1.6, arrow: true },
  'dep-in': { stroke: 'var(--graph-out)', w: 1.6, arrow: true },
  'sup-out': { stroke: 'var(--src)', w: 1.8, dash: '1.5 4' },
  'sup-in': { stroke: 'var(--src)', w: 1.8, dash: '1.5 4' },
  'alt-in': { stroke: 'var(--opt)', w: 1.4, dash: '6 4' },
  'alt-out': { stroke: 'var(--opt)', w: 1.4, dash: '6 4' },
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

let opts = null // { root, graph, openCard, classOf, titleOf, fallback }
let mounted = false
let focusId = null
let index = null // the link tables of the current graph
let current = null // the last layout: { items, edges, heads }
let anim = 0
let pop = null
let resizeObs = null
const live = new Map() // key -> { el, cur, from, to, role, id, dying }
const liveHeads = new Map()
let boxesEl = null
let edgesEl = null
let measureEl = null

/**
 * o.root: the element to draw in. o.graph(): the current map. o.openCard(id): open a card on
 * the map. o.classOf(id): the card's classes. o.titleOf(id): its title. o.fallback: the card
 * to select when nothing else names one.
 */
export function initGraphTree(o) {
  opts = o
  const { root } = o
  root.innerHTML = `
    <div class="gt-legend" aria-label="Link styles">
      <span><svg width="26" height="8"><line x1="0" y1="4" x2="26" y2="4" stroke="var(--line2)" stroke-width="1.5"/></svg>refines</span>
      <span><svg width="26" height="8"><line x1="0" y1="4" x2="20" y2="4" stroke="var(--graph-out)" stroke-width="1.6" marker-end="url(#gt-arrow)"/></svg>depends on</span>
      <span><svg width="26" height="8"><line x1="0" y1="4" x2="26" y2="4" stroke="var(--src)" stroke-width="1.8" stroke-dasharray="1.5 4" stroke-linecap="round"/></svg>supported by</span>
      <span><svg width="26" height="8"><line x1="0" y1="4" x2="26" y2="4" stroke="var(--opt)" stroke-width="1.4" stroke-dasharray="6 4"/></svg>alternative to</span>
    </div>
    <svg class="gt-edges">
      <defs>
        <marker id="gt-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,1 L10,5 L0,9 z" fill="var(--graph-out)"/>
        </marker>
      </defs>
      <g></g>
    </svg>
    <div class="gt-boxes"></div>
    <div class="gt-measure" aria-hidden="true"><div></div></div>`
  edgesEl = root.querySelector('.gt-edges g')
  boxesEl = root.querySelector('.gt-boxes')
  measureEl = root.querySelector('.gt-measure > div')
  root.addEventListener('click', onClick)
  root.addEventListener('dblclick', onDblClick)
  root.addEventListener('mouseover', (e) => hover(e, true))
  root.addEventListener('mouseout', (e) => hover(e, false))
  document.addEventListener('click', (e) => {
    if (pop && !pop.contains(e.target)) closePop()
  })
  resizeObs = new ResizeObserver(() => {
    if (mounted && root.clientWidth) render(true)
  })
  resizeObs.observe(root)
}

/** The Graph view opens. `id` is the card to select; without it the last selection stays. */
export function mountGraphTree(id) {
  mounted = true
  selectGraphCard(id)
}

export function unmountGraphTree() {
  mounted = false
  closePop()
}

/** Selects a card and moves the tree to put it in the centre. Unknown ids are ignored. */
export function selectGraphCard(id, instant = false) {
  const G = opts.graph()
  // Before the map arrives the id is kept, and the first refresh checks it.
  if (!G) focusId = id ?? focusId ?? opts.fallback
  else if (id && G.byId.has(id)) focusId = id
  else if (!focusId || !G.byId.has(focusId)) focusId = opts.fallback
  if (mounted) render(instant)
}

/** The card in the centre of the tree. */
export const graphTreeFocus = () => focusId

/** The map changed. The tree draws again and keeps its card if that card still exists. */
export function refreshGraphTree() {
  if (!mounted) return
  selectGraphCard(focusId, true)
}

// ---------- the link tables ----------

function indexGraph(G) {
  const parentOf = new Map()
  const childrenOf = new Map()
  const links = {
    depends_on: { out: new Map(), in: new Map() },
    supported_by: { out: new Map(), in: new Map() },
    alternative_to: { out: new Map(), in: new Map() },
  }
  const push = (m, k, v) => {
    const a = m.get(k)
    if (!a) m.set(k, [v])
    else if (!a.includes(v)) a.push(v)
  }
  const edges = G.ghostEdges?.length ? G.edges.concat(G.ghostEdges) : G.edges
  const ghost = (id) => Number(G.proposed.has(id))
  for (const e of edges) {
    if (!G.byId.has(e.from) || !G.byId.has(e.to)) continue
    if (e.type === 'refines') {
      if (!parentOf.has(e.from)) parentOf.set(e.from, e.to)
      if (parentOf.get(e.from) === e.to) push(childrenOf, e.to, e.from)
    } else if (links[e.type]) {
      push(links[e.type].out, e.from, e.to)
      push(links[e.type].in, e.to, e.from)
    }
  }
  // A proposal sorts last among siblings, as it does in the map.
  for (const list of childrenOf.values()) list.sort((a, b) => ghost(a) - ghost(b))
  return { parentOf, childrenOf, links }
}

const kids = (id) => index.childrenOf.get(id) ?? []
const related = (type, dir, id) => index.links[type][dir].get(id) ?? []

/** The height a card's box needs to show its whole title at its role's width. */
function fit(id, role) {
  const [w, min] = SIZE[role]
  measureEl.className = boxClass({ id, role })
  measureEl.style.width = `${w}px`
  measureEl.innerHTML = `<span class="gt-t">${esc(opts.titleOf(id))}</span>`
  return Math.max(min, Math.ceil(measureEl.offsetHeight))
}

// ---------- the layout ----------
// Every item is { key, id?, role, x, y, w, h } with (x, y) its centre. Edges name the keys they
// join, so each frame of the animation can redraw them from the boxes' current places.

function layout(fid, W, H) {
  const items = []
  const edges = []
  const heads = []
  const seen = new Set()
  const add = (it) => {
    if (it.id) {
      it.key = seen.has(it.id) ? `${it.id}§${it.role}` : it.id
      seen.add(it.id)
    }
    items.push(it)
    return it
  }
  const more = (key, hidden, x, y, w, h, label) =>
    add({ key: `more:${key}`, role: 'more', more: hidden, label: label ?? `+${hidden.length} more`, x, y, w, h })

  const left = LEFT.map(([label, type, dir, style]) => ({ label, style, list: related(type, dir, fid) }))
  const right = RIGHT.map(([label, type, dir, style]) => ({ label, style, list: related(type, dir, fid) }))
  const used = (gs) => gs.some((g) => g.list.length)
  const innerL = used(left) ? PAD + COL_W + COL_GAP : PAD
  const innerR = used(right) ? W - PAD - COL_W - COL_GAP : W - PAD
  const cx = (innerL + innerR) / 2
  const [fw] = SIZE.focus
  const fh = fit(fid, 'focus')

  const chain = []
  for (let p = index.parentOf.get(fid); p && !chain.includes(p) && p !== fid; p = index.parentOf.get(p)) chain.push(p)

  const [aw] = SIZE.anc
  const kidsList = kids(fid)
  // The selected card stays in view even in a small window.
  const wantY = TOP + (H - TOP) * (chain.length ? 0.52 : 0.46)
  const cy = Math.max(TOP + fh / 2 + 8, Math.min(wantY, H - fh / 2 - 8))
  const top = cy - fh / 2 // the top of the selected card's row: siblings align to it

  const focus = add({ id: fid, role: 'focus', x: cx, y: cy, w: fw, h: fh })

  // Parents: the nearest directly above, the root at the top. Those that do not fit above
  // the selected card fold into one box.
  let prev = focus
  let edge = top - 34 // the bottom of the next parent box
  const MORE_H = 30
  for (let i = 0; i < chain.length; i++) {
    const h = fit(chain[i], 'anc')
    const last = i === chain.length - 1
    if (edge - h < TOP + 8 + (last ? 0 : MORE_H + 20) && i > 0) {
      const hidden = chain.slice(i)
      const it = more('anc', hidden.slice().reverse(), cx, edge - MORE_H / 2, 150, MORE_H, `↑ ${hidden.length} more ancestors`)
      edges.push({ type: 'refines-v', from: prev.key, to: it.key })
      break
    }
    const it = add({ id: chain[i], role: 'anc', x: cx, y: edge - h / 2, w: aw, h })
    edges.push({ type: 'refines-v', from: prev.key, to: it.key })
    prev = it
    edge -= h + 20
  }

  // Siblings: the parent's other children, on the selected card's row, faded.
  const parent = chain[0]
  const [sw] = SIZE.sib
  const gap = 14
  const parentKey = parent ? items.find((i) => i.id === parent).key : null
  let rowBottom = top + fh
  if (parent) {
    const all = kids(parent)
    const at = all.indexOf(fid)
    const sides = [
      [all.slice(0, at).reverse(), -1, 'sibL'],
      [all.slice(at + 1), 1, 'sibR'],
    ]
    for (const [list, dir, name] of sides) {
      const half = dir < 0 ? cx - fw / 2 - 24 - innerL : innerR - cx - fw / 2 - 24
      const width = (k) => k * (sw + gap) - gap
      let n = Math.max(0, Math.floor((half + gap) / (sw + gap)))
      if (list.length > n) while (n > 0 && width(n) + gap + MORE_W > half) n--
      const show = list.slice(0, n)
      show.forEach((id, i) => {
        const x = cx + dir * (fw / 2 + 24 + sw / 2 + i * (sw + gap))
        const h = fit(id, 'sib')
        const it = add({ id, role: 'sib', x, y: top + h / 2, w: sw, h })
        rowBottom = Math.max(rowBottom, top + h)
        edges.push({ type: 'refines-bus', from: parentKey, to: it.key, bus: -17 - fh / 2 })
      })
      if (list.length > show.length && half >= MORE_W) {
        const x = cx + dir * (fw / 2 + 24 + (show.length ? width(show.length) + gap : 0) + MORE_W / 2)
        const it = more(name, list.slice(show.length), x, top + 17, MORE_W, 34)
        edges.push({ type: 'refines-bus', from: parentKey, to: it.key, bus: -17 - fh / 2 })
      }
    }
  }

  // Children: one row below the tallest box of the selected card's row, centred under the
  // selected card, between the side columns. Each box hangs from the row's top.
  if (kidsList.length) {
    const [cw] = SIZE.child
    const kidTop = rowBottom + 52
    const bus = kidTop - 26 - cy
    const slots = Math.max(1, Math.floor((innerR - innerL + gap) / (cw + gap)))
    const show = kidsList.length > slots ? kidsList.slice(0, slots - 1) : kidsList
    const n = show.length + (kidsList.length > show.length ? 1 : 0)
    const x0 = cx - ((n - 1) * (cw + gap)) / 2
    show.forEach((id, i) => {
      const h = fit(id, 'child')
      const it = add({ id, role: 'child', x: x0 + i * (cw + gap), y: kidTop + h / 2, w: cw, h })
      edges.push({ type: 'refines-down', from: focus.key, to: it.key, bus })
    })
    if (n > show.length) {
      const it = more('kids', kidsList.slice(show.length), x0 + show.length * (cw + gap), kidTop + 17, cw, 34)
      edges.push({ type: 'refines-down', from: focus.key, to: it.key, bus })
    }
  }

  // Side columns, each group under a small heading with its count.
  const colEdges = { left: [], right: [] }
  for (const [side, groups, x] of [
    ['left', left, PAD + COL_W / 2],
    ['right', right, W - PAD - COL_W / 2],
  ]) {
    const gs = groups.filter((g) => g.list.length)
    if (!gs.length) continue
    const MH = SIZE.col[1] // a "+N more" box
    const BG = 7
    const HH = 24
    const GG = 14
    const avail = H - TOP - 16
    for (const g of gs) {
      g.cap = g.list.length
      g.hs = g.list.map((id) => fit(id, 'col'))
    }
    const groupH = (g) => {
      const shown =
        g.list.length > g.cap ? g.hs.slice(0, g.cap - 1).reduce((s, h) => s + h + BG, MH + BG) : g.hs.reduce((s, h) => s + h + BG, 0)
      return HH + shown
    }
    const need = () => gs.reduce((s, g) => s + groupH(g), 0) + (gs.length - 1) * GG
    // Shrink the biggest group one box at a time until the column fits. Its tail becomes "+N".
    while (need() > avail) {
      const big = gs.reduce((a, b) => (b.cap > a.cap ? b : a))
      if (big.cap <= 2) break
      big.cap--
    }
    let y = Math.max(TOP + 8, Math.min(cy - need() / 2, H - 8 - need()))
    for (const g of gs) {
      heads.push({ key: `h:${side}:${g.style}`, text: g.label, count: g.list.length, x: x - COL_W / 2, y })
      y += HH
      const show = g.list.length > g.cap ? g.list.slice(0, g.cap - 1) : g.list
      show.forEach((id, i) => {
        const h = g.hs[i]
        const it = add({ id, role: 'col', x, y: y + h / 2, w: COL_W, h })
        colEdges[side].push({ type: g.style, key: it.key })
        y += h + BG
      })
      if (g.list.length > show.length) {
        const it = more(`${side}:${g.style}`, g.list.slice(show.length), x, y + MH / 2, COL_W, MH)
        colEdges[side].push({ type: g.style, key: it.key })
        y += MH + BG
      }
      y += GG - BG
    }
  }
  // Each column box gets its own port on the selected card's side, in the column's order.
  for (const side of ['left', 'right']) {
    const list = colEdges[side]
    list.forEach((e, i) => {
      const port = list.length === 1 ? 0.5 : 0.14 + (0.72 * i) / (list.length - 1)
      edges.push({ type: e.type, side, col: e.key, focus: focus.key, port })
    })
  }
  return { items, edges, heads }
}

// ---------- drawing, with a 300 ms move ----------

function boxClass(it) {
  if (it.role === 'more') return 'gt-box more'
  return `card gt-box ${it.role} ${opts.classOf(it.id)}`
}

function boxHTML(it) {
  if (it.role === 'more') return `<span class="gt-t">${esc(it.label)}</span>`
  const open =
    it.role === 'focus'
      ? '<button type="button" class="gt-open" data-open title="Open this card in the map" aria-label="Open this card in the map">Open ↗</button>'
      : ''
  return `<span class="gt-t">${esc(opts.titleOf(it.id))}</span>${open}`
}

function makeBox(it) {
  const el = document.createElement('div')
  el.className = boxClass(it)
  el.innerHTML = boxHTML(it)
  boxesEl.appendChild(el)
  return el
}

function restyle(rec, it) {
  const cls = boxClass(it)
  if (rec.el.className !== cls) rec.el.className = cls
  const html = boxHTML(it)
  if (rec.html !== html) {
    rec.el.innerHTML = html
    rec.html = html
  }
}

function render(instant = false) {
  const G = opts.graph()
  if (!G || !focusId) return
  const W = opts.root.clientWidth
  const H = opts.root.clientHeight
  if (!W || !H) return
  index = indexGraph(G)
  closePop()
  current = layout(focusId, W, H)
  const byKey = new Map(current.items.map((it) => [it.key, it]))
  opts.root.dataset.focus = focusId
  const prevFocus = [...live.values()].find((r) => r.role === 'focus' && !r.dying)
  const fresh = new Set()
  for (const it of current.items) {
    let rec = live.get(it.key)
    if (!rec) {
      // A card on screen under another key (it changed role) moves from where it was.
      const twin = it.id && [...live.entries()].find(([k, r]) => r.id === it.id && !fresh.has(k) && !byKey.has(k))
      if (twin) {
        rec = twin[1]
        live.delete(twin[0])
      }
    }
    const to = { x: it.x, y: it.y, w: it.w, h: it.h, o: 1 }
    if (!rec) {
      // A new box grows out of the box that was selected, so the eye can follow it.
      const origin = prevFocus && !instant ? prevFocus.cur : to
      rec = { el: makeBox(it), cur: { x: origin.x, y: origin.y, w: to.w * 0.6, h: to.h * 0.6, o: 0 } }
      if (instant || !prevFocus) rec.cur = { ...to }
    }
    restyle(rec, it)
    Object.assign(rec, { from: { ...rec.cur }, to, dying: false, role: it.role, id: it.id, key: it.key, more: it.more })
    rec.el.dataset.key = it.key
    rec.el.dataset.role = it.role
    if (it.id) {
      rec.el.dataset.id = it.id
      rec.el.title = `#${it.id}`
    } else {
      delete rec.el.dataset.id
      rec.el.removeAttribute('title')
    }
    live.set(it.key, rec)
    fresh.add(it.key)
  }
  for (const [k, rec] of live) {
    if (!fresh.has(k)) Object.assign(rec, { from: { ...rec.cur }, to: { ...rec.cur, o: 0 }, dying: true })
  }

  // Headings fade in place.
  const freshHeads = new Set()
  for (const h of current.heads) {
    let rec = liveHeads.get(h.key)
    if (!rec) {
      const el = document.createElement('div')
      el.className = 'gt-head'
      boxesEl.appendChild(el)
      rec = { el, cur: { x: h.x, y: h.y, o: 0 } }
    }
    rec.el.innerHTML = `${esc(h.text)}<i>${h.count}</i>`
    Object.assign(rec, { from: { ...rec.cur }, to: { x: h.x, y: h.y, o: 1 }, dying: false })
    liveHeads.set(h.key, rec)
    freshHeads.add(h.key)
  }
  for (const [k, rec] of liveHeads) {
    if (!freshHeads.has(k)) Object.assign(rec, { from: { ...rec.cur }, to: { ...rec.cur, o: 0 }, dying: true })
  }

  buildEdges()
  const t0 = performance.now()
  const dur = instant ? 0 : DURATION
  cancelAnimationFrame(anim)
  const frame = (now) => {
    const t = dur ? Math.min(1, (now - t0) / dur) : 1
    const e = ease(t)
    for (const m of [live, liveHeads]) {
      for (const [k, r] of m) {
        for (const p in r.to) r.cur[p] = r.from[p] + (r.to[p] - r.from[p]) * e
        // A box that leaves fades in the first third, so it never sits over an arriving one.
        if (r.dying) r.cur.o = r.from.o * Math.max(0, 1 - t * 3)
        paint(r, m === liveHeads)
        if (t === 1 && r.dying) {
          r.el.remove()
          m.delete(k)
        }
      }
    }
    drawEdges(e)
    if (t < 1) anim = requestAnimationFrame(frame)
  }
  if (dur) anim = requestAnimationFrame(frame)
  else frame(t0)
}

function paint(r, isHead) {
  const c = r.cur
  if (isHead) {
    r.el.style.transform = `translate(${c.x}px,${c.y}px)`
    r.el.style.opacity = c.o
    return
  }
  r.el.style.transform = `translate(${c.x - c.w / 2}px,${c.y - c.h / 2}px)`
  r.el.style.width = `${c.w}px`
  r.el.style.height = `${c.h}px`
  r.el.style.opacity = c.o
  r.el.style.zIndex = r.role === 'focus' ? 3 : r.dying ? 1 : 2
}

// ---------- edges ----------

let edgeEls = []

function buildEdges() {
  edgesEl.textContent = ''
  edgeEls = current.edges.map((e) => {
    const s = EDGE_STYLE[e.type.startsWith('refines') ? 'refines' : e.type]
    const p = document.createElementNS(SVG, 'path')
    p.setAttribute('fill', 'none')
    p.setAttribute('stroke', s.stroke)
    p.setAttribute('stroke-width', s.w)
    if (s.dash) {
      p.setAttribute('stroke-dasharray', s.dash)
      p.setAttribute('stroke-linecap', 'round')
    }
    if (s.arrow) p.setAttribute('marker-end', 'url(#gt-arrow)')
    edgesEl.appendChild(p)
    return { e, p, s }
  })
}

function drawEdges(alpha) {
  const at = (k) => live.get(k)?.cur
  const f = at(current.items.find((i) => i.role === 'focus').key)
  for (const { e, p } of edgeEls) {
    let d
    if (e.type === 'refines-v') {
      const a = at(e.from)
      const b = at(e.to)
      if (!a || !b) continue
      d = `M${a.x},${a.y - a.h / 2} V${b.y + b.h / 2}`
    } else if (e.type === 'refines-bus' || e.type === 'refines-down') {
      const a = at(e.from)
      const b = at(e.to)
      if (!a || !b || !f) continue
      // The bus runs between the two rows, so it follows the selected card as it moves.
      const bus = f.y + e.bus
      d = `M${a.x},${a.y + a.h / 2} V${bus} H${b.x} V${b.y - b.h / 2}`
    } else {
      const c = at(e.col)
      const fc = at(e.focus)
      if (!c || !fc) continue
      const fx = e.side === 'left' ? fc.x - fc.w / 2 : fc.x + fc.w / 2
      const fy = fc.y - fc.h / 2 + fc.h * e.port
      const cxp = e.side === 'left' ? c.x + c.w / 2 : c.x - c.w / 2
      // A depends_on arrow points at what is depended on: it ends at the column box on the
      // left, and at the selected card on the right. The other types have no arrow.
      const [x1, y1, x2, y2] = e.type === 'dep-out' ? [fx, fy, cxp, c.y] : [cxp, c.y, fx, fy]
      const dx = (x2 - x1) * 0.5
      d = `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`
    }
    p.setAttribute('d', d)
    if (!p.classList.contains('dim')) p.style.opacity = alpha * 0.85
  }
}

/** Hovering a column box lights its edge and dims the others. */
function hover(ev, on) {
  const box = ev.target.closest?.('.gt-box.col')
  if (!box || !edgeEls.length) return
  for (const { e, p, s } of edgeEls) {
    if (!e.col) continue
    const hit = e.col === box.dataset.key
    p.classList.toggle('dim', on && !hit)
    p.style.opacity = on ? (hit ? 1 : 0.15) : 0.85
    p.setAttribute('stroke-width', on && hit ? s.w + 1 : s.w)
  }
}

// ---------- clicks, and the "+N more" list ----------

function onClick(ev) {
  const box = ev.target.closest('.gt-box')
  if (!box) return
  ev.stopPropagation()
  if (ev.target.closest('[data-open]')) return opts.openCard(box.dataset.id)
  if (box.dataset.role === 'more') return openPop(live.get(box.dataset.key), box)
  if (box.dataset.id !== focusId) selectGraphCard(box.dataset.id)
}

/** A double-click opens the card in the map. The first click has already selected it. */
function onDblClick(ev) {
  const box = ev.target.closest('.gt-box[data-id]')
  if (box) opts.openCard(box.dataset.id)
}

const PAGE = 12

/** The hidden cards behind a "+N more" box, a page at a time. A click on one selects it. */
function openPop(rec, box) {
  closePop()
  if (!rec?.more) return
  let page = 0
  pop = document.createElement('div')
  pop.className = 'gt-pop'
  const draw = () => {
    const pages = Math.ceil(rec.more.length / PAGE)
    const rows = rec.more.slice(page * PAGE, (page + 1) * PAGE)
    pop.innerHTML =
      rows
        .map(
          (id) =>
            `<button type="button" data-id="${esc(id)}"><i class="dot ${esc(opts.classOf(id).split(' ')[0])}"></i><span>${esc(opts.titleOf(id))}</span></button>`,
        )
        .join('') +
      (pages > 1
        ? `<div class="gt-pager"><button type="button" data-page="-1"${page === 0 ? ' disabled' : ''}>‹</button><span>${page + 1} / ${pages}</span><button type="button" data-page="1"${page === pages - 1 ? ' disabled' : ''}>›</button></div>`
        : '')
  }
  draw()
  pop.addEventListener('click', (e) => {
    e.stopPropagation()
    const step = e.target.closest('[data-page]')
    if (step) {
      page += Number(step.dataset.page)
      draw()
      return
    }
    const pick = e.target.closest('[data-id]')
    if (pick) selectGraphCard(pick.dataset.id)
  })
  const rootBox = opts.root.getBoundingClientRect()
  opts.root.appendChild(pop)
  const r = box.getBoundingClientRect()
  const x = Math.min(rootBox.width - 350, Math.max(8, r.left - rootBox.left + r.width / 2 - 170))
  const below = r.bottom - rootBox.top + 6
  const y = below + pop.offsetHeight > rootBox.height ? Math.max(8, r.top - rootBox.top - 6 - pop.offsetHeight) : below
  pop.style.left = `${x}px`
  pop.style.top = `${y}px`
}

function closePop() {
  pop?.remove()
  pop = null
}
