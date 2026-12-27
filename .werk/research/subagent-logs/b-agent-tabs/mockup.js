window.mountMockup = (data) => {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  const PICK = [
    ['a3172a3c556b7aba1', 'chain limits', 'running'],
    ['a11d1d344e9fd759f', 'permission prompts', 'running'],
    ['a1f5f807d0e76a547', 'log view', 'running'],
    ['a129d5ec21c88088b', 'threading mockup', 'done'],
  ]
  const clock = (ms) => `${Math.floor(ms / 60000)}m ${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}s`
  let runs = PICK.map(([id, short, state]) => {
    const r = { ...data.runs.find((r) => r.id === id), short, state }
    r.log = id === data.logRunId ? data.log : null
    if (r.log) { r.tools = r.log.filter((e) => e.kind === 'tool').length; r.last = r.log.at(-1).at }
    r.ms = Date.parse(r.last) - Date.parse(r.started)
    return r
  })
  let active = null
  const chat = document.getElementById('chat')
  const tabs = document.createElement('div')
  tabs.id = 'agent-tabs'
  document.getElementById('tab-chips').before(tabs)
  const pane = document.createElement('div')
  pane.id = 'agent-pane'
  chat.prepend(pane)

  const logHtml = (r) => {
    if (!r.log) return `<div class="msg system">Mockup: only the t4 run has a sample log.</div>`
    const out = [], open = []
    for (const e of r.log) {
      if (e.kind === 'prompt') { if (!e.text.startsWith('<system')) out.push({ p: e }) }
      else if (e.kind === 'tool') { const c = { c: e }; out.push(c); open.push(c) }
      else if (e.kind === 'result') { const c = open.shift(); if (c) c.r = e }
      else out.push({ t: e })
    }
    return out.map((o, i) => o.p
      ? `<details class="msg you"><summary>Task from the assistant</summary><div class="txt raw">${esc(o.p.text)}</div></details>`
      : o.t ? `<div class="msg agent"><div class="txt">${esc(o.t.text)}</div></div>`
      : `<details class="tool-group" ${i === out.length - 1 ? 'open' : ''}><summary><span class="sum-text">${esc(o.c.name)} ${esc(o.c.text)}</span><span class="sum-time"> ${o.r ? ((Date.parse(o.r.at) - Date.parse(o.c.at)) / 1000).toFixed(1) + 's' : '…'}</span></summary><div class="tool-calls"><div class="tool-call"><span class="txt">${esc(o.c.text)}</span>${o.r ? `<div class="tool-out"><pre>${esc(o.r.text)}</pre></div>` : ''}</div></div></details>`).join('')
  }
  const render = () => {
    tabs.innerHTML = runs.map((r) => `<button type="button" class="tab-chip agent ${r.state === 'done' ? 'finished' : 'running'} ${r.id === active ? 'active' : ''}" data-run="${r.id}" title="${esc(`${r.topic} ${r.slug}: ${r.title} (${r.state})`)}">${r.state === 'done' ? '<span class="x" title="Close">×</span>' : '<span class="tab-status"><i class="tab-dot"></i></span>'}<span class="tab-label"><span class="tid">${r.topic}</span> ${esc(r.short)}</span></button>`).join('')
    chat.classList.toggle('agent-view', !!active)
    const r = runs.find((r) => r.id === active)
    if (!r) return
    const done = r.state === 'done'
    pane.innerHTML = `<div class="ah"><div class="t">${esc(r.title)}</div><div class="m"><span class="topic-chip topic-c${r.topic.slice(1)}">${r.topic} ${esc(r.slug)}</span><span>${esc(r.type)}</span><span class="el">${clock(r.ms)}</span><span>${r.tools} tools</span></div></div>
      <div class="chat-log">${logHtml(r)}${done ? '<div class="msg system">Finished. The tab stays until you close it.</div>' : '<div class="alive"><i></i>working</div>'}</div>
      <div class="ro"><span><b>read-only</b> · ${done ? 'finished' : 'live log'}</span><button type="button">Back to assistant</button></div>`
    pane.querySelector('.ro button').onclick = () => document.querySelector('#tab-pinned .tab-chip').click()
    const log = pane.querySelector('.chat-log')
    log.scrollTop = log.scrollHeight
    tabs.querySelector('.active').scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }
  tabs.onclick = (e) => {
    const id = e.target.closest('[data-run]')?.dataset.run
    if (!id) return
    if (e.target.closest('.x')) { runs = runs.filter((r) => r.id !== id); if (active === id) active = null }
    else active = id
    render()
  }
  for (const id of ['tab-pinned', 'tab-chips']) document.getElementById(id).addEventListener('click', () => { active = null; render() }, true)
  setInterval(() => {
    for (const r of runs) if (r.state === 'running') r.ms += 1000
    const r = runs.find((r) => r.id === active)
    if (r) pane.querySelector('.el').textContent = clock(r.ms)
  }, 1000)
  render()
}
