import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from '/Users/eryk.napierala/conductor/workspaces/werk/iqaluit/node_modules/playwright/index.mjs'
const W = '/Users/eryk.napierala/conductor/workspaces/werk/iqaluit', D = import.meta.dirname
const s = JSON.parse(readFileSync(`${W}/.werk/research/topic-threading/sample.json`, 'utf8'))
const esc = (x) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const T = Object.fromEntries(s.topics.map((t) => [t.id, t]))
const chip = (id) => `<span class="topic-chip ${T[id].colour}" data-topic="${id}">${id} ${T[id].slug}</span>`
const msg = (m, inTopic) => {
  const c = inTopic || m.from === 'you' ? '' : chip(m.topic)
  if (m.from === 'tool') return `<details class="tool-group"><summary><span class="sum-text">${esc(m.text)}</span></summary></details>`
  return `<div class="msg ${m.from}">${c}<div class="txt">${m.from === 'late' && inTopic ? '✓ ' : ''}${esc(m.text)}</div></div>`
}
const dot = '<i class="unread" title="unread"></i>'
const running = s.topics.flatMap((t) => t.running)
const page = (topics) => {
  const all = topics ? [...s.messagesInTimeOrder, ...s.arrivesWhileAThreadIsOpen] : s.messagesInTimeOrder
  const secs = s.topics.map((t) => ({ t, ms: all.filter((m) => m.topic === t.id) }))
    .map((x) => ({ ...x, at: [x.t.last, x.ms.at(-1).at].sort().at(-1) })).sort((a, b) => b.at.localeCompare(a.at))
  const log = !topics ? `<div class="chat-log">${all.map((m) => msg(m)).join('')}</div>`
    : `<div class="chat-log topics">${secs.map(({ t, ms, at }) => `<details class="sec${t.unread ? ' new' : ''}" id="${t.id}"${t.id === 't3' ? ' open' : ''}><summary>
<div class="r1">${chip(t.id)}<span>${ms.length} messages</span>${t.running.length ? `<span class="run"><i class="pulse"></i>${t.running.length} running</span>` : ''}<span class="at">${at}</span>${t.unread ? dot : ''}<button type="button" class="reply${t.id === 't3' ? ' on' : ''}" data-topic="${t.id}">Reply here</button></div>
<div class="r2">${esc(ms.at(-1).text)}</div></summary><div class="body">${ms.map((m) => msg(m, true)).join('')}</div></details>`).join('')}</div>`
  const notes = topics
    ? [['#t4 .r1', 'Click: opens this topic here. It moved to the top because new messages arrived; the dot clears when you open it.'], ['#t3 .reply', 'Click: pins this topic to the composer.'], ['.pin', 'Click ×: unpins. The assistant picks the topic again.']]
    : [['.pane-switch', 'Click Topics: groups this chat by topic. Click Time: back to this view.']]
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>werk</title><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="mockup.css"></head><body>
<div class="shell"><div class="left"><header><div class="hrow"><div class="crumbs">werk</div></div><div class="hbar"><div class="view-toggle"><button class="active">Map</button><button>Graph</button><button>Diagram</button><button>Board</button><button>Flow</button><button>Measure</button></div></div></header>
<div class="ph"><div class="h"></div>${'<div></div>'.repeat(8)}</div></div><div class="grip"></div>
<aside class="chat"><div class="pane-switch"><div class="view-toggle"><a href="entry.html" class="${topics ? '' : 'active'}">Time</a><a href="thread.html" class="${topics ? 'active' : ''}">Topics${dot}</a></div></div>
<div id="chat-logs">${log}</div>
<div class="bg-line"><i class="pulse"></i><span>running in the background: ${esc(running.join(', '))}</span></div>
<div class="chat-head-row"><div class="chat-state-wrap"><span class="chat-state"><span class="state-text">ready</span></span></div><div class="context-fill"><button class="context-pie" style="--fill:.3"></button></div><select class="model-select"><option>Opus</option></select><select class="model-select"><option>High</option></select></div>
<form class="chat-composer"><div class="context">${topics ? `<span class="pin">Replying in <span class="pt">${chip('t3')}</span><button type="button" aria-label="Unpin">×</button></span>` : ''}</div><textarea id="chat-input" rows="3" placeholder="Ask about the open card. Paste a screenshot. Enter sends."></textarea></form>
<div class="tab-strip"><div class="tab-pinned"><button class="tab-chip assistant active"><span class="tab-status"><i class="tab-dot"></i></span><span class="tab-label">assistant</span><span class="tab-key">⌘1</span></button></div><div id="tab-scroll"><div id="tab-chips"><button class="tab-chip"><span class="tab-status"><i class="tab-dot"></i></span><span class="tab-label">main</span><span class="tab-key">⌘2</span></button></div></div><div class="tab-actions"><button class="tab-add">+</button></div></div></aside></div>
<script>
const q=(s)=>document.querySelector(s), pin=q('.pin')
if(!${topics}) q('.chat-log').scrollTop=1e6
document.querySelectorAll('.reply').forEach(b=>b.onclick=(e)=>{e.preventDefault();document.querySelectorAll('.reply').forEach(x=>x.classList.toggle('on',x===b));q('.pt').innerHTML=q('#'+b.dataset.topic+' .topic-chip').outerHTML;pin.hidden=false;pin.style.display='';q('#chat-input').focus()})
if(pin) pin.querySelector('button').onclick=()=>{pin.style.display='none';document.querySelectorAll('.reply').forEach(x=>x.classList.remove('on'))}
document.querySelectorAll('.sec').forEach(d=>d.ontoggle=()=>{if(d.open&&d.classList.contains('new')){d.classList.remove('new');d.querySelector('.unread')?.remove();q('.pane-switch .unread')?.remove()}})
for(const [s,t] of ${JSON.stringify(notes)}){const r=q(s).getBoundingClientRect(),n=document.createElement('div');n.className='note';n.textContent=t;n.style.top=Math.max(34,r.top+r.height/2)+'px';document.body.append(n)}
</script></body></html>`
}
const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: 1400, height: 900 }, colorScheme: 'dark' })
for (const [n, t] of [['entry', false], ['thread', true]]) {
  writeFileSync(`${D}/${n}.html`, page(t))
  await p.goto(`file://${D}/${n}.html`)
  await p.screenshot({ path: `${D}/${n}.png` })
}
await b.close()
