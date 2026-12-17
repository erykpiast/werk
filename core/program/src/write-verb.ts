import type { OperationName, Request, WhoCalls } from '@werk/wire'
import { connectCore } from './connect.ts'
import { EXIT, UsageError, type VerbContext } from './registry.ts'
import { call } from './wire-client.ts'

/** A text flag of the call, or undefined when the call left it out. */
export const flag = (ctx: VerbContext, name: string): string | undefined => {
  const value = ctx.flags[name]
  return typeof value === 'string' ? value : undefined
}

/** A flag the verb needs. A missing one makes the call unreadable. */
export function need(ctx: VerbContext, name: string): string {
  const value = flag(ctx, name)
  if (value === undefined) throw new UsageError(`missing flag --${name}`)
  return value
}

/** The actor claim of the call and the session tag of the pipeline agent, when its environment has one. */
export function caller(ctx: VerbContext): WhoCalls {
  const actor = flag(ctx, 'actor')
  if (actor !== undefined && actor !== 'you' && actor !== 'agent') throw new UsageError('--actor is you or agent')
  const session = ctx.env.WERK_SESSION
  return { actor, ...(session ? { session } : {}) }
}

/** Sends one write to the core and prints the lines it answers with. */
export async function write<K extends OperationName>(ctx: VerbContext, name: K, request: Request<K>): Promise<number> {
  const { baseUrl } = await connectCore(ctx.cwd, ctx.env)
  const { lines } = (await call(baseUrl, name, request)) as { lines: string[] }
  ctx.out(`${lines.join('\n')}\n`)
  return EXIT.ok
}
