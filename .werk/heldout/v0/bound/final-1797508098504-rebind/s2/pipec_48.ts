import { main, must, reply, withFx, log, sleep, ticketText, lostConnection, edit, result, E_PORTS, probeServer } from './pipec.ts'

async function case1() {
  const probe = probeServer()
  try {
    await withFx(
      {
        subtree: 'app',
        tickets: { '01-add-export.md': ticketText('Add export') },
        targets: { test: 'test -f good.txt' },
        builders: [
          reply({ 'bad.txt': '1\n' }),
          reply({ 'bad.txt': '2\n' }),
          // Pass 3: the provider goes away while the session runs, then the session ends on a timeout.
          [edit('bad.txt', '3\n'), { wait: 3000 }, ...lostConnection()],
          reply({ 'good.txt': 'y\n' }),
        ],
        env: { WERK_PROBE_URL: probe.url, WERK_PROBE_INTERVAL_MS: '200' },
      },
      async (fx) => {
        const started = await fx.werk(['run', 'app'])
        must(started.code === 0, `werk run failed: ${started.err}`)
        // Pass 3 starts: its builder launch is the third.
        await fx.until(() => fx.records().filter((r: any) => r.kind === 'launch' && r.role === 'builder').length >= 3, 'the third builder launch')
        let b = await fx.board()
        const before = b.tickets[0]
        log('before pass 3 ended', JSON.stringify([before.passes, before.spent, before.free]))
        must(before.spent === 2 && before.free === 0, `want 2 counted and 0 free before pass 3, got ${before.spent}/${before.free}`)
        // The server's probe now fails: the provider is down.
        await probe.stop()
        const p3 = await fx.until(async () => (await fx.pipeline()).steps.find((s: any) => s.kind === 'pass' && s.id.endsWith('.p3') && s.result), 'the end of pass 3')
        log('pass 3 step', JSON.stringify(p3))
        must(p3.result === 'red', `pass 3 result ${p3.result}, want red`)
        must(p3.cause === 'offline', `pass 3 class is ${p3.cause}, want offline`)
        // A free pass is a red pass of a class that does not count against the cap: the pipeline view draws it grey.
        must(!['code', 'judge', 'looping'].includes(p3.cause), 'pass 3 is not a free pass')
        const agent = (await fx.pipeline()).steps.find((s: any) => s.kind === 'agent' && s.id.endsWith('.p3.agent'))
        log('agent step', JSON.stringify(agent))
        b = await fx.board()
        const t = b.tickets[0]
        log('after', JSON.stringify([t.passes, t.spent, t.free, t.column]))
        must(t.passes === 3, `want 3 passes, got ${t.passes}`)
        must(t.spent === 2, `the retry count changed to ${t.spent}, want 2`)
        must(t.free === 0, `the count of free passes that end a build changed to ${t.free}, want 0`)
        const drawer = await fx.api('board.ticket', { id: 'app/01' })
        const step = drawer.builds[0].steps.find((s: any) => s.kind === 'pass' && s.id.endsWith('.p3'))
        must(step && step.result === 'red' && step.cause === 'offline', `drawer step for pass 3: ${JSON.stringify(step)}`)
        await fx.werk(['run', 'app', '--stop'])
      },
    )
  } finally {
    await probe.stop()
  }
}

main({ '1': case1 })
