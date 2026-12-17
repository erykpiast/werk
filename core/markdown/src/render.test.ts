import { describe, expect, test } from 'bun:test'
import { renderInlineMarkdown, renderMarkdown, renderTitle } from './render.ts'

const ids = new Set(['a-b', 'what', 'how:opt0', 'x-y'])
const render = (text: string) => renderMarkdown(text, ids)
const ref = (id: string) => `<a class="ref" href="/map/${encodeURIComponent(id)}"><code>#${id}</code></a>`

describe('links', () => {
  test('a javascript link renders as written text, brackets included', () => {
    const html = render('[x](javascript:alert(1))')
    expect(html).not.toContain('<a')
    expect(html).toContain('[x](javascript:alert(1)')
  })
  test('web, mail, in-site and in-page links render as links', () => {
    expect(render('[w](https://example.com/p?q=1)')).toContain('<a href="https://example.com/p?q=1">w</a>')
    expect(render('[m](mailto:a@b.c)')).toContain('<a href="mailto:a@b.c">m</a>')
    expect(render('[p](/card/x)')).toContain('<a href="/card/x">p</a>')
    expect(render('[h](#top)')).toContain('<a href="#top">h</a>')
  })
  test('a protocol-relative address is not a link', () => {
    expect(render('[x](//evil.example)')).not.toContain('<a')
    expect(render('[x](/\\evil.example)')).not.toContain('<a')
  })
  test('a bare web address links, without its closing full stop', () => {
    expect(render('see https://example.com/a.')).toContain('<a href="https://example.com/a">https://example.com/a</a>.')
  })
  test('text is escaped', () => {
    expect(render('<script>x</script>')).toContain('&lt;script&gt;')
  })
  test('a link label holds no reference and no nested link', () => {
    expect(render('[#a-b](https://e.com)')).toBe('<p><a href="https://e.com">#a-b</a></p>\n')
  })
})

describe('code', () => {
  test('a fence tagged TS renders highlighted in a box with its tag', () => {
    const html = render('```TS\nconst x = 1 // hi\n```')
    expect(html).toContain('class="code-box"')
    expect(html).toContain('<span class="code-tag">TS</span>')
    expect(html).toContain('<span class="tok-kw">const</span>')
    expect(html).toContain('<span class="tok-num">1</span>')
    expect(html).toContain('<span class="tok-com">// hi</span>')
  })
  test('an unknown tag renders plain in the same box', () => {
    const html = render('```zzz\nconst x = 1\n```')
    expect(html).toContain('class="code-box"')
    expect(html).toContain('<span class="code-tag">zzz</span>')
    expect(html).toContain('<code>const x = 1</code>')
    expect(html).not.toContain('tok-')
  })
  test('no tag renders plain, with no label', () => {
    const html = render('```\n<b>&</b>\n```')
    expect(html).toContain('&lt;b&gt;&amp;&lt;/b&gt;')
    expect(html).not.toContain('code-tag')
  })
  test('an unclosed fence runs to the end', () => {
    const html = render('text\n\n```js\nlet a = "s"\nmore')
    expect(html).toContain('<span class="tok-kw">let</span>')
    expect(html).toContain('more')
  })
  test('code keeps its indent and is not reformatted', () => {
    expect(render('~~~\n  a\n\n    b\n~~~')).toContain('<code>  a\n\n    b</code>')
  })
  test('every grammar colours strings, comments and keywords', () => {
    expect(render('```json\n{"a": true, "n": 2.5}\n```')).toContain('tok-kw">true')
    expect(render('```sh\n# c\nif x; then echo "y"; fi\n```')).toContain('tok-kw">if')
    expect(render('```py\ndef f(): return None  # c\n```')).toContain('tok-kw">def')
    expect(render('```SQL\nSELECT 1 FROM t -- c\n```')).toContain('tok-kw">SELECT')
    expect(render('```css\n/* c */ a { color: red !important }\n```')).toContain('tok-com">/* c */')
    expect(render('```yaml\na: "b" # c\n```')).toContain('tok-str">&quot;b&quot;')
    expect(render('```go\nfunc main() {}\n```')).toContain('tok-kw">func')
    expect(render('```rs\nfn x() {}\n```')).toContain('tok-kw">fn')
    expect(render('```js\n/* open')).toContain('tok-com')
    expect(render('```js\n"a\\"b" `t\nu`\n```')).toContain('tok-str')
  })
})

describe('references', () => {
  test('#a-b. links to a-b and leaves the full stop as text', () => {
    expect(render('see #a-b.')).toBe(`<p>see ${ref('a-b')}.</p>\n`)
  })
  test('a bare single word that is an id does not link, and a hashed one does', () => {
    expect(render('what is it')).toBe('<p>what is it</p>\n')
    expect(render('#what')).toBe(`<p>${ref('what')}</p>\n`)
  })
  test('a bare id with a hyphen or a colon links', () => {
    expect(render('a-b and how:opt0')).toBe(`<p>${ref('a-b')} and ${ref('how:opt0')}</p>\n`)
  })
  test('trailing marks drop one at a time', () => {
    expect(render('#a-b.-:_')).toBe(`<p>${ref('a-b')}.-:_</p>\n`)
  })
  test('a whole token links or none of it does', () => {
    expect(render('#a-bc')).toBe('<p>#a-bc</p>\n')
    expect(render('#a-b/c')).toBe('<p>#a-b/c</p>\n')
  })
  test('a reference starts only where a token starts', () => {
    for (const text of ['xa-b', 'u/a-b', '##a-b', '-a-b', ':a-b', '&a-b', '1#a-b']) expect(render(text)).not.toContain('class="ref"')
  })
  test('an unknown id stays text', () => {
    expect(render('#nope-here')).toBe('<p>#nope-here</p>\n')
  })
  test('an id in a heading or a fenced block stays text', () => {
    expect(render('# About #a-b')).toBe('<h1>About #a-b</h1>\n')
    expect(render('```\n#a-b\n```')).not.toContain('class="ref"')
  })
  test('a URL fragment never links', () => {
    expect(render('https://example.com/p#a-b')).not.toContain('class="ref"')
    expect(render('https://example.com#a-b')).not.toContain('class="ref"')
  })
  test('a code span links only when it holds only an id', () => {
    expect(render('`#a-b`')).toBe(`<p>${ref('a-b')}</p>\n`)
    expect(render('`a-b`')).toBe(`<p>${ref('a-b')}</p>\n`)
    expect(render('`what`')).toBe('<p><code>what</code></p>\n')
    expect(render('`werk show #a-b`')).toBe('<p><code>werk show #a-b</code></p>\n')
  })
  test('an unmatched backtick stays text', () => {
    expect(render('a ` b')).toBe('<p>a ` b</p>\n')
  })
})

describe('lists', () => {
  test('a numbered list split by a blank line keeps counting', () => {
    const html = render('1. one\n\n2. two\n\n3. three')
    expect(html.match(/<ol/g)).toHaveLength(1)
    expect(html.match(/<li>/g)).toHaveLength(3)
  })
  test('a list starts at its first number', () => {
    expect(render('3. c\n4. d')).toContain('<ol start="3">')
    expect(render('1. a')).toContain('<ol>')
  })
  test('an indented paragraph belongs to the item above it', () => {
    const html = render('1. one\n\n   more of one\n\n2. two')
    expect(html.match(/<ol/g)).toHaveLength(1)
    expect(html).toContain('<li><p>one</p>\n<p>more of one</p></li>')
  })
  test('an unindented line after a blank line ends the list', () => {
    const html = render('1. one\n2. two\n\nafter\n\n3. three')
    expect(html).toContain('</ol>\n<p>after</p>\n<ol start="3">')
  })
  test('a tight bullet list has no paragraphs, and keeps references and nesting', () => {
    expect(render('- a\n- see #a-b\n  - inner')).toBe(`<ul>\n<li>a</li>\n<li>see ${ref('a-b')}\n<ul>\n<li>inner</li>\n</ul></li>\n</ul>\n`)
  })
  test('a lazy continuation line joins its item, and a heading ends the list', () => {
    expect(render('- a\nlazy\n# H')).toBe('<ul>\n<li>a\nlazy</li>\n</ul>\n<h1>H</h1>\n')
  })
  test('a different list kind starts a new list', () => {
    expect(render('- a\n1. b').match(/<(ul|ol)/g)).toEqual(['<ul', '<ol'])
  })
})

describe('blocks and inline', () => {
  test('headings, rules and quotes', () => {
    expect(render('## T ##')).toBe('<h2>T</h2>\n')
    expect(render('---')).toBe('<hr>\n')
    expect(render('> q #a-b')).toBe(`<blockquote><p>q ${ref('a-b')}</p>\n</blockquote>\n`)
  })
  test('emphasis and escapes', () => {
    expect(render('**b** *i* _u_ snake_case_word')).toBe('<p><strong>b</strong> <em>i</em> <em>u</em> snake_case_word</p>\n')
    expect(render('\\*not\\*')).toBe('<p>*not*</p>\n')
  })
  test('a paragraph ends at a block and at a bullet', () => {
    expect(render('a\n- b')).toBe('<p>a</p>\n<ul>\n<li>b</li>\n</ul>\n')
    expect(render('a\n```\nc\n```').startsWith('<p>a</p>')).toBe(true)
  })
  test('carriage returns and a stray private-use mark are harmless', () => {
    expect(render('a\r\nb\uE000')).toBe('<p>a\nb</p>\n')
  })
  test('an empty text renders nothing', () => {
    expect(render('')).toBe('')
  })
})

test('inline text for a tile shows a link or an image as its text and a reference as #id, with no anchor', () => {
  const html = renderInlineMarkdown('See [the docs](https://x.dev) and ![a logo](/l.png), then #how and `code` and **bold**.', new Set(['how']))
  expect(html).not.toContain('<a')
  expect(html).toContain('the docs')
  expect(html).toContain('a logo')
  expect(html).not.toContain('https://x.dev')
  expect(html).toContain('<code>#how</code>')
  expect(html).toContain('<code>code</code>')
  expect(html).toContain('<strong>bold</strong>')
  expect(renderInlineMarkdown('one\ntwo', new Set())).toBe('one two')
})

test('a title renders a backtick span as code and everything else as escaped text', () => {
  expect(renderTitle('Use `bun test` <now>')).toBe('Use <code>bun test</code> &lt;now&gt;')
  expect(renderTitle('Plain')).toBe('Plain')
  expect(renderTitle('A `a` and `b`')).toBe('A <code>a</code> and <code>b</code>')
  expect(renderTitle('Unclosed `tick')).toBe('Unclosed `tick')
  expect(renderTitle('`` a`b ``')).toBe('<code>a`b</code>')
})
