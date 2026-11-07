// The send route: a message with the open card and its turn name. See #chat and #chat-turns.
import type { Route } from "./route";

export const chatSend: Route = {
  path: "/api/chat/send",
  write: true,
  async handle(req, ctx) {
    if (req.method !== "POST") return new Response("use POST", { status: 405 });
    let body: {
      text?: unknown;
      card?: unknown;
      turn?: unknown;
      images?: unknown;
      button?: unknown;
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return Response.json({ error: "the body is not JSON" }, { status: 400 });
    }
    if (typeof body !== "object" || body === null) {
      return Response.json({ error: "the body is not an object" }, { status: 400 });
    }
    const result = ctx.live.chat.send({
      text: body.text,
      card: body.card,
      turn: body.turn,
      images: body.images,
      button: body.button,
    });
    return result.ok
      ? Response.json({ ok: true })
      : Response.json({ error: result.error }, { status: 400 });
  },
};
