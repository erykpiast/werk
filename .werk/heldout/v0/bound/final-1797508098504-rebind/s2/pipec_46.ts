import { grade, main, must, reply, say, result, verdict, ticketText, withFx, log, finding, type Fx } from './pipec.ts'

const SUB = 'build-grade-defer'
const CARD = `card:${SUB}`
const files = (n: number) => Array.from({ length: n }, (_, i) => reply({ [`f${i + 1}.txt`]: `${i + 1}\n` }))
const pass = () => grade(verdict('criterion-1', 5), verdict(CARD, 5), verdict('scope', 5))
// A failing grade that holds the criterion low, so that no pass before the last one is small.
const failing = (n: number) => grade(verdict('criterion-1', 2), verdict(CARD, 2), verdict('scope', 5), `${n}`)
const small = (gap: string) => grade(verdict('criterion-1', 5), verdict(CARD, 2, { gap }), verdict('scope', 5))
const base = (o: { builders: number; graders: ReturnType<typeof grade>[]; reviewers?: any }) => ({
  subtree: SUB,
  tickets: { '01-one.md': ticketText('One', { cites: SUB }) },
  targets: { test: 'true' },
  builders: files(o.builders),
  graders: o.graders,
  ...(o.reviewers ? { reviewers: o.reviewers } : {}),
})
const ID = `${SUB}/01`
const followUps = (b: any) => b.tickets.filter((t: any) => t.id !== ID)

async function followUpText(fx: Fx, id: string) {
  const d = await fx.api('board.ticket', { id })
  return d.brief as { whatToBuild: string; cites: string[]; criteria: string[] }
}

/** The pass steps of the pipeline log in order, with result and cause. */
async function passSteps(fx: Fx) {
  return (await fx.pipeline()).steps.filter((s: any) => s.kind === 'pass').map((s: any) => [s.id, s.result, s.cause ?? ''])
}

async function lastCounted(gap: string, check: (fx: Fx, b: any) => Promise<void>) {
  await withFx(
    base({ builders: 6, graders: [failing(1), failing(2), failing(3), failing(4), small(gap), pass(), pass(), pass()] }),
    async (fx) => {
      const ran = await fx.werk(['run', SUB, '--wait'])
      log(ran.out, ran.err)
      must(ran.code === 0, `werk run exited ${ran.code}: ${ran.err}`)
      const b = await fx.board()
      log(JSON.stringify(b.tickets.map((t: any) => [t.id, t.column, t.passes, t.spent, t.cap, t.blockedBy, t.title])))
      await check(fx, b)
    },
  )
}

async function case1() {
  const gap = 'The plan table shows no row for the country default, see the card text.'
  await lastCounted(gap, async (fx, b) => {
    const t1 = b.tickets.find((t: any) => t.id === ID)
    must(t1?.column === 'done', `source ticket is ${t1?.column}, not done`)
    must(t1.passes === 5 && t1.spent === 4 && t1.cap === 5, `source passes/spent/cap = ${t1.passes}/${t1.spent}/${t1.cap}, want 5/4/5`)
    must(fx.tgit('log', '--format=%s', 'main').includes(`werk: merge ${ID}`), 'the work of the source ticket is not merged on main')
    const f = followUps(b)
    must(f.length === 1, `want exactly one follow-up ticket, board has ${f.length}`)
    const fu = f[0]
    must(fu.blockedBy.includes(ID), `follow-up is not blocked by the source ticket: ${JSON.stringify(fu.blockedBy)}`)
    const brief = await followUpText(fx, fu.id)
    must(brief.cites.includes(SUB), `follow-up cites ${JSON.stringify(brief.cites)}, not ${SUB}`)
    must(brief.whatToBuild.includes(gap), `follow-up does not quote the gap as written:\n${brief.whatToBuild}`)
    // The follow-up starts only after the source ticket is done: read the order of the board log.
    const ev = fx.boardEvents()
    const doneAt = ev.findIndex((e) => e.type === 'board:moved' && e.id === ID && e.to === 'done')
    const startAt = ev.findIndex((e) => e.type === 'board:build-started' && e.id === fu.id)
    const placedAt = ev.findIndex((e) => e.id === fu.id)
    log('events', { doneAt, startAt, placedAt })
    must(doneAt >= 0, 'no move of the source ticket to done in the board log')
    must(startAt < 0 || startAt > doneAt, 'the follow-up build started before the source ticket was done')
    const first = ev.find((e) => e.id === fu.id)
    log('first event of follow-up', JSON.stringify(first))
    must(!ev.some((e, i) => i < doneAt && e.id === fu.id && (e.to === 'building' || e.to === 'ready')), 'the follow-up moved to ready or building before the source was done')
  })
}

async function case4() {
  const gap = 'The plan list in src/billing/plans/CountryPlans.tsx has no row for each country.'
  await lastCounted(gap, async (fx, b) => {
    const t1 = b.tickets.find((t: any) => t.id === ID)
    must(t1?.column === 'done', `source ticket is ${t1?.column}, not done`)
    const f = followUps(b)
    must(f.length === 1, `want one follow-up ticket, board has ${f.length}`)
    const q = (await followUpText(fx, f[0].id)).whatToBuild
    log(q)
    must(q.includes('CountryPlans.tsx'), 'the quote does not name CountryPlans.tsx')
    must(!q.includes('src/billing') && !q.includes('billing/plans') && !q.includes('plans/CountryPlans'), 'the quote shows a directory part of the path')
  })
}

async function case2() {
  const gap = 'The country column is missing in the plan table.'
  await withFx(base({ builders: 4, graders: [failing(1), failing(2), small(gap), pass(), pass()] }), async (fx) => {
    const ran = await fx.werk(['run', SUB, '--wait'])
    log(ran.out, ran.err)
    must(ran.code === 0, `werk run exited ${ran.code}: ${ran.err}`)
    const steps = await passSteps(fx)
    log(JSON.stringify(steps))
    const p3 = steps.find((s: any) => s[0].endsWith('.p3'))
    must(p3 && p3[1] === 'red', `pass 3 is not red: ${JSON.stringify(p3)}`)
    const b = await fx.board()
    const t = b.tickets.find((x: any) => x.id === ID)
    log(JSON.stringify(b.tickets.map((x: any) => [x.id, x.column, x.passes, x.spent])))
    // The ticket did not merge on pass 3: it needed pass 4.
    must(t.passes === 4 && t.spent === 3, `want 4 passes and 3 counted, got ${t.passes}/${t.spent}`)
    const builder = fx.prompts('builder')
    must(builder.length === 4, `want 4 builder launches, got ${builder.length}`)
    must(builder[3].includes(gap), `the brief of pass 4 does not hold the gap:\n${builder[3]}`)
    must(followUps(b).length === 0, `a follow-up ticket exists: ${JSON.stringify(followUps(b).map((x: any) => x.id))}`)
  })
}

async function case3() {
  await withFx(
    base({ builders: 5, graders: [failing(1), failing(2), failing(3), failing(4), grade(verdict('criterion-1', 2, { gap: 'the criterion is unmet' }), verdict(CARD, 2, { gap: 'a small card gap' }), verdict('scope', 5))] }),
    async (fx) => {
      const ran = await fx.werk(['run', SUB, '--wait'])
      log(ran.out, ran.err)
      must(ran.code === 0, `werk run exited ${ran.code}: ${ran.err}`)
      const b = await fx.board()
      log(JSON.stringify(b.tickets.map((x: any) => [x.id, x.column, x.reason])))
      const t = b.tickets.find((x: any) => x.id === ID)
      must(t.column === 'blocked', `ticket is ${t.column}, want blocked`)
      must(/stuck/.test(t.reason), `no stop reason: ${t.reason}`)
      must(!fx.tgit('log', '--format=%s', 'main').includes(ID), 'the ticket merged')
      must(followUps(b).length === 0, 'a follow-up ticket exists')
    },
  )
}

async function case5() {
  await withFx(
    base({
      builders: 5,
      graders: [failing(1), failing(2), failing(3), failing(4), small('a small gap on the card')],
      reviewers: [[say(finding('HIGH')), result(0.1)], ...Array.from({ length: 10 }, () => [say('Nothing to report.'), result(0.1)])],
    }),
    async (fx) => {
      const ran = await fx.werk(['run', SUB, '--wait'])
      log(ran.out, ran.err)
      must(ran.code === 0, `werk run exited ${ran.code}: ${ran.err}`)
      const b = await fx.board()
      log(JSON.stringify(b.tickets.map((x: any) => [x.id, x.column, x.reason, x.passes, x.spent])))
      log(JSON.stringify(await passSteps(fx)))
      must(fx.records().filter((r: any) => r.role === 'reviewer' && r.kind === 'launch').length >= 1, 'the reviewer never ran at pass 5')
      const t = b.tickets.find((x: any) => x.id === ID)
      must(t.column !== 'done', 'the ticket merged')
      must(!fx.tgit('log', '--format=%s', 'main').includes(ID), 'the ticket merged')
      must(followUps(b).length === 0, 'a follow-up ticket exists')
    },
  )
}

main({ '1': case1, '2': case2, '3': case3, '4': case4, '5': case5 })
