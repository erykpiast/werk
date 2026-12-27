// window.__sa = {runs, log, logRunId}; window.__saRunning = how many run pills to show (default 4)
(() => {
  const D = window.__sa, esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  // The sample has 3 running runs. The run that has a real log becomes the 4th.
  const running = [...D.runs.filter((r) => r.status === 'running'), D.runs.find((r) => r.id === D.logRunId)]
  for (const r of D.runs) if (running.length < (window.__saRunning ?? 4) && !running.includes(r)) running.push(r)
  running.forEach((r) => (r.status = 'running'))
  const done = D.runs.filter((r) => r.status !== 'running')
  const t0 = Date.now(), dataNow = Math.max(...D.runs.map((r) => +new Date(r.last)))
  const slot = (r) => ((+r.topic.slice(1) - 1) % 6) + 1
  const col = (r) => `style="--c:var(--topic-${slot(r)})"`
  const chip = (r) => `<span class="topic-chip topic-c${slot(r)}">${r.topic} ${esc(r.slug)}</span>`
  const time = (r) => {
    const s = ((r.status === 'running' ? dataNow + Date.now() - t0 : +new Date(r.last)) - new Date(r.started)) / 1000
    return s < 60 ? `${s | 0}s` : s < 3600 ? `${(s / 60) | 0}m` : `${(s / 3600) | 0}h ${((s % 3600) / 60) | 0}m`
  }
  const old = document.getElementById('bg-line'), line = old.cloneNode(false)
  old.replaceWith(line) // the app keeps painting the detached node
  line.hidden = false
  line.classList.add('sa')
  const sheet = document.createElement('section')
  sheet.className = 'sa-sheet'
  sheet.setAttribute('aria-label', 'Subagent log')
  document.getElementById('chat-logs').append(sheet)
  let view = null, from = false

  function pills() {
    const draw = (n) => {
      const more = running.length - n
      line.innerHTML = running.slice(0, n).map((r) => `<button type="button" class="sa-pill${view === r.id ? ' on' : ''}" data-run="${r.id}" ${col(r)}
        title="${esc(`${r.topic} ${r.slug}: ${r.title} — running ${time(r)}, ${r.tools} tool calls`)}"><i class="sa-dot run"></i><b>${r.topic}</b><span class="t">${esc(r.title)}</span><span class="sa-num">${time(r)}</span><span class="sa-num">⚙\uFE0E${r.tools}</span></button>`).join('')
        + (more ? `<button type="button" class="sa-pill fix" data-list title="${more} more running">+${more}</button>` : '')
        + `<button type="button" class="sa-pill fix all${view === 'list' ? ' on' : ''}" data-list title="${done.length} finished runs">all runs <span class="sa-num">${done.length}</span></button>`
      return new Set([...line.children].map((e) => e.offsetTop)).size
    }
    let n = running.length
    while (draw(n) > 2 && n > 1) n--
  }
  const bindX = () => (sheet.querySelector('.sa-x').onclick = close)
  function close() { view = null; from = false; sheet.classList.remove('open'); pills() }

  function openLog(id) {
    const r = D.runs.find((x) => x.id === id)
    view = id
    const hm = (at) => new Date(at).toTimeString().slice(0, 5)
    let prev = ''
    sheet.innerHTML = `<div class="sa-head"><div class="sa-row"><h3>${esc(r.title)}</h3><button type="button" class="sa-x" aria-label="Close log">✕</button></div>
      <div class="sa-meta">${chip(r)}<span>${r.status === 'running' ? 'running' : 'finished in'} ${time(r)}</span><span>${r.tools} tools</span>${from ? '<button type="button" class="sa-back">‹ all runs</button>' : ''}</div></div>
      <div class="sa-body">${id === D.logRunId ? '' : '<div class="sa-note">Mockup: the sample has one log. These entries come from another run.</div>'}
      ${D.log.filter((e) => !e.text.startsWith('<system-reminder>')).map((e) => {
        const t = hm(e.at), show = t === prev ? '' : t
        prev = t
        const tag = e.kind === 'prompt' || e.kind === 'text' ? 'div' : 'pre'
        return `<div class="sa-e ${e.kind}"><time>${show}</time><${tag} class="clip" title="Click to show all">${e.name ? `<span class="nm">${esc(e.name)}</span> ` : ''}${esc(e.text)}</${tag}></div>`
      }).join('')}</div>`
    bindX()
    sheet.querySelector('.sa-back')?.addEventListener('click', openList)
    sheet.classList.add('open')
    const b = sheet.querySelector('.sa-body')
    b.scrollTop = r.status === 'running' ? b.scrollHeight : 0
    pills()
  }

  let q = ''
  function rows() {
    const k = q.trim().toLowerCase()
    const mark = (s) => { const i = k ? s.toLowerCase().indexOf(k) : -1; return i < 0 ? esc(s) : `${esc(s.slice(0, i))}<mark>${esc(s.slice(i, i + k.length))}</mark>${esc(s.slice(i + k.length))}` }
    const hit = (r) => r.id === D.logRunId && k && D.log.map((e) => e.text).find((t) => t.toLowerCase().includes(k))
    const item = (r) => {
      const h = hit(r), i = h ? h.toLowerCase().indexOf(k) : 0
      return `<button type="button" class="sa-item" data-run="${r.id}" ${col(r)}><span class="sa-row"><i class="sa-dot${r.status === 'running' ? ' run' : ''}"></i><span class="t">${mark(r.title)}</span><span class="sa-num" style="font-size:11.5px">${time(r)}</span></span>
        <span class="sa-meta">${chip(r)}<span>${r.tools} tools</span></span>${h ? `<div class="sa-hit">…${mark(h.slice(Math.max(0, i - 40), i + 60))}…</div>` : ''}</button>`
    }
    const match = (r) => !k || `${r.title} ${r.topic} ${r.slug} ${r.type}`.toLowerCase().includes(k) || hit(r)
    const a = running.filter(match), b = done.filter(match)
    sheet.querySelector('.sa-list').innerHTML = (a.length ? `<div class="sa-sec">Running, ${a.length}</div>${a.map(item).join('')}` : '')
      + (b.length ? `<div class="sa-sec">Finished, ${b.length}</div>${b.map(item).join('')}` : '') || '<div class="sa-sec">No run matches this search.</div>'
  }
  function openList() {
    view = 'list'; from = true
    sheet.innerHTML = `<div class="sa-head"><div class="sa-row"><h3>All runs</h3><button type="button" class="sa-x" aria-label="Close list">✕</button></div>
      <input class="sa-find" type="search" placeholder="Search titles, topics and logs" value="${esc(q)}"></div><div class="sa-body sa-list"></div>`
    bindX()
    const f = sheet.querySelector('.sa-find')
    f.oninput = () => { q = f.value; rows() }
    rows()
    sheet.classList.add('open')
    f.focus({ preventScroll: true })
    pills()
  }
  line.addEventListener('click', (e) => {
    const p = e.target.closest('.sa-pill')
    if (!p) return
    if (p.dataset.run) { from = false; view === p.dataset.run ? close() : openLog(p.dataset.run) }
    else view === 'list' ? close() : openList()
  })
  sheet.addEventListener('click', (e) => {
    const i = e.target.closest('.sa-item')
    if (i) return openLog(i.dataset.run)
    e.target.closest('.clip')?.classList.toggle('full')
  })
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && view) close() })
  new ResizeObserver(pills).observe(document.getElementById('chat'))
  setInterval(pills, 15000)
  pills()
})()
