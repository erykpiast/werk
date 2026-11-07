// What the app passes to the chat pane: the live events, and the composer draft for a reload.
export type ChatMessage = { type: "connect" } | { type: "event"; kind: string; data: unknown };

export type ChatBus = {
  emit: (message: ChatMessage) => void;
  /** Listens to the messages. Returns the function that stops listening. */
  subscribe: (listener: (message: ChatMessage) => void) => () => void;
  /** The composer says where its draft is read from. */
  setDraftSource: (source: (() => string) | undefined) => void;
  draft: () => string;
};

export function makeChatBus(): ChatBus {
  const listeners = new Set<(message: ChatMessage) => void>();
  let source: (() => string) | undefined;
  return {
    emit: (message) => {
      for (const listener of [...listeners]) listener(message);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setDraftSource(next) {
      source = next;
    },
    draft: () => source?.() ?? "",
  };
}
