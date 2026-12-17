// Syntax colour for fenced code (#ui-render). A small tokenizer per grammar: comments, strings, numbers and keywords.
// It never reformats: the output holds the input's characters, escaped, in the same order.

interface Grammar {
  line: string[]
  block?: [string, string]
  quotes: string
  keywords: Set<string>
  /** Keywords match in any letter case. */
  fold?: boolean
}

const words = (text: string) => new Set(text.split(/\s+/).filter(Boolean))

const JS = words(
  'abstract as async await break case catch class const continue debugger declare default delete do else enum export extends false finally for from function if implements import in instanceof interface let new null of private protected public readonly return satisfies static super switch this throw true try type typeof undefined var void while with yield',
)

const GRAMMARS: Record<string, Grammar> = {
  typescript: { line: ['//'], block: ['/*', '*/'], quotes: '\'"`', keywords: JS },
  json: { line: [], quotes: '"', keywords: words('true false null') },
  bash: {
    line: ['#'],
    quotes: '\'"',
    keywords: words('if then else elif fi for while until do done case esac in function select export local return exit cd echo set unset source'),
  },
  python: {
    line: ['#'],
    quotes: '\'"',
    keywords: words(
      'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield',
    ),
  },
  sql: {
    line: ['--'],
    block: ['/*', '*/'],
    quotes: '\'"',
    fold: true,
    keywords: words(
      'select from where and or not insert into values update set delete create table drop alter join left right inner outer on group by order having limit offset as distinct union null is in like between exists case when then else end primary key foreign references index',
    ),
  },
  css: { line: [], block: ['/*', '*/'], quotes: '\'"', keywords: words('important') },
  yaml: { line: ['#'], quotes: '\'"', keywords: words('true false null yes no') },
  go: {
    line: ['//'],
    block: ['/*', '*/'],
    quotes: '"`\'',
    keywords: words(
      'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var nil true false',
    ),
  },
  rust: {
    line: ['//'],
    block: ['/*', '*/'],
    quotes: '"\'',
    keywords: words(
      'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while',
    ),
  },
}

const ALIASES: Record<string, string> = {
  typescript: 'typescript',
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  javascript: 'typescript',
  js: 'typescript',
  jsx: 'typescript',
  mjs: 'typescript',
  cjs: 'typescript',
  node: 'typescript',
  json: 'json',
  jsonc: 'json',
  json5: 'json',
  bash: 'bash',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  console: 'bash',
  shellsession: 'bash',
  python: 'python',
  py: 'python',
  python3: 'python',
  sql: 'sql',
  postgresql: 'sql',
  postgres: 'sql',
  mysql: 'sql',
  sqlite: 'sql',
  css: 'css',
  yaml: 'yaml',
  yml: 'yaml',
  go: 'go',
  golang: 'go',
  rust: 'rust',
  rs: 'rust',
}

/** The grammar that a fence tag names, in any letter case, or undefined when the highlighter has none. */
export function languageFor(tag: string): string | undefined {
  const name = tag.trim().toLowerCase()
  return Object.hasOwn(ALIASES, name) ? ALIASES[name] : undefined
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const span = (kind: string, text: string) => `<span class="tok-${kind}">${escapeHtml(text)}</span>`

/** The code as escaped HTML, coloured when the tag names a grammar and plain otherwise. */
export function highlight(code: string, tag: string): string {
  const name = languageFor(tag)
  const grammar = name ? GRAMMARS[name] : undefined
  if (!grammar) return escapeHtml(code)
  let out = ''
  let i = 0
  while (i < code.length) {
    const rest = code.slice(i)
    const lineStart = grammar.line.find((marker) => rest.startsWith(marker))
    if (lineStart) {
      const end = code.indexOf('\n', i)
      const stop = end < 0 ? code.length : end
      out += span('com', code.slice(i, stop))
      i = stop
      continue
    }
    if (grammar.block && rest.startsWith(grammar.block[0])) {
      const end = code.indexOf(grammar.block[1], i + grammar.block[0].length)
      const stop = end < 0 ? code.length : end + grammar.block[1].length
      out += span('com', code.slice(i, stop))
      i = stop
      continue
    }
    const ch = code.charAt(i)
    if (grammar.quotes.includes(ch)) {
      let j = i + 1
      while (j < code.length && code.charAt(j) !== ch && (ch === '`' || code.charAt(j) !== '\n')) j += code.charAt(j) === '\\' ? 2 : 1
      const stop = Math.min(code.length, j + 1)
      out += span('str', code.slice(i, stop))
      i = stop
      continue
    }
    const number = /^\d[\d_]*(\.\d+)?([eE][+-]?\d+)?/.exec(rest)
    if (number && !/[\w$]/.test(code.charAt(i - 1))) {
      out += span('num', number[0])
      i += number[0].length
      continue
    }
    const word = /^[A-Za-z_$][\w$]*/.exec(rest)
    if (word) {
      const text = word[0]
      out += grammar.keywords.has(grammar.fold ? text.toLowerCase() : text) ? span('kw', text) : escapeHtml(text)
      i += text.length
      continue
    }
    out += escapeHtml(ch)
    i += 1
  }
  return out
}
