#!/usr/bin/env bun
import { runCli } from './run.ts'
import { loadVerbs, verbRegistry } from './verbs.ts'

await loadVerbs()
// The start-up does not wait for the verb: under hot reload the first evaluation must end, or no edit would reload (#how-runtime-swap).
// A callback exits with the verb's code when the verb ends.
runCli(process.argv.slice(2), verbRegistry, {
  cwd: process.cwd(),
  env: process.env,
  out: (text) => void process.stdout.write(text),
  err: (text) => void process.stderr.write(text),
}).then(
  (code) => process.exit(code),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
