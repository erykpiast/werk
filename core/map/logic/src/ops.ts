/** One edit of a proposal on the blocks of the old body (#map-proposal). */
export type Op =
  { tag: 'kept'; old: string } | { tag: 'elaborated'; old: string; new: string } | { tag: 'new'; new: string } | { tag: 'removed'; old: string }

/** One block of the diff, in the order the new body reads. */
export type OpRow =
  | { kind: 'kept'; text: string }
  | { kind: 'elaborated'; old: string; new: string }
  | { kind: 'removed'; old: string }
  | { kind: 'added'; new: string }

export type OpsCheck = { ok: true; body: string; rows: OpRow[] } | { ok: false; atRisk: string[] }

const FENCE = /^\s*(```|~~~)/

/** The blocks of a text: runs of lines between blank lines, where a blank line inside a code fence does not split. */
export function splitBlocks(text: string): string[] {
  const blocks: string[] = []
  let current: string[] = []
  let fenced = false
  const flush = () => {
    const block = current.join('\n').trim()
    if (block !== '') blocks.push(block)
    current = []
  }
  for (const line of text.split('\n')) {
    if (FENCE.test(line)) fenced = !fenced
    if (!fenced && line.trim() === '') flush()
    else current.push(line)
  }
  flush()
  return blocks
}

const SHAPE = '[{"tag":"kept","old":"..."},{"tag":"elaborated","old":"...","new":"..."},{"tag":"new","new":"..."},{"tag":"removed","old":"..."}]'

/** Reads the ops of a call: a list of tagged edits, or a JSON text of one. */
export function parseOps(value: unknown): { ok: true; ops: Op[] } | { ok: false; error: string } {
  let list = value
  if (typeof value === 'string') {
    try {
      list = JSON.parse(value)
    } catch {
      return { ok: false, error: `the ops are not JSON: write a list like ${SHAPE}` }
    }
  }
  if (!Array.isArray(list)) return { ok: false, error: `the ops are a list of edits like ${SHAPE}` }
  const ops: Op[] = []
  for (const [index, item] of list.entries()) {
    const edit = (item ?? {}) as Record<string, unknown>
    const text = (name: string) => (typeof edit[name] === 'string' ? (edit[name] as string) : undefined)
    const [old, next] = [text('old'), text('new')]
    const where = `op ${index + 1}`
    if (edit.tag === 'kept' || edit.tag === 'removed') {
      if (old === undefined) return { ok: false, error: `${where} is ${edit.tag} and needs the old block as "old"` }
      ops.push({ tag: edit.tag, old })
    } else if (edit.tag === 'elaborated') {
      if (old === undefined || next === undefined || next.trim() === '')
        return { ok: false, error: `${where} is elaborated and needs "old" and "new"` }
      ops.push({ tag: 'elaborated', old, new: next })
    } else if (edit.tag === 'new') {
      if (next === undefined || next.trim() === '') return { ok: false, error: `${where} is new and needs the block as "new"` }
      ops.push({ tag: 'new', new: next })
    } else return { ok: false, error: `${where} has the tag ${JSON.stringify(edit.tag)}: a tag is kept, elaborated, new or removed` }
  }
  return { ok: true, ops }
}

/**
 * Checks every quoted old block against the real body (#map-proposal). Each op takes one real block, so two equal blocks need one op each.
 * An old that is no real block is never trusted: it shows as a removal, and its new text as an addition.
 * The check fails with the real blocks that no op names, and passes with the new body and the rows of the diff.
 */
export function checkOps(body: string, ops: readonly Op[]): OpsCheck {
  const free = splitBlocks(body)
  const take = (old: string): boolean => {
    const at = free.indexOf(old.trim())
    if (at === -1) return false
    free.splice(at, 1)
    return true
  }
  const rows: OpRow[] = []
  for (const op of ops) {
    if (op.tag === 'new') rows.push({ kind: 'added', new: op.new.trim() })
    else if (op.tag === 'removed') {
      take(op.old)
      rows.push({ kind: 'removed', old: op.old.trim() })
    } else if (op.tag === 'kept') rows.push(take(op.old) ? { kind: 'kept', text: op.old.trim() } : { kind: 'added', new: op.old.trim() })
    else if (take(op.old)) rows.push({ kind: 'elaborated', old: op.old.trim(), new: op.new.trim() })
    else rows.push({ kind: 'removed', old: op.old.trim() }, { kind: 'added', new: op.new.trim() })
  }
  if (free.length > 0) return { ok: false, atRisk: free }
  const next = rows.flatMap((row) => (row.kind === 'kept' ? [row.text] : row.kind === 'removed' ? [] : [row.new]))
  return { ok: true, body: next.join('\n\n'), rows }
}

/** The refusal text for a list that leaves blocks out: each block at risk, and the ops that cover it. */
export function formatAtRisk(id: string, atRisk: readonly string[]): string {
  const lines = [
    `the ops for #${id} leave out ${atRisk.length} ${atRisk.length === 1 ? 'block' : 'blocks'} of the body, which would disappear unseen:`,
  ]
  for (const block of atRisk) lines.push(`- ${JSON.stringify(block)}`)
  lines.push(
    'give every block of the body an op: {"tag":"kept","old":<block>}, an elaborated op with the new text, or {"tag":"removed","old":<block>}',
  )
  return lines.join('\n')
}
