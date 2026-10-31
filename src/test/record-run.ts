// Run after `bun test`: folds the junit report into one line of the test-run record
// (#vi-flow-ms-tests). It never fails the test run: a missing report is a run that crashed
// before it wrote one, and the test command's own exit code already says that.
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { appendRun, parseJunit, slowTestLines, slowTests } from '../test-runs.ts'

const report = process.argv[2] ?? '.werk/test-run.xml'
if (!existsSync(report)) process.exit(0)
const xml = readFileSync(report, 'utf8')
appendRun(parseJunit(xml, new Date().toISOString()))
// #ms-test-runs-slow: a test near its time limit is named in the run's own output.
for (const line of slowTestLines(slowTests(xml))) console.log(line)
// A later run that crashes before it writes a report must not record this one again.
rmSync(report, { force: true })
