KIT.ready(() => {
  const q = (s, r = document) => r.querySelector(s)
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  const logs = q('#chat-logs'), mainLog = q('#chat-log'), chips = q('#tab-chips')
  const topic = (t) => t ? `<span class="topic-chip topic-c${((+t.slice(1) - 1) % 6) + 1}">${t} ${esc(KIT.topics[t])}</span>` : '<span>no topic</span>'
  const writer = (d) => d.run ? `${esc(d.run)} (${esc(d.agent)})` : 'writer unknown'

  const convs = [...document.querySelectorAll('.tab-chip')].map((chip, i) => {
    let log = mainLog
    if (i) {
      log = document.createElement('div')
      log.className = 'chat-log'
      log.hidden = true
      log.innerHTML = `<div class="msg agent"><div class="txt">This is the ${esc(q('.tab-label', chip).textContent)} conversation.</div></div>`
      logs.append(log)
    }
    const c = { chip, log, name: q('.tab-label', chip).textContent }
    chip.onclick = () => showConv(c)
    return c
  })
  let conv = convs[0], active = null, tabs = []
  const scroll = {}

  const reader = document.createElement('div')
  reader.id = 'doc-reader'
  reader.hidden = true
  logs.after(reader)
  const goes = document.createElement('div')
  goes.id = 'goes-to'
  goes.hidden = true
  q('#composer').prepend(goes)

  const keep = () => { const b = q('.dr-body', reader); if (active && b && !reader.hidden) scroll[active] = b.scrollTop }
  function paint() {
    chips.querySelectorAll('.doc').forEach((x) => x.remove())
    tabs.forEach((p) => {
      const d = KIT.doc(p), b = document.createElement('button')
      b.type = 'button'
      b.className = 'tab-chip doc' + (p === active ? ' active' : '')
      b.title = d.title
      b.innerHTML = `<i class="file-ic"></i><span class="tab-label">${esc(d.name.replace(/\.md$/, ''))}</span><span class="doc-x" title="Close tab">×</span>`
      b.onclick = (e) => e.target.closest('.doc-x') ? closeDoc(p) : p !== active && KIT.open(p)
      chips.append(b)
    })
    convs.forEach((c) => { c.chip.classList.toggle('active', !active && c === conv); c.log.hidden = c !== conv })
    logs.style.display = active ? 'none' : ''
    reader.hidden = goes.hidden = !active
    goes.innerHTML = `Goes to: <b>${esc(conv.name)}</b> ${KIT.note('Sending takes you back to this chat')}`
    entryNote.hidden = tabs.length > 0
    q('.tab-chip.active', chips)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  function showConv(c) { keep(); conv = c; active = null; paint(); c.log.scrollTop = c.log.scrollHeight }
  function closeDoc(p) {
    tabs = tabs.filter((x) => x !== p)
    if (p === active) showConv(conv)
    else paint()
  }
  KIT.onOpen = (path, { line } = {}) => {
    toggle(false)
    keep()
    if (!tabs.includes(path)) tabs.push(path)
    active = path
    const d = KIT.doc(path)
    reader.innerHTML = `<div class="dr-head"><div class="dr-top"><h2>${esc(d.title)}</h2><button type="button" class="dr-back">Back to chat (Esc)</button></div>
      <div class="dr-path">${esc(d.path)}</div>
      <div class="dr-meta">${topic(d.topic)} Written by: ${writer(d)}</div>
      <div class="dr-cards"><i>Cards:</i>${d.cards.length ? d.cards.map((c) => `<span>#${esc(c)}</span>`).join('') : '<i>none</i>'}</div>
      ${KIT.note('Back keeps the tab. The x on the tab closes it.')}</div>
      <div class="dr-body">${KIT.render(path)}</div>`
    q('.dr-back', reader).onclick = () => showConv(conv)
    paint()
    if (line) KIT.jump(reader, line)
    else q('.dr-body', reader).scrollTop = scroll[path] || 0
  }
  KIT.watchSelection(reader)

  new MutationObserver((ms) => {
    const added = ms.flatMap((m) => [...m.addedNodes]).filter((n) => n.classList?.contains('you'))
    if (!added.length) return
    if (conv.log !== mainLog) added.forEach((n) => conv.log.append(n))
    showConv(conv)
  }).observe(mainLog, { childList: true })

  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'docs-btn'
  btn.title = 'All documents'
  btn.innerHTML = `<i class="file-ic"></i>${KIT.docs.length}`
  q('.tab-actions').append(btn)
  btn.insertAdjacentHTML('afterend', KIT.note('Lists all documents'))
  const entryNote = btn.nextElementSibling

  const menu = document.createElement('div')
  menu.className = 'tab-parked-menu tab-search-menu docs-menu'
  menu.hidden = true
  menu.innerHTML = `<input class="tab-search" type="search" placeholder="Filter by title, file, topic or writer">${KIT.note('A click opens the document in a new tab')}<div class="docs-rows"></div>`
  document.body.append(menu)
  const input = q('input', menu)
  function list() {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean)
    const hit = KIT.docs.filter((d) => {
      const s = [d.title, d.name, d.topic, KIT.topics[d.topic], d.run || 'writer unknown', d.agent].join(' ').toLowerCase()
      return words.every((w) => s.includes(w))
    })
    const groups = [...new Set(hit.map((d) => d.topic))].sort((a, b) => !a - !b)
    q('.docs-rows', menu).innerHTML = groups.map((t) => {
      const ds = hit.filter((d) => d.topic === t)
      return `<div class="docs-group">${topic(t)} ${ds.length}</div>` + ds.map((d) => `<button type="button" class="docs-row" data-doc="${esc(d.path)}"><b>${esc(d.title)}</b><small><span><code>${esc(d.name)}</code></span><span>${esc(d.at)} · ${d.words} words</span></small><small><span>${writer(d)}</span></small></button>`).join('')
    }).join('') || '<div class="tab-none">No document matches.</div>'
  }
  input.oninput = list
  function toggle(on) {
    menu.hidden = !on
    btn.classList.toggle('on', on)
    if (!on) return
    input.value = ''
    list()
    menu.style.bottom = `${innerHeight - btn.getBoundingClientRect().top + 6}px`
    input.focus()
  }
  btn.onclick = () => toggle(menu.hidden)
  document.addEventListener('mousedown', (e) => { if (!menu.hidden && !menu.contains(e.target) && !btn.contains(e.target)) toggle(false) })
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    if (!menu.hidden) toggle(false)
    else if (active) showConv(conv)
  })

  if (location.hash === '#read') tabs = ['.werk/research/v0-run-analysis.md', '.werk/research/topic-threading-evidence.md']
  paint()
})
