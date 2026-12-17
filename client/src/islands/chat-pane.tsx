import {
  type AskDecision,
  answerAsk,
  answersOf,
  type ChatCallError,
  clearChat,
  completeOffer,
  COMPOSE_EVENT,
  type ComposerImage,
  composedDraft,
  type ChatUpdate,
  type DraftStore,
  type QuestionAnswer,
  emptyAside,
  emptyThread,
  insertImageToken,
  interruptChat,
  isBusy,
  MAP_DONE_EVENT,
  MAP_REFUSED_EVENT,
  type MapDone,
  type MapRefused,
  type OfferProgress,
  pageForms,
  newTurnName,
  prepareSend,
  readAsks,
  readChat,
  reduceAside,
  readHeaderIndex,
  reduceThread,
  refusalMessage,
  removeImage,
  runningTurn,
  sendChat,
  setChatEffort,
  setChatModel,
  showMapWarning,
  sizeProblem,
  stashDraft,
  subscribeLive,
  takeDraft,
  threadOffer,
  turnOpen,
  uploadImage,
} from '@werk/headless'
import { type ChatSettings, defaultSettings } from '@werk/wire'
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { ChatAsks, formQuestions } from '../ui/chat-asks.tsx'
import { ChatComposer } from '../ui/chat-composer.tsx'
import { ChatHeader } from '../ui/chat-header.tsx'
import { ChatLog } from '../ui/chat-log.tsx'
import { BackgroundLine, DeadLine } from '../ui/chat-status-lines.tsx'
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
  const [aside, dispatchAside] = useReducer(reduceAside, undefined, emptyAside)
  // The questions with an answer on its way. One click disables the bar (#chat-approval).
  const [answering, setAnswering] = useState<ReadonlySet<string>>(() => new Set())
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set())
  const [draft, setDraft] = useState('')
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [settings, setSettings] = useState<ChatSettings>(defaultSettings)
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
      // A page that opens later reads the open questions first (#chat-approval).
      const [read, asks] = await Promise.all([readChat(), readAsks().catch(() => [])])
      dispatch({ type: 'loaded', messages: read.messages, open: read.turns, now: Date.now() })
      dispatchAside({ type: 'loaded', asks, dead: read.dead?.error ?? null, background: read.background ?? 0 })
      if (read.settings) setSettings(read.settings)
      setFailed(null)
    } catch (error) {
      setFailed((error as ChatCallError).message)
    } finally {
      loading.current = false
      for (const update of waiting.current.splice(0)) {
        dispatch({ type: 'update', update, now: Date.now(), replay: true })
        dispatchAside({ type: 'update', update })
        if (update.type === 'chat.settings') setSettings(update.settings)
      }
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
        else {
          dispatch({ type: 'update', update, now: Date.now() })
          dispatchAside({ type: 'update', update })
          // Every open page learns of a switch, an effort change, a clear and a new fill from the live channel (#chat-model).
          if (update.type === 'chat.settings') setSettings(update.settings)
        }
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

  const running = isBusy(runningTurn(thread) !== undefined, aside)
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

  const showToast = useCallback((text: string) => setToast({ text, key: Date.now() }), [])

  const answer = useCallback(
    async (id: string, decision: AskDecision, answers?: QuestionAnswer[]) => {
      setAnswering((now) => new Set(now).add(id))
      try {
        await answerAsk(id, decision, answers)
      } catch (error) {
        // A question that closed already leaves the bar by its own update. Any other refusal opens the bar again.
        setAnswering((now) => new Set([...now].filter((other) => other !== id)))
        showToast(`Answer not sent: ${(error as ChatCallError).message}`)
      }
    },
    [showToast],
  )

  // Cmd+Enter allows and Escape denies the first open question, from anywhere in the page (#chat-approval).
  const first = aside.asks.find((ask) => !answering.has(ask.id))
  useEffect(() => {
    if (!first) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        void answer(first.id, 'deny')
      } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        const questions = formQuestions(first)
        if (questions.length === 0) void answer(first.id, 'allow')
        else {
          const answers = answersOf(questions, pageForms.get(first.id))
          if (answers) void answer(first.id, 'answer', answers)
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [first, answer])

  // A switch, an effort change or a clear that the server refuses leaves the settings as they are and says why.
  const change = async (run: () => Promise<{ settings: ChatSettings }>, what: string) => {
    try {
      setSettings((await run()).settings)
    } catch (error) {
      showToast(`${what} refused: ${(error as ChatCallError).message}`)
    }
  }

  const copyError = () => {
    const error = aside.dead
    if (error === null) return
    navigator.clipboard.writeText(error).then(
      () => showToast('Error copied'),
      () => showToast('Could not copy the error'),
    )
  }

  // A typed message sends the draft. An offered reply sends its own words and leaves the draft and the images as they are (#chat-next-button).
  const deliver = async (text: string, via?: 'next-button' | 'map', sentImages: { token: string; name: string }[] = []) => {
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
      // A message that the map sent has no draft to give back, so its refusal shows as the page's warning with the reason (#ui-accept-refusal).
      if (via === 'map') showMapWarning(document, `Message to the chat not sent: ${(error as ChatCallError).message}`)
      else showToast(`Message not sent: ${(error as ChatCallError).message}`)
    }
  }

  // The map answers the agent: an accept or remove that the latest Next line names, and an accept that a decided card would not survive (#chat-next-map-answer, #ui-accept-refusal).
  const threadNow = useRef(thread)
  threadNow.current = thread
  const deliverNow = useRef(deliver)
  deliverNow.current = deliver
  const offerProgress = useRef<OfferProgress>(undefined)
  useEffect(() => {
    const done = (event: Event) => {
      const answer = completeOffer(offerProgress.current, threadOffer(threadNow.current), (event as CustomEvent<MapDone>).detail)
      offerProgress.current = answer.progress
      if (answer.send !== undefined) void deliverNow.current(answer.send, 'map')
    }
    const refused = (event: Event) => {
      const { id, text } = (event as CustomEvent<MapRefused>).detail
      void deliverNow.current(refusalMessage(id, text), 'map')
    }
    document.addEventListener(MAP_DONE_EVENT, done)
    document.addEventListener(MAP_REFUSED_EVENT, refused)
    return () => {
      document.removeEventListener(MAP_DONE_EVENT, done)
      document.removeEventListener(MAP_REFUSED_EVENT, refused)
    }
  }, [])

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
      <div data-slot="status-lines" className="shrink-0">
        {aside.dead !== null && <DeadLine error={aside.dead} onCopy={copyError} />}
        {aside.background > 0 && <BackgroundLine count={aside.background} />}
      </div>
      <ChatAsks asks={aside.asks} busy={answering} forms={pageForms} onAnswer={(id, decision, answers) => void answer(id, decision, answers)} />
      <ChatHeader
        thread={thread}
        now={now}
        onStop={() => void interruptChat().catch(() => undefined)}
        waiting={aside.asks.length > 0}
        dead={aside.dead !== null}
        background={aside.background}
        settings={settings}
        locked={!thread.loaded || turnOpen(thread)}
        onModel={(model, advisor) => void change(() => setChatModel(model, advisor), 'The model switch')}
        onEffort={(effort) => void change(() => setChatEffort(effort), 'The effort change')}
        onClear={() => void change(clearChat, 'The clear')}
      />
      <ChatComposer
        value={draft}
        onChange={setDraft}
        onSend={() => void send()}
        textareaRef={composer}
        images={images}
        onImages={addImages}
        onRemoveImage={dropImage}
        placeholder={aside.dead === null ? undefined : 'Your next message starts a new agent'}
      />
      {toast && <ChatToast key={toast.key} text={toast.text} />}
    </div>
  )
}
