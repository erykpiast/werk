// Starts werk once in a fresh folder and checks that it serves its map (#how-ci).
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'werk-smoke-'))
const proc = Bun.spawn([process.execPath, join(import.meta.dir, '..', 'core/program/src/cli.ts'), 'serve', '--idle-exit-ms', '60000'], {
  cwd: dir,
  stdin: 'ignore',
  stdout: 'pipe',
  stderr: 'inherit',
})

let failure: string | undefined
try {
  // The server prints its address on a line of its own, such as "werk serving name at http://127.0.0.1:4000".
  const reader = proc.stdout.getReader()
  let text = ''
  let url: string | undefined
  while (!url) {
    const { value, done } = await reader.read()
    if (done) break
    text += new TextDecoder().decode(value)
    url = /werk serving .+ at (http:\/\/\S+)/.exec(text)?.[1]
  }
  if (!url) failure = `werk printed no address:\n${text}`
  else {
    const body = await (await fetch(url)).text()
    if (!body.startsWith('werk serves ')) failure = `werk answered an unexpected body: ${body}`
    else console.log(`werk serves its map at ${url}`)
  }
} finally {
  proc.kill()
  await proc.exited
  rmSync(dir, { recursive: true, force: true })
}
if (failure) {
  console.error(failure)
  process.exit(1)
}
