import { expect, test } from 'bun:test'
import { leavesRecord, parseJunit, recordLine, testRunRecord } from './test-record-lib.ts'

const XML = `<?xml version="1.0"?>
<testsuites>
  <testsuite name="a.test.ts">
    <testcase name="ok" file="a.test.ts" />
    <testcase name="skipped one" file="a.test.ts"><skipped /></testcase>
    <testcase name="bad &amp; sad" file="a.test.ts">
      <failure type="AssertionError" message="expect(received).toBe(expected)">x</failure>
    </testcase>
    <testcase name="slow" file="b.test.ts"><failure type="TimeoutError" message="test timed out" /></testcase>
    <testcase name="named" file="b.test.ts"><error type="Error" message="hit the time limit of 15000ms" /></testcase>
  </testsuite>
</testsuites>`

test('a run counts the tests that ran, not the skipped ones, and names each failed one', () => {
  const { ran, failed } = parseJunit(XML)
  expect(ran).toBe(4)
  expect(failed.map((test) => test.name)).toEqual(['bad & sad', 'slow', 'named'])
})

test('a failure is a timeout when its type or its message names a time limit', () => {
  const { failed } = parseJunit(XML)
  expect(failed.map((test) => test.timeout)).toEqual([false, true, true])
})

test('the record holds when the run ended, the tests that ran, the failed ones and the timeouts counted apart', () => {
  const record = testRunRecord(XML, new Date('2026-12-17T10:00:00Z'))
  expect(record).toMatchObject({ endedAt: '2026-12-17T10:00:00.000Z', ran: 4, timeouts: 2 })
  expect(record.failed).toHaveLength(3)
})

test('a run with no test case leaves an empty record, and character references are read', () => {
  expect(parseJunit('<testsuites />')).toEqual({ ran: 0, failed: [] })
  expect(parseJunit('<testcase name="a&#x41;&#66;&bogus;" file="f"><failure message="m" /></testcase>').failed[0]?.name).toBe('aAB&bogus;')
})

test('the checks of a build in a worktree leave no record', () => {
  expect(leavesRecord(true)).toBe(true)
  expect(leavesRecord(false)).toBe(false)
})

test('a record is one line of JSON', () => {
  const line = recordLine(testRunRecord(XML, new Date(0)))
  expect(line.endsWith('\n')).toBe(true)
  expect(JSON.parse(line).ran).toBe(4)
})
