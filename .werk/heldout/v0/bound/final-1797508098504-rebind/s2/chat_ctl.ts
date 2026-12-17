// Tiny HTTP/SSE client of a running `werk serve`: chat_ctl.ts <cmd> <port> ...
const [cmd, port, ...rest] = process.argv.slice(2)
const base = `http://127.0.0.1:${port}`
async function token(): Promise<string> {
  const html = await (await fetch(`${base}/`)).text()
  const m = /<meta name="werk-token" content="([A-Za-z0-9]+)"/.exec(html)
  if (!m) throw new Error('no token in page')
  return m[1] as string
}
async function post(op: string, body: unknown, withToken = true) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (withToken) headers['x-werk-token'] = await token()
  const res = await fetch(`${base}/api/${op}`, { method: 'POST', headers, body: JSON.stringify(body) })
  return { status: res.status, text: await res.text() }
}
if (cmd === 'post') {
  // post PORT OP JSON
  const r = await post(rest[0] as string, JSON.parse(rest[1] ?? '{}'))
  console.log(`${r.status} ${r.text}`)
} else if (cmd === 'send') {
  // send PORT TEXT [CARD] [CONVERSATION]
  const body: Record<string, string> = { message: rest[0] as string }
  if (rest[1]) body.card = rest[1]
  if (rest[2]) body.conversation = rest[2]
  const r = await post('chat.send', body)
  console.log(`${r.status} ${r.text}`)
} else if (cmd === 'read') {
  // read PORT [CONVERSATION]  (GET-like read operation, no token needed)
  const r = await post('chat.read', rest[0] ? { conversation: rest[0] } : {}, false)
  console.log(`${r.status} ${r.text}`)
} else if (cmd === 'wait') {
  // wait PORT COUNT: until no open turn and COUNT agent spoken lines exist, or the agent is dead
  const want = Number(rest[0])
  const end = Date.now() + 40000
  for (;;) {
    const r = await post('chat.read', {}, false)
    const d = (JSON.parse(r.text) as { result: { messages: { speaker: string; kind: string }[]; turns: unknown[]; dead: unknown } }).result
    const spoken = d.messages.filter((m) => m.speaker === 'agent' && m.kind === 'spoken').length
    if (d.turns.length === 0 && (spoken >= want || d.dead !== null)) {
      console.log(`done spoken=${spoken} dead=${JSON.stringify(d.dead)}`)
      break
    }
    if (Date.now() > end) {
      console.log(`timeout spoken=${spoken} turns=${JSON.stringify(d.turns)} dead=${JSON.stringify(d.dead)}`)
      process.exit(1)
    }
    await Bun.sleep(100)
  }
} else if (cmd === 'sse') {
  // sse PORT OUTFILE: appends the raw stream until killed
  const { appendFileSync, writeFileSync } = await import('node:fs')
  const out = rest[0] as string
  writeFileSync(out, '')
  const res = await fetch(`${base}/api/events?from=999999999`, { headers: { accept: 'text/event-stream' } })
  const reader = (res.body as ReadableStream<Uint8Array>).getReader()
  const dec = new TextDecoder()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    appendFileSync(out, dec.decode(value))
  }
} else {
  console.log(`unknown command ${cmd}`)
  process.exit(2)
}
