import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createVerbRegistry, type Verb } from './registry.ts'

const registry = createVerbRegistry()

/** A verb module calls this once, from its own module. */
export const registerVerb = (verb: Verb) => registry.register(verb)
export const verbRegistry = registry

/** Imports every module in the verbs folder, so each one registers itself. A test file is not a verb module. */
export async function loadVerbs(): Promise<void> {
  const dir = join(import.meta.dir, 'verbs')
  const files = readdirSync(dir).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
  await Promise.all(files.map((file) => import(join(dir, file))))
}
