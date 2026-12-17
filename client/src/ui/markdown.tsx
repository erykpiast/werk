import { renderMarkdown } from '@werk/markdown'

/** Card text as HTML from the shared renderer. It reads the ids that the map can open, so a reference links only to a card that opens. */
export function Markdown({ text, ids }: { text: string; ids: ReadonlySet<string> }) {
  // The renderer escapes the text it gets and links only safe addresses, so its output is safe to place as HTML.
  // biome-ignore lint/security/noDangerouslySetInnerHtml: the HTML comes from the shared Markdown renderer, which escapes all text.
  return <div className="markdown" dangerouslySetInnerHTML={{ __html: renderMarkdown(text, ids) }} />
}
