import { busyStubs, Fail, main, must, reply, withFx, log, sleep, ticketText, edit, result, type Fx } from './pipec.ts'

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const killGroup = (pid: number) => {
  for (const target of [-pid, pid]) try { process.kill(target, 'SIGKILL') } catch {}
}
const launches = (fx: Fx, role: string) => fx.records().filter((r: any) => r.kind === 'launch' && r.role === role)

async function case1() {
  const olds: number[] = []
  try {
    await withFx(
      {
        subtree: 'app',
        tickets: { '01-one.md': ticketText('One') },
        targets: { test: 'test -f good.txt' },
        builders: [
          reply({ 'a.txt': 'committed by pass 1\n' }),
          // Pass 2 writes a file it never commits, then hangs until its process is killed.
          [edit('lost.txt', 'not committed\n'), { wait: 90000 }, result()],
          // The fresh pass: it must see the commit of pass 1 and not the file of pass 2.
          [{ run: 'test -f a.txt' }, { run: 'test ! -f lost.txt' }, { wait: 6000 }, edit('good.txt', 'y\n'), result()],
        ],
      },
      async (fx) => {
        const started = await fx.werk(['run', 'app'])
        must(started.code === 0, `werk run failed: ${started.err}`)
        await fx.until(() => launches(fx, 'builder').length >= 2, 'pass 2 of the builder')
        const live = await fx.until(async () => (await fx.board()).tickets.find((t: any) => t.id === 'app/01' && t.session && t.passes === 1), 'the session of pass 2')
        const pid = live.session.pid as number
        log('session', JSON.stringify(live.session), 'passes', live.passes, 'spent', live.spent)
        olds.push(pid)
        // Kill the build process from a terminal.
        process.kill(pid, 'SIGKILL')
        await fx.until(() => launches(fx, 'builder').length >= 3, 'the fresh pass to start', 30000)
        const b = await fx.board()
        const t = b.tickets[0]
        log('after kill', JSON.stringify({ passes: t.passes, spent: t.spent, free: t.free, builds: t.builds, cap: t.cap, died: t.died, column: t.column, session: t.session }))
        const events = fx.boardEvents()
        const died = events.filter((e) => e.type === 'board:build-died' || (e.type === 'board:pass-ended' && e.class === 'died'))
        log('died events', JSON.stringify(died))
        must(events.some((e) => e.type === 'board:build-died' && e.id === 'app/01'), 'the board log has no end of the build with the reason died')
        const pe = events.find((e) => e.type === 'board:pass-ended' && e.class === 'died')
        must(pe && pe.result === 'red' && pe.pass === 2, `no red died pass 2: ${JSON.stringify(pe)}`)
        must(!pe.cost, `the dead pass has a cost: ${pe.cost}`)
        const steps = (await fx.pipeline()).steps
        const dead = steps.filter((s: any) => /\.p2(\.agent)?$/.test(s.id))
        log('dead steps', JSON.stringify(dead))
        must(dead.length >= 1 && dead.every((s: any) => s.result === 'red' && s.wallMs === 0), `dead pass steps not red with zero wall time: ${JSON.stringify(dead)}`)
        must(dead.every((s: any) => s.cause === 'died'), 'dead pass steps lack the cause died')
        // The fresh pass: same build, same cap, from the commit on the branch.
        const fresh = steps.find((s: any) => s.kind === 'pass' && s.id.endsWith('.b1.p3'))
        must(fresh, `no pass 3 of build 1 in the pipeline: ${steps.map((s: any) => s.id).join(', ')}`)
        must(t.builds === 1, `want the same build (builds 1), got ${t.builds}`)
        must(t.cap === 5, `cap is ${t.cap}, want 5`)
        must(t.spent === 1, `the dead pass counted against the cap: spent ${t.spent}, want 1`)
        await fx.until(() => fx.records().filter((r: any) => r.kind === 'run').length >= 2, 'the two checks of the fresh pass')
        const runs = fx.records().filter((r: any) => r.kind === 'run')
        log('run records', JSON.stringify(runs.map((r: any) => [r.text, r.code])))
        must(runs.every((r: any) => r.code === 0), `the fresh pass did not start from the last commit of the branch: ${JSON.stringify(runs)}`)
        // The fresh pass keeps running when the server stops.
        const worker = (await fx.board()).runs[0].pid as number
        olds.push(worker)
        must(worker !== pid && alive(worker), `no live fresh worker (pid ${worker}, old ${pid})`)
        const t0 = Date.now()
        await fx.stopServer()
        for (let i = 0; i < 25 && alive(worker); i++) await sleep(100)
        log('fresh worker', worker, 'alive 2.5 s after the server stopped:', alive(worker), `(gone after ${Date.now() - t0} ms)`)
        log('worker alive after server stop', alive(worker))
        must(alive(worker), `the fresh pass did not keep running: its worker process ${worker} was gone within ${Date.now() - t0} ms of the server stop, while the pass still had seconds to run`)
      },
    )
  } finally {
    for (const p of olds) killGroup(p)
  }
}

async function case2() {
  const pids: number[] = []
  try {
    await withFx(
      {
        subtree: 'app1',
        tickets: { '01-one.md': ticketText('One', { cites: 'app1' }) },
        extraSubtrees: { app2: { '01-two.md': ticketText('Two', { cites: 'app2' }) } },
        targets: { test: 'test -f good.txt' },
        builders: [
          reply({ 'a1.txt': 'committed by pass 1\n' }),
          [edit('lostA.txt', 'x\n'), { wait: 90000 }, result()],
          reply({ 'b1.txt': 'committed by pass 1\n' }),
          [edit('lostB.txt', 'x\n'), { wait: 90000 }, result()],
          // The fresh pass of the dead build.
          [{ run: 'test -f a1.txt' }, { wait: 5000 }, edit('good.txt', 'y\n'), result()],
        ],
      },
      async (fx) => {
        const session = (id: string, passes: number) =>
          fx.until(async () => (await fx.board()).tickets.find((t: any) => t.id === id && t.session && t.passes === passes), `a build of ${id} in pass ${passes + 1}`)
        must((await fx.werk(['run', 'app1'])).code === 0, 'run app1 failed')
        const a = await session('app1/01', 1)
        must((await fx.werk(['run', 'app2'])).code === 0, 'run app2 failed')
        const b = await session('app2/01', 1)
        const [pidA, pidB] = [a.session.pid as number, b.session.pid as number]
        pids.push(pidA, pidB)
        log('build processes', pidA, pidB, 'sessions', a.session.id, b.session.id)
        must(pidA !== pidB && alive(pidA) && alive(pidB), 'the two build processes are not both alive')
        // The server goes away (a crash), one build process is killed while it is down, the other is still there.
        await fx.crashServer()
        process.kill(pidB, 'SIGSTOP')
        process.kill(pidA, 'SIGKILL')
        await sleep(300)
        must(!alive(pidA) && alive(pidB), `process state wrong: A alive ${alive(pidA)}, B alive ${alive(pidB)}`)
        const launchesBefore = launches(fx, 'builder').length
        await fx.startServer()
        // A fresh pass of the killed build must start without any other action of the person.
        const started = await fx
          .until(() => launches(fx, 'builder').length > launchesBefore, 'a fresh pass of the killed build', 30000)
          .then(() => true, () => false)
        if (!started) {
          const bb = await fx.board()
          const evs = fx.boardEvents()
          throw new Fail(
            `after the server start no fresh pass of the killed build started within 30 s, and no end with the reason died was written (died events: ${evs.filter((e) => e.type === 'board:build-died').length}). Board: ${JSON.stringify(bb.tickets.map((t: any) => [t.id, t.column, t.passes, t.session?.id]))}`,
          )
        }
        let board = await fx.board()
        const ta = board.tickets.find((t: any) => t.id === 'app1/01')
        log('A', JSON.stringify({ passes: ta.passes, spent: ta.spent, builds: ta.builds, session: ta.session, died: ta.died }))
        const ev = fx.boardEvents()
        must(ev.some((e) => e.type === 'board:build-died' && e.id === 'app1/01'), 'no end with the reason died for the killed build')
        const dp = ev.find((e) => e.type === 'board:pass-ended' && e.id === 'app1/01' && e.class === 'died')
        must(dp && dp.result === 'red', 'no red dead pass for the killed build')
        must(ta.builds === 1 && ta.spent === 1, `killed build: builds ${ta.builds}, spent ${ta.spent}`)
        await fx.until(() => fx.records().some((r: any) => r.kind === 'run'), 'the fresh pass check of the branch')
        must(fx.records().filter((r: any) => r.kind === 'run').every((r: any) => r.code === 0), 'the fresh pass did not start from the last commit of the branch')
        // The live build is left alone.
        await sleep(3000)
        board = await fx.board()
        const tb = board.tickets.find((t: any) => t.id === 'app2/01')
        log('B', JSON.stringify({ passes: tb.passes, spent: tb.spent, builds: tb.builds, session: tb.session, column: tb.column }))
        must(tb.session && tb.session.id === b.session.id, `the live build's session changed: ${JSON.stringify(tb.session)}`)
        must(tb.passes === 1 && tb.column === 'building', `the live build moved: passes ${tb.passes}, ${tb.column}`)
        must(!ev.some((e) => e.id === 'app2/01' && (e.type === 'board:build-died' || e.class === 'died')), 'the live build was ended as died')
        const later = fx.boardEvents().filter((e) => e.id === 'app2/01' && (e.type === 'board:build-died' || e.type === 'board:session-ended' || (e.type === 'board:pass-ended' && e.pass >= 2)))
        must(later.length === 0, `the live build got an end or a new pass: ${JSON.stringify(later)}`)
        must(launches(fx, 'builder').length === launchesBefore + 1, 'more than one fresh pass started')
      },
    )
  } finally {
    for (const p of pids) { try { process.kill(p, 'SIGCONT') } catch {} killGroup(p) }
  }
}

/** A run whose first build ends on a git that fails under load while the machine is full. Returns once the board shows the run waiting. */
async function fullMachine(body: (fx: Fx, stubs: ReturnType<typeof busyStubs>) => Promise<void>) {
  const stubs = busyStubs()
  stubs.flag('git_fail', true)
  stubs.flag('ps_full', true)
  await withFx(
    {
      subtree: 'app',
      tickets: { '01-one.md': ticketText('One') },
      targets: { test: 'true' },
      builders: [reply({ 'one.txt': '1\n' }), reply({ 'one.txt': '2\n' })],
      pathFront: [stubs.bin],
      // The machine reading comes from the programs on the path: no setting names the load.
      env: { WERK_MACHINE_LOAD: '' },
    },
    async (fx) => {
      const started = await fx.werk(['run', 'app'])
      must(started.code === 0, `werk run failed: ${started.err}`)
      try {
        await body(fx, stubs)
      } catch (e) {
        if (process.env.PIPEC_DEBUG) log('events', JSON.stringify(fx.boardEvents().map((x) => [x.type, x.id ?? x.run, x.reason ?? x.to ?? x.waiting ?? ''])), JSON.stringify((await fx.board()).runs))
        throw e
      }
    },
  )
}
const waiting = async (fx: Fx) => (await fx.board()).runs.find((r: any) => r.id === 'app.r1')?.waiting === true

async function case3() {
  await fullMachine(async (fx, stubs) => {
    // git fails for about 12 s on every try, the build ends outside its code, and the run waits for a healthy machine.
    await fx.until(() => waiting(fx), 'the run to wait for a healthy machine', 60000)
    const t = (await fx.board()).tickets[0]
    log('waiting; ticket', t.column, t.reason, 'builds', t.builds)
    must(t.column === 'ready' && /outside its code/.test(t.reason), `ticket is ${t.column}: ${t.reason}`)
    const first = launches(fx, 'builder').length
    await sleep(3000)
    must(first === 1 && launches(fx, 'builder').length === 1 && (await fx.board()).tickets[0].builds === 1, `a new build of the ticket started while the run waits (launches ${launches(fx, 'builder').length}, builds ${(await fx.board()).tickets[0].builds})`)
    must(await waiting(fx), 'the run stopped waiting while the machine was still full')
    // The machine gets healthy: the wait ends at its next look (every 30 s).
    stubs.flag('git_fail', false)
    stubs.flag('ps_full', false)
    const t0 = Date.now()
    await fx.until(async () => !(await waiting(fx)), 'the wait to end', 45000)
    log('the wait ended', Date.now() - t0, 'ms after the machine got healthy')
    must(Date.now() - t0 <= 35000, `the wait ended after ${Date.now() - t0} ms, more than about 30 s`)
    await fx.until(async () => (await fx.board()).tickets[0].column === 'done', 'the ticket to build and merge', 60000)
    must(launches(fx, 'builder').length === 2 && (await fx.board()).tickets[0].builds === 2, 'the ticket did not build again after the wait')
  })
}

async function case4() {
  await fullMachine(async (fx) => {
    await fx.until(() => waiting(fx), 'the run to wait for a healthy machine', 60000)
    const first = launches(fx, 'builder').length
    const stopped = await fx.werk(['run', 'app', '--stop'])
    log(stopped.out, stopped.err)
    must(stopped.code === 0, `run --stop failed: ${stopped.err}`)
    const b = await fx.board()
    const run = b.runs.find((r: any) => r.id === 'app.r1')
    log('run after stop', JSON.stringify(run), 'ticket', b.tickets[0].column)
    must(run.waiting !== true, 'the board still shows the run waiting')
    must(run.pid === null && run.stopped, `the run is not stopped: pid ${run.pid}, stopped ${run.stopped}`)
    await sleep(3000)
    const after = await fx.board()
    must(launches(fx, 'builder').length === first, 'a builder started after the stop')
    must(after.tickets[0].column !== 'building' && after.tickets[0].builds === 1, `the ticket builds: ${after.tickets[0].column}, builds ${after.tickets[0].builds}`)
    must(after.runs.find((r: any) => r.id === 'app.r1').waiting !== true, 'the wait came back')
  })
}

import { cpus, loadavg } from 'node:os'
const perCpu = () => (loadavg()[0] ?? 0) / Math.max(1, cpus().length)

/** A check that never finishes, on a quiet machine. The product's own setting for the time limit of a round stands in for 300 seconds: 3 seconds. */
async function case6() {
  // The machine must be quiet (below 0.7 per processor) when the round ends: wait until it is, and stop if it does not get quiet.
  const deadline = Date.now() + 90000
  while (perCpu() >= 0.5 && Date.now() < deadline) await sleep(2000)
  must(perCpu() < 0.7, `precondition: the machine is not quiet (load per processor ${perCpu().toFixed(2)})`)
  await withFx(
    {
      subtree: 'app',
      tickets: { '01-one.md': ticketText('One') },
      targets: { test: 'sleep 1000' },
      builders: [reply({ 'one.txt': '1\n' }), reply({ 'one.txt': '2\n' })],
      env: { WERK_CHECK_LIMIT_MS: '3000', WERK_MACHINE_LOAD: '0' },
    },
    async (fx) => {
      must((await fx.werk(['run', 'app'])).code === 0, 'werk run failed')
      const t0 = Date.now()
      const step = await fx.until(
        async () => (await fx.pipeline()).steps.find((s: any) => s.kind === 'check' && s.id.endsWith('.p1.check-test') && s.result),
        'the end of the check',
        60000,
      )
      const took = Date.now() - t0
      log('load per processor at the end of the check', perCpu().toFixed(2), 'check step', JSON.stringify(step))
      must(perCpu() < 0.7, `precondition: the machine became busy (load per processor ${perCpu().toFixed(2)})`)
      const drawer = await fx.api('board.ticket', { id: 'app/01' })
      const shown = drawer.builds[0].steps.find((s: any) => s.id === step.id)
      log('output', JSON.stringify(shown?.output))
      must(step.result === 'red' && step.cause === 'infra', `the check ended ${step.result}, cause ${step.cause}; want red, infra`)
      must(/check infrastructure: make test was killed at its time limit after 3 s, 1 round of 3 s/.test(shown?.output ?? ''), `the output does not name the time limit and one round: ${shown?.output}`)
      must(step.wallMs >= 2900 && step.wallMs < 6000, `the check ran ${step.wallMs} ms, want killed at once at 3 s`)
      await fx.werk(['run', 'app', '--stop'])
    },
  )
}

main({ '1': case1, '2': case2, '3': case3, '4': case4, '6': case6 })
