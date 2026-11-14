import json
d = json.load(open('graph.json'))
keep = ('id', 'kind', 'title', 'why', 'body', 'why_not', 'status', 'proposed')
# The canvas draws cards and the focused card's options; sources and excerpts are not on it.
nodes = [n for n in d['nodes'] if n['kind'] in ('card', 'option')]
ids = {n['id'] for n in nodes}
slim = {
  'nodes': [{k: n[k] for k in keep if k in n and n[k] not in (None, '')} for n in nodes],
  'edges': [{'from': e['from'], 'to': e['to'], 'type': e['type']}
            for e in d['edges'] + d.get('ghostEdges', [])
            if e['type'] in ('refines', 'depends_on', 'alternative_to') and e['from'] in ids and e['to'] in ids],
  'stale': d.get('stale', []), 'postponed': d.get('postponed', []) + d.get('postponedOrigins', []),
}
s = json.dumps(slim, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
md = open('md.js').read().replace('</', '<\\/')
html = open('template.html').read().replace('__DATA__', s).replace('/*__MD__*/', md)
open('index.html', 'w').write(html)
