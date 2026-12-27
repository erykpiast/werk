/* Shared mockup kit. A design script runs after this and sets KIT.onOpen.
   KIT.docs      every research document, newest first: {path,name,title,topic,run,agent,at,words,cards,text}
                 (topic/run/agent name the subagent that wrote it; null when unknown)
   KIT.topics    {t5:'assistant-ux', ...}
   KIT.doc(path) one document
   KIT.render(path) -> HTML string: a <div class="doc-md" data-path> whose blocks carry data-line / data-end
   KIT.watchSelection(root)  shows an "Ask about this" button on a text selection inside root's .doc-md,
                 and adds the quote chip to the composer (KIT.addQuote). Call once on your reader element.
   KIT.jump(root, line)  scrolls to the block at a source line and highlights it
   KIT.onOpen(path, {line})  SET THIS in design.js: show the document. Chat links, the card's evidence row
                 and quote chips all call KIT.open, which calls it.
   KIT.note(text) -> HTML of a yellow explanation note (not part of the design)
   KIT.ready(fn) runs fn after the kit is set up. With #read in the address the kit then opens
                 KIT.demo.path and adds a sample quote chip, to show the reading state. */
const KIT = (window.KIT = window.KIT || {})
const $ = (s, r = document) => r.querySelector(s)
const escq = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
KIT.doc = (p) => KIT.docs.find((d) => d.path === p || d.name === p)
KIT.note = (t) => `<span class="kit-note">${escq(t)}</span>`
KIT.render = (path) => {
  const d = KIT.doc(path)
  if (!d) return '<p>No such document.</p>'
  const lines = d.text.split('\n')
  const out = []
  let start = 0, buf = [], fence = false
  const flush = (end) => {
    if (buf.join('').trim()) out.push(`<div class="blk" data-line="${start + 1}" data-end="${end}">${md(buf.join('\n'))}</div>`)
    buf = []
  }
  lines.forEach((l, i) => {
    if (!buf.length) start = i
    if (/^\s*```/.test(l)) fence = !fence
    if (!fence && l.trim() === '') return flush(i)
    if (!fence && /^#{1,6}\s/.test(l)) { flush(i); start = i; buf.push(l); return flush(i + 1) }
    buf.push(l)
  })
  flush(lines.length)
  return `<div class="doc-md txt" data-path="${escq(d.path)}">${out.join('')}</div>`
}
KIT.jump = (root, line) => {
  const b = [...root.querySelectorAll('.blk')].find((x) => +x.dataset.line <= line && +x.dataset.end >= line)
  if (!b) return
  b.scrollIntoView({ block: 'center' })
  b.classList.add('hit')
}
KIT.open = (path, o = {}) => KIT.onOpen?.(KIT.doc(path).path, o)
KIT.quotes = []
function paintQuotes() {
  $('#quotes').innerHTML = KIT.quotes
    .map((q, i) => `<div class="quote" data-q="${i}"><div class="q-body"><div class="q-place">${escq(q.name)} · lines ${q.from}-${q.to}${q.heading ? ' · ' + escq(q.heading) : ''}</div><div class="q-text">${escq(q.text)}</div></div><button type="button" data-drop="${i}" title="Remove">×</button></div>`)
    .join('')
  $('#chat-input').placeholder = KIT.quotes.length ? 'Ask about the selected text. Enter sends.' : 'Ask about the open card. Paste a screenshot. Enter sends.'
}
KIT.addQuote = (q) => { KIT.quotes.push(q); paintQuotes(); $('#chat-input').focus(); KIT.onQuote?.(q) }
function selectionIn(root) {
  const s = getSelection()
  if (!s || s.isCollapsed || !s.toString().trim()) return null
  const el = (n) => (n.nodeType === 1 ? n : n.parentElement)
  const r = s.getRangeAt(0)
  const a = el(r.startContainer)?.closest('.blk'), b = el(r.endContainer)?.closest('.blk') || a
  const doc = a?.closest('.doc-md')
  if (!doc || !root.contains(doc)) return null
  let h = a
  while (h && !h.querySelector('h1,h2,h3,h4')) h = h.previousElementSibling
  const d = KIT.doc(doc.dataset.path)
  return { path: d.path, name: d.name, from: +a.dataset.line, to: +b.dataset.end, heading: h?.querySelector('h1,h2,h3,h4')?.textContent ?? '', text: s.toString().trim().slice(0, 2000), rect: r.getBoundingClientRect() }
}
KIT.watchSelection = (root) => {
  let btn = null
  const drop = () => { btn?.remove(); btn = null }
  document.addEventListener('mouseup', (e) => {
    if (e.target === btn) return
    setTimeout(() => {
      drop()
      const q = selectionIn(root)
      if (!q) return
      btn = document.createElement('button')
      btn.className = 'kit-ask'
      btn.textContent = 'Ask about this'
      btn.style.left = `${Math.max(8, q.rect.left)}px`
      btn.style.top = `${Math.min(innerHeight - 36, q.rect.bottom + 6)}px`
      btn.onmousedown = (ev) => ev.preventDefault()
      btn.onclick = () => { const { rect, ...rest } = q; KIT.addQuote(rest); drop(); getSelection().removeAllRanges() }
      document.body.append(btn)
    }, 0)
  })
}
KIT.ready = (fn) => (KIT.queue = KIT.queue || []).push(fn)
KIT.demo = { path: '.werk/research/subagent-logs.md', find: 'Each pill can show' }
addEventListener('DOMContentLoaded', () => {
  const log = $('#chat-log')
  const msg = (cls, html) => log.insertAdjacentHTML('beforeend', `<div class="msg ${cls}">${html}</div>`)
  msg('you', '<div class="txt raw">Where do I read what a subagent does? Show me designs.</div>')
  msg('agent', `<div class="txt">${md('[t5 assistant-ux] The research is done. It is in `.werk/research/subagent-logs.md`. It recommends pills for the active runs and a run list for history.')}</div>`)
  msg('agent', `<div class="txt">${md('[t5 assistant-ux] The threading mockups are described in `.werk/research/topic-threading-evidence.md`.')}</div>`)
  msg('agent', `<div class="txt">${md('[t3 overnight-watch] The run analysis is in `.werk/research/v0-run-analysis.md`.')}</div>`)
  log.insertAdjacentHTML('beforeend', KIT.note('A document path in a reply is now a link'))
  log.querySelectorAll('code').forEach((c) => {
    const d = KIT.doc(c.textContent)
    if (d) c.outerHTML = `<a class="doclink" data-doc="${escq(d.path)}">${c.outerHTML}</a>`
  })
  document.addEventListener('click', (e) => {
    const drop = e.target.closest('[data-drop]')
    if (drop) { e.preventDefault(); e.stopPropagation(); KIT.quotes.splice(+drop.dataset.drop, 1); return paintQuotes() }
    const q = e.target.closest('[data-q]')
    if (q) { const x = KIT.quotes[+q.dataset.q]; return KIT.open(x.path, { line: x.from }) }
    const a = e.target.closest('[data-doc]')
    if (a) { e.preventDefault(); KIT.open(a.dataset.doc) }
  })
  const send = () => {
    const input = $('#chat-input'), text = input.value.trim()
    if (!text && !KIT.quotes.length) return
    const sent = KIT.quotes.map((q, i) => `[Selection #${i + 1}] ${q.path} lines ${q.from}-${q.to}${q.heading ? `, section "${q.heading}"` : ''}\n> ${q.text.replace(/\n/g, '\n> ')}`).join('\n')
    const chips = KIT.quotes.map((q) => `<div class="quote" data-doc="${escq(q.path)}"><div class="q-body"><div class="q-place">${escq(q.name)} · lines ${q.from}-${q.to}</div><div class="q-text">${escq(q.text)}</div></div></div>`).join('')
    msg('you', `${chips}<div class="txt raw">${escq(text)}</div>${sent ? `<div class="sent-to-agent">${escq(sent)}</div>${KIT.note('Dashed box: the text that the agent gets with the message')}` : ''}`)
    input.value = ''; KIT.quotes = []; paintQuotes(); log.scrollTop = log.scrollHeight
  }
  $('#composer').addEventListener('submit', (e) => { e.preventDefault(); send() })
  $('#chat-input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } })
  ;(KIT.queue || []).forEach((f) => f())
  log.scrollTop = log.scrollHeight
  if (location.hash === '#read') {
    KIT.open(KIT.demo.path)
    const d = KIT.doc(KIT.demo.path), i = d.text.split('\n').findIndex((l) => l.startsWith(KIT.demo.find))
    if (i >= 0) {
      const line = i + 1
      KIT.addQuote({ path: d.path, name: d.name, from: line, to: line, heading: 'The status line (item 5)', text: 'Each pill can show these values. All come from verified events.' })
      setTimeout(() => KIT.jump(document, line), 100)
    }
  }
})
