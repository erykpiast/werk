import { type IndexNode, operationPath } from '@werk/wire'

/** The header index of the map. A read carries no token (#ui-header-index). */
export async function readHeaderIndex(base = ''): Promise<IndexNode[]> {
  const response = await fetch(`${base}${operationPath('map.index')}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  })
  const envelope = (await response.json()) as { ok: true; result: { nodes: IndexNode[] } } | { ok: false; error: string }
  if (!envelope.ok) throw new Error(envelope.error)
  return envelope.result.nodes
}
