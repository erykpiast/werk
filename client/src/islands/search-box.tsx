import { addressOf, readHeaderIndex, searchNodes } from '@werk/headless'
import type { IndexNode } from '@werk/wire'
import { useMemo, useState } from 'react'
import { Input } from '../components/ui/input.tsx'
import { NodeDot } from '../ui/node-dot.tsx'

export interface SearchBoxProps {
  /** The view that a result opens in: the map (#ui-search). */
  view: string
  /** Reads the header index. The page reads it from the server; a test hands it in. */
  load?: () => Promise<IndexNode[]>
  /** Opens an address. The page navigates to it. */
  onOpen?: (address: string) => void
}

/** The header search box: it finds any card, option, source or excerpt in the header index by its id or its words, and opens the one chosen (#ui-search). */
export function SearchBox({ view, load = readHeaderIndex, onOpen = (address) => location.assign(address) }: SearchBoxProps) {
  const [nodes, setNodes] = useState<IndexNode[]>([])
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState(0)
  const [focused, setFocused] = useState(false)
  const results = useMemo(() => searchNodes(nodes, query), [nodes, query])
  const open = focused && query.trim() !== ''
  const selected = Math.min(chosen, Math.max(results.length - 1, 0))

  return (
    <div className="relative w-44 shrink-0">
      <Input
        type="text"
        role="combobox"
        aria-label="Search the map"
        aria-expanded={open}
        aria-controls="search-results"
        aria-activedescendant={open && results.length > 0 ? `search-result-${selected}` : undefined}
        placeholder="Search"
        autoComplete="off"
        spellCheck={false}
        value={query}
        onFocus={() => {
          setFocused(true)
          // The index is read again on each focus, so a card added since is found.
          void load().then(setNodes, () => undefined)
        }}
        onBlur={() => setFocused(false)}
        onChange={(event) => {
          setQuery(event.target.value)
          setChosen(0)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            const step = event.key === 'ArrowDown' ? 1 : -1
            setChosen(Math.max(0, Math.min(results.length - 1, selected + step)))
          } else if (event.key === 'Enter') {
            const target = results[selected]
            if (target) {
              event.preventDefault()
              onOpen(addressOf(view, target.id))
            }
          } else if (event.key === 'Escape') {
            event.preventDefault()
            setQuery('')
            setChosen(0)
          }
        }}
      />
      {open && (
        // The pointer goes down on a row without taking the focus from the box, so the list stays until the click lands.
        <div
          id="search-results"
          role="listbox"
          aria-label="Search results"
          data-search="results"
          className="absolute top-full right-0 z-30 mt-1 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-md border bg-background p-1 shadow-md"
          onMouseDown={(event) => event.preventDefault()}
        >
          {results.length === 0 && <div className="px-2 py-1 text-muted-foreground">No node matches</div>}
          {results.map((node, index) => (
            <a
              key={node.id}
              id={`search-result-${index}`}
              role="option"
              aria-selected={index === selected}
              data-result={node.id}
              tabIndex={-1}
              href={addressOf(view, node.id)}
              className={`flex min-w-0 items-center gap-2 rounded px-2 py-1 ${index === selected ? 'bg-muted' : ''}`}
              onMouseMove={() => setChosen(index)}
            >
              <NodeDot node={node} />
              <span className="min-w-0 flex-1 truncate" title={node.title}>
                {node.title}
              </span>
              <span className="max-w-[40%] shrink-0 truncate font-mono text-xs text-muted-foreground" title={node.id}>
                {node.id}
              </span>
            </a>
          ))}
        </div>
      )}
    </div>
  )
}
