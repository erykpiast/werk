// The end of a session log, read from its end so a long log costs one read of a fixed size.
import { closeSync, existsSync, fstatSync, openSync, readSync } from "node:fs";

/** The drawers show the last lines of a session log. */
export const LOG_LINES = 200;
const TAIL_BYTES = 256 * 1024;

/** The end of a file's text, read from its end; empty when the file is not there. */
export function tail(path: string): string {
  if (!existsSync(path)) return "";
  const fd = openSync(path, "r");
  try {
    const size = fstatSync(fd).size;
    const start = Math.max(0, size - TAIL_BYTES);
    const buffer = Buffer.alloc(size - start);
    readSync(fd, buffer, 0, buffer.length, start);
    const text = buffer.toString("utf8");
    // A read that starts inside a line drops the broken first line.
    return start === 0 ? text : text.slice(text.indexOf("\n") + 1);
  } finally {
    closeSync(fd);
  }
}
