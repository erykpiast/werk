// The chat requests of the page. The token of the server goes on every write. See #chat and
// #proj-serve-trust.
import type { PublicAsk } from "../server/chat/ask";
import type { ChatSettings } from "../server/chat/model";
import type { Shown } from "./chat-thread";
import { parseSettings } from "./context-pie";

export const TOKEN_HEADER = "x-werk-token";

export type SendResult = { ok: true } | { ok: false; error: string };

export type UploadResult = { ok: true; name: string } | { ok: false; error: string };

export type SentImage = { n: number; name: string };

/** A decision on a question. A form answer carries one pick per question. */
export type AnswerInput = {
  id: string;
  decision: "allow" | "always" | "deny" | "answer";
  picks?: { labels: string[]; other: string }[];
};

export type ChatApi = {
  /** The shown messages of the conversation and the names of the open turns. */
  read: () => Promise<{
    messages: Shown[];
    open: string[];
    asks?: PublicAsk[];
    dead?: string;
    tasks?: number;
    settings?: ChatSettings;
  }>;
  /** Answers one open question. The server refuses a question that is already closed. */
  answer: (input: AnswerInput) => Promise<SendResult>;
  /** Changes the model with its advisor, or the effort. The server refuses it while a turn is open. */
  configure: (input: { model?: string; advisor?: string; effort?: string }) => Promise<SendResult>;
  /** Forgets the session and the shown chat. The server refuses it while a turn is open. */
  clear: () => Promise<SendResult>;
  send: (input: {
    text: string;
    card?: string;
    turn: string;
    images?: SentImage[];
    /** True when a button of the pane sends the message. */
    button?: boolean;
  }) => Promise<SendResult>;
  /** Uploads one image at once. The server reads its type from its bytes. */
  upload: (image: Blob) => Promise<UploadResult>;
  /** Stops the running turn. */
  interrupt: () => Promise<void>;
  /** The command names the agent gave at its start, without the leading slash. */
  commands: () => Promise<string[]>;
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
  const answer = async (request: Promise<Response>, what: string): Promise<SendResult> => {
    try {
      const res = await request;
      if (res.ok) return { ok: true };
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      return { ok: false, error: body.error ?? `${what} failed: ${res.status}` };
    } catch {
      return { ok: false, error: `${what} did not reach the server` };
    }
  };
  return {
    async read() {
      const res = await get("/api/chat");
      if (!res.ok) throw new Error(`the chat read failed: ${res.status}`);
      const body = (await res.json()) as {
        messages?: Shown[];
        open?: string[];
        asks?: PublicAsk[];
        dead?: string;
        tasks?: number;
        settings?: unknown;
      };
      const settings = parseSettings(body.settings);
      return {
        messages: body.messages ?? [],
        open: body.open ?? [],
        asks: body.asks ?? [],
        tasks: body.tasks ?? 0,
        ...(body.dead === undefined ? {} : { dead: body.dead }),
        ...(settings === undefined ? {} : { settings }),
      };
    },
    configure: (input) => answer(post("/api/chat/settings", input), "the change"),
    clear: () => answer(post("/api/chat/clear", {}), "the clear"),
    answer: (input) => answer(post("/api/chat/answer", input), "the answer"),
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
    async upload(image) {
      try {
        const res = await get("/api/chat/image", {
          method: "POST",
          headers: { "content-type": "application/octet-stream", [TOKEN_HEADER]: token },
          body: image,
        });
        const body = (await res.json().catch(() => ({}))) as { name?: string; error?: string };
        if (res.ok && typeof body.name === "string") return { ok: true, name: body.name };
        return { ok: false, error: body.error ?? `the upload failed: ${res.status}` };
      } catch {
        return { ok: false, error: "the image did not reach the server" };
      }
    },
    async commands() {
      const res = await get("/api/chat/commands");
      if (!res.ok) throw new Error(`the command read failed: ${res.status}`);
      const body = (await res.json()) as { commands?: unknown };
      return Array.isArray(body.commands)
        ? body.commands.filter((name): name is string => typeof name === "string")
        : [];
    },
    async interrupt() {
      await post("/api/chat/interrupt", {}).catch(() => undefined);
    },
  };
}
