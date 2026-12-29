# Makes index.html: template.html (option A, unchanged) plus the changes of the second version.
import pathlib, re
d = pathlib.Path(__file__).parent
root = d.parents[3]
t = (d / 'template.html').read_text()

def sub(old, new, count=1):
    global t
    assert t.count(old) >= 1, old
    t = t.replace(old, new, count)

css = (d / 'extra.css').read_text()
# The held-out rules of the app, taken as they are.
ho = '\n'.join(l for l in (root / 'web' / 'style.css').read_text().splitlines() if l.startswith('.ho-'))
sub('</style>', ho + '\n' + css + '</style>')
sub('</style></head><body>', '</style></head><body><aside id="rd" hidden></aside><aside id="bd" hidden></aside>')

# Wider rows need a new geometry of the map.
i, j = t.index('const N=['), t.index('const T=Object.fromEntries')
n = t[i:j]
for a, b in [("'Plan',0,184", "'Plan',0,186"), ("'Build + Merge',202,520", "'Build + Merge',200,536"), ("'Final held-out run',740,196", "'Final held-out run',750,192"),
             ("'Validator',954,160", "'Validator',956,170"), ("'Decision review',1132,172", "'Decision review',1140,180"), ("'G2',1322,100", "'G2',1334,96"), ("'G3',1440,100", "'G3',1444,96")]:
    assert a in n, a
    n = n.replace(a, b)
t = t[:i] + n + t[j:]
sub('const BH=272', 'const BH=318')
sub('left:800px;top:176px;width:262px;height:112px', 'left:780px;top:196px;width:320px;height:130px')
sub('height="372"', 'height="412"')
sub('M${x1} 18H${x2-2}', 'M${x1} 19H${x2-2}')
sub('M1034 70V174', 'M1041 74V194')
sub('M930 288V348H250V275', 'M940 328V392H265V320')
sub('M640 272V310H320V275', 'M660 318V356H340V320')
sub('left:345px;top:301px', 'left:366px;top:347px')
sub('left:290px;top:339px', 'left:300px;top:383px')

# Correct states: 398 ended and 2 running; the decision review has not started.
sub("const ran=600-cnt('waiting');", "const ran=cnt('pass')+cnt('fail');")
sub("'end.collect':['done',D.decisions.total]", "'end.collect':['waiting',D.decisions.total]")
sub("o['end.collect']=['done',t.decisions]", "o['end.collect']=['waiting',t.decisions]")
sub("'Final held-out run 2 is running'", "'Snapshot of 29 Dec 16:56 UTC: final held-out run 2 is running, 398 of 600 steps ended, 2 running'")

# Hooks for the new code.
sub('function TS(t){', 'function TS0(t){')
sub('const agg=a=>', 'let TS=TS0;const agg=a=>')
sub("const li=(h,r)=>`<div class=\"li\">", "const li=(h,r)=>`<div class=\"li\" ${HO[h.id]?`data-test=\"${h.id}\"`:''}>")
for name in ['function gantt(){', 'function tiles(){']:
    i = t.index(name)
    t = t[:i] + t[t.index('\n', i) + 1:]
i = t.index("document.addEventListener('click'")
j = t.index('</script>')
t = t[:i] + (d / 'extra.js').read_text() + t[j:]
# TS0 is a declaration, so TS0 exists before this line runs.

data = lambda f: (d / f).read_text().replace('<', '\\u003c')
sub('/*DATA*/', data('snapshot.json'))
sub('/*EXTRA*/', data('extra.json'))
(d / 'index.html').write_text(t)
print('index.html', len(t))
