import { edit, main, must, reply, result, say, ticketText, withFx, log, type Step } from './pipec.ts'

const STEP_R = 'Given a ticket on the board\nWhen I start a build pass on that ticket\nThen the pass starts and shows as running'
const STEP_B = 'Given a ticket on the board\nWhen I start a build pass on that ticket\nThen the pass starts and ends'
const author = (text: string): Step[] => [say(text), result(0.1)]
const OP = 'the operation that starts a build pass'

/** A binder that binds s1 with a test that looks for a file in the checkout under test. */
const bound = (look: string): Step[] => [
  edit('held-out/setup.sh', 'mkdir -p "$WERK_HELD_BASE/project"\ngit -C "$WERK_HELD_BASE/project" init -q\n'),
  edit('held-out/run.sh', 'sh "$(dirname "$0")/$1.check.sh"\n'),
  edit('held-out/s1.check.sh', `work=$(mktemp -d)\ncp -R "$WERK_HELD_BASE" "$work/copy"\n${look}\n`),
  say('{"step":"s1","status":"bound","note":"n"}'),
  result(0.2),
]
const unbound = (owner: string): Step[] => [
  say(`{"step":"s1","status":"unbound","cause":"missing-feature","capability":"${OP}","owner":"${owner}","note":"n"}`),
  result(0.2),
]

async function case4() {
  await withFx(
    {
      subtree: 'app',
      // R is ticket 1. B owns the operation that starts a build pass and is ticket 2: it waits for R, so it is not merged when R reaches its steps.
      tickets: { '01-r.md': ticketText('R'), '02-b.md': ticketText('B', { blockedBy: '1' }) },
      targets: { test: 'true' },
      builders: [reply({ 'r.txt': '1\n' }), reply({ 'b1.txt': '1\n' }), reply({ 'two.txt': '2\n' })],
      roles: {
        'step-author': [author(STEP_R), author(STEP_B)],
        binder: [
          // R's step needs the operation that ticket B builds.
          unbound('app/02'),
          // B's own step needs the operation that B itself builds, and B did not build it on pass 1.
          unbound('self'),
          // Pass 2 of B: the operation is there now.
          bound('test -f "$WERK_HELD_CHECKOUT/two.txt"'),
          // The final run on the merged tree binds R's step.
          bound('test -f "$WERK_HELD_CHECKOUT/two.txt"'),
        ],
      },
    },
    async (fx) => {
      const ran = await fx.werk(['run', 'app', '--wait'])
      log(ran.out, ran.err)
      must(ran.code === 0, `werk run exited ${ran.code}: ${ran.err}`)
      const b = await fx.board()
      const r = b.tickets.find((t: any) => t.id === 'app/01')
      const bt = b.tickets.find((t: any) => t.id === 'app/02')
      log('R held', JSON.stringify(r.held), 'heldFinal', JSON.stringify(r.heldFinal), 'passes', r.passes, 'spent', r.spent, r.column)
      log('B passes', bt.passes, 'spent', bt.spent, bt.column)
      const events = fx.boardEvents().filter((e) => e.type === 'board:held-out')
      log('held events', JSON.stringify(events.map((e) => [e.id, e.pass, e.lines.map((l: any) => [l.step, l.result, l.note])])))
      const rEvent = events.find((e) => e.id === 'app/01' && e.pass === 1)
      must(rEvent && rEvent.lines.length === 1, 'no held-out record for R on pass 1')
      must(rEvent.lines[0].result === 'not-run', `R's step ended ${rEvent.lines[0].result}, want not-run`)
      must(rEvent.lines[0].note.includes('app/02'), `the not-run note does not name the unmerged ticket B: ${rEvent.lines[0].note}`)
      // R's pass does not fail because of the step.
      must(r.passes === 1 && r.spent === 0 && r.column === 'done', `R: passes ${r.passes}, spent ${r.spent}, ${r.column}`)
      const steps = (await fx.pipeline()).steps
      const p1 = steps.find((s: any) => s.id === 'app-01.b1.p1')
      must(p1 && p1.result === 'green', `R pass 1 is ${p1?.result}`)
      // The step of the pass is not red.
      const heldStep = steps.find((s: any) => s.id === 'app-01.b1.p1.held-out')
      must(heldStep && heldStep.result === 'green', `the held-out step of R pass 1 is ${heldStep?.result}`)
      // The step whose own ticket owns the operation and did not build it is red.
      const bEvent = events.find((e) => e.id === 'app/02' && e.pass === 1)
      must(bEvent && bEvent.lines[0].result === 'red', `B's step on pass 1 ended ${bEvent?.lines[0].result}, want red`)
      must(bEvent.lines[0].note.includes('this ticket builds'), `B's red note: ${bEvent.lines[0].note}`)
      const bp1 = steps.find((s: any) => s.id === 'app-02.b1.p1')
      must(bp1 && bp1.result === 'red', `B pass 1 is ${bp1?.result}, want red`)
      must(bt.passes === 2 && bt.spent === 1, `B: passes ${bt.passes}, spent ${bt.spent}`)
      // The digest and the board keep not run apart from red.
      const digest = b.runs[0].digest as string
      must(digest.includes('- app/01 s1 not run:') && !digest.includes('app/01 s1 red'), `the digest does not list R's step as not run, apart from red:\n${digest}`)
      must(r.held[0].result === 'not-run', `the board holds R's step as ${r.held[0].result}`)
    },
  )
}

main({ '4': case4 })
