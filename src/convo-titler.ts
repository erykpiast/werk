/**
 * #chat-title: the one process the title call starts. A test hands the manager a function
 * instead, so no test reaches the model.
 */
import { spawn } from 'node:child_process'
import { cleanTitle } from './convo-title.ts'
import { agentEnv, modelArgs } from './instructions.ts'
import { trackProcess } from './journal-process.ts'

const TITLE_TIMEOUT_MS = 30_000

/** One call to the small model with no tools. Resolves to null on any failure: a conversation
 *  without a title is fine, and the next idle moment tries again. */
export function askTitle(cwd: string, prompt: string): Promise<string | null> {
  return new Promise((resolve) => {
    const args = ['--print', prompt, ...modelArgs('titler'), '--tools', '']
    const proc = spawn('claude', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], env: agentEnv('titler') })
    trackProcess(proc, { what: 'titler', cmd: 'claude', args, cwd, stdout: true })
    let out = ''
    const timer = setTimeout(() => proc.kill(), TITLE_TIMEOUT_MS)
    proc.stdout.on('data', (d) => (out += d))
    proc.on('error', () => {
      clearTimeout(timer)
      resolve(null)
    })
    proc.on('exit', (code) => {
      clearTimeout(timer)
      resolve(code === 0 ? cleanTitle(out) : null)
    })
  })
}
