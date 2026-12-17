import { describe, expect, test } from 'bun:test'
import type { IdentityPort } from './index.ts'

/** Every identity adapter must pass this suite (see the identity port card). */
export function runIdentityContract(name: string, make: () => IdentityPort): void {
  describe(`identity contract: ${name}`, () => {
    test('a request that claims nothing is an agent', () => {
      const identity = make()
      expect(identity.actorFor({}).kind).toBe('agent')
      expect(identity.actorFor({ actor: 'agent' }).kind).toBe('agent')
      expect(identity.actorFor({ actor: 'anyone' }).kind).toBe('agent')
    })

    test('a request that claims the person is the person', () => {
      expect(make().actorFor({ actor: 'you' }).kind).toBe('person')
    })

    test('the person and an agent record different names, and each name is the same on every call', () => {
      const identity = make()
      const person = identity.actorFor({ actor: 'you' })
      const agent = identity.actorFor({})
      expect(person.id).not.toBe(agent.id)
      expect(person.id).not.toBe('')
      expect(identity.actorFor({ actor: 'you' })).toEqual(person)
      expect(identity.actorFor({})).toEqual(agent)
    })
  })
}
