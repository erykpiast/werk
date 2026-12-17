// The Markdown renderer for card text and chat text (#ui-render, #ui-reflink, #chat-render-in-page).
// It is a pure function of the text and the ids the map can open: it reads no global state and makes no request,
// so the server and the page render the same text the same way.
import { escapeHtml, highlight, languageFor } from './highlight.ts'

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)[^`]*$/
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/
const RULE = /^ {0,3}([-*_])(?: *\1){2,} *$/
const QUOTE = /^ {0,3}> ?(.*)$/
const MARKER = /^( {0,3})([-*+]|\d{1,9}[.)])( +|$)(.*)$/

const ID_RUN = /^[A-Za-z0-9_:.-]+/
const ID_START = /[A-Za-z0-9_]/
/** A character before a possible reference that means the reference is inside a longer token. */
const TOKEN_BEFORE = /[\w/#\-:&]/
const TRAILING = new Set(['.', ':', '_', '-'])

interface Context {
  ids: ReadonlySet<string>
  /** A reference reads as `#id` in code style and nothing links: the text sits inside a link of its own. */
  plain?: boolean
}

const cardHref = (id: string) => `/map/${encodeURIComponent(id)}`

/** A Markdown link target becomes a link only for a web, mail, in-site path or in-page address. */
function safeHref(url: string): boolean {
  if (/^(https?:\/\/|mailto:)\S/i.test(url)) return true
  if (url.startsWith('#')) return true
  return url.startsWith('/') && !/^\/[/\\]/.test(url)
}

function idLink(id: string, ctx: Context): string {
  if (ctx.plain) return `<code>#${escapeHtml(id)}</code>`
  return `<a class="ref" href="${escapeHtml(cardHref(id))}"><code>#${escapeHtml(id)}</code></a>`
}

/** Whether a written id, with or without its #, names a card that the map can open. */
function openable(id: string, hashed: boolean, ctx: Context): boolean {
  if (!ctx.ids.has(id)) return false
  return hashed || /[-:]/.test(id)
}

/** The reference that starts at `at`: its id and how many characters it spans, or undefined when it is plain text. */
function referenceAt(text: string, at: number, ctx: Context): { id: string; length: number } | undefined {
  const before = text.charAt(at - 1)
  if (at > 0 && TOKEN_BEFORE.test(before)) return undefined
  const hashed = text.charAt(at) === '#'
  const start = hashed ? at + 1 : at
  if (!ID_START.test(text.charAt(start))) return undefined
  const run = ID_RUN.exec(text.slice(start))?.[0] ?? ''
  if (text.charAt(start + run.length) === '/') return undefined
  let candidate = run
  while (candidate) {
    if (openable(candidate, hashed, ctx)) return { id: candidate, length: candidate.length + (hashed ? 1 : 0) }
    if (!TRAILING.has(candidate.slice(-1))) return undefined
    candidate = candidate.slice(0, -1)
  }
  return undefined
}

function emphasis(escaped: string): string {
  return escaped
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(?=[^\s*])([^*]*?[^\s*])\*/g, '<em>$1</em>')
    .replace(/(^|\W)_(?=\S)([^_]*?\S)_(?!\w)/g, '$1<em>$2</em>')
}

/**
 * Inline text as HTML. Code spans, links, references and addresses are set aside as placeholders, so that the
 * emphasis rules never cut into them and no text can pass for a placeholder.
 */
function renderInline(raw: string, ctx: Context, refs: boolean, links = true): string {
  const text = raw.replace(/\uE000/g, '')
  const held: string[] = []
  const hold = (html: string) => {
    held.push(html)
    return `\uE000${held.length - 1}\uE000`
  }
  let masked = ''
  let i = 0
  while (i < text.length) {
    const ch = text.charAt(i)
    const rest = text.slice(i)
    if (ch === '\\' && /[\\`*_{}[\]()#+\-.!]/.test(text.charAt(i + 1))) {
      masked += hold(escapeHtml(text.charAt(i + 1)))
      i += 2
      continue
    }
    if (ch === '`') {
      const ticks = /^`+/.exec(rest)?.[0] ?? '`'
      const close = new RegExp(`(?<!\`)${ticks}(?!\`)`).exec(text.slice(i + ticks.length))
      if (!close) {
        masked += ticks
        i += ticks.length
        continue
      }
      const inner = text.slice(i + ticks.length, i + ticks.length + close.index)
      const content = /^ .*[^ ].* $/s.test(inner) ? inner.slice(1, -1) : inner
      const named = refs ? /^#?([A-Za-z0-9_:.-]+)$/.exec(content) : null
      const id = named?.[1]
      masked += id && openable(id, content.startsWith('#'), ctx) ? hold(idLink(id, ctx)) : hold(`<code>${escapeHtml(content)}</code>`)
      i += ticks.length + close.index + ticks.length
      continue
    }
    if (ch === '[' && links) {
      const link = /^\[([^\]]*)\]\(([^\s)]*)\)/.exec(rest)
      if (link) {
        const [whole, label = '', url = ''] = link
        masked += safeHref(url) ? hold(`<a href="${escapeHtml(url)}">${renderInline(label, ctx, false, false)}</a>`) : hold(escapeHtml(whole))
        i += whole.length
        continue
      }
    }
    if (ctx.plain && (ch === '[' || (ch === '!' && text.charAt(i + 1) === '['))) {
      const shown = /^!?\[([^\]]*)\]\(([^\s)]*)\)/.exec(rest)
      if (shown) {
        masked += hold(renderInline(shown[1] ?? '', ctx, false, false))
        i += shown[0].length
        continue
      }
    }
    if (links && (ch === 'h' || ch === 'H') && !/\w/.test(text.charAt(i - 1))) {
      const url = /^https?:\/\/[^\s<>]+/i.exec(rest)?.[0]
      if (url) {
        const clean = url.replace(/[.,;:!?)\]'"]+$/, '')
        masked += hold(`<a href="${escapeHtml(clean)}">${escapeHtml(clean)}</a>`)
        i += clean.length
        continue
      }
    }
    if (refs && (ch === '#' || ID_START.test(ch))) {
      const ref = referenceAt(text, i, ctx)
      if (ref) {
        masked += hold(idLink(ref.id, ctx))
        i += ref.length
        continue
      }
    }
    masked += ch
    i += 1
  }
  return emphasis(escapeHtml(masked)).replace(/\uE000(\d+)\uE000/g, (_, n: string) => held[Number(n)] ?? '')
}

function codeBox(code: string, tag: string): string {
  const label = tag ? `<span class="code-tag">${escapeHtml(tag)}</span>` : ''
  const lang = languageFor(tag)
  return `<div class="code-box">${label}<pre><code${lang ? ` class="lang-${lang}"` : ''}>${highlight(code, tag)}</code></pre></div>\n`
}

const startsBlock = (line: string) => FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line)

function renderBlocks(lines: string[], ctx: Context, tight = false): string {
  let out = ''
  let i = 0
  while (i < lines.length) {
    const line = lines[i] ?? ''
    if (!line.trim()) {
      i += 1
      continue
    }
    const fence = FENCE.exec(line)
    if (fence) {
      const mark = fence[1] ?? '```'
      const closing = new RegExp(`^ {0,3}${mark.charAt(0)}{${mark.length},}\\s*$`)
      const code: string[] = []
      i += 1
      while (i < lines.length && !closing.test(lines[i] ?? '')) code.push(lines[i++] ?? '')
      i += 1
      out += codeBox(code.join('\n'), fence[2] ?? '')
      continue
    }
    const heading = HEADING.exec(line)
    if (heading) {
      const level = (heading[1] ?? '#').length
      out += `<h${level}>${renderInline(heading[2] ?? '', ctx, false)}</h${level}>\n`
      i += 1
      continue
    }
    if (RULE.test(line) && !MARKER.test(line)) {
      out += '<hr>\n'
      i += 1
      continue
    }
    if (QUOTE.test(line)) {
      const quoted: string[] = []
      while (i < lines.length && QUOTE.test(lines[i] ?? '')) quoted.push(QUOTE.exec(lines[i++] ?? '')?.[1] ?? '')
      out += `<blockquote>${renderBlocks(quoted, ctx)}</blockquote>\n`
      continue
    }
    const marker = MARKER.exec(line)
    if (marker) {
      const list = readList(lines, i)
      out += list.html(ctx)
      i = list.end
      continue
    }
    const para: string[] = []
    while (i < lines.length && (lines[i] ?? '').trim() && !startsBlock(lines[i] ?? '')) {
      const next = MARKER.exec(lines[i] ?? '')
      if (para.length && next && (/^[-*+]$/.test(next[2] ?? '') || /^1[.)]$/.test(next[2] ?? ''))) break
      para.push((lines[i++] ?? '').trim())
    }
    const html = renderInline(para.join('\n'), ctx, true)
    out += tight ? `${html}\n` : `<p>${html}</p>\n`
  }
  return out
}

/** The list that starts at `from`: one list across blank lines and across the indented paragraphs of its items. */
function readList(lines: string[], from: number): { end: number; html: (ctx: Context) => string } {
  const first = MARKER.exec(lines[from] ?? '')
  const ordered = /\d/.test(first?.[2] ?? '')
  const items: string[][] = []
  let loose = false
  let i = from
  while (i < lines.length) {
    const m = MARKER.exec(lines[i] ?? '')
    if (!m || /\d/.test(m[2] ?? '') !== ordered) break
    const width = (m[1] ?? '').length + (m[2] ?? '').length + Math.max(1, Math.min((m[3] ?? '').length, 4))
    const item = [m[4] ?? '']
    i += 1
    while (i < lines.length) {
      const next = lines[i] ?? ''
      if (!next.trim()) {
        let j = i
        while (j < lines.length && !(lines[j] ?? '').trim()) j += 1
        const after = lines[j] ?? ''
        const indent = /^ */.exec(after)?.[0].length ?? 0
        if (j >= lines.length) {
          i = j
          break
        }
        if (indent >= 2) {
          for (; i < j; i += 1) item.push('')
          loose = true
          continue
        }
        const sibling = MARKER.exec(after)
        if (sibling && /\d/.test(sibling[2] ?? '') === ordered) loose = true
        i = j
        break
      }
      const indent = /^ */.exec(next)?.[0].length ?? 0
      if (indent >= 2) {
        item.push(next.slice(Math.min(indent, width)))
        i += 1
        continue
      }
      if (MARKER.test(next) || startsBlock(next)) break
      item.push(next.trim())
      i += 1
    }
    items.push(item)
    if (i >= lines.length || !MARKER.test(lines[i] ?? '')) break
  }
  const start = ordered ? Number.parseInt(first?.[2] ?? '1', 10) : 1
  return {
    end: i,
    html: (ctx) => {
      const body = items.map((item) => `<li>${renderBlocks(item, ctx, !loose).trimEnd()}</li>\n`).join('')
      if (!ordered) return `<ul>\n${body}</ul>\n`
      return `<ol${start === 1 ? '' : ` start="${start}"`}>\n${body}</ol>\n`
    },
  }
}

/**
 * Card text or chat text as HTML. `ids` is every id the map can open now: a reference to one of them links to its
 * card. An unclosed code fence renders as a fence that runs to the end of the text.
 */
export function renderMarkdown(text: string, ids: ReadonlySet<string>): string {
  return renderBlocks(text.replace(/\r\n?/g, '\n').split('\n'), { ids })
}

/**
 * One line of card text as inline HTML for a tile, which is one link itself: a link or an image shows as its text,
 * a reference reads as #id without linking, and code and emphasis keep their look (#ui-subcards).
 */
export function renderInlineMarkdown(text: string, ids: ReadonlySet<string>): string {
  return renderInline(text.replace(/\s*\n\s*/g, ' ').trim(), { ids, plain: true }, true, false)
}

/** A card title as inline HTML: a backtick span is code and every other character is text (#ui-card-hero). */
export function renderTitle(title: string): string {
  return title
    .split(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/)
    .map((part, index) => {
      // The split yields text, the ticks, the code, then the next text.
      const position = index % 3
      if (position === 1) return ''
      return position === 2 ? `<code>${escapeHtml(part.replace(/^ (.*[^ ].*) $/s, '$1'))}</code>` : escapeHtml(part ?? '')
    })
    .join('')
}
