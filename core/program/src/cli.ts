#!/usr/bin/env bun
import { runCli } from './run.ts'
import { loadVerbs, verbRegistry } from './verbs.ts'

await loadVerbs()
const code = await runCli(process.argv.slice(2), verbRegistry, {
  cwd: process.cwd(),
  env: process.env,
  out: (text) => void process.stdout.write(text),
  err: (text) => void process.stderr.write(text),
})
process.exit(code)
