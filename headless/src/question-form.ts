import type { QuestionAnswer } from '@werk/wire'

/** One question of the agent: its words, its lettered options with descriptions, and whether more than one may be picked (#chat-question-form). */
export interface FormQuestion {
  question: string
  header?: string
  multiple: boolean
  options: { label: string; description?: string }[]
}

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object'

/** The questions in the input of the agent's question call. An entry of another shape is left out. */
export function parseQuestions(input: unknown): FormQuestion[] {
  const list = isObject(input) && Array.isArray(input.questions) ? input.questions : []
  return list.flatMap((entry): FormQuestion[] => {
    if (!isObject(entry) || typeof entry.question !== 'string') return []
    const options = (Array.isArray(entry.options) ? entry.options : []).flatMap((option): FormQuestion['options'] => {
      if (!isObject(option) || typeof option.label !== 'string') return []
      return [{ label: option.label, ...(typeof option.description === 'string' ? { description: option.description } : {}) }]
    })
    return [
      {
        question: entry.question,
        ...(typeof entry.header === 'string' ? { header: entry.header } : {}),
        multiple: entry.multiSelect === true,
        options,
      },
    ]
  })
}

/** The letter of an option: A, B, C. */
export const optionLetter = (index: number): string => String.fromCharCode(65 + (index % 26))

/** What the person has filled in for each question, by the question's words. */
export type FormPicks = Record<string, { picks: string[]; text: string }>

/** The picks after one option is clicked. A single choice replaces the pick, a multiple choice toggles it. */
export function togglePick(picks: FormPicks, question: FormQuestion, label: string): FormPicks {
  const now = picks[question.question] ?? { picks: [], text: '' }
  const next = question.multiple
    ? now.picks.includes(label)
      ? now.picks.filter((pick) => pick !== label)
      : [...now.picks, label]
    : now.picks.includes(label)
      ? []
      : [label]
  return { ...picks, [question.question]: { ...now, picks: next } }
}

export function setText(picks: FormPicks, question: FormQuestion, text: string): FormPicks {
  const now = picks[question.question] ?? { picks: [], text: '' }
  return { ...picks, [question.question]: { ...now, text } }
}

/** The answers to send: every question that has a pick or typed words. Null when none has, so an empty form sends nothing. */
export function answersOf(questions: FormQuestion[], picks: FormPicks): QuestionAnswer[] | null {
  const answers = questions.flatMap((question): QuestionAnswer[] => {
    const filled = picks[question.question]
    if (!filled || (filled.picks.length === 0 && filled.text.trim() === '')) return []
    return [{ question: question.question, picks: filled.picks, ...(filled.text.trim() === '' ? {} : { text: filled.text.trim() }) }]
  })
  return answers.length === 0 ? null : answers
}

/**
 * The picks of every open form, kept outside the drawn page so that a redraw does not clear a half-filled form (#chat-question-form).
 * A form is read and changed by the id of its question.
 */
export interface FormStore {
  get(id: string): FormPicks
  set(id: string, picks: FormPicks): void
  drop(id: string): void
  subscribe(listener: () => void): () => void
}

export function createFormStore(): FormStore {
  const forms = new Map<string, FormPicks>()
  const listeners = new Set<() => void>()
  const empty: FormPicks = {}
  const tell = () => {
    for (const listener of listeners) listener()
  }
  return {
    get: (id) => forms.get(id) ?? empty,
    set(id, picks) {
      forms.set(id, picks)
      tell()
    },
    drop(id) {
      if (forms.delete(id)) tell()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

/** The store of the page: one module instance, so a remounted pane finds the picks again. */
export const pageForms: FormStore = createFormStore()
