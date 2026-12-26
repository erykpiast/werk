/**
 * Reads one shell command and says whether it copies the root folder. See #agent-root-copy-hook.
 *
 * A copy whose source path came out empty — `cp -R "$BASE/" dest` with BASE unset — reads the
 * whole root filesystem and fills the disk (#val-heldout-base-env). The hook runs this on every
 * shell command of a pipeline agent session, before the command runs.
 *
 * The review condition is a false refusal, so every doubt allows: a variable that the command
 * itself sets, a command substitution, an option this parser does not know, a relative path in
 * an unknown folder. Only a source that certainly resolves to "/" is refused.
 */
import { posix } from 'node:path'

export type Verdict = { deny: false } | { deny: true; reason: string }

export type GuardContext = {
  /** The session's environment: the values a variable expands to. */
  env: Record<string, string | undefined>
  /** The folder the command starts in, when known. */
  cwd?: string
  /** Names whose value is not known here: an outer command sets them. */
  unknown?: { names: Set<string>; all: boolean }
}

/** One piece of a shell word, before expansion. */
type Seg =
  | { kind: 'lit'; text: string; quoted: boolean }
  | { kind: 'var'; name: string; quoted: boolean; alt?: { op: string; text?: string } }
  | { kind: 'unknown' }

type Word = { segs: Seg[]; raw: string }
type Token = { word: Word } | { op: string }

/** One argument after expansion. `text` is undefined when the value cannot be known. */
type Arg = { text?: string; raw: string; empty: string[]; glob: boolean }

const OPS = ['&&', '||', ';;', '|&', ';', '&', '|', '(', ')', '\n']

/** Splits a command into words and control operators. Here-document bodies and comments are
 *  dropped, and so is the target of each redirection. */
export function tokenize(src: string): Token[] {
  const out: Token[] = []
  const heredocs: Array<{ delim: string; strip: boolean }> = []
  let i = 0
  let segs: Seg[] = []
  let start = -1
  let skipNext = false
  const lit = (text: string, quoted: boolean) => {
    const last = segs[segs.length - 1]
    if (last?.kind === 'lit' && last.quoted === quoted) last.text += text
    else segs.push({ kind: 'lit', text, quoted })
  }
  const end = () => {
    if (start < 0) return
    const word = { segs, raw: src.slice(start, i) }
    if (skipNext) skipNext = false
    else out.push({ word })
    segs = []
    start = -1
  }
  const begin = () => {
    if (start < 0) start = i
  }
  /** The end of a $( ) or ` ` body, past nested quotes and parentheses. */
  const close = (from: number, open: string, shut: string): number => {
    let depth = 1
    let j = from
    while (j < src.length && depth > 0) {
      const c = src[j]
      if (c === '\\') j++
      else if (c === "'" && open !== '`') j = src.indexOf("'", j + 1) < 0 ? src.length : src.indexOf("'", j + 1)
      else if (c === shut && open !== shut) depth--
      else if (c === open && open !== shut) depth++
      else if (c === shut) depth--
      j++
    }
    return j
  }
  /** A `$` expansion at i. Returns the segment and moves i past it. */
  const dollar = (quoted: boolean): Seg => {
    const next = src[i + 1]
    if (next === '(') {
      i = close(i + 2, '(', ')')
      return { kind: 'unknown' }
    }
    if (next === '{') {
      const j = close(i + 2, '{', '}')
      const body = src.slice(i + 2, j - 1)
      i = j
      const m = body.match(/^([A-Za-z_]\w*)(?:(:?[-=+?])([\s\S]*))?$/)
      if (!m) return { kind: 'unknown' }
      if (!m[2]) return { kind: 'var', name: m[1], quoted }
      const text = /[$`"'\\]/.test(m[3]) ? undefined : m[3]
      return { kind: 'var', name: m[1], quoted, alt: { op: m[2], text } }
    }
    const m = src.slice(i + 1).match(/^[A-Za-z_]\w*/)
    if (m) {
      i += 1 + m[0].length
      return { kind: 'var', name: m[0], quoted }
    }
    if (next !== undefined && /[0-9@*#?$!-]/.test(next)) {
      i += 2
      return { kind: 'unknown' }
    }
    i++
    return { kind: 'lit', text: '$', quoted }
  }
  const push = (s: Seg) => {
    if (s.kind === 'lit') lit(s.text, s.quoted)
    else segs.push(s)
  }

  while (i < src.length) {
    const c = src[i]
    if (c === ' ' || c === '\t') {
      end()
      i++
    } else if (c === '\n') {
      end()
      out.push({ op: '\n' })
      i++
      // A here-document body starts on the next line and runs to its delimiter line.
      for (const h of heredocs.splice(0)) {
        for (;;) {
          if (i >= src.length) break
          const nl = src.indexOf('\n', i)
          const lineEnd = nl < 0 ? src.length : nl
          const line = src.slice(i, lineEnd)
          i = nl < 0 ? src.length : nl + 1
          if ((h.strip ? line.replace(/^\t+/, '') : line) === h.delim) break
        }
      }
    } else if (c === '#' && start < 0) {
      while (i < src.length && src[i] !== '\n') i++
    } else if (c === "'") {
      begin()
      const j = src.indexOf("'", i + 1)
      const stop = j < 0 ? src.length : j
      lit(src.slice(i + 1, stop), true)
      i = stop + 1
    } else if (c === '"') {
      begin()
      i++
      lit('', true)
      while (i < src.length && src[i] !== '"') {
        const d = src[i]
        if (d === '\\' && i + 1 < src.length) {
          const e = src[i + 1]
          if (e !== '\n') lit('"\\$`'.includes(e) ? e : d + e, true)
          i += 2
        } else if (d === '$') push(dollar(true))
        else if (d === '`') {
          i = close(i + 1, '`', '`')
          segs.push({ kind: 'unknown' })
        } else {
          lit(d, true)
          i++
        }
      }
      i++
    } else if (c === '\\') {
      if (src[i + 1] === '\n') {
        i += 2
        continue
      }
      begin()
      lit(src[i + 1] ?? '', true)
      i += 2
    } else if (c === '$') {
      begin()
      if (src[i + 1] === "'") {
        const j = src.indexOf("'", i + 2)
        const stop = j < 0 ? src.length : j
        segs.push({ kind: 'unknown' })
        i = stop + 1
      } else push(dollar(false))
    } else if (c === '`') {
      begin()
      i = close(i + 1, '`', '`')
      segs.push({ kind: 'unknown' })
    } else if (c === '<' || c === '>' || (c === '&' && src[i + 1] === '>')) {
      // A file descriptor number right before the operator is part of it.
      if (start >= 0 && segs.length === 1 && segs[0].kind === 'lit' && !segs[0].quoted && /^\d+$/.test(segs[0].text)) {
        segs = []
        start = -1
      }
      end()
      const m = src.slice(i).match(/^(<<<|<<-|<<|<>|<&|>>|>&|>\||&>>|&>|<|>)/)!
      i += m[0].length
      if (m[0] === '<<' || m[0] === '<<-') {
        while (src[i] === ' ' || src[i] === '\t') i++
        const d = src.slice(i).match(/^(?:'([^']*)'|"([^"]*)"|([^\s;&|<>()]+))/)
        if (d) {
          heredocs.push({ delim: (d[1] ?? d[2] ?? d[3]).replace(/\\/g, ''), strip: m[0] === '<<-' })
          i += d[0].length
        }
      } else skipNext = true
    } else {
      const op = OPS.find((o) => src.startsWith(o, i))
      if (op) {
        end()
        out.push({ op })
        i += op.length
      } else {
        begin()
        lit(c, false)
        i++
      }
    }
  }
  end()
  return out
}

/** The names that the command may set itself. Their value in the environment says nothing
 *  about the value when a later part of the command runs. */
function assignedNames(tokens: Token[]): { names: Set<string>; all: boolean } {
  const names = new Set<string>()
  let all = false
  let head = true
  let setter = false
  for (const t of tokens) {
    if ('op' in t) {
      head = true
      setter = false
      continue
    }
    const first = t.word.segs[0]
    const text = first?.kind === 'lit' && !first.quoted ? first.text : ''
    const m = text.match(/^([A-Za-z_]\w*)\+?=/)
    if (m) names.add(m[1])
    for (const s of t.word.segs) if (s.kind === 'var' && s.alt?.op.endsWith('=')) names.add(s.name)
    if (setter && /^[A-Za-z_]\w*$/.test(text)) names.add(text)
    if (head && !m) {
      if (['source', '.', 'eval'].includes(text)) all = true
      if (
        [
          'export',
          'read',
          'local',
          'declare',
          'typeset',
          'readonly',
          'unset',
          'for',
          'select',
          'getopts',
          'mapfile',
          'readarray',
          'printf',
        ].includes(text)
      )
        setter = true
      head = KEYWORDS.has(text)
    }
  }
  return { names, all }
}

/** Expands one word into its fields, the way the shell would before the command runs. */
function expand(word: Word, env: GuardContext['env'], assigned: { names: Set<string>; all: boolean }): Arg[] {
  const empty: string[] = []
  let glob = false
  const fields: string[] = []
  let cur = ''
  let has = false
  let known = true
  const value = (s: Extract<Seg, { kind: 'var' }>): string | undefined => {
    if (assigned.all || assigned.names.has(s.name)) return undefined
    const v = env[s.name] ?? ''
    if (!s.alt) {
      if (v === '') empty.push(s.name)
      return v
    }
    const unsetOnly = !s.alt.op.startsWith(':')
    const missing = unsetOnly ? env[s.name] === undefined : v === ''
    const op = s.alt.op.slice(-1)
    if (op === '?') return missing ? undefined : v
    if (op === '+') return missing ? '' : s.alt.text
    if (!missing) return v
    if (s.alt.text === undefined) return undefined
    empty.push(s.name)
    return s.alt.text
  }
  for (const s of word.segs) {
    if (s.kind === 'unknown') known = false
    else if (s.kind === 'lit') {
      if (!s.quoted && /[*?[]/.test(s.text)) glob = true
      cur += s.text
      has = true
    } else {
      const v = value(s)
      if (v === undefined) known = false
      else if (s.quoted) {
        cur += v
        has = true
      } else {
        const parts = v.split(/[ \t\n]+/)
        parts.forEach((p, n) => {
          if (n > 0 && (has || cur)) {
            fields.push(cur)
            cur = ''
            has = false
          }
          cur += p
          if (p) has = true
        })
      }
    }
  }
  if (!known) return [{ raw: word.raw, empty, glob }]
  if (has || cur) fields.push(cur)
  return fields.map((text) => ({ text, raw: word.raw, empty, glob }))
}

const KEYWORDS = new Set(['{', '}', 'if', 'then', 'else', 'elif', 'fi', 'do', 'done', 'while', 'until', '!', 'time', 'esac'])

/** Where the command's working folder is. `why` names how it came to be the root folder. */
type Cwd = { path?: string; why?: string }

/** The path an argument names, from the folder `dir`. Undefined when it cannot be known. */
function resolvePath(a: Arg, dir: string | undefined): string | undefined {
  if (a.text === undefined || a.text === '') return undefined
  if (a.text.startsWith('/')) return posix.resolve(a.text)
  return dir === undefined ? undefined : posix.resolve(dir, a.text)
}

/** A source that reads the root folder: the root itself, or a glob of every entry in it. */
function readsRoot(a: Arg, dir: string | undefined): boolean {
  if (a.text === undefined || a.text === '') return false
  if (a.glob) {
    const m = a.text.replace(/\/+$/, '').match(/^(.*?)\/?\*$/)
    if (!m) return false
    const base = m[1] === '' ? (a.text.startsWith('/') ? '/' : '.') : m[1]
    return resolvePath({ ...a, text: base, glob: false }, dir) === '/'
  }
  return resolvePath(a, dir) === '/'
}

/** Options of one command: whether it is a recursive copy, its operands, and the folder each
 *  operand is read from. */
type Parsed = { copies: boolean; operands: Array<{ arg: Arg; dir?: Cwd }>; sourcesAll?: boolean }

/** Walks the options of a command. `short` maps a short flag to its effect, `long` a long one.
 *  An effect `'arg'` takes a value; any other string is a flag the caller reads. */
function walk(
  args: Arg[],
  short: Record<string, string>,
  long: Record<string, string>,
  onFlag: (flag: string, value?: Arg) => void,
  onOperand: (a: Arg) => void,
) {
  let endOpts = false
  for (let n = 0; n < args.length; n++) {
    const a = args[n]
    const t = a.text
    if (endOpts || t === undefined || !t.startsWith('-') || t === '-') {
      onOperand(a)
      continue
    }
    if (t === '--') {
      endOpts = true
      continue
    }
    if (t.startsWith('--')) {
      const eq = t.indexOf('=')
      const name = eq < 0 ? t : t.slice(0, eq)
      const effect = long[name]
      if (effect === undefined) continue
      if (effect.endsWith('=')) {
        const value = eq < 0 ? args[++n] : { ...a, text: t.slice(eq + 1) }
        onFlag(effect.slice(0, -1), value)
      } else onFlag(effect)
      continue
    }
    for (let k = 1; k < t.length; k++) {
      const effect = short[t[k]]
      if (effect === undefined) continue
      if (effect.endsWith('=')) {
        const rest = t.slice(k + 1)
        const value = rest ? { ...a, text: rest } : args[++n]
        onFlag(effect.slice(0, -1), value)
        break
      }
      onFlag(effect)
    }
  }
}

/** The parsed copy for each copy command this guard knows. */
function parseCopy(name: string, args: Arg[], cwd: Cwd): Parsed | undefined {
  const operands: Parsed['operands'] = []
  const plain = (a: Arg) => operands.push({ arg: a, dir: cwd })
  if (name === 'cp' || name === 'gcp') {
    let rec = false
    let target = false
    walk(
      args,
      { r: 'rec', R: 'rec', a: 'rec', t: 'target=', S: 'arg=' },
      { '--recursive': 'rec', '--archive': 'rec', '--target-directory': 'target=', '--suffix': 'arg=' },
      (f) => {
        if (f === 'rec') rec = true
        if (f === 'target') target = true
      },
      plain,
    )
    return { copies: rec, operands, sourcesAll: target }
  }
  if (name === 'rsync') {
    let rec = false
    const argOpts = [
      '--exclude',
      '--include',
      '--filter',
      '--rsh',
      '--rsync-path',
      '--temp-dir',
      '--partial-dir',
      '--block-size',
      '--log-file',
      '--files-from',
      '--exclude-from',
      '--include-from',
      '--chmod',
      '--chown',
      '--remote-option',
      '--max-size',
      '--min-size',
      '--bwlimit',
      '--timeout',
      '--port',
      '--password-file',
      '--compare-dest',
      '--copy-dest',
      '--link-dest',
      '--backup-dir',
      '--suffix',
      '--usermap',
      '--groupmap',
    ]
    const long: Record<string, string> = Object.fromEntries(argOpts.map((o) => [o, 'arg=']))
    Object.assign(long, { '--recursive': 'rec', '--archive': 'rec', '--no-recursive': 'norec', '--no-r': 'norec' })
    walk(
      args,
      { a: 'rec', r: 'rec', e: 'arg=', f: 'arg=', T: 'arg=', B: 'arg=', M: 'arg=' },
      long,
      (f) => {
        if (f === 'rec') rec = true
        if (f === 'norec') rec = false
      },
      (a) => {
        // A remote path (host:path or rsync://) is not this machine's root folder.
        if (a.text !== undefined && /^[^/]*:/.test(a.text)) operands.push({ arg: { ...a, text: undefined } })
        else plain(a)
      },
    )
    return { copies: rec, operands }
  }
  if (name === 'ditto') {
    let extract = false
    walk(
      args,
      { x: 'x' },
      { '--arch': 'arg=', '--bom': 'arg=', '--zlibCompressionLevel': 'arg=' },
      (f) => {
        if (f === 'x') extract = true
      },
      plain,
    )
    return { copies: !extract, operands }
  }
  if (name === 'tar' || name === 'gtar' || name === 'bsdtar') {
    let create = false
    let dir: Cwd = cwd
    const withArg = 'fbCTXKNVLgIH'
    const short: Record<string, string> = { c: 'create' }
    for (const ch of withArg) short[ch] = ch === 'C' ? 'dir=' : 'arg='
    const long: Record<string, string> = { '--create': 'create', '--directory': 'dir=' }
    for (const o of [
      '--file',
      '--files-from',
      '--exclude',
      '--exclude-from',
      '--format',
      '--owner',
      '--group',
      '--mode',
      '--transform',
      '--use-compress-program',
      '--listed-incremental',
      '--newer',
      '--label',
      '--blocking-factor',
    ])
      long[o] = 'arg='
    const onFlag = (f: string, v?: Arg) => {
      if (f === 'create') create = true
      if (f === 'dir') {
        const path = v ? resolvePath(v, dir.path) : undefined
        dir = { path, why: path === '/' ? told(v!) : undefined }
      }
    }
    // The old form: a first argument with no dash bundles the flags, and their values follow.
    let rest = args
    const first = args[0]?.text
    if (first !== undefined && /^[A-Za-z]+$/.test(first)) {
      const queue: string[] = []
      for (const ch of first) {
        if (ch === 'c') create = true
        else if (withArg.includes(ch)) queue.push(ch)
      }
      rest = args.slice(1)
      for (const ch of queue) {
        const v = rest[0]
        rest = rest.slice(1)
        if (ch === 'C') onFlag('dir', v)
      }
    }
    walk(rest, short, long, onFlag, (a) => {
      // A glob expands in the shell's folder; tar reads the other operands from its -C folder.
      operands.push({ arg: a, dir: a.glob ? cwd : dir })
    })
    return { copies: create, operands, sourcesAll: true }
  }
  return undefined
}

/** How an argument came out, for the message: its text as written, and what was empty. */
function emptyClause(a: Arg): string {
  const vars = [...new Set(a.empty)].map((v) => `$${v}`)
  return vars.length ? `, because ${vars.join(' and ')} ${vars.length > 1 ? 'are' : 'is'} empty in this session` : ''
}

function told(a: Arg): string {
  return `${a.raw}${emptyClause(a)}`
}

/** The verdict for one shell command. See #agent-root-copy-hook. */
export function rootCopyVerdict(command: string, ctx: GuardContext, depth = 0): Verdict {
  const tokens = tokenize(command)
  const assigned = assignedNames(tokens)
  for (const n of ctx.unknown?.names ?? []) assigned.names.add(n)
  if (ctx.unknown?.all) assigned.all = true
  let cwd: Cwd = { path: ctx.cwd }
  const stack: Cwd[] = []
  let words: Word[] = []
  let before = ''
  for (let n = 0; n <= tokens.length; n++) {
    const t = tokens[n]
    if (t && 'word' in t) {
      words.push(t.word)
      continue
    }
    const after = t?.op ?? ''
    if (words.length) {
      const v = simple(words, before, after)
      if (v.deny) return v
    }
    words = []
    before = after
    if (after === '(') stack.push(cwd)
    if (after === ')' && stack.length) cwd = stack.pop()!
  }
  return { deny: false }

  function simple(ws: Word[], prev: string, next: string): Verdict {
    let args = ws.flatMap((w) => expand(w, ctx.env, assigned))
    // Skip keywords, assignments and the commands that run another command.
    for (;;) {
      const t = args[0]?.text
      if (t === undefined) return { deny: false }
      if (KEYWORDS.has(t) || /^[A-Za-z_]\w*\+?=/.test(t)) args = args.slice(1)
      else if (['sudo', 'doas', 'command', 'exec', 'nohup', 'builtin', 'nice', 'env'].includes(t)) {
        args = args.slice(1)
        while (args[0]?.text !== undefined && (args[0].text!.startsWith('-') || /^[A-Za-z_]\w*=/.test(args[0].text!))) {
          const flag = args[0].text!
          args = args.slice(1)
          if (['-u', '-g', '-n', '-C'].includes(flag)) args = args.slice(1)
        }
      } else break
    }
    const name = posix.basename(args[0].text!)
    const rest = args.slice(1)
    if (name === 'cd' || name === 'pushd') {
      if (prev === '|' || prev === '|&' || next === '|' || next === '|&' || next === '&') return { deny: false }
      const target = rest.find((a) => a.text === undefined || !/^-[LPe@]+$/.test(a.text))
      if (!target) cwd = { path: ctx.env.HOME || undefined }
      else if (target.text === '') return { deny: false }
      else if (target.text === '-') cwd = {}
      else {
        const path = resolvePath(target, cwd.path)
        cwd = { path, why: path === '/' ? told(target) : undefined }
      }
      return { deny: false }
    }
    if (name === 'popd') {
      cwd = {}
      return { deny: false }
    }
    if (['sh', 'bash', 'zsh', 'dash', 'ksh'].includes(name) && depth < 3) {
      const at = rest.findIndex((a) => a.text !== undefined && /^-[a-z]*c[a-z]*$/.test(a.text))
      const inner = at >= 0 ? rest[at + 1]?.text : undefined
      if (inner === undefined) return { deny: false }
      // A name that the outer command sets stays unknown in the inner shell.
      return rootCopyVerdict(inner, { ...ctx, cwd: cwd.path, unknown: assigned }, depth + 1)
    }
    const parsed = parseCopy(name, rest, cwd)
    if (!parsed?.copies) return { deny: false }
    const sources = parsed.sourcesAll ? parsed.operands : parsed.operands.slice(0, -1)
    for (const s of sources) {
      const dir = s.dir ?? {}
      if (!readsRoot(s.arg, dir.path)) continue
      const absolute = s.arg.text!.startsWith('/')
      const how = absolute || !dir.why ? '' : `, because the command is in the root folder (from ${dir.why})`
      return {
        deny: true,
        reason:
          `Refused: the source ${s.arg.raw} of this ${name} resolves to the root folder "/"${emptyClause(s.arg)}${how}. ` +
          'A copy of the root folder fills the disk. Check why the path is empty, or set it in the same command, then run the copy again.',
      }
    }
    return { deny: false }
  }
}
