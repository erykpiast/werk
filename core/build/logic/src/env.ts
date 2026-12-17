/** The settings that name a project: the file of its decision log and the file of its board. They are given together or not at all (#pipe-agent-board-env). */
export const PROJECT_SETTINGS = ['WERK_LOG', 'WERK_BOARD'] as const

/** The settings of the port range of a tree (#build-tree-ports). Every server and test of the tree takes its port from this range. */
export const PORT_FIRST = 'WERK_PORT_FIRST'
export const PORT_LAST = 'WERK_PORT_LAST'

/** Settings that a check keeps, apart from the port range: the limit of a unit test. Every other setting of werk stays out of a check (#build-check-env). */
const CHECK_KEPT = new Set([PORT_FIRST, PORT_LAST, 'WERK_TEST_TIMEOUT_MS'])

/** The setting that makes a call of the launcher work on the real map, on purpose (#pipe-agent-scratch-write). */
export const REAL_MAP_SETTING = 'WERK_REAL_MAP'

export interface PortRange {
  first: number
  last: number
}

type Env = Record<string, string | undefined>

function defined(env: Env): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [name, value] of Object.entries(env)) if (value !== undefined) out[name] = value
  return out
}

/** The environment without any setting that names a project. */
export function withoutProject(env: Env): Record<string, string> {
  const out = defined(env)
  for (const name of PROJECT_SETTINGS) delete out[name]
  return out
}

/** The environment with the tree's port range set in place of any range it held. */
export function withPortRange(env: Env, range: PortRange): Record<string, string> {
  return { ...defined(env), [PORT_FIRST]: String(range.first), [PORT_LAST]: String(range.last) }
}

/**
 * The environment of a check run: every setting of werk is removed but the port range and the unit-test limit, so no check can name a project (#build-check-env).
 * The range is the tree's own when one is given.
 */
export function checkEnv(env: Env, range?: PortRange): Record<string, string> {
  const clean: Record<string, string> = {}
  for (const [name, value] of Object.entries(defined(env))) if (!name.startsWith('WERK_') || CHECK_KEPT.has(name)) clean[name] = value
  return range ? withPortRange(clean, range) : clean
}

export interface AgentEnvInput {
  /** The environment of the process that starts the run. */
  base: Env
  /** The settings that name the agent's project. Only a role that works in a project gets them. */
  project: Record<string, string>
  /** Whether the agent works in a project: a builder does, a binder does not (#pipe-agent-board-env). */
  inProject: boolean
  /** The tree's port range. */
  range?: PortRange
}

/**
 * The environment of an agent session: a project's settings all together or none, never inherited from the process that started the run.
 * An agent that works in a project gets every setting of it; every other agent gets none.
 */
export function agentProjectEnv(input: AgentEnvInput): Record<string, string> {
  const env = withoutProject(input.base)
  if (input.inProject) {
    for (const name of PROJECT_SETTINGS) {
      const value = input.project[name]
      if (value === undefined) throw new Error(`the project has no value for ${name}: a project's settings are given all together`)
      env[name] = value
    }
  }
  return input.range ? withPortRange(env, input.range) : env
}
