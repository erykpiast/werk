const $ = (s, r = document) => r.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const plain = (s) => s.replace(/`/g, '')
const topic = (d) => (d.topic ? `${d.topic} ${KIT.topics[d.topic] ?? ''}` : 'no topic')
const writer = (d) => (d.run ? `${d.run} (${d.agent})` : 'writer unknown')
KIT.ready(() => {
  $('#jump').insertAdjacentHTML('beforebegin', '<button type="button" class="docs-btn" id="docs-btn">Docs <span class="kbd">Cmd+P</span></button>')
  $('#map-view').insertAdjacentHTML('afterbegin', `<div class="docs-entry-note">${KIT.note('Docs or Cmd+P: search the documents of all agents')}</div>`)
  document.body.insertAdjacentHTML('beforeend', `
  <div id="rd" hidden><div class="rd-box" tabindex="-1">
    <div class="rd-head"></div>
    <div class="rd-mid"><nav class="rd-out"></nav><div class="rd-scroll"></div></div>
    <div class="rd-tray"></div>
  </div></div>
  <div id="qo" hidden><div class="qo-box">
    <input type="text" placeholder="Find a document by title, file, topic or writer" autocomplete="off" spellcheck="false">
    <div class="qo-list"></div>
    <div class="qo-foot"><span><span class="kbd">Up</span> <span class="kbd">Down</span> move</span><span><span class="kbd">Enter</span> open</span><span><span class="kbd">Esc</span> close</span><span id="qo-count" style="margin-left:auto"></span></div>
  </div></div>`)
  const qo = $('#qo'), rd = $('#rd'), box = $('.rd-box'), scroll = $('.rd-scroll'), out = $('.rd-out'), input = $('input', qo), list = $('.qo-list')
  let sel = 0
  const rows = () => [...list.querySelectorAll('.qo-row')]
  const mark = (i, move) => {
    const r = rows()
    if (!r.length) return
    sel = (i + r.length) % r.length
    r.forEach((x, n) => x.classList.toggle('on', n === sel))
    if (move) r[sel].scrollIntoView({ block: 'nearest' })
  }
  const paintList = () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean)
    const hits = KIT.docs.filter((d) => { const t = `${d.title} ${d.name} ${topic(d)} ${writer(d)}`.toLowerCase(); return words.every((w) => t.includes(w)) })
    const groups = new Map()
    hits.forEach((d) => groups.set(topic(d), [...(groups.get(topic(d)) ?? []), d]))
    list.innerHTML = [...groups].map(([, ds]) => `<div class="qo-topic">${ds[0].topic ? `<b>${esc(ds[0].topic)}</b> ${esc(KIT.topics[ds[0].topic])}` : 'No topic'}</div>` + ds.map((d) => `<button type="button" class="qo-row" data-pick="${esc(d.path)}"><div class="qo-l1"><span>${esc(plain(d.title))}</span><span>${esc(d.at)} · ${d.words.toLocaleString('en')} words</span></div><div class="qo-l2"><code>${esc(d.name)}</code><span>${esc(writer(d))}</span></div></button>`).join('')).join('') || '<div class="qo-none">No document matches.</div>'
    $('#qo-count').textContent = `${hits.length} of ${KIT.docs.length} documents`
    list.scrollTop = 0
    mark(0)
  }
  const openQo = () => { qo.hidden = false; input.value = ''; paintList(); input.focus() }
  const closeQo = () => { qo.hidden = true; if (!rd.hidden) box.focus() }
  const closeRd = () => { rd.hidden = true; $('.kit-ask')?.remove(); getSelection().removeAllRanges() }
  const paintTray = () => {
    const n = KIT.quotes.length
    $('.rd-tray').innerHTML = `<div class="rd-chips">${n ? KIT.quotes.map((q, i) => `<div class="quote" data-q="${i}"><div class="q-body"><div class="q-place">${esc(q.name)} · lines ${q.from}-${q.to}</div><div class="q-text">${esc(q.text)}</div></div><button type="button" data-drop="${i}" title="Remove">×</button></div>`).join('') : '<span class="rd-empty">Select text to collect it here for the next chat message.</span>'}</div>${KIT.note('Ask in chat closes the document. The quotes stay in the message box.')}<button type="button" class="ask" ${n ? '' : 'disabled'}>Ask in chat${n ? ` (${n})` : ''}</button>`
  }
  const spy = () => {
    const top = scroll.getBoundingClientRect().top + 90
    const bs = [...out.querySelectorAll('button')]
    let cur = 0
    bs.forEach((b, i) => { if ($(`.blk[data-line="${b.dataset.h}"]`, scroll).getBoundingClientRect().top <= top) cur = i })
    bs.forEach((b, i) => b.classList.toggle('on', i === cur))
  }
  scroll.addEventListener('scroll', spy)
  KIT.onOpen = (path, { line } = {}) => {
    const d = KIT.doc(path)
    qo.hidden = true
    rd.hidden = false
    $('.rd-head').innerHTML = `<div class="rd-top"><h1>${esc(plain(d.title))}</h1><button type="button" data-act="list">All documents <span class="kbd">Cmd+P</span></button><button type="button" data-act="close">Close <span class="kbd">Esc</span></button></div>
      <div class="rd-meta"><code>${esc(d.path)}</code><span>Topic <b>${esc(topic(d))}</b></span><span>Written by <b>${esc(writer(d))}</b></span><span>${esc(d.at)} · ${d.words.toLocaleString('en')} words</span></div>
      <div class="rd-meta"><span>Cards mentioned</span>${d.cards.length ? d.cards.map((c) => `<span class="rd-cards">#${esc(c)}</span>`).join('') : '<span>none</span>'}</div>`
    scroll.innerHTML = KIT.render(path)
    scroll.scrollTop = 0
    const hs = [...scroll.querySelectorAll('.blk')].filter((b) => $('h2', b))
    out.innerHTML = `<p>In this document</p>${hs.map((b) => `<button type="button" data-h="${b.dataset.line}">${esc($('h2', b).textContent)}</button>`).join('')}<div style="margin-top:12px">${KIT.note('Click a heading to go to it')}</div>`
    paintTray()
    spy()
    box.focus()
    if (line) KIT.jump(scroll, line)
  }
  KIT.onQuote = () => { if (!rd.hidden) { paintTray(); box.focus() } }
  KIT.watchSelection(scroll)
  $('#docs-btn').onclick = openQo
  input.oninput = paintList
  list.addEventListener('mousemove', (e) => { const r = e.target.closest('.qo-row'); if (r) mark(rows().indexOf(r)) })
  list.addEventListener('click', (e) => { const r = e.target.closest('.qo-row'); if (r) KIT.open(r.dataset.pick) })
  qo.addEventListener('mousedown', (e) => { if (e.target === qo) { e.preventDefault(); closeQo() } })
  rd.addEventListener('mousedown', (e) => { if (e.target === rd) closeRd() })
  rd.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act, h = e.target.closest('[data-h]')
    if (act === 'list') openQo()
    if (act === 'close') closeRd()
    if (h) $(`.blk[data-line="${h.dataset.h}"]`, scroll).scrollIntoView({ block: 'start' })
    if (e.target.closest('.ask')) { closeRd(); $('#chat-input').focus() }
    if (e.target.closest('[data-drop]')) setTimeout(paintTray, 0)
  })
  addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'p') { e.preventDefault(); return qo.hidden ? openQo() : closeQo() }
    if (e.key === 'Escape') { if (!qo.hidden) closeQo(); else if (!rd.hidden) closeRd(); return }
    if (qo.hidden) return
    if (e.key === 'ArrowDown') { e.preventDefault(); mark(sel + 1, true) }
    if (e.key === 'ArrowUp') { e.preventDefault(); mark(sel - 1, true) }
    if (e.key === 'Enter') { e.preventDefault(); const r = rows()[sel]; if (r) KIT.open(r.dataset.pick) }
  })
})
