const $ = (s) => document.querySelector(s)
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const startOpen = document.body.dataset.open || null
const arrived = startOpen ? DATA.arrivesWhileAThreadIsOpen : []
const all = [...DATA.messagesInTimeOrder, ...arrived]
const topic = (id) => DATA.topics.find((t) => t.id === id)
const n = (id) => id.slice(1)
const talk = (id) => all.filter((m) => m.topic === id && (m.from === 'you' || m.from === 'agent')).length
const chip = (id, tag = 'button') => `<${tag} class="topic-chip topic-c${n(id)}" data-topic="${id}">${id} ${topic(id).slug}</${tag}>`
const cls = (m) => (m.from === 'late' ? 'system late' : m.from)
let open = null

function mainLog() {
  const last = {}
  all.forEach((m, i) => { if (m.from === 'agent') last[m.topic] = i })
  $('#log').innerHTML = all.map((m, i) => {
    const isNew = arrived.includes(m)
    const unread = topic(m.topic).unread + arrived.filter((a) => a.topic === m.topic && a.from === 'agent').length
    const link = last[m.topic] === i
      ? `<div><button class="thread-link c${n(m.topic)}" data-topic="${m.topic}">${talk(m.topic)} in thread${unread ? ` <span class="new"><b>${unread} new</b></span>` : ''} ›</button>${isNew ? '<span class="mock-note inline">Click: the panel changes to t4</span>' : ''}</div>` : ''
    return (m === arrived[0] ? '<div class="new-line">new, 19:24</div>' : '') +
      `<div class="msg ${cls(m)}${isNew ? ' arrived' : ''}">${m.from === 'you' ? '' : chip(m.topic)}<div class="txt">${esc(m.text)}</div>${link}</div>`
  }).join('')
  $('#log').scrollTop = 1e6
}

function show(id) {
  open = id
  const p = $('#thread')
  p.hidden = !id
  document.querySelectorAll('#log .topic-chip').forEach((c) => c.classList.toggle('open', c.dataset.topic === id))
  if (id) {
    p.style.top = $('header').offsetHeight + 'px'
    p.style.setProperty('--tc', `var(--topic-${n(id)})`)
    p.innerHTML = `<div class="thread-head">${chip(id, 'span')}<span class="thread-meta">${talk(id)} messages</span><button class="thread-x" title="Close (Esc)">×</button></div>
      <div class="chat-log">${all.filter((m) => m.topic === id).map((m) => `<div class="msg ${cls(m)}">${m.from === 'late' ? '' : `<div class="at">${m.at}</div>`}<div class="txt">${esc(m.text)}</div></div>`).join('')}</div>
      <form class="chat-composer"><textarea rows="3" placeholder="Reply in ${id} ${topic(id).slug}. Enter sends."></textarea></form>`
    p.querySelector('.chat-log').scrollTop = 1e6
  }
  notes()
}

function note(target, text) {
  if (!target) return
  const r = target.getBoundingClientRect()
  const edge = (target.closest('.topic-panel') || $('#chat')).getBoundingClientRect().left
  document.body.insertAdjacentHTML('beforeend', `<div class="mock-note float" style="left:${edge - 200}px;top:${r.top + r.height / 2 - 15}px">${text}</div>`)
}
function notes() {
  document.querySelectorAll('.mock-note.float').forEach((e) => e.remove())
  if (open) {
    note($('.thread-x'), 'Click, or Esc: closes the panel')
    note($('.topic-panel textarea'), `Enter: sends to ${open}. The message also shows in the main chat`)
  } else {
    const top = $('#log').getBoundingClientRect().top
    note([...document.querySelectorAll('#log .msg.agent .topic-chip')].find((c) => c.getBoundingClientRect().top > 110), 'Click a pill: opens its topic in a panel here')
    note($('#log .thread-link.c4'), 'Click: opens the same panel')
  }
}

document.addEventListener('click', (e) => {
  if (e.target.closest('.thread-x')) return show(null)
  const t = e.target.closest('button[data-topic]')
  if (t) show(t.dataset.topic)
})
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') show(null) })
document.addEventListener('submit', (e) => e.preventDefault())
mainLog()
show(startOpen)
