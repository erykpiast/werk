// The trust check that runs before routing. See #proj-serve-trust.
import { randomBytes, timingSafeEqual } from "node:crypto";

/** The request header that carries the server's token. */
export const TOKEN_HEADER = "x-werk-token";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** A fresh random token; the server makes one at each start. */
export function makeToken(): string {
  return randomBytes(32).toString("hex");
}

/** Whether a Host header value names a loopback host, with or without a port. */
export function isLoopbackHost(host: string | null): boolean {
  if (host === null) return false;
  const name = host.toLowerCase().replace(/:\d+$/, "");
  return LOOPBACK_HOSTS.has(name);
}

function sameToken(given: string | null, token: string): boolean {
  if (given === null) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The refusal for a request that fails the check, or undefined when it may go on to its route. */
export function refuse(req: Request, token: string, isWrite: boolean): Response | undefined {
  if (!isLoopbackHost(req.headers.get("host"))) return new Response("forbidden", { status: 403 });
  if (isWrite && !sameToken(req.headers.get(TOKEN_HEADER), token)) {
    return new Response("forbidden", { status: 403 });
  }
  return undefined;
}
