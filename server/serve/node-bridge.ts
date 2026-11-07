// Runs a Node-style middleware (as Vite gives it) on a fetch Request and returns a Response.
// It resolves to undefined when the middleware passes the request on.
import { IncomingMessage } from "node:http";
import { Socket } from "node:net";
import { Writable } from "node:stream";

export type Middleware = (
  req: IncomingMessage,
  res: unknown,
  next: (error?: unknown) => void,
) => void;

/** The response side of a middleware: it collects the head and the body until `end`. */
class CollectedResponse extends Writable {
  statusCode = 200;
  statusMessage = "";
  headersSent = false;
  readonly headers = new Map<string, string | string[]>();
  readonly chunks: Buffer[] = [];

  override _write(chunk: Buffer | string, _encoding: string, done: () => void): void {
    this.chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    done();
  }
  setHeader(name: string, value: string | number | string[]): this {
    this.headers.set(name.toLowerCase(), Array.isArray(value) ? value : String(value));
    return this;
  }
  getHeader(name: string): string | string[] | undefined {
    return this.headers.get(name.toLowerCase());
  }
  getHeaders(): Record<string, string | string[]> {
    return Object.fromEntries(this.headers);
  }
  hasHeader(name: string): boolean {
    return this.headers.has(name.toLowerCase());
  }
  removeHeader(name: string): void {
    this.headers.delete(name.toLowerCase());
  }
  writeHead(status: number, a?: string | object, b?: object): this {
    this.statusCode = status;
    const extra = (typeof a === "string" ? b : a) as Record<string, string | number> | undefined;
    for (const [name, value] of Object.entries(extra ?? {})) this.setHeader(name, value);
    this.headersSent = true;
    return this;
  }
  flushHeaders(): void {}
}

export function runMiddleware(
  middleware: Middleware,
  request: Request,
): Promise<Response | undefined> {
  const url = new URL(request.url);
  const req = new IncomingMessage(new Socket());
  req.url = url.pathname + url.search;
  req.method = request.method;
  req.headers = Object.fromEntries([...request.headers].map(([k, v]) => [k.toLowerCase(), v]));
  const res = new CollectedResponse();
  return new Promise((resolve, reject) => {
    res.on("finish", () => {
      const headers = new Headers();
      for (const [name, value] of res.headers) {
        for (const one of Array.isArray(value) ? value : [value]) headers.append(name, one);
      }
      const body = Buffer.concat(res.chunks);
      const empty = res.statusCode === 204 || res.statusCode === 304;
      resolve(new Response(empty ? null : body, { status: res.statusCode, headers }));
    });
    try {
      middleware(req, res, (error) => (error ? reject(error) : resolve(undefined)));
    } catch (error) {
      reject(error);
    }
  });
}
