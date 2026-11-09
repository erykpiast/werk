// Reading a git failure and the retry settings. See #build-git-transient and #how-env-prefix.

export type FailureKind = "resource" | "lock" | "other";

const RESOURCE_CODES = new Set(["EAGAIN", "EMFILE", "ENFILE", "ENOMEM"]);
const RESOURCE_TEXT =
  /resource temporarily unavailable|cannot fork|fork failed|too many open files|cannot allocate memory|out of memory|unable to create thread|cannot create (?:pipe|thread)|pack-objects died|\bEAGAIN\b|\bEMFILE\b|\bENFILE\b|\bENOMEM\b/i;
const LOCK_TEXT =
  /unable to create '[^']*\.lock'|could not lock|cannot lock ref|another git process seems to be running|\.lock': file exists/i;

/** A git failure that says nothing about the repository is a resource or a lock failure. */
export function classifyFailure(failure: { code?: string; stderr?: string }): FailureKind {
  if (failure.code !== undefined && RESOURCE_CODES.has(failure.code)) return "resource";
  const text = failure.stderr ?? "";
  if (LOCK_TEXT.test(text)) return "lock";
  if (RESOURCE_TEXT.test(text)) return "resource";
  return "other";
}

export type RetrySettings = { retries: number; pauseMs: number };

/** Four retries about three seconds apart: about 12 seconds in all. */
export const DEFAULT_RETRIES = 4;
export const DEFAULT_PAUSE_MS = 3000;

function whole(text: string | undefined, fallback: number): number {
  if (text === undefined || text.trim() === "") return fallback;
  const n = Number(text);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

export function retrySettings(env: Record<string, string | undefined>): RetrySettings {
  return {
    retries: whole(env.WERK_GIT_RETRIES, DEFAULT_RETRIES),
    pauseMs: whole(env.WERK_GIT_PAUSE_MS, DEFAULT_PAUSE_MS),
  };
}
