import { addressOf } from '@werk/headless'
import type { LinkListName, LinkRow, NoteView, PausedTrace, StaleTrace, TargetNote } from '@werk/map'
import { renderTitle } from '@werk/markdown'
import type { ReactNode } from 'react'
import { Markdown } from './markdown.tsx'
import { cardPanels } from './panels.ts'

const HEADINGS: Record<LinkListName, string> = {
  refines: 'Refines',
  alternative_to: 'Alternative to',
  options: 'Options',
  evidence: 'Evidence',
  depends_on: 'Depends on',
  depended_on: 'Depend on this card',
  cited_by: 'Cited by',
}

const day = (at: string) => at.slice(0, 10)

const Title = ({ text }: { text: string }) => (
  // biome-ignore lint/security/noDangerouslySetInnerHtml: the HTML comes from the shared title renderer, which escapes all text.
  <span dangerouslySetInnerHTML={{ __html: renderTitle(text) }} />
)

function Row({ row, ids, view }: { row: LinkRow; ids: ReadonlySet<string>; view: string }) {
  const words = row.reason || row.text
  return (
    <li data-link-row={row.id} data-held={row.held ? '' : undefined} className="rounded-md border bg-card p-2">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <a href={addressOf(view, row.id)} className="font-mono text-xs underline underline-offset-2">
          #{row.id}
        </a>
        <span className="min-w-0 font-medium">
          <Title text={row.title} />
        </span>
        {row.held && (
          <span
            data-tag="pending"
            title="A proposed node holds this link until the person accepts it."
            className="rounded-sm border border-proposed px-1 text-xs text-proposed"
          >
            pending
          </span>
        )}
      </div>
      {words && (
        <div data-link-reason="" className="mt-0.5 text-muted-foreground">
          <Markdown text={words} ids={ids} />
        </div>
      )}
    </li>
  )
}

/** A trace as the marks list prints it (#map-trace): the mark, its origin, the typed words, and the link or the cards between. */
function Trace({ kind, children }: { kind: 'stale' | 'paused'; children: ReactNode }) {
  return (
    <pre data-trace={kind} className="overflow-x-auto rounded-md border bg-muted p-2 font-mono text-xs whitespace-pre-wrap">
      {children}
    </pre>
  )
}

function StaleBlock({ id, trace }: { id: string; trace: StaleTrace }) {
  return (
    <Trace kind="stale">
      {`STALE from #${trace.origin}, ${trace.kind}, ${day(trace.at)}\n`}
      {trace.why && `  ${trace.why}\n`}
      {`  ${id} -> ${trace.origin}${trace.link === 'refines' ? ' (refines)' : trace.linkWhy ? `: ${trace.linkWhy}` : ''}`}
    </Trace>
  )
}

function PausedBlock({ trace }: { trace: PausedTrace }) {
  return (
    <Trace kind="paused">
      {`PAUSED from #${trace.origin}, postponed, ${day(trace.at)}\n`}
      {trace.why && `  ${trace.why}\n`}
      {trace.via.length > 0 && `  via ${trace.via.join(', ')} (nearest to ${trace.origin} first)\n`}
      {`  last hop: ${trace.last}`}
    </Trace>
  )
}

function Target({ note, view }: { note: TargetNote; view: string }) {
  const link = (
    <a href={addressOf(view, note.target)} className="font-mono text-xs underline underline-offset-2">
      #{note.target}
    </a>
  )
  return (
    <li data-target-note={note.target} data-kind={note.kind} className="rounded-md border border-dashed p-2">
      {note.kind === 'chain' ? (
        <>{link} is stale, and it was not reopened itself. Trace the chain from its page.</>
      ) : (
        <>
          {link} <Title text={note.title} /> was{' '}
          {note.kind === 'amended' ? 'amended' : note.kind === 'postponed' ? 'postponed' : `reopened as ${note.kind}`} on {day(note.at)}.
          {note.why && <span className="text-muted-foreground"> {note.why}</span>}
        </>
      )}
    </li>
  )
}

cardPanels.register({
  id: 'links',
  slot: 'section',
  order: 50,
  render: ({ card, ids, view }) => {
    const { links, targets, stale, paused } = card.sections
    if (links.length === 0 && targets.length === 0 && stale.length === 0 && paused.length === 0) return null
    const listOf = (name: LinkListName) => {
      const list = links.find((each) => each.name === name)
      return (
        list && (
          <section key={name} data-links={name}>
            <h3 className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{HEADINGS[name]}</h3>
            <ul className="flex flex-col gap-1.5">
              {list.rows.map((row) => (
                <Row key={`${row.id}`} row={row} ids={ids} view={view} />
              ))}
            </ul>
          </section>
        )
      )
    }
    const explained = targets.length > 0 || stale.length > 0 || paused.length > 0
    return (
      <div data-section="links" className="mt-4 flex flex-col gap-3">
        {(['refines', 'alternative_to', 'options', 'evidence'] as const).map(listOf)}
        {explained && (
          <section data-links="marks">
            <h3 className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Marks</h3>
            <div className="flex flex-col gap-1.5">
              {stale.map((trace) => (
                <StaleBlock key={`s${trace.line}`} id={card.hero.id} trace={trace} />
              ))}
              {paused.map((trace) => (
                <PausedBlock key={`p${trace.origin}`} trace={trace} />
              ))}
              <ul className="flex flex-col gap-1.5">
                {targets.map((note) => (
                  <Target key={note.target} note={note} view={view} />
                ))}
              </ul>
            </div>
          </section>
        )}
        {(['depends_on', 'depended_on', 'cited_by'] as const).map(listOf)}
      </div>
    )
  },
})

function Notes({ notes, ids }: { notes: NoteView[]; ids: ReadonlySet<string> }) {
  const marker = notes.findLastIndex((note) => note.earlier)
  return (
    <ul className="flex flex-col gap-1.5">
      {notes.flatMap((note) => [
        <li key={`n${note.line}`} data-note="" data-earlier={note.earlier ? '' : undefined} className="rounded-md border bg-card p-2">
          <div className="text-xs text-muted-foreground">{note.actor}</div>
          <Markdown text={note.text} ids={ids} />
        </li>,
        ...(note === notes[marker]
          ? [
              <li key="marker" data-note-marker="" className="border-t border-dashed pt-1 text-xs text-proposed">
                Proposed again here: the notes above are about the earlier words.
              </li>,
            ]
          : []),
      ])}
    </ul>
  )
}

// The thread of notes ends the page (#ui-card-links).
cardPanels.register({
  id: 'notes',
  slot: 'section',
  order: 60,
  render: ({ card, ids }) =>
    card.sections.notes.length > 0 && (
      <section data-section="notes" className="mt-4">
        <h2 className="mb-2 text-sm font-semibold">Notes</h2>
        <Notes notes={card.sections.notes} ids={ids} />
      </section>
    ),
})
