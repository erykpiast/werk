import { userInfo } from 'node:os'
import type { IdentityPort } from '@werk/identity-port'

/** On one machine the person is the local user, and every other caller is an agent. */
export function createLocalIdentity(user: string = userInfo().username): IdentityPort {
  return {
    actorFor: (claim) => (claim.actor === 'you' ? { kind: 'person', id: `person:${user}` } : { kind: 'agent', id: 'agent' }),
  }
}
