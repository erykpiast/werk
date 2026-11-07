// The chat pane island: the chat log, the chat header row with a border above it, then the
// composer. See #chat, #chat-stream, #chat-turns, #chat-pane-layout and #chat-scroll.
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { CHOICES, EFFORTS } from "../server/chat/model";
import { AskBar } from "./ask-bar";
import type { ChatApi } from "./chat-api";
import type { ChatBus } from "./chat-bus";
import {
  EMPTY,
  endLine,
  groupParts,
  NOT_DELIVERED,
  nearBottom,
  reduce,
  secondsNow,
  stateLabel,
  type Turn,
} from "./chat-thread";
import { choose, hashItems, slashItems, type Trigger, triggerAt } from "./composer-menu";
import { choiceOf, INITIAL_SETTINGS, parseSettings, pieOf, requestOf } from "./context-pie";
import { takeDraft } from "./draft";
import type { HeaderIndex } from "./header-index";
import { type Chip, dropToken, insertToken, sendable, sizeReason } from "./image-chips";
import { cn } from "./lib/utils";
import { renderMarkdown } from "./markdown";
import { nextOffers } from "./next-line";
import { toolSummary } from "./tool-summary";
import { Button } from "./ui/button";

export type ChatPaneProps = {
  project: string;
  /** The open card, or undefined on the home. */
  card: string | undefined;
  api: ChatApi;
  bus: ChatBus;
  /** The tab's session storage, where the draft waits for a reload. */
  session: Pick<Storage, "getItem" | "removeItem">;
  /** The map's header index, where the hash menu finds cards. */
  index?: HeaderIndex;
};

/** One row of the composer menu: the name a choice writes, and the title beside a card id. */
type MenuItem = { name: string; title?: string };

/** An error longer than this folds behind a disclosure. */
const FOLD_AT = 200;

let sent = 0;
let chipped = 0;
const newChipId = () => `c${(chipped++).toString(36)}`;
const imageUrl = (name: string) => `/api/chat/image/${encodeURIComponent(name)}`;
const newTurnName = () => `p${Date.now().toString(36)}${(sent++).toString(36)}`;

function Spinner() {
  return (
    <span
      data-part="spinner"
      className="inline-block size-3 animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-600"
    />
  );
}

/** Only the last turn offers its buttons: the person's next message opens a later turn. */
function Reply({
  turn,
  offers,
  onOffer,
}: {
  turn: Turn;
  offers: boolean;
  onOffer: (reply: string) => void;
}) {
  return (
    <>
      {groupParts(turn.parts).map((group) => {
        if (group.kind === "tools") {
          return (
            <details
              key={group.parts[0]?.id ?? "tools"}
              data-part="tools"
              className="text-xs text-neutral-500"
            >
              <summary data-part="tools-line" className="cursor-pointer">
                {toolSummary(group.latest, group.calls)}
              </summary>
              {group.parts.map((part) => (
                <pre
                  key={part.id}
                  data-part={part.kind === "tool call" ? "tool-call" : "tool-result"}
                  className="max-h-60 overflow-auto whitespace-pre-wrap"
                >
                  {part.text}
                </pre>
              ))}
            </details>
          );
        }
        const replies = offers && !group.part.streaming ? nextOffers(group.part.text) : [];
        return (
          <div key={group.part.id} className="space-y-1">
            <div
              data-part="reply"
              className="chat-md text-sm"
              // biome-ignore lint/security/noDangerouslySetInnerHtml: the renderer escapes raw HTML
              dangerouslySetInnerHTML={{ __html: renderMarkdown(group.part.text) }}
            />
            {replies.length === 0 ? null : (
              <div className="flex flex-wrap gap-2">
                {replies.map((reply) => (
                  <Button
                    key={reply}
                    variant="default"
                    size="sm"
                    data-part="next-button"
                    onClick={() => onOffer(reply)}
                  >
                    {reply}
                  </Button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {turn.end ? (
        <p data-part="turn-end" className="text-xs text-neutral-500">
          {endLine(turn.end)}
        </p>
      ) : null}
      {turn.end?.exit === undefined ? null : (
        <p data-part="exit" className="text-xs text-red-700">
          {turn.end.exit}. {NOT_DELIVERED}
        </p>
      )}
    </>
  );
}

export function ChatPane({ project, card, api, bus, session, index }: ChatPaneProps) {
  const [thread, dispatch] = useReducer(reduce, EMPTY);
  const [draft, setDraft] = useState(() => takeDraft(session, project));
  const [error, setError] = useState<string | undefined>();
  const [settings, setSettings] = useState(INITIAL_SETTINGS);
  const [popover, setPopover] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [at, setAt] = useState(0);
  const [commands, setCommands] = useState<string[]>([]);
  const [selected, setSelected] = useState(0);
  const [dismissed, setDismissed] = useState<string | undefined>();
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const cardRef = useRef(card);
  cardRef.current = card;
  const [chips, setChips] = useState<Chip[]>([]);
  const chipsRef = useRef<Chip[]>([]);
  const uploads = useRef(new Map<string, Promise<void>>());
  const box = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | undefined>(undefined);
  const sending = useRef(false);
  const log = useRef<HTMLDivElement>(null);
  const toBottom = useRef(false);
  const lastHeight = useRef(0);

  // After a token goes into the draft, the caret stays after it.
  useLayoutEffect(() => {
    if (caret.current === undefined || !box.current) return;
    box.current.setSelectionRange(caret.current, caret.current);
    caret.current = undefined;
  });

  // The menu: the word at the caret asks for one, and the slash menu reads the commands each time.
  const found = triggerAt(draft, Math.min(at, draft.length));
  const trigger =
    found && dismissed !== `${found.start}${found.kind}${found.text}` ? found : undefined;
  const slashStart = trigger?.kind === "/" ? trigger.start : -1;
  useEffect(() => {
    if (slashStart < 0) return;
    let live = true;
    api
      .commands()
      .then((names) => live && setCommands(names))
      .catch(() => live && setCommands([]));
    return () => {
      live = false;
    };
  }, [api, slashStart]);
  const items: MenuItem[] =
    trigger === undefined
      ? []
      : trigger.kind === "/"
        ? slashItems(commands, trigger.text).map((name) => ({ name }))
        : hashItems(index?.nodes ?? [], trigger.text).map((n) => ({ name: n.id, title: n.title }));
  const menuOpen = trigger !== undefined && items.length > 0;
  const active = Math.min(selected, Math.max(items.length - 1, 0));

  function pick(trigger: Trigger, name: string) {
    const next = choose(draftRef.current, trigger, name);
    draftRef.current = next.draft;
    caret.current = next.caret;
    setAt(next.caret);
    setSelected(0);
    setDraft(next.draft);
  }

  const putChips = (next: Chip[]) => {
    chipsRef.current = next;
    setChips(next);
  };
  const setChip = (id: string, chip: Chip) =>
    putChips(chipsRef.current.map((old) => (old.id === id ? chip : old)));

  /** Puts a token at the caret and a chip above the composer, and uploads the image at once. */
  function addImages(files: File[]) {
    let text = draftRef.current;
    let at = box.current?.selectionStart ?? text.length;
    for (const file of files) {
      const id = newChipId();
      const reason = sizeReason(file.size);
      const n = chipsRef.current.length + 1;
      const placed = insertToken(text, at, n);
      text = placed.draft;
      at = placed.caret;
      if (reason !== undefined) {
        putChips([...chipsRef.current, { id, status: "refused", reason }]);
        continue;
      }
      putChips([...chipsRef.current, { id, status: "uploading" }]);
      const running = api.upload(file).then((result) => {
        setChip(
          id,
          result.ok
            ? { id, status: "done", name: result.name }
            : { id, status: "refused", reason: result.error },
        );
        uploads.current.delete(id);
      });
      uploads.current.set(id, running);
    }
    draftRef.current = text;
    caret.current = at;
    setDraft(text);
  }

  /** Removes a chip with its token, and the tokens after it are renumbered. */
  function removeChip(id: string) {
    const at = chipsRef.current.findIndex((chip) => chip.id === id);
    if (at < 0) return;
    putChips(chipsRef.current.filter((chip) => chip.id !== id));
    uploads.current.delete(id);
    const text = dropToken(draftRef.current, at + 1);
    draftRef.current = text;
    setDraft(text);
  }

  useEffect(() => {
    bus.setDraftSource(() => draftRef.current);
    return () => bus.setDraftSource(undefined);
  }, [bus]);

  useEffect(
    () =>
      bus.subscribe((message) => {
        if (message.type === "event") {
          if (message.kind === "chat-settings") {
            const next = parseSettings((message.data as { settings?: unknown } | null)?.settings);
            if (next) setSettings(next);
            return;
          }
          if (message.kind === "chat-cleared") setPopover(false);
          dispatch({ type: "event", kind: message.kind, data: message.data, at: Date.now() });
          return;
        }
        api
          .read()
          .then(({ messages, open, asks, dead, tasks, settings: saved }) => {
            if (saved) setSettings(saved);
            toBottom.current = true;
            dispatch({
              type: "read",
              messages,
              open,
              ...(tasks === undefined ? {} : { tasks }),
              ...(asks === undefined ? {} : { asks }),
              ...(dead === undefined ? {} : { dead }),
            });
          })
          .catch(() => {
            // The server is away. The thread stays as drawn, and the next connect reads again.
          });
      }),
    [api, bus],
  );

  // The log follows new messages only when it was at the bottom before they came.
  useLayoutEffect(() => {
    const el = log.current;
    if (!el) return;
    if (toBottom.current || nearBottom(el.scrollTop, el.clientHeight, lastHeight.current)) {
      el.scrollTop = el.scrollHeight;
    }
    toBottom.current = false;
    lastHeight.current = el.scrollHeight;
  });

  useEffect(() => {
    if (!thread.running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [thread.running]);

  /** A change of model or effort. The agent restarts, so the selectors wait while a turn is open. */
  async function change(input: { model?: string; advisor?: string; effort?: string }) {
    setError(undefined);
    const result = await api.configure(input);
    if (!result.ok) return setError(result.error);
    const read = await api.read().catch(() => undefined);
    if (read?.settings) setSettings(read.settings);
  }

  async function clearContext() {
    setError(undefined);
    const result = await api.clear();
    if (!result.ok) return setError(result.error);
    setPopover(false);
    dispatch({ type: "event", kind: "chat-cleared", data: {}, at: Date.now() });
    const read = await api.read().catch(() => undefined);
    if (read?.settings) setSettings(read.settings);
  }

  /** Sends a decision on a question. A refusal shows as the pane's error and the bar stays. */
  async function answerAsk(input: Parameters<ChatApi["answer"]>[0]): Promise<boolean> {
    const result = await api.answer(input);
    if (!result.ok) setError(result.error);
    return result.ok;
  }

  async function send() {
    if (draftRef.current.trim() === "" || sending.current) return;
    sending.current = true;
    try {
      // The send waits for the uploads that still run.
      await Promise.all(uploads.current.values());
      const text = draftRef.current.trim();
      const kept = chipsRef.current;
      const images = sendable(kept);
      const turn = newTurnName();
      setDraft("");
      putChips([]);
      setError(undefined);
      dispatch({ type: "send", turn, text, images });
      const result = await api.send({
        text,
        turn,
        button: false,
        ...(card === undefined ? {} : { card }),
        ...(images.length === 0 ? {} : { images }),
      });
      if (result.ok) return;
      dispatch({ type: "refused", turn });
      setDraft((typed) => (typed === "" ? text : `${text}\n${typed}`));
      if (chipsRef.current.length === 0) putChips(kept);
      setError(result.error);
    } finally {
      sending.current = false;
    }
  }

  /** Sends a suggested reply as a normal message. The composer, its draft and its images stay. */
  async function sendOffer(text: string) {
    const turn = newTurnName();
    setError(undefined);
    dispatch({ type: "send", turn, text });
    const result = await api.send({
      text,
      turn,
      button: true,
      ...(card === undefined ? {} : { card }),
    });
    if (result.ok) return;
    dispatch({ type: "refused", turn });
    setError(result.error);
  }

  const imageFiles = (files: FileList | null | undefined) =>
    [...(files ?? [])].filter((file) => file.type.startsWith("image/"));

  const activity = thread.activity;
  const open = thread.running || thread.turns.some((turn) => turn.status !== "ended");
  const busy = thread.running || thread.tasks > 0;
  const pie = pieOf(settings);
  return (
    <section
      data-island="chat"
      aria-label="Chat"
      className="flex h-full min-h-0 flex-col"
      onDragOver={(event) => {
        if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
      }}
      onDrop={(event) => {
        const files = imageFiles(event.dataTransfer?.files);
        if (files.length === 0) return;
        event.preventDefault();
        addImages(files);
      }}
    >
      <div ref={log} data-part="chat-log" className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {thread.turns.map((turn) => (
          <div key={turn.name} data-turn={turn.name} className="space-y-1">
            {turn.text === undefined ? null : (
              <p
                data-part="message"
                className="whitespace-pre-wrap rounded-md bg-neutral-100 p-2 text-sm"
              >
                {turn.text}
              </p>
            )}
            {turn.images === undefined ? null : (
              <div data-part="message-images" className="flex flex-wrap gap-2">
                {turn.images.map((image) => (
                  <figure key={`${image.n}-${image.name}`} data-part="message-image">
                    <img
                      src={imageUrl(image.name)}
                      alt={`Screenshot ${image.n}`}
                      className="h-20 rounded border border-neutral-200"
                    />
                    <figcaption className="text-xs text-neutral-500">Image #{image.n}</figcaption>
                  </figure>
                ))}
              </div>
            )}
            {turn.status === "waiting" ? (
              <p data-part="waits" className="text-xs text-neutral-500">
                ○ waits for the reply above
              </p>
            ) : null}
            <Reply
              turn={turn}
              offers={turn === thread.turns.at(-1)}
              onOffer={(reply) => void sendOffer(reply)}
            />
          </div>
        ))}
      </div>
      {thread.tasks === 0 ? null : (
        <p
          data-part="background"
          className="border-t border-neutral-200 px-3 py-1 text-xs text-neutral-500"
        >
          {thread.tasks} background {thread.tasks === 1 ? "task runs" : "tasks run"}
        </p>
      )}
      {thread.dead === undefined ? null : (
        <div role="alert" data-part="dead-error" className="px-3 py-1 text-xs text-red-700">
          <p>The agent exited. Send a message to start a new one.</p>
          {thread.dead.length > FOLD_AT || thread.dead.includes("\n") ? (
            <details>
              <summary className="cursor-pointer">Show the whole error</summary>
              <pre className="max-h-60 overflow-auto whitespace-pre-wrap">{thread.dead}</pre>
            </details>
          ) : (
            <pre className="whitespace-pre-wrap">{thread.dead}</pre>
          )}
        </div>
      )}
      {error === undefined ? null : (
        <p role="alert" data-part="error" className="px-3 py-1 text-xs text-red-700">
          {error}
        </p>
      )}
      <AskBar asks={thread.asks} onAnswer={answerAsk} />
      {chips.length === 0 ? null : (
        <div
          data-row="chat-chips"
          className="flex flex-wrap gap-2 border-t border-neutral-200 px-3 py-2"
        >
          {chips.map((chip, i) => (
            <div
              key={chip.id}
              data-part="chip"
              data-status={chip.status}
              className="flex items-center gap-2 rounded-md border border-neutral-200 px-2 py-1 text-xs"
            >
              {chip.status === "uploading" ? <Spinner /> : null}
              {chip.status === "done" ? (
                <img src={imageUrl(chip.name)} alt="" className="size-6 rounded object-cover" />
              ) : null}
              <span>Image #{i + 1}</span>
              {chip.status === "refused" ? (
                <span data-part="chip-reason" className="text-red-700">
                  {chip.reason}
                </span>
              ) : null}
              <button
                type="button"
                aria-label={`Remove Image #${i + 1}`}
                className="text-neutral-500 hover:text-neutral-900"
                onClick={() => removeChip(chip.id)}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      <div
        data-row="chat-header"
        className="flex h-9 items-center gap-2 border-t border-neutral-200 px-3 text-xs"
      >
        <span
          data-part="pulse"
          className={`inline-block size-2 rounded-full ${busy ? "animate-pulse bg-emerald-500" : "bg-neutral-300"}`}
        />
        {thread.dead === undefined ? null : (
          <span
            data-part="dead"
            className="rounded bg-red-100 px-1.5 py-0.5 font-medium text-red-700"
          >
            agent exited
          </span>
        )}
        <span data-part="state">
          {thread.running && activity
            ? `${stateLabel(activity.state)} · ${secondsNow(activity, now)}s · ${activity.tokens} tokens`
            : busy
              ? "working"
              : "idle"}
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto"
          disabled={!thread.running}
          onClick={() => void api.interrupt()}
        >
          Interrupt
        </Button>
        <div className="relative">
          <button
            type="button"
            data-part="context-pie"
            data-color={pie.color}
            data-percent={pie.percent}
            aria-label={`Context ${pie.percent}% full`}
            aria-expanded={popover}
            className="block size-4 rounded-full"
            style={{ background: pie.background }}
            onClick={() => setPopover(!popover)}
          />
          {popover ? (
            <div
              role="dialog"
              aria-label="Context"
              data-part="context-popover"
              className="absolute right-0 bottom-6 z-10 w-40 space-y-2 rounded-md border border-neutral-200 bg-white p-2 shadow"
            >
              <p data-part="context-percent">{pie.percent}% of the context is full</p>
              <Button
                variant="default"
                size="sm"
                disabled={open}
                onClick={() => void clearContext()}
              >
                Clear context
              </Button>
            </div>
          ) : null}
        </div>
        <select
          aria-label="Model"
          data-part="model"
          disabled={open}
          className="rounded border border-neutral-200 bg-white px-1 py-0.5"
          value={choiceOf(settings)}
          onChange={(event) => {
            const request = requestOf(event.target.value);
            if (request) void change(request);
          }}
        >
          {CHOICES.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Effort"
          data-part="effort"
          disabled={open}
          className="rounded border border-neutral-200 bg-white px-1 py-0.5"
          value={settings.effort}
          onChange={(event) => void change({ effort: event.target.value })}
        >
          {EFFORTS.map((effort) => (
            <option key={effort.id} value={effort.id}>
              {effort.label}
            </option>
          ))}
        </select>
      </div>
      {menuOpen ? (
        <div
          role="listbox"
          aria-label={trigger.kind === "/" ? "Commands" : "Cards"}
          data-part="composer-menu"
          className="max-h-60 shrink-0 overflow-y-auto border-t border-neutral-200 bg-white py-1"
        >
          {items.map((item, i) => (
            <div
              key={item.name}
              role="option"
              tabIndex={-1}
              aria-selected={i === active}
              data-item={item.name}
              data-selected={i === active ? "true" : undefined}
              className={cn(
                "flex cursor-pointer items-center gap-2 px-3 py-1 text-sm",
                i === active && "bg-neutral-100",
              )}
              onMouseEnter={() => setSelected(i)}
              onMouseDown={(event) => {
                event.preventDefault();
                pick(trigger, item.name);
              }}
              onKeyDown={undefined}
            >
              <code className="shrink-0 font-mono text-xs">
                {trigger.kind}
                {item.name}
              </code>
              {item.title === undefined ? null : (
                <span className="min-w-0 flex-1 truncate text-neutral-500">{item.title}</span>
              )}
            </div>
          ))}
        </div>
      ) : null}
      <textarea
        ref={box}
        aria-label="Message"
        data-part="composer"
        rows={3}
        className="resize-none border-t border-neutral-200 p-3 text-sm outline-none"
        placeholder="Write to the agent"
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          setAt(event.target.selectionStart);
          setSelected(0);
        }}
        onSelect={(event) => setAt(event.currentTarget.selectionStart)}
        onPaste={(event) => {
          const files = imageFiles(event.clipboardData?.files);
          if (files.length === 0) return;
          event.preventDefault();
          addImages(files);
        }}
        onKeyDown={(event) => {
          if (menuOpen && !event.nativeEvent.isComposing) {
            const key = event.key;
            if (key === "ArrowDown" || key === "ArrowUp") {
              event.preventDefault();
              setSelected((active + (key === "ArrowDown" ? 1 : items.length - 1)) % items.length);
              return;
            }
            if (key === "Enter" || key === "Tab") {
              event.preventDefault();
              pick(trigger, (items[active] as MenuItem).name);
              return;
            }
            if (key === "Escape") {
              event.preventDefault();
              setDismissed(`${trigger.start}${trigger.kind}${trigger.text}`);
              return;
            }
          }
          // Cmd+Enter and Ctrl+Enter answer the first question, so the composer leaves them alone.
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          if (event.metaKey || event.ctrlKey) return;
          event.preventDefault();
          void send();
        }}
      />
    </section>
  );
}
