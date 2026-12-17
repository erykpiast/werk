import type { ChangeBlock, MarkedLine, PendingEditView, Reading, Seg } from '@werk/map'
import { renderTitle } from '@werk/markdown'
import { Fragment, type ReactNode } from 'react'
import { Button } from '../components/ui/button.tsx'
import { cn } from '../lib/cn.ts'
import { Markdown } from './markdown.tsx'

const ADDED = 'bg-proposed/20 text-foreground no-underline'
const REMOVED = 'bg-proposed/20 text-foreground line-through'
/** The bar in the margin beside a block that the proposal changed (#align-diff-result). */
const BAR = 'border-l-2 border-proposed pl-2'

/** Marked words: added text has a blue highlight, and removed text has the same highlight and a strike (#align-diff-look). */
export function Marked({ segs }: { segs: readonly Seg[] }) {
  return (
    <>
      {segs.map((seg, index) =>
        seg.kind === 'add' ? (
          // A space keeps the removed words and the added words that follow them apart.
          // biome-ignore lint/suspicious/noArrayIndexKey: the runs of a text have no identity and never reorder.
          <Fragment key={index}>
            {segs[index - 1]?.kind === 'del' && !/\s$/.test(segs[index - 1]?.text ?? '') ? ' ' : ''}
            <ins data-mark="added" className={ADDED}>
              {seg.text}
            </ins>
          </Fragment>
        ) : seg.kind === 'del' ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the runs of a text have no identity and never reorder.
          <del key={index} data-mark="removed" className={REMOVED}>
            {seg.text}
          </del>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: the runs of a text have no identity and never reorder.
          <span key={index}>{seg.text}</span>
        ),
      )}
    </>
  )
}

/** The lead of a list item as it reads: a bullet for a bullet marker, and the number for a numbered one. */
const bulletOf = (lead: string) => (/\d/.test(lead) ? lead.trim() : '•')

function Line({ line }: { line: MarkedLine }) {
  const heading = line.lead.trim().startsWith('#')
  return (
    <div data-line={line.kind} className={cn('flex gap-1.5', heading ? 'font-semibold' : 'pl-2')}>
      {!heading && <span className="shrink-0 text-muted-foreground">{bulletOf(line.lead)}</span>}
      <span className="min-w-0">
        <Marked segs={line.segs} />
      </span>
    </div>
  )
}

/** One block of the body with its marks. A kept block is plain, and an added or removed block is highlighted whole. */
function Block({ block, ids }: { block: ChangeBlock; ids: ReadonlySet<string> }) {
  if (block.type === 'kept') return <Markdown text={block.text} ids={ids} />
  if (block.type === 'added')
    return (
      <div data-block="added" className={cn('rounded-sm', ADDED)}>
        <Markdown text={block.text} ids={ids} />
      </div>
    )
  if (block.type === 'removed')
    return (
      <div data-block="removed" className={cn('rounded-sm', REMOVED)}>
        <Markdown text={block.text} ids={ids} />
      </div>
    )
  if (block.type === 'words')
    return (
      <p data-block="words" className="whitespace-pre-wrap">
        <Marked segs={block.segs} />
      </p>
    )
  return (
    <div data-block="lines" className="space-y-0.5">
      {block.lines.map((line, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the lines of a block never reorder.
        <Line key={index} line={line} />
      ))}
    </div>
  )
}

const READINGS: { id: Reading; label: string; title: string }[] = [
  { id: 'before', label: 'Before', title: 'The card as it is in the map now' },
  { id: 'changes', label: 'Changes', title: 'Every changed word marked' },
  { id: 'after', label: 'After', title: 'The text the card will have after the accept' },
]

/** The switch between the three readings of a pending edit. A click in the page changes the reading and keeps the pick for the card (#align-diff-result). */
export function ReadingSwitch({ reading }: { reading: Reading }) {
  return (
    <div data-switch="reading" className="mt-3 inline-flex gap-1 rounded-md border p-0.5">
      {READINGS.map((each) => (
        <Button
          key={each.id}
          variant="ghost"
          size="sm"
          className="aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          data-reading-pick={each.id}
          aria-pressed={each.id === reading}
          title={each.title}
        >
          {each.label}
        </Button>
      ))}
    </div>
  )
}

const Title = ({ tag: Tag, size, html }: { tag: 'h1' | 'h2' | 'h3'; size: string; html: string }) => (
  // biome-ignore lint/security/noDangerouslySetInnerHtml: the HTML comes from the shared title renderer, which escapes all text.
  <Tag className={cn('mt-2 font-semibold', size)} dangerouslySetInnerHTML={{ __html: html }} />
)

interface HeadingProps {
  tag: 'h1' | 'h2' | 'h3'
  size: string
}

/** The Changes reading: the title, the reason and the body, each with its changed words marked. */
function ChangesReading({ edit, heading, ids }: { edit: PendingEditView; heading: HeadingProps; ids: ReadonlySet<string> }) {
  const { tag: Tag, size } = heading
  return (
    <div data-reading-panel="changes">
      {edit.title ? (
        <Tag data-text="title" className={cn('mt-2 font-semibold', size)}>
          <Marked segs={edit.title} />
        </Tag>
      ) : (
        <Title tag={Tag} size={size} html={renderTitle(edit.after.title)} />
      )}
      {edit.why ? (
        <p data-text="why" className="mt-2 whitespace-pre-wrap">
          <Marked segs={edit.why} />
        </p>
      ) : (
        edit.after.why && (
          <div data-text="why" className="mt-2">
            <Markdown text={edit.after.why} ids={ids} />
          </div>
        )
      )}
      {edit.body && (
        <div data-text="body" className="mt-3 space-y-2 border-t pt-3">
          {edit.body.map((block, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the blocks of a body never reorder.
            <Block key={index} block={block} ids={ids} />
          ))}
        </div>
      )}
      <Extras lines={edit.extras} />
    </div>
  )
}

const Extras = ({ lines }: { lines: readonly string[] }) =>
  lines.length > 0 && (
    <ul data-text="extras" className="mt-3 space-y-0.5 border-t pt-3 text-muted-foreground">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  )

/** The After reading: the text that the card will have as plain text, a bar beside each changed block, and a run of removed blocks collapsed into one line that opens. */
function AfterReading({ edit, heading, ids }: { edit: PendingEditView; heading: HeadingProps; ids: ReadonlySet<string> }) {
  const { tag: Tag, size } = heading
  const { after } = edit
  return (
    <div data-reading-panel="after">
      <div data-bar={after.titleChanged ? '' : undefined} className={cn(after.titleChanged && BAR)}>
        <Title tag={Tag} size={size} html={renderTitle(after.title)} />
      </div>
      {after.why && (
        <div data-text="why" data-bar={after.whyChanged ? '' : undefined} className={cn('mt-2', after.whyChanged && BAR)}>
          <Markdown text={after.why} ids={ids} />
        </div>
      )}
      {after.items.length > 0 && (
        <div data-text="body" className="mt-3 space-y-2 border-t pt-3">
          {after.items.map((item, index) =>
            item.type === 'block' ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: the blocks of a body never reorder.
              <div key={index} data-block="after" data-bar={item.changed ? '' : undefined} className={cn(item.changed && BAR)}>
                <Markdown text={item.text} ids={ids} />
              </div>
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: the blocks of a body never reorder.
              <details key={index} data-removed-run="" className="text-muted-foreground">
                <summary className="cursor-pointer">
                  {item.blocks.length} {item.blocks.length === 1 ? 'block' : 'blocks'} removed
                </summary>
                <div className="mt-1 space-y-2">
                  {item.blocks.map((text) => (
                    <div key={text} className={cn('rounded-sm', REMOVED)}>
                      <Markdown text={text} ids={ids} />
                    </div>
                  ))}
                </div>
              </details>
            ),
          )}
        </div>
      )}
      <Extras lines={edit.extras} />
    </div>
  )
}

/**
 * The text of a card with a pending edit, in the three readings of the switch. All three are in the page and the card's reading attribute shows one,
 * so a click needs no new read (#align-diff-result). `before` draws the card as it is now.
 */
export function PendingReadings({
  edit,
  before,
  heading,
  ids,
}: {
  edit: PendingEditView
  /** The card as it is in the map now. */
  before: ReactNode
  heading: HeadingProps
  ids: ReadonlySet<string>
}) {
  return (
    <>
      <ReadingSwitch reading={edit.reading} />
      <div data-reading-panel="before">{before}</div>
      <ChangesReading edit={edit} heading={heading} ids={ids} />
      <AfterReading edit={edit} heading={heading} ids={ids} />
    </>
  )
}
