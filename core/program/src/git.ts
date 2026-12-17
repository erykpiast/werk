import { gitEnv, runGit } from './git-run.ts'

/** Runs git in a folder with none of the caller's git settings, so a repository variable cannot point it elsewhere. Its text is not trimmed. A call that fails under load is tried again (#build-git-transient). */
export function gitRun(cwd: string, args: string[]): { code: number; text: string } {
  const result = runGit(cwd, args, undefined, gitEnv())
  return { code: result.code, text: new TextDecoder().decode(result.bytes) }
}

export function git(cwd: string, args: string[]): { ok: boolean; out: string } {
  const { code, text } = gitRun(cwd, args)
  return { ok: code === 0, out: text.trim() }
}
