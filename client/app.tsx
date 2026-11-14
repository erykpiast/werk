// The page: two panes. The left pane has a sticky two-row header over the view slot, and the
// right pane is one full-height slot for the chat. See #ui-layout, #ui-routes, #ui-home and
// #how-stack-in-page-nav.
import {
  type MouseEvent,
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { PlanDetail } from "../server/board/plan-detail";
import type { StepDetail } from "../server/board/step-detail";
import type { SubtreeState } from "../server/board/subtree-run";
import type { TicketDetail } from "../server/board/ticket-detail";
import type { BoardView } from "../server/board/view";
import { Board } from "./board/board";
import { SubtreeRunIsland } from "./board/subtree-run-island";
import { TicketView } from "./board/ticket-view";
import {
  loadBoard,
  loadPlan,
  loadSubtree,
  loadTicket,
  loadTicketStep,
  ticketArchivePath,
  ticketTriggerPath,
} from "./boot";
import { CardActions, type Done, readActions, type Write } from "./card-actions";
import { CardLoading } from "./cards/loading";
import { Offline } from "./cards/offline";
import { type ChatApi, httpChatApi, tokenOf } from "./chat-api";
import { type ChatBus, makeChatBus } from "./chat-bus";
import { ChatPane } from "./chat-pane";
import { stashDraft } from "./draft";
import { Counts, Crumbs, Search } from "./header";
import type { HeaderIndex } from "./header-index";
import type { LiveHandlers } from "./live";
import { CHAT_MIN, clampChat, LEFT_MIN, storedChat, WIDTH_KEY } from "./pane-width";
import { HOME, isPlainClick, type Place, pathOf, placeOf, storageKey } from "./place";
import { makeViewReader, type Read } from "./view-reader";

export type AppProps = {
  project: string;
  initial: { place: Place; restored: boolean };
  /** Reads the HTML of a place from the server. */
  load: (place: Place) => Promise<Read>;
  /** Reads the board from the server. Without it the page reads its own server. */
  loadBoard?: () => Promise<BoardView>;
  /** Reads the run state of a subtree for its card hero. Without it the page reads its own server. */
  loadSubtree?: (id: string) => Promise<SubtreeState>;
  /** Reads one plan for its drawer. Without it the page reads its own server. */
  loadPlan?: (subtree: string) => Promise<PlanDetail>;
  /** Reads one ticket for its drawer. Without it the page reads its own server. */
  loadTicket?: (id: string) => Promise<TicketDetail>;
  /** Reads one step of a pass for the click on its box. Without it the page reads its own server. */
  loadTicketStep?: (id: string, run: string, stepId: string) => Promise<StepDetail>;
  /** Reads the header index from the server. */
  loadIndex: () => Promise<HeaderIndex>;
  /** Opens the live channel and returns the function that closes it. */
  connect: (handlers: LiveHandlers) => () => void;
  /** The browser store of the last place. */
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  onReload: () => void;
  /** Sends one of the page's two writes, the accept and the remove, with the server's token. */
  send: Write;
  /** The chat requests. Without it the page talks to its own server. */
  chat?: ChatApi;
  /** The tab's session storage, where the composer draft waits for a reload. */
  session?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
};

const EMPTY_INDEX: HeaderIndex = { nodes: [], counts: {} };
/** The left pane width from which the breadcrumbs show a third segment. */
const WIDE_PANE = 700;

export function App(props: AppProps) {
  const [place, setPlace] = useState<Place>(props.initial.place);
  const [html, setHtml] = useState("");
  // The path of the place whose HTML is drawn. A place that differs from it is still being read.
  const [drawn, setDrawn] = useState<string | undefined>();
  // True while the live channel is broken. See #how-ui-states.
  const [offline, setOffline] = useState(false);
  const [index, setIndex] = useState<HeaderIndex>(EMPTY_INDEX);
  const [wide, setWide] = useState(false);
  const pane = useRef<HTMLElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  // The chat width is read in the first render, so the first draw already has it.
  const [chatWidth, setChatWidth] = useState(() => storedChat(props.storage.getItem(WIDTH_KEY)));
  const slot = useRef<HTMLElement>(null);
  // The hosts of the card actions island in the HTML that the server rendered.
  const [hosts, setHosts] = useState<HTMLElement[]>([]);
  // The hosts of the subtree-run island, one in each card hero.
  const [runHosts, setRunHosts] = useState<HTMLElement[]>([]);
  const indexReads = useRef(0);
  // Changes on each signal that the board log grew, and on each connect; the board reads again.
  const [boardTick, setBoardTick] = useState(0);
  // A view with no card in its address keeps the last card named.
  const lastCard = useRef<string | undefined>(undefined);
  if (place.kind === "card") lastCard.current = place.id;
  const placeRef = useRef(place);
  placeRef.current = place;
  const latest = useRef(props);
  latest.current = props;
  const restored = useRef(props.initial.restored);
  const bus = useRef<ChatBus>(undefined as never);
  bus.current ??= makeChatBus();
  // Until the read of this place lands, the view is a placeholder, never a blank.
  // The board and a ticket view read their own data as JSON; the reader only reads the HTML views.
  const jsonPlace = place.kind === "board" || place.kind === "ticket";
  const loading = !jsonPlace && (html === "" || drawn !== pathOf(place));
  const api = useMemo(() => props.chat ?? httpChatApi(tokenOf(document)), [props.chat]);
  const session = props.session ?? window.sessionStorage;

  const reader = useMemo(
    () =>
      makeViewReader({
        load: (next) => latest.current.load(next),
        land(landed, read) {
          const { storage, project } = latest.current;
          const key = storageKey(project);
          const wasRestored = restored.current;
          restored.current = false;
          if (read.status === "missing") {
            if (landed.kind === "card" && storage.getItem(key) === landed.id) {
              storage.removeItem(key);
            }
            if (wasRestored) {
              // A removed card must not leave the person on a page that is not found.
              lastCard.current = undefined;
              window.history.replaceState(null, "", pathOf(HOME));
              setPlace({ ...HOME });
              return;
            }
          } else if (landed.kind === "card") {
            storage.setItem(key, landed.id);
          }
          setHtml(read.html);
          setDrawn(pathOf(landed));
        },
      }),
    [],
  );

  /** Reads the header index; only the newest read lands. See #ui-header-index. */
  const readIndex = useMemo(
    () => () => {
      const mine = ++indexReads.current;
      latest.current.loadIndex().then(
        (next) => {
          if (mine === indexReads.current) setIndex(next);
        },
        () => {
          // The server is away. The header stays as drawn, and the next connect reads again.
        },
      );
    },
    [],
  );

  useEffect(() => {
    if (place.kind !== "board" && place.kind !== "ticket") void reader.read(place);
    readIndex();
  }, [place, reader, readIndex]);

  useEffect(() => {
    const again = () => {
      const now = placeRef.current;
      if (now.kind !== "board" && now.kind !== "ticket") void reader.read(now);
      readIndex();
    };
    return latest.current.connect({
      onDisconnect: () => setOffline(true),
      onConnect: () => {
        setOffline(false);
        again();
        setBoardTick((n) => n + 1);
        bus.current.emit({ type: "connect" });
      },
      onChange: again,
      onBoardChange: () => setBoardTick((n) => n + 1),
      onReload: () => {
        // The reload loses the page, so the composer draft goes to the tab's storage first.
        const { project, session: store } = latest.current;
        stashDraft(store ?? window.sessionStorage, project, bus.current.draft());
        latest.current.onReload();
      },
      onChat: (kind, data) => bus.current.emit({ type: "event", kind, data }),
    });
  }, [reader, readIndex]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the hosts follow each new HTML
  useLayoutEffect(() => {
    const found = slot.current?.querySelectorAll<HTMLElement>('[data-island="card-actions"]');
    setHosts(found === undefined ? [] : [...found]);
    const runs = slot.current?.querySelectorAll<HTMLElement>('[data-island="subtree-run"]');
    setRunHosts(runs === undefined ? [] : [...runs]);
  }, [html, loading]);

  /** After a write the server took, the page reads again; the live channel is a second trigger. */
  function written(done: Done) {
    if (done.removed && placeRef.current.kind === "card") {
      // A removed open card leaves its page for its parent, or for the home.
      go(done.parent === undefined ? { ...HOME } : { kind: "card", id: done.parent });
      return;
    }
    const now = placeRef.current;
    if (now.kind !== "board" && now.kind !== "ticket") void reader.read(now);
    readIndex();
  }

  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    setWide(el.clientWidth >= WIDE_PANE);
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0;
      setWide(width >= WIDE_PANE);
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    const onPop = () => {
      const next = placeOf(window.location.pathname);
      setPlace(next === undefined || next === "bare" ? { ...HOME } : next);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function onClick(event: MouseEvent) {
    const copy = (event.target as Element).closest("[data-copy]");
    if (copy) {
      // The id in the hero copies itself on a click.
      void navigator.clipboard?.writeText(copy.getAttribute("data-copy") ?? "");
      return;
    }
    const anchor = (event.target as Element).closest("a");
    if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
    if (!isPlainClick(event)) return;
    const url = new URL(anchor.href, window.location.href);
    if (url.origin !== window.location.origin) return;
    const next = placeOf(url.pathname);
    if (next === undefined || next === "bare") return;
    event.preventDefault();
    go(next, url.hash);
  }

  /** A drag of the border: the chat pane takes the distance the pointer moved, within its limits. */
  function startDrag(event: PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture?.(event.pointerId);
    const startX = event.clientX;
    const startWidth = chatWidth;
    const total = () => screen.current?.clientWidth ?? window.innerWidth;
    let width = startWidth;
    const move = (e: globalThis.PointerEvent) => {
      width = clampChat(startWidth + (startX - e.clientX), total());
      setChatWidth(width);
    };
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      latest.current.storage.setItem(WIDTH_KEY, String(width));
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  function go(next: Place, hash = "") {
    const address = `${pathOf(next)}${hash}`;
    if (address !== window.location.pathname + window.location.hash) {
      window.history.pushState(null, "", address);
      // A push raises no event; the board listens for a picked plan card.
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    }
    setPlace(next);
  }

  return (
    // The click handler only catches clicks that bubble from the links of the panes.
    // biome-ignore lint/a11y/noStaticElementInteractions: it hands link clicks to the in-page move
    // biome-ignore lint/a11y/useKeyWithClickEvents: a link already handles the keyboard
    <div
      ref={screen}
      className="flex h-screen bg-surface text-fg"
      style={{ minWidth: LEFT_MIN + CHAT_MIN }}
      onClick={onClick}
    >
      <section
        ref={pane}
        data-pane="left"
        className="flex-1 overflow-y-auto"
        style={{ minWidth: LEFT_MIN }}
      >
        <header className="sticky top-0 z-10 border-b border-border bg-surface">
          <div data-row="scope" className="flex min-w-0 items-center px-4">
            <Crumbs index={index} card={lastCard.current} wide={wide} />
          </div>
          <div
            data-row="controls"
            className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-1 px-4 py-1"
          >
            <Counts index={index} card={lastCard.current} />
            <Search index={index} onOpen={(id) => go({ kind: "card", id })} />
          </div>
        </header>
        {offline ? <Offline /> : null}
        {place.kind === "ticket" ? (
          <main ref={slot} data-slot="view" className="view p-4">
            <TicketView
              key={place.id}
              id={place.id}
              load={props.loadTicket ?? ((id) => loadTicket(id))}
              loadStep={props.loadTicketStep ?? ((id, run, step) => loadTicketStep(id, run, step))}
              tick={boardTick}
              archive={(id) => latest.current.send(ticketArchivePath(id))}
              onArchived={() => go({ kind: "board" })}
            />
          </main>
        ) : place.kind === "board" ? (
          <main ref={slot} data-slot="view" className="view p-4">
            <Board
              load={props.loadBoard ?? loadBoard}
              tick={boardTick}
              loadTicket={props.loadTicket ?? ((id) => loadTicket(id))}
              loadPlan={props.loadPlan ?? ((subtree) => loadPlan(subtree))}
              archive={(id) => latest.current.send(ticketArchivePath(id))}
              trigger={(id) => latest.current.send(ticketTriggerPath(id))}
              send={(path) => latest.current.send(path)}
              storage={props.storage}
            />
          </main>
        ) : loading ? (
          <main ref={slot} data-slot="view" className="view p-4">
            <CardLoading />
          </main>
        ) : (
          <main
            ref={slot}
            data-slot="view"
            className="view p-4"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: the server renders and escapes this view
            dangerouslySetInnerHTML={{ __html: html }}
          />
        )}
        {hosts.map((host) =>
          createPortal(
            <CardActions info={readActions(host)} send={latest.current.send} onDone={written} />,
            host,
            host.getAttribute("data-card") ?? "",
          ),
        )}
        {runHosts.map((host) =>
          createPortal(
            <SubtreeRunIsland
              subtree={host.getAttribute("data-card") ?? ""}
              load={(id) => (props.loadSubtree ?? loadSubtree)(id)}
              send={(path) => latest.current.send(path)}
              tick={boardTick}
            />,
            host,
            `run-${host.getAttribute("data-card") ?? ""}`,
          ),
        )}
      </section>
      {/* biome-ignore lint/a11y/useSemanticElements: a focusable separator is the window splitter pattern, which <hr> cannot be */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the panes"
        aria-valuenow={chatWidth}
        aria-valuemin={CHAT_MIN}
        data-part="pane-handle"
        tabIndex={0}
        className="relative z-20 w-0 shrink-0 cursor-col-resize touch-none"
        onPointerDown={startDrag}
        onKeyDown={(event) => {
          const step = event.key === "ArrowLeft" ? 16 : event.key === "ArrowRight" ? -16 : 0;
          if (step === 0) return;
          event.preventDefault();
          const next = clampChat(
            chatWidth + step,
            screen.current?.clientWidth ?? window.innerWidth,
          );
          setChatWidth(next);
          props.storage.setItem(WIDTH_KEY, String(next));
        }}
      >
        <span
          aria-hidden
          className="absolute inset-y-0 -left-1 w-2 hover:bg-hover focus-visible:bg-hover"
        />
      </div>
      <aside
        data-pane="right"
        data-slot="chat"
        className="shrink border-l border-border"
        style={{ width: chatWidth, minWidth: CHAT_MIN }}
      >
        <ChatPane
          project={props.project}
          card={place.kind === "card" ? place.id : undefined}
          api={api}
          bus={bus.current}
          session={session}
          index={index}
        />
      </aside>
    </div>
  );
}
