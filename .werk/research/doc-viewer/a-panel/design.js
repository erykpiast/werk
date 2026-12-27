KIT.ready(() => {
  const q = (s, r = document) => r.querySelector(s)
  const e = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  const title = (d) => d.title.replace(/`/g, '')
  const topic = (t) => (t ? `${t} ${KIT.topics[t] ?? ''}`.trim() : 'no topic')
  const writer = (d) => (d.run ? `${d.run} (${d.agent})` : 'writer unknown')

  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'dp-open-btn'
  btn.innerHTML = `Documents <b>${KIT.docs.length}</b>`
  q('#view-toggle').after(btn)

  const p = document.createElement('section')
  p.className = 'dp'
  p.hidden = true
  p.setAttribute('aria-label', 'Documents')
  p.innerHTML = `
    <div class="dp-list">
      <div class="dp-head">
        <div class="dp-row"><div class="dp-seg"><button type="button" class="active">Documents</button><button type="button" disabled title="Not in this mockup">Runs</button></div>
          ${KIT.note('Click a row to read it here')}<span class="sp"></span><button type="button" class="dp-x" title="Close (Escape)">×</button></div>
        <input class="dp-filter" type="search" placeholder="Filter by title, file, topic or writer">
        <div class="dp-topics"></div>
      </div>
      <div class="dp-scroll dp-rows"></div>
    </div>
    <div class="dp-read" hidden>
      <div class="dp-head dp-rhead"></div>
      <div class="dp-scroll dp-body"></div>
    </div>
    <div class="dp-foot">${KIT.note('The Flow chat log and the subagent log open in this same panel')}</div>`
  document.body.append(p)
  const list = q('.dp-list', p), read = q('.dp-read', p), rows = q('.dp-rows', p), body = q('.dp-body', p), filter = q('.dp-filter', p)

  let pick = null, last = null
  const keys = [...new Set(KIT.docs.map((d) => d.topic ?? ''))].sort((a, b) => (a === '') - (b === '') || b.localeCompare(a, 'en', { numeric: true }))
  const paint = () => {
    q('.dp-topics', p).innerHTML = [null, ...keys].map((k) => `<button type="button" data-topic="${k ?? '*'}" class="${k === pick ? 'active' : ''}">${k === null ? 'All topics' : e(topic(k))}</button>`).join('')
    const f = filter.value.trim().toLowerCase()
    const hit = KIT.docs.filter((d) => (pick === null || (d.topic ?? '') === pick) && [title(d), d.name, topic(d.topic), writer(d)].join(' ').toLowerCase().includes(f))
    rows.innerHTML = keys.map((k) => {
      const ds = hit.filter((d) => (d.topic ?? '') === k)
      return ds.length ? `<div class="dp-group">${e(topic(k))}<i>${ds.length}</i></div>` + ds.map((d) => `<button type="button" class="dp-doc ${d.path === last ? 'last' : ''}" data-doc="${e(d.path)}">
        <div class="a"><span class="ti">${e(title(d))}</span><span class="at">${e(d.at)}</span></div>
        <div class="b"><span class="dp-mono">${e(d.name)}</span><span class="w" title="${e(writer(d))}">${e(writer(d))}</span><span>${d.words.toLocaleString('en')} words</span></div></button>`).join('') : ''
    }).join('') || '<div class="dp-empty">No document matches the filter.</div>'
  }
  const place = () => { p.style.top = `${q('#hdr').getBoundingClientRect().bottom}px` }
  const show = (mode) => {
    place()
    p.hidden = false
    list.hidden = mode !== 'list'
    read.hidden = mode !== 'read'
    btn.classList.add('active')
    document.body.classList.add('dp-on')
  }
  const close = () => { p.hidden = true; btn.classList.remove('active'); document.body.classList.remove('dp-on') }
  const openList = () => { const y = rows.scrollTop; paint(); show('list'); rows.scrollTop = y }

  KIT.onOpen = (path, { line } = {}) => {
    const d = KIT.doc(path)
    last = d.path
    q('.dp-rhead', p).innerHTML = `
      <div class="dp-row"><button type="button" class="dp-back">&lt; All documents</button><span class="sp"></span><button type="button" class="dp-x" title="Close (Escape)">×</button></div>
      <h2 class="dp-title">${e(title(d))}</h2>
      <dl class="dp-meta"><dt>File</dt><dd class="dp-mono">${e(d.path)}</dd>
      <dt>Writer</dt><dd>${e(writer(d))}</dd>
      <dt>Topic</dt><dd>${e(topic(d.topic))} · ${e(d.at)} · ${d.words.toLocaleString('en')} words</dd>
      <dt>Cards</dt><dd>${d.cards.length ? d.cards.map((c) => `<button type="button" class="dp-card dp-mono" data-card="${e(c)}">#${e(c)}</button>`).join('') + KIT.note('Click a card id: the map on the left opens it') : 'none mentioned'}</dd></dl>`
    body.innerHTML = KIT.render(d.path)
    show('read')
    body.scrollTop = 0
    if (line) KIT.jump(body, line)
  }
  KIT.watchSelection(body)

  btn.onclick = () => (p.hidden || list.hidden ? openList() : close())
  filter.oninput = paint
  p.addEventListener('click', (ev) => {
    if (ev.target.closest('.dp-x')) return close()
    if (ev.target.closest('.dp-back')) return openList()
    const t = ev.target.closest('[data-topic]')
    if (t) { pick = t.dataset.topic === '*' ? null : t.dataset.topic; return paint() }
    const c = ev.target.closest('[data-card]')
    if (c) {
      q('#crumbs').innerHTML = `<span class="crumb">werk</span><span class="crumb">#${e(c.dataset.card)}</span>`
      q('#map-view').innerHTML = `<div class="hero"><h1>#${e(c.dataset.card)}</h1><p class="why">In werk, the page of this card shows here. The document stays open.</p></div>`
    }
  })
  addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !p.hidden) { ev.preventDefault(); close() } })
  addEventListener('resize', place)
})
