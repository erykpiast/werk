import { expect, test } from 'bun:test'
import { BOARD_LOG_FILE, ignoreFileText, rootEvents } from './create.ts'

test('the two top cards are titled after the folder', () => {
  const events = rootEvents('my-shop', 'eryk', '2026-01-01T00:00:00Z')
  expect(events.map((e) => [e.id, e.title])).toEqual([
    ['what', 'What my-shop does'],
    ['how', 'How my-shop is built'],
  ])
  expect(events.every((e) => e.actor === 'eryk' && e.type === 'map:root-added')).toBe(true)
})

test('the ignore file keeps every file but the log, the pipeline log and itself', () => {
  expect(ignoreFileText().split('\n').filter(Boolean)).toEqual(['*', '!.gitignore', '!log.jsonl', '!pipeline.jsonl'])
})

test('the ignore file does not list the board log, so the board stays on this machine', () => {
  expect(ignoreFileText()).not.toContain('board')
  expect(BOARD_LOG_FILE).toBe('board.jsonl')
})
