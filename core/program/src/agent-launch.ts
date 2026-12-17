import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { StartOptions, SubagentDefinition } from '@werk/harness-port'
import type { MapState } from '@werk/map'
import { appendedPrompt, buildRuleTitles, hasInstructions, parseSubagent } from './agent-prompt.ts'
import { agentEnv, launcherScript, runsFromSource } from './launcher.ts'
import { mapPaths } from './mapfolder.ts'

/** The folder of what werk ships to agents: the instruction text and the subagent definitions. */
const SHIPPED = join(import.meta.dir, '..', 'agents')
/** Where the instruction text sits in werk's source, from the top of a checkout. A project that holds a file there with the same bytes holds the text already (#agents-instructions-detect). */
export const SHIPPED_INSTRUCTIONS_PATH = 'core/program/agents/instructions.md'
/** The folder of the subagent definitions, from the top of a checkout. */
export const SHIPPED_SUBAGENTS_PATH = 'core/program/agents/subagents'

export interface Shipped {
  instructions: string
  subagents: Record<string, SubagentDefinition>
}

/** Reads the shipped instruction text and subagent definitions. */
export function readShipped(folder = SHIPPED): Shipped {
  const subagents: Record<string, SubagentDefinition> = {}
  const dir = join(folder, 'subagents')
  for (const file of readdirSync(dir).sort()) {
    if (!file.endsWith('.md')) continue
    const subagent = parseSubagent(readFileSync(join(dir, file), 'utf8'))
    if (!subagent) throw new Error(`the shipped subagent ${file} has no name, description or prompt in its header`)
    subagents[subagent.name] = subagent.definition
  }
  return { instructions: readFileSync(join(folder, 'instructions.md'), 'utf8'), subagents }
}

/**
 * Writes the launcher named werk into a folder of the map folder and returns the folder.
 * It runs the program that this server runs (#agents-launcher).
 */
export function writeLauncher(root: string): string {
  const dir = join(mapPaths(root).folder, 'launcher')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'werk')
  const text = launcherScript(process.execPath, runsFromSource(process.execPath) ? join(import.meta.dir, 'cli.ts') : undefined)
  if (!existsSync(file) || readFileSync(file, 'utf8') !== text) writeFileSync(file, text)
  chmodSync(file, 0o755)
  return dir
}

/**
 * What every agent that can write to the map is started with: the instructions and the build-rule titles after the agent's own
 * system prompt, the shipped subagents, and the launcher first on the program search list (#agents-instructions, #agents-subagents).
 */
export function agentLaunch(
  root: string,
  map: MapState,
  launcherDir: string,
  shipped: Shipped = readShipped(),
): Pick<StartOptions, 'env' | 'appendSystemPrompt' | 'agents'> {
  const file = join(root, SHIPPED_INSTRUCTIONS_PATH)
  const parts = {
    instructions: shipped.instructions,
    projectCopy: existsSync(file) ? readFileSync(file, 'utf8') : undefined,
    titles: buildRuleTitles(map),
  }
  const appendSystemPrompt = appendedPrompt(parts)
  return {
    env: agentEnv(process.env, launcherDir),
    ...(appendSystemPrompt === undefined ? {} : { appendSystemPrompt }),
    ...(hasInstructions(parts) ? {} : { agents: shipped.subagents }),
  }
}
