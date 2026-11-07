// The page: two panes. The left pane has a sticky two-row header over the view slot, and the
// right pane is one full-height slot for the chat. See #ui-layout, #ui-routes, #ui-home and
// #how-stack-in-page-nav.
import { type MouseEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CardActions, type Done, readActions, type Write } from "./card-actions";
import { type ChatApi, httpChatApi, tokenOf } from "./chat-api";
import { type ChatBus, makeChatBus } from "./chat-bus";
import { ChatPane } from "./chat-pane";
import { stashDraft } from "./draft";
import { Counts, Crumbs, Search } from "./header";
import type { HeaderIndex } from "./header-index";
import type { LiveHandlers } from "./live";
import { HOME, isPlainClick, type Place, pathOf, placeOf, storageKey } from "./place";
import { makeViewReader, type Read } from "./view-reader";

export type AppProps = {
  project: string;
  initial: { place: Place; restored: boolean };
  /** Reads the HTML of a place from the server. */
  load: (place: Place) => Promise<Read>;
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
  const [index, setIndex] = useState<HeaderIndex>(EMPTY_INDEX);
  const [wide, setWide] = useState(false);
  const pane = useRef<HTMLElement>(null);
  const slot = useRef<HTMLElement>(null);
  // The hosts of the card actions island in the HTML that the server rendered.
  const [hosts, setHosts] = useState<HTMLElement[]>([]);
  const indexReads = useRef(0);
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
    void reader.read(place);
    readIndex();
  }, [place, reader, readIndex]);

  useEffect(() => {
    const again = () => {
      void reader.read(placeRef.current);
      readIndex();
    };
    return latest.current.connect({
      onConnect: () => {
        again();
        bus.current.emit({ type: "connect" });
      },
      onChange: again,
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
  }, [html]);

  /** After a write the server took, the page reads again; the live channel is a second trigger. */
  function written(done: Done) {
    if (done.removed && placeRef.current.kind === "card") {
      // A removed open card leaves its page for its parent, or for the home.
      go(done.parent === undefined ? { ...HOME } : { kind: "card", id: done.parent });
      return;
    }
    void reader.read(placeRef.current);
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
    go(next);
  }

  function go(next: Place) {
    if (pathOf(next) !== window.location.pathname) {
      window.history.pushState(null, "", pathOf(next));
    }
    setPlace(next);
  }

  return (
    // The click handler only catches clicks that bubble from the links of the panes.
    // biome-ignore lint/a11y/noStaticElementInteractions: it hands link clicks to the in-page move
    // biome-ignore lint/a11y/useKeyWithClickEvents: a link already handles the keyboard
    <div className="flex h-screen bg-white text-neutral-900" onClick={onClick}>
      <section ref={pane} data-pane="left" className="min-w-0 flex-1 overflow-y-auto">
        <header className="sticky top-0 z-10 border-b border-neutral-200 bg-white">
          <div data-row="scope" className="flex items-center px-4">
            <Crumbs index={index} card={lastCard.current} wide={wide} />
          </div>
          <div data-row="controls" className="flex h-10 items-center gap-4 px-4">
            <Counts index={index} card={lastCard.current} />
            <Search index={index} onOpen={(id) => go({ kind: "card", id })} />
          </div>
        </header>
        <main
          ref={slot}
          data-slot="view"
          className="view p-4"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: the server renders and escapes this view
          dangerouslySetInnerHTML={{ __html: html }}
        />
        {hosts.map((host) =>
          createPortal(
            <CardActions info={readActions(host)} send={latest.current.send} onDone={written} />,
            host,
            host.getAttribute("data-card") ?? "",
          ),
        )}
      </section>
      <aside data-pane="right" data-slot="chat" className="w-96 border-l border-neutral-200">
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
