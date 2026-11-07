// Runs before the first test of a unit run (bunfig.toml preload, after setup.ts). See #how-test-globals.
// Registers one browser-like DOM for the process so React finds it, then puts back the runtime's
// network, stream and timer globals, so a server test still uses the real network function.
import { GlobalRegistrator } from "@happy-dom/global-registrator";

const RUNTIME_GLOBALS = [
  "fetch",
  "Headers",
  "Request",
  "Response",
  "FormData",
  "Blob",
  "File",
  "ReadableStream",
  "WritableStream",
  "TransformStream",
  "TextEncoder",
  "TextDecoder",
  "AbortController",
  "AbortSignal",
  "URL",
  "URLSearchParams",
  "WebSocket",
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
  "setImmediate",
  "clearImmediate",
  "queueMicrotask",
  "structuredClone",
  "performance",
  "console",
];

const saved = RUNTIME_GLOBALS.flatMap((name) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
  return descriptor ? [[name, descriptor] as const] : [];
});

GlobalRegistrator.register({ url: "http://localhost/" });

for (const [name, descriptor] of saved) Object.defineProperty(globalThis, name, descriptor);

// React reports an update outside act() as a mistake only when this flag is set.
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
