// Needs window.__RUNS = the content of runs.json.
(() => {
  const { runs, log, logRunId } = window.__RUNS
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  const slot = (t) => ((Number(t.slice(1)) - 1) % 6) + 1
  const dur = (r) => {
    const s = Math.round((new Date(r.last) - new Date(r.started)) / 1000)
    return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`
  }
  const size = (kb) => (kb < 1024 ? `${kb} KB` : `${(kb / 1024).toFixed(1)} MB`)
  const clock = (at) => new Date(at).toTimeString().slice(0, 5)
  const chip = (r) => `<span class="topic-chip topic-c${slot(r.topic)}">${esc(r.topic)} ${esc(r.slug)}</span>`
  const status = (r) => (r.status === 'running' ? '<span class="ar-st running"><i class="pulse"></i>running</span>' : `<span class="ar-st"><span class="ok">✓</span>${esc(r.status)}</span>`)
  const topics = [...new Map(runs.map((r) => [r.topic, r])).values()].sort((a, b) => slot(a.topic) - slot(b.topic))
  let topic = null, query = '', open = null

  const sec = document.createElement('section')
  sec.className = 'flow-section'
  sec.id = 'agent-runs'
  sec.innerHTML = `<h3>Agent runs</h3>
    <div class="ar-bar"><input class="flow-search" type="search" placeholder="search agent runs…"><div class="ar-pills"></div></div>
    <table class="flow-table"><thead><tr><th>topic</th><th>title</th><th>agent type</th><th>status</th><th class="num">tools</th><th class="num">duration</th><th class="num">size</th></tr></thead><tbody></tbody></table>`
  const drawer = document.createElement('aside')
  drawer.id = 'ar-drawer'
  drawer.hidden = true
  document.getElementById('flow-view').append(drawer)

  const hit = (r) => (!topic || r.topic === topic) && query.toLowerCase().split(/\s+/).every((w) => `${r.title} ${r.type} ${r.topic} ${r.slug} ${r.status}`.toLowerCase().includes(w))
  const row = (r, kid) => `<tr data-run="${r.id}" class="${kid ? 'kid ' : ''}${hit(r) ? '' : 'context '}${open === r.id ? 'sel' : ''}">
    <td>${chip(r)}</td><td class="ar-title" title="${esc(r.title)}">${esc(r.title)}</td><td class="ar-dim">${esc(r.type)}</td><td>${status(r)}</td>
    <td class="num">${r.tools}</td><td class="num">${dur(r)}</td><td class="num ar-dim">${size(r.kb)}</td></tr>`
  function render() {
    sec.querySelector('.ar-pills').innerHTML = `<button class="topic-chip all ${topic ? '' : 'on'}" data-topic="">all ${runs.length}</button>` +
      topics.map((t) => `<button class="topic-chip topic-c${slot(t.topic)} ${topic === t.topic ? 'on' : ''}" data-topic="${t.topic}">${t.topic} ${esc(t.slug)} ${runs.filter((r) => r.topic === t.topic).length}</button>`).join('')
    const fams = runs.filter((r) => !r.parent).map((r) => ({ r, kids: runs.filter((k) => k.parent === r.id) }))
      .map((f) => ({ ...f, live: [f.r, ...f.kids].some((x) => x.status === 'running'), shown: hit(f.r) ? f.kids.filter((k) => hit(k)) : f.kids.filter(hit) }))
      .filter((f) => hit(f.r) || f.shown.length)
      .sort((a, b) => b.r.started.localeCompare(a.r.started))
    const part = (label, list) => (list.length ? `<tr class="group"><td colspan="7">${label}</td></tr>` + list.map((f) => row(f.r) + f.shown.map((k) => row(k, true)).join('')).join('') : '')
    sec.querySelector('tbody').innerHTML = part('Running', fams.filter((f) => f.live)) + part('History', fams.filter((f) => !f.live)) || '<tr class="group"><td colspan="7">No run matches.</td></tr>'
  }
  function logHtml(r) {
    if (r.id !== logRunId) return '<div class="flow-note">The sample data has no log for this run. Open “simulate chain limits and soft depends”.</div>'
    const out = [], pending = []
    let group = null
    for (const e of log) {
      if (e.kind === 'tool') { const c = { e, res: null }; pending.push(c); if (!group) out.push((group = { calls: [] })); group.calls.push(c) }
      else if (e.kind === 'result') { const c = pending.shift(); if (c) c.res = e }
      else { group = null; out.push(e) }
    }
    return out.map((x) => x.calls
      ? x.calls.map((c) => `<details class="tool-group${c.res?.error ? ' has-error' : ''}"><summary><span class="sum-text">${esc(c.e.name)} ${esc(c.e.text.split('\n')[0])}</span><span class="sum-time"> ${clock(c.e.at)}</span></summary>
          <div class="tool-calls"><div class="tool-call">${esc(c.e.text)}<div class="tool-out"><pre>${esc(c.res?.text ?? 'no result yet')}</pre></div></div></div></details>`).join('')
      : x.kind === 'prompt'
        ? `<details class="ar-prompt" ${x === log[0] ? 'open' : ''}><summary>${x === log[0] ? 'Prompt' : 'System reminder'}</summary><div class="txt">${esc(x.text)}</div></details>`
        : `<div class="msg"><div class="txt">${esc(x.text)}</div></div>`).join('')
  }
  function place() {
    const b = document.querySelector('.left').getBoundingClientRect()
    drawer.style.right = `${innerWidth - b.right}px`
  }
  function show(id) {
    open = id
    render()
    drawer.hidden = !id
    if (!id) return
    const r = runs.find((x) => x.id === id)
    const parent = runs.find((x) => x.id === r.parent)
    drawer.innerHTML = `<div class="td-head"><div class="td-headrow">${chip(r)}${status(r)}<span class="td-headfill"></span><button class="td-close" aria-label="Close">×</button></div>
      <h2>${esc(r.title)}</h2>
      <div class="ar-meta"><span>${esc(r.type)}</span><span>${r.tools} tools</span><span>${dur(r)}</span><span>${size(r.kb)}</span><span>started ${clock(r.started)}</span>${parent ? `<span>started by: ${esc(parent.title)}</span>` : ''}</div></div>
      <div class="ar-log">${logHtml(r)}</div><div class="ar-foot">Read only.${r.id === logRunId ? ` Sample: the first ${log.length} log entries.` : ''}</div>`
    place()
  }
  sec.addEventListener('click', (e) => {
    const p = e.target.closest('[data-topic]'), t = e.target.closest('[data-run]')
    if (p) { topic = p.dataset.topic || null; render() }
    else if (t) show(open === t.dataset.run ? null : t.dataset.run)
    e.stopPropagation()
  })
  sec.addEventListener('input', (e) => { query = e.target.value.trim(); render(); e.stopPropagation() })
  drawer.addEventListener('click', (e) => { if (e.target.closest('.td-close')) show(null) })
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) show(null) })
  new ResizeObserver(place).observe(document.querySelector('.left'))
  // The app redraws #flow; put the section back under the tiles each time.
  const flow = document.getElementById('flow')
  const mount = () => { const t = flow.querySelector('.flow-tiles'); if (t && t.nextElementSibling !== sec) t.after(sec) }
  new MutationObserver(mount).observe(flow, { childList: true })
  render()
  mount()
})()
