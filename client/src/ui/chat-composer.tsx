import {
  type ComposerImage,
  chooseInText,
  filterCards,
  filterCommands,
  imageAddress,
  imageNumber,
  menuTrigger,
  readChatCommands,
  readHeaderIndex,
} from '@werk/headless'
import type { IndexNode } from '@werk/wire'
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '../components/ui/button.tsx'
import { Textarea } from '../components/ui/textarea.tsx'
import { NodeDot } from './node-dot.tsx'

export interface ChatComposerProps {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  textareaRef?: RefObject<HTMLTextAreaElement | null>
  /** The pasted images with their state, in number order (#chat-images). */
  images?: readonly ComposerImage[]
  /** Images that were pasted or dropped, with the caret where they went in. */
  onImages?: (files: File[], caret: number) => void
  onRemoveImage?: (id: string) => void
  /** Reads the commands that the agent named, each time a slash word opens the menu. The page reads them from the server. */
  loadCommands?: () => Promise<string[]>
  /** Reads the header index for the hash menu. */
  loadCards?: () => Promise<IndexNode[]>
  /** What the empty composer says. A dead conversation says that the next message starts a new agent (#chat-pane-dead). */
  placeholder?: string
}

/** What a menu row holds: the name that a choice writes, and what the row shows. */
interface Row {
  name: string
  node?: IndexNode
}

const imageFiles = (items: DataTransfer | null): File[] => [...(items?.files ?? [])].filter((file) => file.type.startsWith('image/'))

/** The composer: Enter sends, Shift+Enter starts a new line, a slash or hash word opens a menu, and an image pasted or dropped becomes a chip (#chat-composer-menus, #chat-images). */
export function ChatComposer({
  value,
  onChange,
  onSend,
  textareaRef,
  images = [],
  onImages,
  onRemoveImage,
  loadCommands = readChatCommands,
  loadCards = readHeaderIndex,
  placeholder = 'Message the agent',
}: ChatComposerProps) {
  const own = useRef<HTMLTextAreaElement | null>(null)
  const area = textareaRef ?? own
  const [caret, setCaret] = useState(0)
  const [chosen, setChosen] = useState(0)
  const [dismissed, setDismissed] = useState('')
  const [commands, setCommands] = useState<string[]>([])
  const [cards, setCards] = useState<IndexNode[]>([])
  const nextCaret = useRef<number | null>(null)

  const at = menuTrigger(value, Math.min(caret, value.length))
  const word = at ? `${at.start}:${value.slice(at.start, at.end)}` : ''
  const kind = at?.trigger
  // The names are read again each time a word of that kind opens the menu: the open edge, not each key.
  useEffect(() => {
    if (kind === '/') void loadCommands().then(setCommands, () => setCommands([]))
    if (kind === '#') void loadCards().then(setCards, () => setCards([]))
  }, [kind, loadCommands, loadCards])

  const rows: Row[] =
    !at || dismissed === word
      ? []
      : at.trigger === '/'
        ? filterCommands(commands, at.query).map((name) => ({ name }))
        : filterCards(cards, at.query).map((node) => ({ name: node.id, node }))
  const selected = Math.min(chosen, Math.max(rows.length - 1, 0))

  // The caret goes after the space that a choice wrote, once the text is in the box.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of the text is what puts the caret.
  useLayoutEffect(() => {
    if (nextCaret.current === null || !area.current) return
    area.current.setSelectionRange(nextCaret.current, nextCaret.current)
    setCaret(nextCaret.current)
    nextCaret.current = null
  }, [value])

  const choose = (row: Row) => {
    if (!at) return
    const next = chooseInText(value, at, row.name)
    nextCaret.current = next.caret
    onChange(next.text)
    setChosen(0)
  }
  const look = (el: HTMLTextAreaElement) => setCaret(el.selectionStart)
  const takeImages = (files: File[], at: number) => {
    if (files.length > 0 && onImages) onImages(files, at)
    return files.length > 0 && onImages !== undefined
  }

  return (
    <form
      data-slot="composer"
      className="relative flex shrink-0 flex-col gap-2 border-t p-2"
      onSubmit={(event) => {
        event.preventDefault()
        onSend()
      }}
      onDragOver={(event) => {
        if (onImages && [...event.dataTransfer.items].some((item) => item.type.startsWith('image/'))) event.preventDefault()
      }}
      onDrop={(event) => {
        if (takeImages(imageFiles(event.dataTransfer), area.current?.selectionStart ?? value.length)) event.preventDefault()
      }}
    >
      {rows.length > 0 && (
        // The pointer goes down on a row without taking the focus from the box, so the list stays until the click lands.
        <div
          role="listbox"
          aria-label={at?.trigger === '/' ? 'Commands' : 'Cards'}
          data-menu={at?.trigger === '/' ? 'commands' : 'cards'}
          className="absolute inset-x-2 bottom-full z-30 mb-1 max-h-60 overflow-y-auto rounded-md border bg-background p-1 shadow-md"
          onMouseDown={(event) => event.preventDefault()}
        >
          {rows.map((row, index) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the textarea keeps the focus and takes the keys of the list.
            <div
              key={row.name}
              role="option"
              aria-selected={index === selected}
              tabIndex={-1}
              data-option={row.name}
              className={`flex min-w-0 items-center gap-2 rounded px-2 py-1 ${index === selected ? 'bg-muted' : ''}`}
              onMouseMove={() => setChosen(index)}
              onClick={() => choose(row)}
            >
              {row.node ? (
                <>
                  <NodeDot node={row.node} />
                  <span className="min-w-0 flex-1 truncate" title={row.node.title}>
                    {row.node.title}
                  </span>
                  <span className="max-w-[40%] shrink-0 truncate font-mono text-xs text-muted-foreground" title={row.name}>
                    {row.name}
                  </span>
                </>
              ) : (
                <span className="min-w-0 truncate font-mono">/{row.name}</span>
              )}
            </div>
          ))}
        </div>
      )}
      {images.length > 0 && (
        <ul data-slot="image-chips" className="flex flex-wrap gap-1.5">
          {images.map((image) => (
            <li
              key={image.id}
              data-chip={image.state}
              title={image.reason}
              className="flex max-w-full min-w-0 items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-xs"
            >
              {image.state === 'uploading' && (
                <span
                  role="img"
                  aria-label="uploading"
                  data-spinner=""
                  className="size-3 shrink-0 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent"
                />
              )}
              {image.state === 'stored' && image.name !== undefined && (
                <img src={imageAddress(image.name)} alt="" className="size-5 shrink-0 rounded-sm object-cover" />
              )}
              <span className={image.state === 'refused' ? 'shrink-0 font-mono text-status-stale' : 'shrink-0 font-mono'}>
                [Image #{imageNumber(images, image.id)}]
              </span>
              {image.state === 'refused' && (
                <span data-reason="" className="min-w-0 truncate text-status-stale">
                  {image.reason}
                </span>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove image ${imageNumber(images, image.id)}`}
                className="size-4"
                onClick={() => onRemoveImage?.(image.id)}
              >
                ×
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-2">
        <Textarea
          ref={area}
          aria-label="Message"
          placeholder={placeholder}
          rows={2}
          value={value}
          onChange={(event) => {
            onChange(event.target.value)
            look(event.target)
            setChosen(0)
          }}
          onSelect={(event) => look(event.currentTarget)}
          onClick={(event) => look(event.currentTarget)}
          onPaste={(event) => {
            if (takeImages(imageFiles(event.clipboardData), event.currentTarget.selectionStart)) event.preventDefault()
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (rows.length > 0) {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault()
                setChosen((selected + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length)
                return
              }
              if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
                event.preventDefault()
                const row = rows[selected]
                if (row) choose(row)
                return
              }
              if (event.key === 'Escape') {
                event.preventDefault()
                setDismissed(word)
                return
              }
            }
            if (event.key !== 'Enter' || event.shiftKey || event.metaKey || event.ctrlKey) return
            event.preventDefault()
            onSend()
          }}
          className="max-h-40 min-h-14 min-w-0 flex-1"
        />
        <Button type="submit" disabled={value.trim() === ''}>
          Send
        </Button>
      </div>
    </form>
  )
}
