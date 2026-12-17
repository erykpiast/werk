// The client build task. The checks of one worktree can run side by side, and each of their make targets builds the client first.
// Vite refuses a second build in one project, and two builds would empty the same output folder, so the builds take turns.
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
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

const holderPid = () => {
  try {
    return Number(readFileSync(join(lock, 'pid'), 'utf8').trim()) || undefined
  } catch {
    return undefined
  }
}

// A lock folder that is gone reads as old, so the caller takes it over at once.
const lockAge = () => {
  try {
    return statSync(lock).mtimeMs
  } catch {
    return 0
  }
}

const acquire = async () => {
  for (;;) {
    try {
      mkdirSync(lock)
      writeFileSync(join(lock, 'pid'), String(process.pid))
      return
    } catch {
      // The holder makes the folder first and writes its pid a moment later, so a missing pid file is a holder that is starting.
      const holder = holderPid()
      const starting = holder === undefined && Date.now() - lockAge() < 5000
      if (!starting && !(holder !== undefined && alive(holder))) rmSync(lock, { recursive: true, force: true })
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
