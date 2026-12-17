// The client build task. The checks of one worktree can run side by side, and each of their make targets builds the client first.
// Vite refuses a second build in one project, and two builds would empty the same output folder, so the builds take turns.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')
const lock = join(root, 'node_modules', '.build-client-lock')

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const acquire = async () => {
  for (;;) {
    try {
      mkdirSync(lock)
      writeFileSync(join(lock, 'pid'), String(process.pid))
      return
    } catch {
      const holder = Number(readFileSync(join(lock, 'pid'), 'utf8').trim() || 0)
      if (!alive(holder)) rmSync(lock, { recursive: true, force: true })
      else await Bun.sleep(200)
    }
  }
}

await acquire()
const release = () => rmSync(lock, { recursive: true, force: true })
process.on('SIGINT', () => {
  release()
  process.exit(130)
})
process.on('SIGTERM', () => {
  release()
  process.exit(143)
})
const proc = Bun.spawn([join(root, 'node_modules', '.bin', 'vite'), 'build', '--bypass-lock'], {
  cwd: root,
  stdin: 'inherit',
  stdout: 'inherit',
  stderr: 'inherit',
})
const code = await proc.exited
release()
process.exit(code)
