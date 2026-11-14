// The Graph view's second mode: a canvas of the whole map, centred on the focused card. See
// #ui-graph-canvas and its option "A card shows more detail as the person zooms in".
//
// Every card sits on one plane in the full refines tree, with every branch open. The camera
// keeps the focused card in the centre; a click on a card focuses it and the camera flies to it.
// The zoom level picks one of three levels of detail for every card at once: a dot in the
// status colour, a title box, or the title with its why and body. Only the focused card draws
// its depends_on links (both directions) and its options.

const W = 260 // a card's world size; its look changes with the zoom, its footprint does not
const H = 170
const GX = 44
const GY = 110
const LG = 26 // the gap between stacked leaves
const ROWS = 6 // leaves stack in columns of at most this many
const MAXW = 10000 // a row of children wider than this wraps under the same parent
const LODS = [
  [0.42, 'dot', 'dots'],
  [1.15, 'title', 'titles'],
  [Infinity, 'detail', 'detail'],
]

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
const clampK = (k) => Math.min(3, Math.max(0.03, k))
// Fenced blocks become <pre>; the rest stays plain text, wrapped by the CSS.
const plain = (s) =>
  String(s ?? '')
    .trim()
    .split(/```[a-z]*\n?/)
    .map((p, i) => (i % 2 ? `<pre>${esc(p.replace(/\n$/, ''))}</pre>` : esc(p.trim())))
    .join('')

let opts = null // { root, graph, openCard, classOf, fallback }
let mounted = false
let focus = null
let built = null // the graph object the plane was built from
let plane = null // { pos, dOut, dIn, alts, maxX, maxY }
const cam = { x: 0, y: 0, k: 0.7 }
let lod = ''
let anim = 0
let drag = null
const els = new Map()
let viewEl, worldEl, treeEl, linksEl, cardsEl, optsEl, crumbEl, pctEl, lodEl

/** o.root: the element to draw in. o.graph(): the current map. o.openCard(id): open a card on the map. */
export function initGraphCanvas(o) {
  opts = o
  o.root.innerHTML = `
    <div class="gc-view">
      <div class="gc-world">
        <svg class="gc-tree"></svg>
        <svg class="gc-links"><defs>
          <marker id="gc-ao" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse" markerUnits="userSpaceOnUse"><path d="M0,1 L10,5 L0,9 z" fill="var(--graph-out)"/></marker>
          <marker id="gc-ai" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse" markerUnits="userSpaceOnUse"><path d="M0,1 L10,5 L0,9 z" fill="var(--graph-in)"/></marker>
        </defs><g></g></svg>
        <div class="gc-cards"></div>
        <div class="gc-opts"></div>
      </div>
    </div>
    <div class="gc-crumb"></div>
    <div class="gc-legend" aria-label="Link styles">
      <span><i style="background:var(--decided)"></i>decided</span>
      <span><i style="background:var(--open)"></i>open</span>
      <span><i style="background:var(--proto)"></i>prototype</span>
      <span><i style="background:var(--opt)"></i>option</span>
      <span><svg width="30" height="8"><line x1="0" y1="4" x2="24" y2="4" stroke="var(--graph-out)" stroke-width="2"/><path d="M22,0 L30,4 L22,8z" fill="var(--graph-out)"/></svg>focused card depends on</span>
      <span><svg width="30" height="8"><line x1="0" y1="4" x2="24" y2="4" stroke="var(--graph-in)" stroke-width="2" stroke-dasharray="5 3"/><path d="M22,0 L30,4 L22,8z" fill="var(--graph-in)"/></svg>depends on the focused card</span>
    </div>
    <div class="gc-zoom">
      <button type="button" data-z="in" title="Zoom in">+</button>
      <div class="gc-pct"></div>
      <button type="button" data-z="out" title="Zoom out">−</button>
      <button type="button" data-z="centre" title="Centre the focused card">⌖</button>
      <button type="button" data-z="open" title="Open the focused card in the map">↗</button>
      <div class="gc-lod"></div>
    </div>`
  const q = (s) => o.root.querySelector(s)
  viewEl = q('.gc-view')
  worldEl = q('.gc-world')
  treeEl = q('.gc-tree')
  linksEl = q('.gc-links g')
  cardsEl = q('.gc-cards')
  optsEl = q('.gc-opts')
  crumbEl = q('.gc-crumb')
  pctEl = q('.gc-pct')
  lodEl = q('.gc-lod')

  viewEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    cancelAnimationFrame(anim)
    drag = { sx: e.clientX, sy: e.clientY, x: cam.x, y: cam.y, moved: false, target: e.target.closest('.gc-c') }
    viewEl.setPointerCapture(e.pointerId)
  })
  viewEl.addEventListener('pointermove', (e) => {
    if (!drag) return
    const dx = e.clientX - drag.sx
    const dy = e.clientY - drag.sy
    if (!drag.moved && Math.hypot(dx, dy) < 4) return
    drag.moved = true
    viewEl.classList.add('drag')
    cam.x = drag.x - dx / cam.k
    cam.y = drag.y - dy / cam.k
    render()
  })
  viewEl.addEventListener('pointerup', () => {
    if (drag && !drag.moved && drag.target) setFocus(drag.target.dataset.id)
    drag = null
    viewEl.classList.remove('drag')
  })
  viewEl.addEventListener('dblclick', (e) => {
    const c = e.target.closest('.gc-c')
    if (c) opts.openCard(c.dataset.id)
  })
  viewEl.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      cancelAnimationFrame(anim)
      cam.k = clampK(cam.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)))
      render()
    },
    { passive: false },
  )
  q('.gc-zoom').addEventListener('click', (e) => {
    const z = e.target.closest('button')?.dataset.z
    if (z === 'in') flyTo(cam.x, cam.y, clampK(cam.k * 1.6), 280)
    if (z === 'out') flyTo(cam.x, cam.y, clampK(cam.k / 1.6), 280)
    if (z === 'centre' && focus) flyTo(...centreOf(focus), cam.k)
    if (z === 'open' && focus) opts.openCard(focus)
  })
  new ResizeObserver(() => mounted && render()).observe(o.root)
}

/** The canvas opens. `id` is the card to focus; without it the last focus stays. */
export function mountGraphCanvas(id) {
  mounted = true
  selectCanvasCard(id, true)
}

export function unmountGraphCanvas() {
  mounted = false
  cancelAnimationFrame(anim)
}

/** Focuses a card and flies to it. Unknown ids fall back to the last focus, then the root. */
export function selectCanvasCard(id, instant = false) {
  const G = opts.graph()
  if (!G) {
    focus = id ?? focus
    return
  }
  if (!mounted) {
    if (id && G.byId.has(id)) focus = id
    return
  }
  if (built !== G) build(G)
  const pick = [id, focus, opts.fallback].find((x) => x && els.has(x))
  if (pick) setFocus(pick, !instant)
}

/** The card in the centre of the canvas. */
export const canvasFocus = () => focus

/** The map changed. The plane is built again and keeps its focus and camera. */
export function refreshGraphCanvas() {
  if (mounted) selectCanvasCard(focus, true)
}

// ---------- the plane ----------

function build(G) {
  built = G
  const isCard = (id) => G.byId.get(id)?.kind === 'card'
  const edges = (G.ghostEdges?.length ? G.edges.concat(G.ghostEdges) : G.edges).filter((e) => G.byId.has(e.from) && G.byId.has(e.to))
  const parentOf = new Map()
  const childrenOf = new Map()
  const dOut = new Map()
  const dIn = new Map()
  const alts = new Map()
  const push = (m, k, v) => {
    const a = m.get(k)
    if (!a) m.set(k, [v])
    else if (!a.includes(v)) a.push(v)
  }
  for (const e of edges) {
    if (e.type === 'refines' && isCard(e.from) && isCard(e.to)) {
      if (!parentOf.has(e.from)) {
        parentOf.set(e.from, e.to)
        push(childrenOf, e.to, e.from)
      }
    } else if (e.type === 'depends_on' && isCard(e.from) && isCard(e.to)) {
      push(dOut, e.from, e.to)
      push(dIn, e.to, e.from)
    } else if (e.type === 'alternative_to' && G.byId.get(e.from).kind === 'option') push(alts, e.to, e.from)
  }
  const kids = (id) => childrenOf.get(id) ?? []

  // The whole refines tree, top-down. Two rules keep the plane near the screen's shape
  // instead of one very wide row: four or more leaf children stack in columns, and a row of
  // children wider than MAXW wraps onto a next row under the same parent.
  const pos = new Map()
  const lay = new Map()
  const size = (id) => {
    const ks = kids(id)
    const leaves = ks.filter((k) => !kids(k).length)
    const stack = leaves.length >= 4 ? leaves : []
    const parts = []
    if (stack.length) {
      const cols = Math.ceil(stack.length / ROWS)
      const rows = Math.min(ROWS, stack.length)
      parts.push({ stack, cols, w: cols * W + (cols - 1) * GX, h: rows * (H + LG) - LG })
    }
    for (const k of ks) if (!stack.includes(k)) parts.push({ id: k, ...size(k) })
    const lines = []
    for (const p of parts) {
      const ln = lines[lines.length - 1]
      if (ln && ln.w + GX + p.w <= MAXW) {
        ln.parts.push(p)
        ln.w += GX + p.w
        ln.h = Math.max(ln.h, p.h)
      } else lines.push({ parts: [p], w: p.w, h: p.h })
    }
    const w = Math.max(W, ...lines.map((l) => l.w))
    lay.set(id, { lines, w })
    return { w, h: H + lines.reduce((s, l) => s + GY + l.h, 0) }
  }
  const place = (id, x, y) => {
    const { lines, w } = lay.get(id)
    pos.set(id, { x: x + w / 2 - W / 2, y })
    let ly = y + H + GY
    for (const ln of lines) {
      let cx = lines.length > 1 ? x : x + (w - ln.w) / 2
      ln.y = ly
      ln.x = cx
      for (const p of ln.parts) {
        if (p.stack) {
          p.stack.forEach((k, i) => {
            pos.set(k, { x: cx + Math.floor(i / ROWS) * (W + GX), y: ly + (i % ROWS) * (H + LG) })
          })
        }
        else place(p.id, cx, ly)
        cx += p.w + GX
      }
      ly += ln.h + GY
    }
  }
  const cards = G.nodes.filter((n) => n.kind === 'card').map((n) => n.id)
  const roots = cards.filter((id) => !parentOf.has(id)).sort((a, b) => kids(b).length - kids(a).length)
  let X = 0
  for (const r of roots) {
    const { w } = size(r)
    place(r, X, 0)
    X += w + GX * 4
  }
  let maxX = 0
  let maxY = 0
  for (const p of pos.values()) {
    maxX = Math.max(maxX, p.x + W)
    maxY = Math.max(maxY, p.y + H)
  }

  // Refines connectors. Each row of children hangs from a bus line; a wrapped row reaches its
  // bus through a trunk in the gap left of the block.
  let d = ''
  for (const [id, { lines }] of lay) {
    const p = pos.get(id)
    const px = p.x + W / 2
    const py = p.y + H
    const trunk = lines[0] ? lines[0].x - GX / 2 : 0
    lines.forEach((ln, li) => {
      const bus = ln.y - GY / 2
      d += li === 0 ? `M${px},${py}V${bus}` : `M${px},${py}V${py + GY / 4}H${trunk}V${bus}`
      const ends = []
      for (const part of ln.parts) {
        if (part.stack) {
          for (let c = 0; c < part.cols; c++) {
            const col = part.stack.slice(c * ROWS, c * ROWS + ROWS)
            const sx = pos.get(col[0]).x - GX / 2
            ends.push(sx)
            d += `M${sx},${bus}V${pos.get(col[col.length - 1]).y + H / 2}`
            for (const k of col) d += `M${sx},${pos.get(k).y + H / 2}H${pos.get(k).x}`
          }
        } else {
          const c = pos.get(part.id)
          ends.push(c.x + W / 2)
          d += `M${c.x + W / 2},${bus}V${c.y}`
        }
      }
      d += `M${Math.min(...ends, li ? trunk : px)},${bus}H${Math.max(...ends, li ? trunk : px)}`
    })
  }
  for (const svg of [treeEl, linksEl.ownerSVGElement]) {
    svg.setAttribute('width', maxX)
    svg.setAttribute('height', maxY)
  }
  treeEl.innerHTML = `<path d="${d}"/>`

  els.clear()
  cardsEl.innerHTML = cards
    .map((id) => {
      const n = G.byId.get(id)
      const p = pos.get(id)
      return (
        `<div class="gc-c ${opts.classOf(id)}" data-id="${esc(id)}" style="left:${p.x}px;top:${p.y}px">` +
        `<div class="gc-dv"></div><div class="gc-tv"><span>${esc(n.title)}</span></div>` +
        `<div class="gc-xv"><div class="gc-id">#${esc(id)}</div><h3>${esc(n.title)}</h3>` +
        (n.why ? `<p class="gc-why">${esc(n.why)}</p>` : '') +
        (n.body ? `<div class="gc-body">${plain(n.body)}</div>` : '') +
        `</div></div>`
      )
    })
    .join('')
  for (const c of cardsEl.children) els.set(c.dataset.id, c)
  plane = { pos, dOut, dIn, alts }
}

// ---------- the camera ----------
// cam.x, cam.y is the world point at the centre of the viewport; cam.k is the scale.

function render() {
  const vw = viewEl.clientWidth
  const vh = viewEl.clientHeight
  worldEl.style.setProperty('--inv', 1 / cam.k)
  worldEl.style.transform = `translate(${vw / 2 - cam.x * cam.k}px,${vh / 2 - cam.y * cam.k}px) scale(${cam.k})`
  const [, l, name] = LODS.find(([t]) => cam.k < t)
  if (l !== lod) {
    worldEl.classList.remove(`lod-${lod}`)
    worldEl.classList.add(`lod-${l}`)
    lod = l
    drawLinks()
  }
  pctEl.textContent = `${Math.round(cam.k * 100)}%`
  lodEl.textContent = name
}

function flyTo(x, y, k, ms = 520) {
  cancelAnimationFrame(anim)
  const a = { ...cam }
  const t0 = performance.now()
  const step = (now) => {
    const t = Math.min(1, (now - t0) / ms)
    const e = ease(t)
    cam.x = a.x + (x - a.x) * e
    cam.y = a.y + (y - a.y) * e
    cam.k = Math.exp(Math.log(a.k) + (Math.log(k) - Math.log(a.k)) * e)
    render()
    if (t < 1) anim = requestAnimationFrame(step)
  }
  anim = requestAnimationFrame(step)
}

function centreOf(id) {
  const p = plane.pos.get(id)
  const h = els.get(id).offsetHeight || H
  return [p.x + W / 2, p.y + Math.min(h, 400) / 2]
}

// ---------- the focus ----------

function drawLinks() {
  if (!focus || !plane) return
  const { pos, dOut, dIn, alts } = plane
  const G = opts.graph()
  const fp = pos.get(focus)
  const fh = els.get(focus).offsetHeight || H
  const fc = [fp.x + W / 2, fp.y + fh / 2]
  // The point on a box's border on the way to (tx, ty).
  const edge = (p, h, tx, ty) => {
    const cx = p.x + W / 2
    const cy = p.y + h / 2
    const dx = tx - cx
    const dy = ty - cy
    const s = Math.min(Math.abs((W / 2 + 6) / (dx || 1e-6)), Math.abs((h / 2 + 6) / (dy || 1e-6)))
    return [cx + dx * s, cy + dy * s]
  }
  const curve = (a, b) => {
    const mx = (a[0] + b[0]) / 2
    const my = (a[1] + b[1]) / 2
    return `M${a[0]},${a[1]}Q${mx - (b[1] - a[1]) * 0.18},${my + (b[0] - a[0]) * 0.18} ${b[0]},${b[1]}`
  }
  let s = ''
  for (const t of dOut.get(focus) ?? []) {
    const p = pos.get(t)
    s += `<path class="out" marker-end="url(#gc-ao)" d="${curve(edge(fp, fh, p.x + W / 2, p.y + H / 2), edge(p, H, ...fc))}"/>`
  }
  for (const f of dIn.get(focus) ?? []) {
    const p = pos.get(f)
    s += `<path class="in" marker-end="url(#gc-ai)" d="${curve(edge(p, H, ...fc), edge(fp, fh, p.x + W / 2, p.y + H / 2))}"/>`
  }
  const os = alts.get(focus) ?? []
  optsEl.style.left = `${fp.x + W + 34}px`
  optsEl.style.top = `${fp.y}px`
  optsEl.innerHTML = os
    .map((o) => {
      const n = G.byId.get(o)
      return (
        `<div class="gc-o"><div class="gc-k">option</div><span>${esc(n.title)}</span>` +
        (n.why_not ? `<div class="gc-wn">why not: ${esc(n.why_not)}</div>` : '') +
        `</div>`
      )
    })
    .join('')
  if (os.length) s += `<path class="alt" d="M${fp.x + W + 6},${fp.y + Math.min(fh, H) / 2}H${fp.x + W + 32}"/>`
  linksEl.innerHTML = s
}

function setFocus(id, fly = true) {
  const { dOut, dIn } = plane
  els.get(focus)?.classList.remove('f')
  for (const c of cardsEl.querySelectorAll('.lo,.li')) c.classList.remove('lo', 'li')
  focus = id
  els.get(id).classList.add('f')
  for (const t of dOut.get(id) ?? []) els.get(t)?.classList.add('lo')
  for (const t of dIn.get(id) ?? []) els.get(t)?.classList.add('li')
  worldEl.classList.toggle('has-links', Boolean((dOut.get(id) ?? []).length + (dIn.get(id) ?? []).length))
  crumbEl.innerHTML = `<code>#${esc(id)}</code>${esc(opts.graph().byId.get(id).title)}`
  drawLinks()
  const [x, y] = centreOf(id)
  if (fly) flyTo(x, y, cam.k)
  else {
    cam.x = x
    cam.y = y
    render()
  }
}
