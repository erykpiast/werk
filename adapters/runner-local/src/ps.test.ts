import { expect, test } from 'bun:test'
import { descendants, parseCpuTime, parsePs } from './ps.ts'

test('the CPU time of ps reads in every form it prints', () => {
  expect(parseCpuTime('0:01.50')).toBe(1500)
  expect(parseCpuTime('01:02')).toBe(62000)
  expect(parseCpuTime('2:03:04')).toBe(7384000)
  expect(parseCpuTime('1-00:00:01')).toBe(86401000)
  expect(parseCpuTime('x')).toBeUndefined()
})

test('the process table is read, and the tree below a process is found at any depth', () => {
  const rows = parsePs('  1 0 0:01\n 10 1 0:02.00\n 11 10 0:03\n 12 11 0:04\n 20 1 0:05\njunk\n 30 x 0:01\n')
  expect(rows).toHaveLength(5)
  expect(descendants(rows, 10).map((r) => r.pid)).toEqual([11, 12])
  expect(descendants(rows, 99)).toEqual([])
})
