# Writes index.html: the app's own style sheet and ticket view renderers, then the A3 code.
# Run: python3 build.py   (after bun snapshot.mjs wrote data.js)
import pathlib, re
here = pathlib.Path(__file__).resolve().parent
web = here.parents[3] / 'web'

def module(name, file):
    src = (web / file).read_text()
    src = re.sub(r'^import .*$', '', src, flags=re.M)
    names = re.findall(r'^export (?:async )?(?:function|const|let) (\w+)', src, flags=re.M)
    src = re.sub(r'^export ', '', src, flags=re.M)
    return f'const {name} = (() => {{\n{src}\nreturn {{ {", ".join(names)} }}\n}})()'

css = (web / 'style.css').read_text() + '\n' + (here / 'a3.css').read_text()
js = '\n'.join([module('MD', 'md.js'), module('TV', 'ticket-view.js'), module('LINES', 'ticket-lines.js'), (here / 'app.js').read_text()])
js = js.replace('</script', '<\\/script')
page = ('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>werk - run v0 (A3 mockup)</title>'
        f'<style>{css}</style></head><body><header id="hdr"></header>'
        '<div id="app" class="ticket-drawer"><div id="top"></div><div id="drawer" hidden></div><div id="below"></div></div>'
        f'<script src="data.js"></script><script>{js}</script></body></html>')
(here / 'index.html').write_text(page)
print('index.html', len(page))
