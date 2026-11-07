// The chat requests of the page. The token of the server goes on every write. See #chat and
// #proj-serve-trust.
import type { Shown } from "./chat-thread";

export const TOKEN_HEADER = "x-werk-token";

export type SendResult = { ok: true } | { ok: false; error: string };

export type ChatApi = {
  /** The shown messages of the conversation and the names of the open turns. */
  read: () => Promise<{ messages: Shown[]; open: string[]; dead?: string }>;
  send: (input: { text: string; card?: string; turn: string }) => Promise<SendResult>;
  /** Stops the running turn. */
  interrupt: () => Promise<void>;
};

export function tokenOf(doc: Pick<Document, "querySelector">): string {
  return doc.querySelector('meta[name="werk-token"]')?.getAttribute("content") ?? "";
}

export function httpChatApi(token: string, get: typeof fetch = fetch): ChatApi {
  const post = (path: string, body: unknown) =>
    get(path, {
      method: "POST",
      headers: { "content-type": "application/json", [TOKEN_HEADER]: token },
      body: JSON.stringify(body),
    });
  return {
    async read() {
      const res = await get("/api/chat");
      if (!res.ok) throw new Error(`the chat read failed: ${res.status}`);
      const body = (await res.json()) as {
        messages?: Shown[];
        open?: string[];
        dead?: string;
      };
      return {
        messages: body.messages ?? [],
        open: body.open ?? [],
        ...(body.dead === undefined ? {} : { dead: body.dead }),
      };
    },
    async send(input) {
      try {
        const res = await post("/api/chat/send", input);
        if (res.ok) return { ok: true };
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        return { ok: false, error: body.error ?? `the send failed: ${res.status}` };
      } catch {
        return { ok: false, error: "the message did not reach the server" };
      }
    },
    async interrupt() {
      await post("/api/chat/interrupt", {}).catch(() => undefined);
    },
  };
}
