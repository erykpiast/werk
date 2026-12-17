/** A git command that could not start or met a lock is tried again this many times in all, with these pauses between the tries: about 12 s (#build-git-transient). */
export const GIT_PAUSES_MS = [1000, 2000, 4000, 5000] as const
export const GIT_TRIES = GIT_PAUSES_MS.length + 1

/** What git says when it cannot start for lack of processes, files or memory, or meets the lock of another git process. */
const TRANSIENT_TEXT =
  /\.lock['"]?: File exists|Another git process seems to be running|cannot lock ref|Resource temporarily unavailable|cannot fork|unable to fork|fork failed|Too many open files|Cannot allocate memory|out of memory|unable to create thread|pthread_create/i

/** The error codes of a process that could not be started for lack of processes, files or memory. */
const TRANSIENT_CODES = new Set(['EAGAIN', 'EMFILE', 'ENFILE', 'ENOMEM'])

/** Whether a failed git call says nothing about the repository: its error text is a lack of resources or a lock. */
export const isTransientText = (err: string): boolean => TRANSIENT_TEXT.test(err)

/** Whether an error of starting git is a lack of processes, files or memory. */
export const isTransientSpawn = (error: unknown): boolean => TRANSIENT_CODES.has((error as { code?: string } | null)?.code ?? '')
