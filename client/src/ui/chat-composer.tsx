import type { Ref } from 'react'
import { Button } from '../components/ui/button.tsx'
import { Textarea } from '../components/ui/textarea.tsx'

export interface ChatComposerProps {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  textareaRef?: Ref<HTMLTextAreaElement>
}

/** The composer: Enter sends, Shift+Enter starts a new line. */
export function ChatComposer({ value, onChange, onSend, textareaRef }: ChatComposerProps) {
  return (
    <form
      data-slot="composer"
      className="flex shrink-0 items-end gap-2 border-t p-2"
      onSubmit={(event) => {
        event.preventDefault()
        onSend()
      }}
    >
      <Textarea
        ref={textareaRef}
        aria-label="Message"
        placeholder="Message the agent"
        rows={2}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
          event.preventDefault()
          onSend()
        }}
        className="max-h-40 min-h-14 min-w-0 flex-1"
      />
      <Button type="submit" disabled={value.trim() === ''}>
        Send
      </Button>
    </form>
  )
}
