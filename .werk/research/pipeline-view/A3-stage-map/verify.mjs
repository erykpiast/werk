// Checks that the numbers of the views agree and that no token shape is in the data.
import { chromium } from '/Users/eryk.napierala/conductor/workspaces/werk/iqaluit/node_modules/playwright/index.mjs'
import fs from 'fs'
const here = import.meta.dir
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
await page.goto(`file://${here}/index.html`)
console.log(await page.evaluate(() => {
  const stageCost = Object.keys(STAGES).reduce((a, k) => a + (stageFacts(k).cost ?? 0), 0)
  const stageSessions = Object.keys(STAGES).reduce((a, k) => a + stageFacts(k).sessions, 0)
  const ticketCost = D.tickets.reduce((a, t) => a + ticketSessions(t.id).filter((s) => s.step === 'build.tickets').reduce((b, s) => b + (s.costUsd ?? 0), 0), 0)
  return {
    totalCost: runCost.toFixed(2), stageCost: stageCost.toFixed(2), sessions: D.sessions.length, stageSessions,
    ticketsStepCost: facts('build.tickets').cost.toFixed(2), sumOfTicketViews: ticketCost.toFixed(2),
    heldout: { ran, red: n('fail'), total: STEPS.length, waiting: n('waiting'), running: n('running'), notRun: n('not-run') },
    tickets: { all: D.tickets.length, merged: merged.length, parked: parked.length, filed: D.tickets.filter((t) => t.followUpOf || t.monitor).length, byKind: ['final', 'red-main', 'flaky', 'slow'].map((k) => filedBy(k).length) },
    decisions: decisions.length, unknownSteps: D.sessions.filter((s) => !P[s.step]).length,
  }
}))
const text = fs.readFileSync(`${here}/data.js`, 'utf8')
const hits = text.match(/sk-ant-[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abp]-[0-9A-Za-z-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY|eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\./g)
console.log('token shapes', hits ? hits.length : 0, 'data.js MB', (text.length / 1e6).toFixed(1))
await browser.close()
