import {
  type AskDecision,
  answersOf,
  type FormPicks,
  type FormQuestion,
  type FormStore,
  type OpenAsk,
  optionLetter,
  parseQuestions,
  type QuestionAnswer,
  setText,
  togglePick,
} from '@werk/headless'
import { useSyncExternalStore } from 'react'
import { Button } from '../components/ui/button.tsx'
import { Input } from '../components/ui/input.tsx'

/** The tool whose call is a question to the person (#chat-question-form). */
const QUESTION_TOOL = 'AskUserQuestion'

export type Answer = (id: string, decision: AskDecision, answers?: QuestionAnswer[]) => void

/** The words the Always allow button shows: the rules and folders that Claude Code suggested (#chat-always-allow). */
export const suggestionOf = (ask: OpenAsk): string => [...ask.rules, ...ask.directories].join(', ')

/** The questions of an ask that the pane draws as a form, or none when the ask is a plain call (#chat-question-form). */
export const formQuestions = (ask: OpenAsk): FormQuestion[] => (ask.tool === QUESTION_TOOL ? parseQuestions(ask.input) : [])

const bar = 'border-t border-l-4 border-l-status-open bg-background px-3 py-2 text-xs'

function Approval({ ask, busy, onAnswer }: { ask: OpenAsk; busy: boolean; onAnswer: Answer }) {
  const suggestion = suggestionOf(ask)
  return (
    <div data-ask={ask.id} data-ask-kind="approval" className={bar}>
      <p className="font-medium">
        Allow <span data-ask-tool="">{ask.tool}</span>?
      </p>
      <pre data-ask-call="" className="mt-1 max-h-40 overflow-auto rounded-sm bg-muted p-1.5 break-words whitespace-pre-wrap">
        {JSON.stringify(ask.input, null, 2)}
      </pre>
      {ask.reason !== undefined && (
        <p data-ask-reason="" className="mt-1 break-words text-muted-foreground">
          {ask.reason}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-1.5">
        <Button size="sm" disabled={busy} onClick={() => onAnswer(ask.id, 'allow')}>
          Allow once
        </Button>
        {suggestion !== '' && (
          <Button size="sm" variant="outline" disabled={busy} title={suggestion} onClick={() => onAnswer(ask.id, 'always')} className="max-w-full">
            <span className="truncate">Always allow {suggestion}</span>
          </Button>
        )}
        <Button size="sm" variant="outline" disabled={busy} onClick={() => onAnswer(ask.id, 'deny')}>
          Deny
        </Button>
      </div>
    </div>
  )
}

function Question({ id, question, picks, onChange }: { id: string; question: FormQuestion; picks: FormPicks; onChange: (next: FormPicks) => void }) {
  const filled = picks[question.question] ?? { picks: [], text: '' }
  return (
    <fieldset data-question="" className="mt-2 min-w-0 space-y-1">
      <legend className="font-medium break-words">
        {question.header !== undefined && <span className="mr-1.5 text-muted-foreground">{question.header}</span>}
        {question.question}
      </legend>
      {question.options.map((option, index) => (
        <label key={option.label} htmlFor={`${id}-${index}`} data-option="" className="flex cursor-pointer items-start gap-1.5">
          <Input
            id={`${id}-${index}`}
            type={question.multiple ? 'checkbox' : 'radio'}
            name={question.question}
            checked={filled.picks.includes(option.label)}
            onChange={() => onChange(togglePick(picks, question, option.label))}
            className="mt-0.5 size-3.5 w-3.5 shrink-0 px-0"
          />
          <span className="min-w-0 break-words">
            <span className="font-medium">{optionLetter(index)}</span> {option.label}
            {option.description !== undefined && <span className="text-muted-foreground"> — {option.description}</span>}
          </span>
        </label>
      ))}
      <Input
        aria-label={`Something else for: ${question.question}`}
        placeholder="Something else"
        value={filled.text}
        onChange={(event) => onChange(setText(picks, question, event.target.value))}
      />
    </fieldset>
  )
}

function Form({
  ask,
  questions,
  forms,
  busy,
  onAnswer,
}: {
  ask: OpenAsk
  questions: FormQuestion[]
  forms: FormStore
  busy: boolean
  onAnswer: Answer
}) {
  // The picks live in the store, outside this component, so a redraw leaves a half-filled form as it is (#chat-question-form).
  const picks = useSyncExternalStore(forms.subscribe, () => forms.get(ask.id))
  const answers = answersOf(questions, picks)
  return (
    <div data-ask={ask.id} data-ask-kind="question" className={bar}>
      {questions.map((question, at) => (
        <Question key={question.question} id={`${ask.id}-${at}`} question={question} picks={picks} onChange={(next) => forms.set(ask.id, next)} />
      ))}
      <div className="mt-2 flex gap-1.5">
        <Button size="sm" disabled={busy || answers === null} onClick={() => answers && onAnswer(ask.id, 'answer', answers)}>
          Submit answer
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => onAnswer(ask.id, 'deny')}>
          Decline
        </Button>
      </div>
    </div>
  )
}

export interface ChatAsksProps {
  asks: OpenAsk[]
  /** The questions with an answer on its way: one click disables the bar (#chat-approval). */
  busy: ReadonlySet<string>
  forms: FormStore
  onAnswer: Answer
}

/** The open questions, stacked above the header row, oldest first. Each has an amber left border (#chat-approval, #chat-pane-waiting). */
export function ChatAsks({ asks, busy, forms, onAnswer }: ChatAsksProps) {
  return (
    <div data-slot="asks" className="shrink-0 max-h-[60%] overflow-y-auto">
      {asks.map((ask) => {
        const questions = formQuestions(ask)
        return questions.length > 0 ? (
          <Form key={ask.id} ask={ask} questions={questions} forms={forms} busy={busy.has(ask.id)} onAnswer={onAnswer} />
        ) : (
          <Approval key={ask.id} ask={ask} busy={busy.has(ask.id)} onAnswer={onAnswer} />
        )
      })}
    </div>
  )
}
