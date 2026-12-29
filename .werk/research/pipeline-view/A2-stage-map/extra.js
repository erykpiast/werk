const E=/*EXTRA*/;
const SES=Object.fromEntries(E.sessions.map(s=>[s.name,s]));
const nn=n=>String(n).padStart(2,'0');
const tnum=id=>Number(id.split('/')[1]);
const day=at=>`${Number(at.slice(8,10))} Dec ${at.slice(11,19)}`;
const ms2=ms=>ms==null?'':ms<60000?(ms/1000).toFixed(ms<10000?1:0)+' s':Math.floor(ms/60000)+' min '+Math.round(ms%60000/1000)+' s';
const range=a=>{const o=[];for(const n of a){const l=o[o.length-1];if(l&&l[1]===n-1)l[1]=n;else o.push([n,n])}return o.map(([x,y])=>x===y?nn(x):nn(x)+'-'+nn(y)).join(', ')};
const chips=(a,me)=>`<div class="chips">${a.map(n=>`<a href="#ticket/${nn(n)}" class="${n===me?'me':''}" title="${esc(T['v0/'+nn(n)]?.title||'')}">${nn(n)}</a>`).join('')}</div>`;
const STATE_LABEL={waiting:'waiting',running:'running',pass:'passed',fail:'red','not-run':'not run'};

/* ---- planner rows on a ticket view ---- */
const baseTS=TS0;
TS=function(t){const o=baseTS(t),n=tnum(t.id);
 const w=E.sessions.filter(s=>s.step==='plan.bodies'&&s.wrote.includes(n));
 if(w.length){o['plan.spec']=['done',''];o['plan.outline']=['done',''];o['plan.bodies']=['done',w.length>1?w.length+' writers':w[0].name.replace('body-writer-','writer ')];
  const f=E.sessions.filter(s=>s.step==='plan.review').flatMap(s=>(s.findings||[]).filter(x=>x.tickets?.includes(n))).length;o['plan.review']=['done',f?f+' found':'none']}
 return o};

/* ---- plan content: sessions on a time line ---- */
function gantt(){const a=+new Date(D.plan.startedAt),W=+new Date(D.plan.endedAt)-a;
 return`<div class="box"><h3>30 sessions, 02:22 to 02:49. Click a row for its stats, log and tickets.</h3>${E.sessions.map(x=>`<div class="g" data-session="${x.name}"><span>${x.name}</span><span class="tr"><i style="position:absolute;left:${(+new Date(x.startedAt)-a)/W*100}%;width:${x.ms/W*100}%;border-radius:2px;background:var(--decided);min-width:2px"></i></span><span>${ms2(x.ms)}</span><span class="st">${x.wrote.length?range(x.wrote):x.step==='plan.outline'?'01-127':x.step==='plan.review'?(x.findings?.length||0)+' findings':''}</span></div>`).join('')}</div>`}

/* ---- right drawer ---- */
const rd=()=>document.getElementById('rd'),bd=()=>document.getElementById('bd');
function closeD(){rd().hidden=true;bd().hidden=true;document.body.classList.remove('bd-open');document.querySelectorAll('[data-test].on,.g.on').forEach(e=>e.classList.remove('on'))}
function rdShow(title,state,back,body){bd().hidden=true;document.body.classList.remove('bd-open');const r=rd();r.hidden=false;
 r.innerHTML=`<div class="dh">${back||''}<h2>${m(state)}${title}</h2><button class="x" data-close title="Close (Esc)">×</button></div><div class="db">${body}</div>`;r.querySelector('.db').scrollTop=0}
function openSession(name){const s=SES[name];if(!s)return;const me=R.t?tnum(R.t.id):undefined,k=s.tokens||{};
 const many=E.sessions.filter(x=>x.step===s.step).length>1;
 let tk;
 if(s.step==='plan.spec')tk=`<p class="note">No ticket link. This writer writes the spec, before any ticket exists. <a href="../../../specs/v0.md" target="_blank">Open the spec</a></p>`;
 else if(s.step==='plan.outline')tk=`<p class="note">127 tickets in the outline. Source: the last message of the session. The plan folder keeps no outline file.</p>${chips(D.tickets.map(t=>tnum(t.id)).filter(n=>n<=127).sort((a,b)=>a-b),me)}`;
 else if(s.step==='plan.review'){const f=[...(s.findings||[])];if(me)f.sort((a,b)=>b.tickets.includes(me)-a.tickets.includes(me));const all=[...new Set(f.flatMap(x=>x.tickets||[]))].sort((a,b)=>a-b);
  tk=`<p class="note">${f.length} findings on ${all.length} tickets. Source: the answer of the session. The reviewer writes no ticket.</p>${chips(all,me)}<h4>Findings</h4>${f.map(x=>`<div class="find">${chips(x.tickets||[],me)}<div>${esc(x.finding)}</div></div>`).join('')}`}
 else tk=s.wrote.length?`<p class="note">${s.rewrite?'Wrote again after the review':'Wrote the body of'}: ${s.wrote.length} ticket${s.wrote.length>1?'s':''}. Source: ${s.scripted?'the scripts that the session ran':'the file writes in the log'}.</p>${chips(s.wrote,me)}`:'<p class="note">The log records no ticket write.</p>';
 rdShow(`${s.name}${s.rewrite?' <span class="st">rewrite after review</span>':''}`,s.result==='ok'?'done':'red',many?`<button class="back" data-group="${s.step}">‹ all</button>`:'',
 `<div class="kv"><span>Start</span><div>${day(s.startedAt)} UTC</div><span>End</span><div>${day(s.endedAt)} UTC</div><span>Duration</span><div>${ms2(s.ms)}</div><span>Cost</span><div>$${s.costUsd.toFixed(2)}</div><span>Tokens</span><div>${[['input',k.input],['output',k.output],['cache read',k.cacheRead],['cache write',k.cacheWrite]].map(([a,v])=>`${a} ${(v??0).toLocaleString('en-US')}`).join('<br>')}</div><span>Turns</span><div>${s.turns}</div><span>Model</span><div>${s.model||'not recorded'}</div><span>Result</span><div>${s.result}</div></div>
 <p class="note">The record holds the end and the duration. The start is the end minus the duration.</p>
 <h4>Tickets</h4>${tk}
 <h4>Log</h4><div class="log">${s.log.map(([at,x])=>`<div><span>${at?at.slice(11,19):''}</span><span>${esc(x)}</span></div>`).join('')}</div>
 ${s.step==='plan.review'?'':`<h4>Last message</h4><div class="log" style="white-space:pre-wrap">${esc(s.final)}</div>`}
 <p class="note">Log file: <code>${s.file}</code></p>`)}
function openGroup(step){const me=R.t?tnum(R.t.id):undefined;
 let l=E.sessions.filter(s=>s.step===step);
 if(me&&step==='plan.bodies')l=l.filter(s=>s.wrote.includes(me));
 if(l.length===1)return openSession(l[0].name);
 if(l.length){const sum=l.reduce((a,s)=>a+s.costUsd,0),a=l.map(s=>s.startedAt).sort()[0],z=l.map(s=>s.endedAt).sort().pop();
  return rdShow(S[step][0],'done','',`<div class="kv"><span>Sessions</span><div>${l.length}</div><span>Start</span><div>${day(a)} UTC</div><span>End</span><div>${day(z)} UTC</div><span>Wall time</span><div>${ms2(Date.parse(z)-Date.parse(a))}</div><span>Cost</span><div>$${sum.toFixed(2)}</div></div><h4>Sessions</h4><table class="ses"><tr><th>Session<th>Start<th>End<th>Time<th>Cost<th>${step==='plan.review'?'Findings':'Tickets'}</tr>${l.map(s=>`<tr data-session="${s.name}"><td>${s.name}${s.rewrite?' <span class="st">rewrite</span>':''}<td>${s.startedAt.slice(11,19)}<td>${s.endedAt.slice(11,19)}<td>${ms2(s.ms)}<td>$${s.costUsd.toFixed(2)}<td>${step==='plan.review'?(s.findings?.length||0):range(s.wrote)}</tr>`).join('')}</table>`)}
 if(step==='plan.checks')return rdShow(S[step][0],'done','',`<p class="note">A program step. It has no agent session and no log of its own.</p><div class="kv"><span>Tickets on the board</span><div>${day(D.plan.endedAt)} UTC</div></div><h4>Tickets</h4>${chips(D.tickets.map(t=>tnum(t.id)).filter(n=>me?n===me:n<=127).sort((a,b)=>a-b),me)}`);
 if(step==='plan.cards')return rdShow(S[step][0],'done','',`<p class="note">A program step. It proposed ${E.planCards.length} cards from the spec writer's decisions.</p>${E.planCards.map(c=>`<div class="find"><code>#${esc(c.id)}</code><div>${esc(c.title)}</div></div>`).join('')}`);
 return rdShow(S[step][0],'off','',`<p class="note">${esc(S[step][2])} There is no record.</p>`)}

/* ---- bottom drawer: one held-out test (the split of web/plan-heldout.js) ---- */
function openTest(id){const h=HO[id];if(!h)return;const x=E.tests[id]||{},mine=D.heldout.filter(s=>s.ticket===h.ticket),num=h.ticket.split('/')[1];
 rd().hidden=true;const b=bd(),was=b.querySelector('.ho-list')?.scrollTop;b.hidden=false;document.body.classList.add('bd-open');
 const file=f=>`${E.evidence}/${id}/${f}`,others=(x.files||[]).filter(f=>f!=='output.txt');
 b.innerHTML=`<div class="dh"><h2><a href="#ticket/${num}">${h.ticket}</a></h2><span>${esc(T[h.ticket]?.title||'')}</span><span class="st">final held-out run 2 at the snapshot</span><button class="x" data-close title="Close (Esc)">×</button></div>
 <div class="ho-split"><div class="ho-list"><div class="ho-sub">${mine.length} steps of ${h.ticket}</div>${mine.map(s=>`<button type="button" class="ho-row${s.id===id?' on':''}" data-test="${s.id}"><i class="ho-dot ${s.state}"></i><span class="ho-id">${s.id}</span><span class="ho-title">${esc(s.title)}</span><span class="ho-state ${s.state}">${STATE_LABEL[s.state]}</span></button>`).join('')}</div>
 <div class="ho-detail"><div class="ho-dhead"><span class="ho-id">${id}</span> <b>${esc(h.title)}</b> <span class="ho-state ${h.state}">${STATE_LABEL[h.state]}</span>${x.ms!==undefined&&x.ms!==null?` <span class="st">${(x.ms/1000).toFixed(1)} s</span>`:''}</div>
 <h5>Scenario</h5><pre class="ho-pre">${esc(x.text||'')}</pre>
 <h5>Output${x.out?` <a href="${file('output.txt')}" target="_blank">whole output</a>`:''}</h5><pre class="ho-pre">${x.out?esc(x.out):h.state==='waiting'||h.state==='running'?'The test has not ended.':'No output was kept.'}</pre>
 ${others.length?`<h5>Files</h5><ul class="ho-files">${others.map(f=>`<li><a href="${file(f)}" target="_blank">${esc(f)}</a></li>`).join('')}</ul>`:''}</div></div>`;
 if(was)b.querySelector('.ho-list').scrollTop=was;
 document.querySelectorAll('main [data-test]').forEach(e=>e.classList.toggle('on',e.dataset.test===id))}

/* ---- grouped held-out grid, as the Held-out tab of the app draws it ---- */
function tiles(){const l=D.heldout.filter(h=>['running','fail','not-run'].includes(h.state)).sort((a,b)=>(b.state==='running')-(a.state==='running'));
 const ids=[...new Set(D.heldout.map(s=>s.ticket))],all=D.heldout.length,ended=cnt('pass')+cnt('fail'),pct=n=>100*n/all;
 const grid=ids.map(t=>{const mine=D.heldout.filter(s=>s.ticket===t),red=mine.filter(s=>s.state==='fail').length;
  return`<div class="ho-tile" data-tk="${t}" title="${esc(t+' '+(T[t]?.title||''))}" role="button"><span class="ho-tid">${t.split('/').pop()}</span>${red?`<span class="ho-red">${red}×</span>`:''}<span class="ho-dots">${mine.map(s=>`<i class="ho-dot ${s.state}" data-test="${s.id}" title="${esc(s.id+' '+STATE_LABEL[s.state]+': '+s.title)}"></i>`).join('')}</span></div>`}).join('');
 return`<div class="two"><div class="box"><h3>Running and red now</h3><div>${l.map(h=>li(h)).join('')}</div></div><div class="box"><div class="ho-head"><span><b class="ho-redtxt">${cnt('fail')} red</b> · ${cnt('pass')} passed · ${cnt('not-run')} not run · ${ended} of ${all} ended · ${cnt('running')} running · ${cnt('waiting')} waiting</span></div><div class="ho-bar"><i class="pass" style="width:${pct(cnt('pass'))}%"></i><i class="fail" style="width:${pct(cnt('fail'))}%"></i><i class="not-run" style="width:${pct(cnt('not-run'))}%"></i><i class="running" style="width:${pct(cnt('running'))}%"></i></div><div class="ho-grid">${grid}</div></div></div>`}

/* ---- clicks and addresses ---- */
const firstOf=t=>{const l=D.heldout.filter(s=>s.ticket===t);return(l.find(s=>s.state==='fail')||l.find(s=>s.state==='running')||l[0]).id};
document.addEventListener('click',e=>{const q=s=>e.target.closest(s);
 if(q('a'))return;
 if(q('[data-close]'))return closeD();
 if(q('[data-test]'))return openTest(q('[data-test]').dataset.test);
 if(q('[data-tk]'))return openTest(firstOf(q('[data-tk]').dataset.tk));
 if(q('[data-session]'))return openSession(q('[data-session]').dataset.session);
 if(q('[data-group]'))return openGroup(q('[data-group]').dataset.group);
 const x=q('[data-step],[data-stage],[data-pass]');if(!x)return;
 closeD();
 if(x.dataset.pass){pass=+x.dataset.pass;if(!sel.startsWith('build'))sel='build'}else sel=x.dataset.step||x.dataset.stage;
 draw();
 if(x.dataset.step?.startsWith('plan.'))openGroup(x.dataset.step)});
addEventListener('keydown',e=>{if(e.key==='Escape')closeD()});
/* index.html#plan/session/body-writer-1, #plan/group/plan.bodies, #plan/test/55.1, #ticket/55/test/55.1 */
function go(){const p=location.hash.slice(1).split('/');closeD();
 const at=p[0]==='ticket'?2:1,kind=p[at],arg=p[at+1];
 if(['session','group','test'].includes(kind)){history.replaceState(null,'','#'+p.slice(0,at).concat(kind==='test'?(p[0]==='plan'?['val']:['val.run']):['plan']).join('/'));route();
  ({session:openSession,group:openGroup,test:openTest})[kind](arg);history.replaceState(null,'','#'+p.join('/'))}
 else route()}
addEventListener('hashchange',go);go();
