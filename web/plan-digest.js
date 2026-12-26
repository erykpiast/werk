// The run digest, split for the plan drawer (#ui-board-plan-heldout). The stored digest stays
// whole for the gate; the drawer shows each part once: the run's summary in the rail, the cards
// to judge at G2 in the Decisions tab, and nothing the Decisions and Held-out tabs already list.

/** Sections the drawer's tabs already show in full. */
const SHOWN_IN_TABS = [/^Decisions the agents made\b/, /^Held-out evidence\b/, /^Merged$/]
/** Sections about the cards a person accepts at G2. */
const FOR_G2 = [/^Proposed cards\b/, /^Merged, moved or discarded\b/]

/** `{ run, cards }`: markdown for the rail's Run section and for the Decisions tab's
 *  "Cards for G2". The text before the first section belongs to the run. */
export function splitDigest(text) {
  const run = []
  const cards = []
  let into = run
  let head = true
  for (const line of String(text ?? '').split('\n')) {
    const h = /^## (.*)$/.exec(line)
    if (h) {
      head = false
      into = SHOWN_IN_TABS.some((r) => r.test(h[1])) ? null : FOR_G2.some((r) => r.test(h[1])) ? cards : run
    }
    // The digest's own title names the run, which the drawer's header already does.
    if (head && /^# /.test(line)) continue
    into?.push(line)
  }
  return { run: run.join('\n').trim(), cards: cards.join('\n').trim() }
}
