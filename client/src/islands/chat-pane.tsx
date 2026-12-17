import {
  type ChatCallError,
  COMPOSE_EVENT,
  type ComposerImage,
  composedDraft,
  type ChatUpdate,
  type DraftStore,
  emptyThread,
  insertImageToken,
  interruptChat,
  newTurnName,
  prepareSend,
  readChat,
  readHeaderIndex,
  reduceThread,
  removeImage,
  runningTurn,
  sendChat,
  sizeProblem,
  stashDraft,
  subscribeLive,
  takeDraft,
  uploadImage,
} from '@werk/headless'
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { ChatComposer } from '../ui/chat-composer.tsx'
import { ChatHeader } from '../ui/chat-header.tsx'
import { ChatLog } from '../ui/chat-log.tsx'
import { ChatToast } from '../ui/chat-toast.tsx'

/** How near the bottom counts as at the bottom, in pixels. */
const NEAR_BOTTOM = 80
const TOAST_MS = 4000

const sessionDrafts: DraftStore = {
  get: (key) => {
    try {
      return sessionStorage.getItem(key)
    } catch {
      return null
    }
  },
  set: (key, value) => {
    try {
      sessionStorage.setItem(key, value)
    } catch {
      // A browser that refuses storage keeps no draft over a reload.
    }
  },
  remove: (key) => {
    try {
      sessionStorage.removeItem(key)
    } catch {
      // Nothing was stored.
    }
  },
}

export interface ChatPaneProps {
  /** The card open in the address, or none on the home view (#chat-open-card). */
  card?: string
}

/** The chat of the project's one conversation: the log, the header row and the composer (#chat, #chat-pane-layout). */
export function ChatPane({ card }: ChatPaneProps) {
  const [thread, dispatch] = useReducer(reduceThread, undefined, emptyThread)
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set())
  const [draft, setDraft] = useState('')
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [now, setNow] = useState(0)
  const log = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const follow = useRef(true)
  const sentCount = useRef(0)
  const draftNow = useRef('')
  draftNow.current = draft
  // The pasted images, in number order, and the uploads that still run (#chat-images).
  const [images, setImages] = useState<ComposerImage[]>([])
  const imagesNow = useRef<ComposerImage[]>([])
  const uploads = useRef(new Map<string, Promise<void>>())
  const imageCount = useRef(0)
  const waitingToSend = useRef(false)
  const putImages = (list: ComposerImage[]) => {
    imagesNow.current = list
    setImages(list)
  }
  const settle = (id: string, patch: Partial<ComposerImage>) => {
    putImages(imagesNow.current.map((image) => (image.id === id ? { ...image, ...patch } : image)))
    uploads.current.delete(id)
  }
  // While the conversation is read, live updates wait here, and they are applied after it (#chat-render-in-page).
  const loading = useRef(false)
  const waiting = useRef<ChatUpdate[]>([])

  const load = useCallback(async () => {
    loading.current = true
    try {
      const read = await readChat()
      dispatch({ type: 'loaded', messages: read.messages, open: read.turns, now: Date.now() })
      setFailed(null)
    } catch (error) {
      setFailed((error as ChatCallError).message)
    } finally {
      loading.current = false
      for (const update of waiting.current.splice(0)) dispatch({ type: 'update', update, now: Date.now(), replay: true })
    }
  }, [])

  useEffect(() => {
    setDraft(takeDraft(sessionDrafts))
    void load()
    const stop = [
      subscribeLive('open', () => void load()),
      subscribeLive('chat', (data) => {
        const update = JSON.parse(data) as ChatUpdate
        if (update.conversation !== 'chat') return
        if (loading.current) waiting.current.push(update)
        else dispatch({ type: 'update', update, now: Date.now() })
      }),
      // The page reloads when Vite cannot apply an edit: the draft goes to session storage first, and the next load takes it back (#how-dev-loop).
      subscribeLive('reload', () => {
        stashDraft(sessionDrafts, draftNow.current)
        location.reload()
      }),
    ]
    return () => {
      for (const off of stop) off()
    }
  }, [load])

  // A button in the page puts a starter message in the composer and sends nothing (#ui-card-page-empty).
  useEffect(() => {
    const compose = (event: Event) => {
      setDraft((now) => composedDraft(now, (event as CustomEvent<string>).detail))
      composer.current?.focus()
    }
    document.addEventListener(COMPOSE_EVENT, compose)
    return () => document.removeEventListener(COMPOSE_EVENT, compose)
  }, [])

  // The ids of the header index let a reference in chat link to a card that opens. They are read again when the map grows.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = () =>
      void readHeaderIndex().then(
        (nodes) => setIds(new Set(nodes.map((node) => node.id))),
        () => undefined,
      )
    read()
    const off = subscribeLive('log', () => {
      clearTimeout(timer)
      timer = setTimeout(read, 300)
    })
    return () => {
      clearTimeout(timer)
      off()
    }
  }, [])

  const running = runningTurn(thread) !== undefined
  useEffect(() => {
    setNow(Date.now())
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])

  // A conversation opens at its newest message, and follows new ones only while the person is near the bottom (#chat-scroll).
  const loaded = thread.loaded
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of the thread is what moves the log.
  useLayoutEffect(() => {
    if (loaded && log.current && follow.current) log.current.scrollTop = log.current.scrollHeight
  }, [loaded, thread, now])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), TOAST_MS)
    return () => clearTimeout(timer)
  }, [toast])

  // A pasted or dropped image gets its token at the caret and a chip, and uploads at once.
  const addImages = (files: File[], caret: number) => {
    let words = draftNow.current
    let at = Math.min(caret, words.length)
    let list = imagesNow.current
    for (const file of files) {
      const id = `img${++imageCount.current}`
      const inserted = insertImageToken(words, at, list.length + 1)
      words = inserted.text
      at = inserted.caret
      const tooLarge = sizeProblem(file.size)
      if (tooLarge !== undefined) {
        list = [...list, { id, state: 'refused', reason: tooLarge }]
        continue
      }
      list = [...list, { id, state: 'uploading' }]
      uploads.current.set(
        id,
        uploadImage(file).then(
          (name) => settle(id, { state: 'stored', name }),
          (error) => settle(id, { state: 'refused', reason: (error as ChatCallError).message }),
        ),
      )
    }
    putImages(list)
    setDraft(words)
  }

  const dropImage = (id: string) => {
    const next = removeImage(draftNow.current, imagesNow.current, id)
    putImages(next.images)
    setDraft(next.text)
  }

  // A typed message sends the draft. An offered reply sends its own words and leaves the draft and the images as they are (#chat-next-button).
  const deliver = async (text: string, via?: 'next-button', sentImages: { token: string; name: string }[] = []) => {
    const turn = newTurnName(Date.now(), ++sentCount.current)
    follow.current = true
    dispatch({ type: 'sent', turn, text, images: sentImages })
    try {
      await sendChat(text, card, turn, sentImages, via)
      dispatch({ type: 'accepted', turn })
    } catch (error) {
      // The message never entered the log: its words go back to the composer, and a toast gives the reason (#chat-pane-refused).
      dispatch({ type: 'refused', turn })
      if (via === undefined) {
        setDraft((now) => (now === '' ? text : `${text}\n${now}`))
        if (imagesNow.current.length === 0)
          putImages(sentImages.map((image) => ({ id: `img${++imageCount.current}`, state: 'stored', name: image.name })))
      }
      setToast({ text: `Message not sent: ${(error as ChatCallError).message}`, key: Date.now() })
    }
  }

  const send = async () => {
    if (waitingToSend.current || draftNow.current.trim() === '') return
    // The send waits for the uploads that still run, and carries the stored name of each image (#chat-images).
    if (imagesNow.current.some((image) => image.state === 'uploading')) {
      waitingToSend.current = true
      await Promise.all(uploads.current.values())
      waitingToSend.current = false
    }
    const prepared = prepareSend(draftNow.current, imagesNow.current)
    const text = prepared.text.trim()
    if (text === '') return
    setDraft('')
    putImages([])
    await deliver(text, undefined, prepared.images)
  }

  return (
    <div data-chat="" className="relative flex h-full min-h-0 flex-col">
      <div
        ref={log}
        data-slot="chat-log"
        className="min-h-0 flex-1 overflow-y-auto p-3"
        onScroll={(event) => {
          const el = event.currentTarget
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM
        }}
      >
        <ChatLog
          thread={thread}
          ids={ids}
          now={now}
          failed={failed}
          onRetry={() => void load()}
          onReply={(reply) => void deliver(reply, 'next-button')}
          onStarter={(text) => {
            setDraft(text)
            composer.current?.focus()
          }}
        />
      </div>
      <div data-slot="status-lines" className="shrink-0" />
      <ChatHeader thread={thread} now={now} onStop={() => void interruptChat().catch(() => undefined)} />
      <ChatComposer
        value={draft}
        onChange={setDraft}
        onSend={() => void send()}
        textareaRef={composer}
        images={images}
        onImages={addImages}
        onRemoveImage={dropImage}
      />
      {toast && <ChatToast key={toast.key} text={toast.text} />}
    </div>
  )
}
