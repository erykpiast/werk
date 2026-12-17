import { expect, test } from 'bun:test'
import { runIdentityContract } from '@werk/identity-port/contract'
import { createLocalIdentity } from './index.ts'

runIdentityContract('local adapter', () => createLocalIdentity('maria'))

test('the person is named after the local user', () => {
  expect(createLocalIdentity('maria').actorFor({ actor: 'you' })).toEqual({ kind: 'person', id: 'person:maria' })
  expect(createLocalIdentity().actorFor({ actor: 'you' }).id).toStartWith('person:')
})
