import {
  type Box,
  type BoxState,
  failureOf,
  type PassTab,
  passColumns,
  passTabs,
  selectedTab,
  type Status,
  type TabState,
  type Tone,
  wallText,
} from '@werk/headless'
import type { DrawerBuild, DrawerStep } from '@werk/wire'
import { type ReactNode, useState } from 'react'
import { Button } from '../components/ui/button.tsx'
import { cn } from '../lib/cn.ts'

const TONE: Record<Tone, string> = {
  building: 'border-proposed bg-proposed/10',
  failed: 'border-stale bg-stale/10',
  blocked: 'border-status-open bg-status-open/10',
  done: 'border-status-decided bg-status-decided/10',
  plain: 'border-border bg-muted/40',
}

/** The status line at the top of the wide pane: blue building, red failed, amber blocked, green done (#ui-board-status). */
export const StatusLine = ({ status }: { status: Status }) => (
  <div data-status-line="" data-tone={status.tone} className={cn('flex flex-col gap-0.5 rounded-md border-l-4 px-3 py-2', TONE[status.tone])}>
    <p data-text="status" className="font-medium break-words">
      {status.headline}
    </p>
    {status.detail !== '' && (
      <p data-text="status-detail" className="text-xs break-words text-muted-foreground">
        {status.detail}
      </p>
    )}
  </div>
)

const TAB: Record<TabState, string> = {
  running: 'border-proposed text-proposed',
  failed: 'border-stale text-stale',
  passed: 'border-status-decided text-status-decided',
  free: 'border-border text-muted-foreground',
  'not-started': 'border-border text-muted-foreground',
}

const BOX: Record<BoxState, string> = {
  running: 'border-proposed',
  passed: 'border-status-decided',
  failed: 'border-stale',
  'never-started': 'border-dashed border-border text-muted-foreground',
}

const BOX_WORD: Record<BoxState, string> = { running: 'running', passed: 'passed', failed: 'failed', 'never-started': 'never started' }

function Boxes({ columns, chosen, onChoose }: { columns: Box[][]; chosen: string | undefined; onChoose: (id: string | undefined) => void }) {
  if (columns.length === 0) return <p className="text-muted-foreground">This pass has no steps yet.</p>
  return (
    <div data-pipeline="" className="flex items-start overflow-x-auto pb-1">
      {columns.map((column, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a column has no id of its own, and the columns are rebuilt from the steps on each read.
        <div key={index} className="flex items-start">
          {index > 0 && <span aria-hidden="true" className="mt-4 h-px w-5 shrink-0 bg-border" />}
          <div data-column-index={index} className="flex flex-col gap-1.5">
            {column.map((box) => (
              <Button
                key={box.step?.id ?? box.name}
                variant="ghost"
                data-box={box.name}
                data-box-state={box.state}
                aria-pressed={box.step !== undefined && chosen === box.step.id}
                disabled={box.step === undefined}
                onClick={() => box.step && onChoose(chosen === box.step.id ? undefined : box.step.id)}
                className={cn('h-auto min-w-28 flex-col items-start gap-0 rounded-md border px-2 py-1 text-left', BOX[box.state])}
              >
                <span className="font-mono text-xs">{box.name}</span>
                <span className="text-xs text-muted-foreground">
                  {BOX_WORD[box.state]}
                  {box.step?.wallMs !== undefined && ` · ${wallText(box.step.wallMs)}`}
                </span>
              </Button>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

const Detail = ({ name, children }: { name: string; children: ReactNode }) => (
  <section data-section="box-details" data-box-details={name} className="flex flex-col gap-1.5 rounded-md border p-2">
    <h4 className="font-mono text-xs font-semibold">{name}</h4>
    {children}
  </section>
)

/** What a click on a box shows: a check's issues, the grader's score and comment for each card, a reviewer's findings, and for a red box its gate and cause (#ui-board-pipeline). */
function BoxDetails({ build, pass, step, name }: { build: DrawerBuild; pass: number; step: DrawerStep; name: string }) {
  const grade = step.kind === 'grade' ? build.grades.find((entry) => entry.pass === pass) : undefined
  return (
    <Detail name={name}>
      {step.result === 'red' && (
        <p data-text="gate-cause">
          Gate {step.gate ?? failureOf(build, pass).gate}
          {step.cause === undefined ? '' : `, cause ${step.cause}`}
        </p>
      )}
      {step.output !== undefined && (
        <pre data-text="check-output" className="max-h-60 overflow-auto rounded-md bg-muted/50 p-2 font-mono text-xs whitespace-pre-wrap">
          {step.output}
        </pre>
      )}
      {grade && (
        <ul data-list="grade" className="flex flex-col gap-1">
          {grade.lines.map((line) => (
            <li key={line.item} data-grade-line={line.item} className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-mono text-xs">{line.item.startsWith('card:') ? `#${line.item.slice(5)}` : line.item}</span>
              <span data-text="score" className={cn('rounded-sm border px-1 text-xs', line.passed ? 'text-status-decided' : 'text-stale')}>
                {line.score} of 5
              </span>
              <span className="min-w-0 break-words">{line.gap === '' ? 'No gap.' : line.gap}</span>
            </li>
          ))}
          {grade.missing.length > 0 && <li className="text-muted-foreground">Left out: {grade.missing.join(', ')}</li>}
        </ul>
      )}
      {step.findings !== undefined && (
        <ul data-list="findings" className="flex flex-col gap-1 font-mono text-xs">
          {step.findings.length === 0 && <li className="font-sans text-sm text-muted-foreground">No finding.</li>}
          {step.findings.map((finding) => (
            <li key={finding} className="break-words">
              {finding}
            </li>
          ))}
        </ul>
      )}
    </Detail>
  )
}

/**
 * Every pass of every build as one row of tabs, oldest first, and below it the steps of the selected pass as boxes in columns (#ui-board-pipeline, #ui-board-box-columns).
 * The running pass is selected first, else the last. A choice stays through a refresh while its pass is still there.
 */
export function PassPipeline({ builds, live }: { builds: DrawerBuild[]; live: boolean }) {
  const [chosenTab, setChosenTab] = useState<string | undefined>()
  const [chosenBox, setChosenBox] = useState<string | undefined>()
  const tabs = passTabs(builds, live)
  const tab: PassTab | undefined = selectedTab(tabs, chosenTab)
  if (tab === undefined) {
    return (
      <section data-section="passes">
        <p className="text-muted-foreground">No pass has started.</p>
      </section>
    )
  }
  const build = builds.find((entry) => entry.n === tab.build) as DrawerBuild
  const columns = passColumns(build, tab.pass)
  const step = columns.flat().find((box) => box.step?.id === chosenBox)?.step
  const name = columns.flat().find((box) => box.step?.id === chosenBox)?.name
  return (
    <section data-section="passes" className="flex flex-col gap-2">
      <div role="tablist" aria-label="Passes" data-tabs="" className="flex flex-wrap items-center">
        {tabs.map((entry) => (
          <Button
            key={entry.label}
            role="tab"
            variant="outline"
            size="sm"
            data-pass-tab={entry.label}
            data-tab-state={entry.state}
            aria-selected={entry.label === tab.label}
            onClick={() => {
              setChosenTab(entry.label)
              setChosenBox(undefined)
            }}
            className={cn('font-mono', TAB[entry.state], entry.gap && 'ml-3', entry.label === tab.label && 'bg-muted')}
          >
            {entry.label}
          </Button>
        ))}
      </div>
      <Boxes columns={columns} chosen={chosenBox} onChoose={setChosenBox} />
      {step && name && <BoxDetails build={build} pass={tab.pass} step={step} name={name} />}
    </section>
  )
}
