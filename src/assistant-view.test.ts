// #chat-assistant: which lines and tasks of the assistant's conversation the pane shows.
import { describe, expect, test } from 'bun:test'
import { shortName, shownInAssistant, shownTasks } from '../web/assistant-view.js'

describe('a line of the assistant', () => {
  test('a marked line shows, and its result only as the answer of the person', () => {
    expect(shownInAssistant({ own: true, from: 'tool', text: 'Read a.ts' })).toBe(true)
    expect(shownInAssistant({ own: true, from: 'agent', text: 'plain' })).toBe(true)
    expect(shownInAssistant({ own: true, from: 'result', text: 'a report' })).toBe(false)
    expect(shownInAssistant({ own: true, from: 'result', text: 'Retry once', answer: true })).toBe(true)
  })

  test('an unmarked line shows only in a shape the assistant writes', () => {
    const topic = { id: 't1' }
    const shown = [
      { from: 'you', text: 'hi' },
      { from: 'agent', text: '[t1] ok', topic },
      { from: 'system', text: 'New session ab.' },
      { from: 'system', text: '\u25c0 compare', late: true, topic },
      { from: 'tool', text: 'Agent [t1] compare', topic, id: 'm:x4' },
      { from: 'tool', text: 'Bash werk request "Retries are three"', id: 'm:1' },
      { from: 'tool', text: 'SendMessage', id: 'm:2' },
    ]
    const not = [
      { from: 'agent', text: 'a note', id: 'm:x1' },
      { from: 'thinking', text: 'hm' },
      { from: 'result', text: 'output' },
      { from: 'system', text: '\u25c0 cat > sim.ts', late: true },
      { from: 'tool', text: 'Bash cd /tmp', id: 'm:1' },
      { from: 'tool', text: 'Bash werk request "x"', id: 'm:x1' },
      { from: 'tool', text: 'SendMessage' + ' more', id: 'm:2' },
    ]
    expect(shown.filter((m) => !shownInAssistant(m))).toEqual([])
    expect(not.filter((m) => shownInAssistant(m))).toEqual([])
  })
})

describe('the background line of the assistant', () => {
  test('it names marked tasks and unmarked subagents, and no unmarked shell task', () => {
    const tasks = [
      { type: 'local_agent', description: 'a' },
      { type: 'local_bash', description: 'script' },
      { type: 'local_bash', description: 'b', own: true },
    ]
    expect(shownTasks(tasks).map((t: { description: string }) => t.description)).toEqual(['a', 'b'])
  })

  test('a name is one short line', () => {
    expect(shortName('\n  compare layouts\nsecond')).toBe('compare layouts')
    expect(shortName('x'.repeat(200))).toBe(`${'x'.repeat(59)}\u2026`)
    expect(shortName(undefined)).toBe('')
  })
})
