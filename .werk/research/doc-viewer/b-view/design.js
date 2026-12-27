KIT.ready(() => {
  const $ = (s, r = document) => r.querySelector(s)
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  const left = $('#left'), crumbs = $('#crumbs'), mapCrumbs = crumbs.innerHTML
  let topic = 'all', open = null
  $('#view-toggle').insertAdjacentHTML('beforeend', `<button type="button" data-view="docs">Docs</button><span id="docs-hint">${KIT.note('Docs lists every document from every agent')}</span>`)
  $('#main').insertAdjacentHTML('beforeend', `<div id="docs-view">
    <div class="dv-list"><div class="dv-tools"><input type="search" placeholder="Filter by title, file, writer or card"><div class="dv-chips"></div>${KIT.note('A click on a document opens it on the right')}</div><div class="dv-rows"></div></div>
    <div class="dv-reader"></div></div>`)
  const view = $('#docs-view'), input = $('input', view), rows = $('.dv-rows', view), chips = $('.dv-chips', view), reader = $('.dv-reader', view)
  const key = (d) => d.topic || 'none'
  const label = (t) => (t === 'none' ? 'No topic' : `${t} ${KIT.topics[t] || ''}`)
  const writer = (d) => (d.run ? `${d.run} (${d.agent || 'agent unknown'})` : 'writer unknown')
  const topics = [...new Set(KIT.docs.map(key))].sort((a, b) => (a === 'none') - (b === 'none') || b.localeCompare(a, 'en', { numeric: true }))

  const paintList = () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean)
    const hits = KIT.docs.filter((d) => {
      const hay = [d.title, d.name, label(key(d)), writer(d), ...d.cards].join(' ').toLowerCase()
      return words.every((w) => hay.includes(w))
    })
    chips.innerHTML = ['all', ...topics].map((t) => `<button type="button" data-topic="${t}" class="${t === topic ? 'on' : ''}">${t === 'all' ? 'All' : esc(label(t))}</button>`).join('')
    rows.innerHTML = topics.filter((t) => topic === 'all' || t === topic).map((t) => {
      const ds = hits.filter((d) => key(d) === t)
      return ds.length ? `<h4>${t === 'none' ? '<b>No topic</b>' : `<b>${t}</b> ${esc(KIT.topics[t])}`}<i>${ds.length}</i></h4>` + ds.map((d) => `<button type="button" class="dv-row ${d.path === open ? 'on' : ''}" data-row="${esc(d.path)}"><span class="dv-t">${esc(d.title.replace(/`/g, ''))}</span><span class="dv-f">${esc(d.name)}</span><span class="dv-m">${esc(writer(d))}</span><span class="dv-m">${esc(d.at)} · ${d.words} words</span></button>`).join('') : ''
    }).join('') || '<div class="dv-none">No document matches.</div>'
  }
  const paintReader = () => {
    const d = open && KIT.doc(open)
    if (!d) { reader.innerHTML = '<div class="dv-empty">Select a document in the list.</div>'; return }
    reader.innerHTML = `<div class="dv-head"><div class="dv-top"><h2>${esc(d.title.replace(/`/g, ''))}</h2><button type="button" class="dv-close">Close (Esc)</button></div>
      <div class="dv-info"><code>${esc(d.path)}</code></div>
      <div class="dv-info">Topic: ${esc(label(key(d)))} · Writer: ${esc(writer(d))} · ${esc(d.at)} · ${d.words} words</div>
      <div class="dv-info">Cards: ${d.cards.map((c) => `<span class="cid">#${esc(c)}</span>`).join('') || 'none'}</div>
      ${KIT.note('Close, Escape or Map goes back to the card')}${KIT.note('Select text to ask about it in the chat')}</div>
      <div class="dv-toc"><b>On this page</b><div></div></div><div class="dv-body">${KIT.render(d.path)}</div>`
    const body = $('.dv-body', reader), toc = $('.dv-toc div', reader)
    const h1 = $('h1', body)
    if (h1) h1.closest('.blk').classList.add('top-title')
    const heads = [...body.querySelectorAll('h2')]
    if (!heads.length) $('.dv-toc', reader).remove()
    heads.forEach((h) => {
      const b = document.createElement('button')
      b.type = 'button'; b.textContent = b.title = h.textContent
      b.onclick = () => { body.scrollTop += h.getBoundingClientRect().top - body.getBoundingClientRect().top - 8 }
      toc.append(b)
    })
    const spy = () => {
      const y = body.getBoundingClientRect().top + 40
      let n = -1
      heads.forEach((h, i) => { if (h.getBoundingClientRect().top <= y) n = i })
      ;[...toc.children].forEach((b, i) => b.classList.toggle('on', i === n))
    }
    body.onscroll = spy; spy()
  }
  const show = (on) => {
    left.classList.toggle('docs-on', on)
    document.querySelectorAll('#view-toggle button').forEach((b) => b.classList.toggle('active', b.dataset.view === (on ? 'docs' : 'map')))
    const d = open && KIT.doc(open)
    crumbs.innerHTML = on ? `<div class="crumbs-row"><span class="crumb${d ? '' : ' now'}">Docs</span>${d ? `<span class="sep">/</span><span class="crumb now">${esc(d.name)}</span>` : ''}</div>` : mapCrumbs
  }
  KIT.onOpen = (path, { line } = {}) => {
    const d = KIT.doc(path)
    open = d.path
    show(true)
    if (![...rows.querySelectorAll('.dv-row')].some((r) => r.dataset.row === open)) { topic = 'all'; input.value = '' }
    const keep = rows.scrollTop
    paintList(); rows.scrollTop = keep
    $('.dv-row.on', rows)?.scrollIntoView({ block: 'nearest' })
    paintReader()
    if (line) KIT.jump(reader, line)
  }
  $('#view-toggle').addEventListener('click', (e) => {
    const v = e.target.closest('button')?.dataset.view
    if (v === 'docs') show(true)
    if (v === 'map') show(false)
  })
  view.addEventListener('click', (e) => {
    const r = e.target.closest('[data-row]'), t = e.target.closest('[data-topic]')
    if (r) KIT.open(r.dataset.row)
    if (t) { topic = t.dataset.topic; paintList(); rows.scrollTop = 0 }
    if (e.target.closest('.dv-close')) show(false)
  })
  input.addEventListener('input', paintList)
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && left.classList.contains('docs-on')) show(false) })
  KIT.watchSelection(reader)
  paintList(); paintReader()
})
