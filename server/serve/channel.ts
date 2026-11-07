// The live channel: one server-sent stream per page. See #map-views-read.
// Event kinds are plain names, so a new kind needs no edit here.
export type Channel = {
  /** Opens a stream for one page; it ends when the page goes away or the channel closes. */
  connect: () => Response;
  /** Sends one event of the named kind to every connected page, with the data when given. */
  send: (kind: string, data?: string) => void;
  close: () => void;
};

const encoder = new TextEncoder();

/** The wire form of one event; an event with no data still carries an empty data line. */
export function frame(kind: string, data = ""): string {
  const lines = data.split("\n").map((line) => `data: ${line}\n`);
  return `event: ${kind}\n${lines.join("")}\n`;
}

export function makeChannel(): Channel {
  const clients = new Set<ReadableStreamDefaultController<Uint8Array>>();
  return {
    connect() {
      let mine: ReadableStreamDefaultController<Uint8Array> | undefined;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          mine = controller;
          clients.add(controller);
          controller.enqueue(encoder.encode(": connected\n\n"));
        },
        cancel() {
          if (mine) clients.delete(mine);
        },
      });
      return new Response(body, {
        headers: { "content-type": "text/event-stream", "cache-control": "no-cache" },
      });
    },
    send(kind, data) {
      const bytes = encoder.encode(frame(kind, data));
      for (const client of clients) {
        try {
          client.enqueue(bytes);
        } catch {
          clients.delete(client);
        }
      }
    },
    close() {
      for (const client of clients) {
        try {
          client.close();
        } catch {}
      }
      clients.clear();
    },
  };
}
