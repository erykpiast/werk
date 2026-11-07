// The clear route: forgets the stored session and the shown chat, and keeps the chat log. See
// #chat-context-pie.
import type { Route } from "./route";

export const chatClear: Route = {
  path: "/api/chat/clear",
  write: true,
  handle(req, ctx) {
    if (req.method !== "POST") return new Response("use POST", { status: 405 });
    const result = ctx.live.chat.clear();
    return result.ok
      ? Response.json({ ok: true })
      : Response.json({ error: result.error }, { status: 400 });
  },
};
