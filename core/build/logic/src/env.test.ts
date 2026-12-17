import { expect, test } from 'bun:test'
import { agentProjectEnv, checkEnv, withoutProject, withPortRange } from './env.ts'

const project = { WERK_LOG: '/p/.werk/log.jsonl', WERK_BOARD: '/p/.werk/board.jsonl' }

test('a check run keeps no setting of werk but the port range and the unit-test limit, and takes the range of its tree', () => {
  const env = checkEnv({
    PATH: '/bin',
    WERK_LOG: '/x',
    WERK_BOARD: '/y',
    WERK_ROLE: 'builder',
    WERK_PORT_FIRST: '1',
    WERK_PORT_LAST: '2',
    WERK_TEST_TIMEOUT_MS: '9',
  })
  expect(env).toEqual({ PATH: '/bin', WERK_PORT_FIRST: '1', WERK_PORT_LAST: '2', WERK_TEST_TIMEOUT_MS: '9' })
  expect(checkEnv({ WERK_PORT_FIRST: '1', WERK_PORT_LAST: '2' }, { first: 5, last: 9 })).toEqual({ WERK_PORT_FIRST: '5', WERK_PORT_LAST: '9' })
  expect(checkEnv({ A: undefined })).toEqual({})
})

test('a builder gets every setting of its project and the port range of its tree', () => {
  const env = agentProjectEnv({ base: { PATH: '/bin', WERK_LOG: '/other' }, project, inProject: true, range: { first: 10, last: 19 } })
  expect(env).toEqual({ PATH: '/bin', ...project, WERK_PORT_FIRST: '10', WERK_PORT_LAST: '19' })
})

test('an agent with no project gets none of the settings, whatever the process that starts it holds', () => {
  const env = agentProjectEnv({ base: { PATH: '/bin', WERK_LOG: '/other', WERK_BOARD: '/o2' }, project, inProject: false })
  expect(env).toEqual({ PATH: '/bin' })
})

test('a project with a missing setting is refused, so settings are never given in part', () => {
  expect(() => agentProjectEnv({ base: {}, project: { WERK_LOG: '/p' }, inProject: true })).toThrow('WERK_BOARD')
})

test('the helpers drop undefined values and replace an earlier range', () => {
  expect(withoutProject({ WERK_LOG: '/a', K: 'v', U: undefined })).toEqual({ K: 'v' })
  expect(withPortRange({ WERK_PORT_FIRST: '1', WERK_PORT_LAST: '2' }, { first: 3, last: 4 })).toEqual({ WERK_PORT_FIRST: '3', WERK_PORT_LAST: '4' })
})
