import { expect, test } from 'bun:test'
import { answersOf, createFormStore, optionLetter, parseQuestions, setText, togglePick } from './question-form.ts'

const input = {
  questions: [
    {
      question: 'Which store?',
      header: 'Store',
      multiSelect: false,
      options: [{ label: 'File', description: 'A file' }, { label: 'Db' }, { nope: 1 }],
    },
    { question: 'Which checks?', multiSelect: true, options: [{ label: 'Lint' }, { label: 'Types' }] },
    { header: 'no question' },
  ],
}

test('the questions of a call are read with their options, and an entry of another shape is left out', () => {
  const questions = parseQuestions(input)
  expect(questions).toHaveLength(2)
  expect(questions[0]).toEqual({
    question: 'Which store?',
    header: 'Store',
    multiple: false,
    options: [{ label: 'File', description: 'A file' }, { label: 'Db' }],
  })
  expect(questions[1]?.multiple).toBe(true)
  expect(parseQuestions('x')).toEqual([])
  expect(optionLetter(0)).toBe('A')
  expect(optionLetter(2)).toBe('C')
})

test('a single choice replaces its pick, a multiple choice toggles, and free text is kept apart', () => {
  const [single, multi] = parseQuestions(input) as [ReturnType<typeof parseQuestions>[0], ReturnType<typeof parseQuestions>[0]]
  let picks = togglePick({}, single, 'File')
  picks = togglePick(picks, single, 'Db')
  expect(picks[single.question]?.picks).toEqual(['Db'])
  picks = togglePick(picks, single, 'Db')
  expect(picks[single.question]?.picks).toEqual([])
  picks = togglePick(picks, multi, 'Lint')
  picks = togglePick(picks, multi, 'Types')
  picks = togglePick(picks, multi, 'Lint')
  expect(picks[multi.question]?.picks).toEqual(['Types'])
  picks = setText(picks, single, ' something else ')
  expect(picks[single.question]).toEqual({ picks: [], text: ' something else ' })
})

test('the answers hold each filled question, and an empty form gives none', () => {
  const questions = parseQuestions(input)
  const [single, multi] = questions as [(typeof questions)[0], (typeof questions)[0]]
  expect(answersOf(questions, {})).toBeNull()
  let picks = togglePick({}, single, 'File')
  picks = setText(picks, single, ' and logs ')
  picks = setText(picks, multi, 'x')
  picks = setText(picks, multi, '  ')
  expect(answersOf(questions, picks)).toEqual([{ question: 'Which store?', picks: ['File'], text: 'and logs' }])
})

test('the store keeps the picks of a form by its id and tells its listeners', () => {
  const store = createFormStore()
  let told = 0
  const off = store.subscribe(() => told++)
  expect(store.get('a')).toEqual({})
  store.set('a', { q: { picks: ['x'], text: '' } })
  expect(store.get('a').q?.picks).toEqual(['x'])
  store.drop('a')
  store.drop('a')
  off()
  store.set('b', {})
  expect(told).toBe(2)
})
