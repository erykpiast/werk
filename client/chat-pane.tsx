// The chat pane island: the chat log, the chat header row with a border above it, then the
// composer. See #chat, #chat-stream, #chat-turns, #chat-pane-layout and #chat-scroll.
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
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
import { takeDraft } from "./draft";
import { renderMarkdown } from "./markdown";
import { Button } from "./ui/button";

export type ChatPaneProps = {
  project: string;
  /** The open card, or undefined on the home. */
  card: string | undefined;
  api: ChatApi;
  bus: ChatBus;
  /** The tab's session storage, where the draft waits for a reload. */
  session: Pick<Storage, "getItem" | "removeItem">;
};

/** An error longer than this folds behind a disclosure. */
const FOLD_AT = 200;

let sent = 0;
const newTurnName = () => `p${Date.now().toString(36)}${(sent++).toString(36)}`;

function Reply({ turn }: { turn: Turn }) {
  return (
    <>
      {groupParts(turn.parts).map((group) =>
        group.kind === "text" ? (
          <div
            key={group.part.id}
            data-part="reply"
            className="chat-md text-sm"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: the renderer escapes raw HTML
            dangerouslySetInnerHTML={{ __html: renderMarkdown(group.part.text) }}
          />
        ) : (
          <p
            key={`tools-${group.latest}-${group.calls}`}
            data-part="tools"
            className="text-xs text-neutral-500"
          >
            ran {group.calls} tool {group.calls === 1 ? "call" : "calls"}
            {group.latest ? ` · latest: ${group.latest.slice(0, 80)}` : ""}
          </p>
        ),
      )}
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

export function ChatPane({ project, card, api, bus, session }: ChatPaneProps) {
  const [thread, dispatch] = useReducer(reduce, EMPTY);
  const [draft, setDraft] = useState(() => takeDraft(session, project));
  const [error, setError] = useState<string | undefined>();
  const [now, setNow] = useState(() => Date.now());
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const cardRef = useRef(card);
  cardRef.current = card;
  const log = useRef<HTMLDivElement>(null);
  const toBottom = useRef(false);
  const lastHeight = useRef(0);

  useEffect(() => {
    bus.setDraftSource(() => draftRef.current);
    return () => bus.setDraftSource(undefined);
  }, [bus]);

  useEffect(
    () =>
      bus.subscribe((message) => {
        if (message.type === "event") {
          dispatch({ type: "event", kind: message.kind, data: message.data, at: Date.now() });
          return;
        }
        api
          .read()
          .then(({ messages, open, dead }) => {
            toBottom.current = true;
            dispatch({ type: "read", messages, open, ...(dead === undefined ? {} : { dead }) });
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

  async function send() {
    const text = draft.trim();
    if (text === "") return;
    const turn = newTurnName();
    setDraft("");
    setError(undefined);
    dispatch({ type: "send", turn, text });
    const result = await api.send({ text, turn, ...(card === undefined ? {} : { card }) });
    if (result.ok) return;
    dispatch({ type: "refused", turn });
    setDraft((typed) => (typed === "" ? text : `${text}\n${typed}`));
    setError(result.error);
  }

  const activity = thread.activity;
  return (
    <div data-island="chat" className="flex h-full min-h-0 flex-col">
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
            {turn.status === "waiting" ? (
              <p data-part="waits" className="text-xs text-neutral-500">
                ○ waits for the reply above
              </p>
            ) : null}
            <Reply turn={turn} />
          </div>
        ))}
      </div>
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
      <div
        data-row="chat-header"
        className="flex h-9 items-center gap-2 border-t border-neutral-200 px-3 text-xs"
      >
        <span
          data-part="pulse"
          className={`inline-block size-2 rounded-full ${thread.running ? "animate-pulse bg-emerald-500" : "bg-neutral-300"}`}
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
            : thread.running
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
      </div>
      <textarea
        aria-label="Message"
        data-part="composer"
        rows={3}
        className="resize-none border-t border-neutral-200 p-3 text-sm outline-none"
        placeholder="Write to the agent"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          void send();
        }}
      />
    </div>
  );
}
