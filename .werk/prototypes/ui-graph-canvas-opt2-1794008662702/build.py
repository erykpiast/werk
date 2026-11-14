import json, sys
d = json.load(open('graph.json'))
keep = ('id','kind','title','text','why','body','why_not','status','who','proposed')
slim = {
  'nodes': [{k: n[k] for k in keep if k in n and n[k] is not None} for n in d['nodes']],
  'edges': [{'from': e['from'], 'to': e['to'], 'type': e['type']} for e in d['edges']],
  'ghostEdges': [{'from': e['from'], 'to': e['to'], 'type': e['type']} for e in d.get('ghostEdges', [])],
  'stale': d.get('stale', []), 'postponed': d.get('postponed', []), 'postponedOrigins': d.get('postponedOrigins', []),
}
s = json.dumps(slim, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
open('index.html', 'w').write(open('template.html').read().replace('__DATA__', s))
