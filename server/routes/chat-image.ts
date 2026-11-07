// The image routes: an upload that stores the file, and a read that serves only plain names inside
// the attachments folder. See #chat-images and #proj-serve-trust.
import type { Route } from "./route";

const PREFIX = "/api/chat/image";

export const chatImageUpload: Route = {
  path: PREFIX,
  write: true,
  async handle(req, ctx) {
    if (req.method !== "POST") return new Response("use POST", { status: 405 });
    const bytes = new Uint8Array(await req.arrayBuffer());
    const stored = ctx.live.chat.attachments.store(bytes);
    return stored.ok
      ? Response.json({ name: stored.name })
      : Response.json({ error: stored.error }, { status: stored.status });
  },
};

export const chatImageRead: Route = {
  path: `${PREFIX}/`,
  matches: (pathname) => pathname.startsWith(`${PREFIX}/`),
  handle(req, ctx) {
    if (req.method !== "GET") return new Response("use GET", { status: 405 });
    let name: string;
    try {
      name = decodeURIComponent(new URL(req.url).pathname.slice(PREFIX.length + 1));
    } catch {
      return new Response("not found", { status: 404 });
    }
    const file = ctx.live.chat.attachments.path(name);
    if (file === undefined) return new Response("not found", { status: 404 });
    return new Response(Bun.file(file), {
      headers: {
        "content-type": ctx.live.chat.attachments.mime(name),
        "x-content-type-options": "nosniff",
      },
    });
  },
};
