// Watches the log file and calls back when it grows. No timer: the file system tells. See #map-views-read.
import { type FSWatcher, statSync, watch } from "node:fs";

/** Starts to watch before it returns, so a write after the call is never missed. */
export function watchLog(logPath: string, onGrow: () => void): { close: () => void } {
  let size = statSync(logPath).size;
  const watcher: FSWatcher = watch(logPath, () => {
    let now: number;
    try {
      now = statSync(logPath).size;
    } catch {
      return;
    }
    const grew = now > size;
    size = now;
    if (grew) onGrow();
  });
  return { close: () => watcher.close() };
}
