/**
 * Which git failures say nothing about the repository. See #build-git-transient.
 *
 * Under load, `git` can fail to start (EAGAIN on fork) or meet a lock that another git process
 * holds. Run 5 read one such failure of `git rev-parse` as "no main line branch main" and ended
 * the run for a day. Pure: it reads the exit code and the error text only.
 */

/** The waits before each new try, in ms. Four tries after the first, about 12 s in all. */
export const GIT_BACKOFF_MS = [250, 1000, 3000, 8000]

const TRANSIENT = [
  /EAGAIN/i,
  /resource temporarily unavailable/i,
  /cannot allocate memory/i,
  /cannot fork/i,
  /too many open files/i,
  /Undefined error: 0/,
  /failed to read .*commondir/i,
  /unable to create '.*\.lock'/i,
  /\.lock': File exists/i,
  /could not lock config file/i,
]

/** The error text names a load or lock failure. `code` -1 is git that did not start: transient
 *  when the system was out of processes, files or memory, not when the directory is gone. */
export function isTransientGit(r: { code: number; stderr: string }): boolean {
  if (r.code === 0) return false
  if (r.code === -1) return /EAGAIN|EMFILE|ENFILE|ENOMEM/.test(r.stderr)
  return TRANSIENT.some((p) => p.test(r.stderr))
}
