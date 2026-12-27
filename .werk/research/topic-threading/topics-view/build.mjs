import {readFileSync,writeFileSync} from 'node:fs'
const R='/Users/eryk.napierala/conductor/workspaces/werk/iqaluit/'
const S=JSON.parse(readFileSync(R+'.werk/research/topic-threading/sample.json','utf8'))
const T=Object.fromEntries(S.topics.map(t=>[t.id,t]))
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;')
const chip=(id,x='')=>`<button type="button" class="topic-chip ${T[id].colour}" data-topic="${id}">${id} ${T[id].slug}${x}</button>`
const note=s=>`<span class="note">${s}</span>`
const msg=(m,c,n='')=>{const k=c?chip(m.topic)+n:'',t=esc(m.text)
 if(m.from==='you')return `<div class="msg you"><div class="txt raw">${t}</div></div>`
 if(m.from==='late')return `<div class="msg system late">${k}<div class="txt">◀ ${t}</div></div>`
 if(m.from==='tool')return `<details class="tool-group"><summary><span class="sum-text">${t}</span></summary></details>`
 return `<div class="msg agent">${k}<div class="txt">${t}</div></div>`}
function page(th){
 const all=th?[...S.messagesInTimeOrder,...S.arrivesWhileAThreadIsOpen]:S.messagesInTimeOrder
 const noted=all.findIndex(m=>m.at==='18:17'&&m.from==='agent')
 const run=S.topics.flatMap(t=>t.running)
 const views=['Map','Graph','Diagram','Board','Flow','Measure','Topics'].map(v=>`<button type="button" data-view="${v.toLowerCase()}"${v===(th?'Topics':'Map')?' class="active"':''}>${v}${v==='Topics'?'<i class="un"></i>':''}</button>`).join('')
 const f=S.filesAndRequestsOfT3
 const order=[...S.topics].map(t=>t.id==='t4'?{...t,last:'19:24',unread:t.unread+2}:t).sort((a,b)=>b.last.localeCompare(a.last))
 const list=order.map(t=>`<div role="button" class="tl-row${t.id==='t3'?' sel':''}${t.id==='t4'?' fresh':''}"><div class="tl-top">${chip(t.id)}<time>${t.last}</time>${t.unread?`<span class="unread">${t.unread}</span>`:''}</div>${t.id==='t4'?`<div class="tl-sub">${esc(S.arrivesWhileAThreadIsOpen[1].text)}</div>`:''}${t.running.map(r=>`<div class="tl-run">${esc(r.replace(/^\[t\d\] /,''))}</div>`).join('')}</div>`).join('')
 const mine=all.filter(m=>m.topic==='t3')
 const main=th?`<main class="topics"><nav class="tl">${list}${note('Click a topic: shows its thread here and marks it read')}</nav>
<section class="tt"><div class="tt-head">${chip('t3')}<span>${mine.length} messages, 03:51 to 18:17</span></div><div class="tt-log">${mine.map(m=>`<div class="tt-row"><time>${m.at}</time>${msg(m,false)}</div>`).join('')}</div></section>
<aside class="ts"><section><h4>Research files</h4>${f.files.map(x=>`<a href="#">${x.split('/').pop()}</a>`).join('')}${note('Click a file: opens it')}</section>
<section><h4>Subagent runs</h4>${f.subagents.map(x=>`<p>${esc(x.replace(' (done)',''))} <small>done</small></p>`).join('')}</section>
<section><h4>Map requests</h4><p class="none">None from this topic</p></section></aside></main>`
 :`<main><div class="ph"><i class="h"></i><i class="l"></i>${'<i></i>'.repeat(6)}<i class="l"></i>${'<i></i>'.repeat(3)}</div></main>`
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>werk</title><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="mockup.css"></head><body class="${th?'view-topics':'view-map'}"><div class="shell"><div class="left"><header>
<div class="hrow"><div class="project"><button type="button" class="project-btn">werk <span class="pj-caret">▾</span></button></div><div class="crumbs"></div></div>
<div class="hbar"><div class="counts"></div><div class="view-toggle">${views}${th?'':note('Click: opens the Topics view here')}</div><input id="jump" type="search" placeholder="jump to a card…"><span class="live on">live</span></div></header>${main}</div>
<div class="grip"></div><aside class="chat"><div id="chat-logs"><div class="chat-log">${all.map((m,i)=>msg(m,true,i===noted&&!th?note('Click a pill: opens this topic in the Topics view'):'')).join('')}</div></div>
<div class="bg-line"><i class="pulse"></i><span>running in the background: ${esc(run.join(", "))}</span></div>
<div class="chat-head-row"><div class="chat-state-wrap"><span class="chat-state"><span class="state-text">ready</span></span></div><select class="model-select"><option>Opus</option></select><select class="model-select"><option>High</option></select></div>
<form class="chat-composer"><div class="context">${th?chip('t3','<b>×</b>')+note('Click ×: the next message has no fixed topic'):''}</div><textarea id="chat-input" rows="3" placeholder="${th?'Message about t3 overnight-watch. Enter sends.':'Ask about the open card. Paste a screenshot. Enter sends.'}"></textarea></form>
<div class="tab-strip"><div class="tab-pinned"><button type="button" class="tab-chip assistant active"><span class="tab-status"><i class="tab-dot"></i></span><span class="tab-label">assistant</span><span class="tab-key">⌘1</span></button></div><div id="tab-scroll"><div id="tab-chips"><button type="button" class="tab-chip"><span class="tab-status"><i class="tab-dot"></i></span><span class="tab-label">main</span><span class="tab-key">⌘2</span></button></div></div><div class="tab-actions"><button type="button" class="tab-add">+</button></div></div></aside></div>
<script>const l=document.querySelector('.chat-log');l.scrollTop=l.scrollHeight
document.querySelector('.chat-composer').onsubmit=e=>e.preventDefault()
document.querySelector('.context b')?.addEventListener('click',e=>{e.stopPropagation();e.target.closest('.context').innerHTML=''})
document.querySelector('[data-view=topics]').onclick=()=>location='thread.html'
document.querySelector('[data-view=map]').onclick=()=>location='entry.html'
document.querySelectorAll('.chat-log [data-topic=t3]').forEach(b=>b.onclick=()=>location='thread.html')</script></body></html>`}
writeFileSync('entry.html',page(false));writeFileSync('thread.html',page(true))
