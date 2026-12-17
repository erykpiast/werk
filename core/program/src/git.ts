/** Runs git in a folder with none of the caller's git settings, so a repository variable cannot point it elsewhere. Its text is not trimmed. */
export function gitRun(cwd: string, args: string[]): { code: number; text: string } {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')))
  const result = Bun.spawnSync(['git', ...args], { cwd, env: env as Record<string, string>, stdout: 'pipe', stderr: 'ignore', stdin: 'ignore' })
  return { code: result.exitCode, text: result.stdout.toString() }
}

export function git(cwd: string, args: string[]): { ok: boolean; out: string } {
  const { code, text } = gitRun(cwd, args)
  return { ok: code === 0, out: text.trim() }
}
