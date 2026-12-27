# Writes data.json for the mockup kit: every research document, with its real writer run.
import json,glob,os,re,datetime
repo='/Users/eryk.napierala/conductor/workspaces/werk/iqaluit'
root='/Users/eryk.napierala/.claude/projects/-Users-eryk-napierala-conductor-workspaces-werk-iqaluit'
res=repo+'/.werk/research'
writers={}
for f in glob.glob(root+'/**/*.jsonl',recursive=True):
    for line in open(f,errors='replace'):
        if '.werk/research/' not in line: continue
        try: e=json.loads(line)
        except: continue
        c=(e.get('message') or {}).get('content')
        if not isinstance(c,list): continue
        for b in c:
            if not isinstance(b,dict) or b.get('type')!='tool_use': continue
            i=b.get('input') or {}; hits=[]
            if b.get('name') in('Write','Edit') and '.werk/research/' in i.get('file_path',''):
                hits=[i['file_path'].split('.werk/research/')[1]]
            elif b.get('name')=='Bash':
                hits=re.findall(r'(?:>>?\s*|tee\s+(?:-a\s+)?)[\'"]?[\w./-]*\.werk/research/([\w./-]+\.md)',i.get('command',''))
            for h in hits:
                old=writers.get(h)
                if not old or (e.get('timestamp') or '')<old[0]: writers[h]=(e.get('timestamp') or '',f)
docs=[]
for p in glob.glob(res+'/*.md'):
    name=os.path.basename(p); t=open(p).read()
    title=next((l[2:].strip() for l in t.split('\n') if l.startswith('# ')),name)
    topic=run=agent=None
    w=writers.get(name)
    if w and w[1].endswith('.jsonl'):
        m=w[1][:-6]+'.meta.json'
        if os.path.exists(m):
            meta=json.load(open(m)); d=meta.get('description',''); agent=meta.get('agentType')
            mm=re.match(r'\[(t\d+)\]\s*(.*)',d)
            topic,run=(mm.group(1),mm.group(2)) if mm else (None,d)
    st=os.stat(p)
    docs.append(dict(path='.werk/research/'+name,name=name,title=title,topic=topic,run=run,agent=agent,
        at=datetime.datetime.fromtimestamp(st.st_mtime).strftime('%d %b %H:%M'),mtime=st.st_mtime,words=len(t.split()),
        cards=sorted(set(re.findall(r'#([a-z]+(?:-[a-z0-9]+)+)',t)))[:8],text=t))
docs.sort(key=lambda d:-d['mtime'])
json.dump(docs,open(repo+'/.context/doc-viewer-kit/data.json','w'))
slugs={}
for l in open(repo+'/.werk/conversations/assistant/chat.jsonl'):
    for tid,slug in re.findall(r'^\[(t\d+) ([\w-]+)\]',json.loads(l).get('text') or '',re.M): slugs[tid]=slug
json.dump(slugs,open(repo+'/.context/doc-viewer-kit/topics.json','w'))
print(len(docs),sum(bool(d['run']) for d in docs),sum(bool(d['topic']) for d in docs),slugs)
