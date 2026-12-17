import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appendBoard, type BoardEvent, type BoardEventType } from './board.ts'
import { BIN_DIR } from './instructions.ts'

/** The board lines a session of one ticket may add (#build-session-board). */
const KEPT = new Set<BoardEventType>(['ticket.decision', 'ticket.cause', 'ticket.followed'])

export type SessionWerk = {
  /** The folder of the session's own `werk` command, to put first on its PATH. */
  bin: string
  /** Copy the session's new decision, cause and "no new decision" lines of its ticket onto the
   *  board. The count. */
  merge: () => number
  dispose: () => void
}

/** #build-session-werk: a pipeline session reaches the map and the board only through a `werk`
 *  command of its own. The paths live inside that command, not in the session's environment, so
 *  a test the agent runs never sees them. The board the command names is a copy, and only
 *  `merge` moves lines from it to the real board (#build-session-board). */
export function sessionWerk(o: { log: string; board: string; ticket: string }): SessionWerk {
  const dir = mkdtempSync(join(tmpdir(), 'werk-session-'))
  const bin = join(dir, 'bin')
  mkdirSync(bin)
  const staged = join(dir, 'board.jsonl')
  if (existsSync(o.board)) copyFileSync(o.board, staged)
  else writeFileSync(staged, '')
  let seen = lines(staged).length
  const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
  const cmd = join(bin, 'werk')
  writeFileSync(cmd, `#!/bin/sh\nWERK_LOG=${q(o.log)} WERK_BOARD=${q(staged)} exec ${q(join(BIN_DIR, 'werk'))} "$@"\n`)
  chmodSync(cmd, 0o755)
  return {
    bin,
    merge: () => {
      const all = lines(staged)
      const added = all.slice(seen)
      seen = all.length
      let n = 0
      for (const e of added) {
        if (!e || !KEPT.has(e.type) || (e.payload as { id?: unknown } | null)?.id !== o.ticket) continue
        appendBoard(e.type, e.payload as never, { actor: e.actor === 'you' ? 'you' : 'agent', path: o.board })
        n++
      }
      return n
    },
    dispose: () => rmSync(dir, { recursive: true, force: true }),
  }
}

/** Every line of the copy, a line that is not JSON as nothing: a test may have written it. */
function lines(path: string): Array<BoardEvent | undefined> {
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => {
      try {
        return JSON.parse(l) as BoardEvent
      } catch {
        return undefined
      }
    })
}
