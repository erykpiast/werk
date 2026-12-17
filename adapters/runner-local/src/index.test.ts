import { expect, test } from 'bun:test'
import type { OutputChunk, RunnerProcess } from '@werk/runner-port'
import { createLocalRunner } from './index.ts'

const runner = createLocalRunner()
const env = { PATH: process.env.PATH ?? '' }
const sh = (script: string) => runner.start({ cmd: ['sh', '-c', script], cwd: process.cwd(), env })

async function collect(proc: RunnerProcess): Promise<OutputChunk[]> {
  const out: OutputChunk[] = []
  for await (const chunk of proc.output()) out.push(chunk)
  return out
}

test('output arrives tagged by stream and the exit code is reported', async () => {
  const proc = await sh('echo out; echo err 1>&2; exit 3')
  const chunks = await collect(proc)
  expect(
    chunks
      .filter((c) => c.stream === 'stdout')
      .map((c) => c.text)
      .join(''),
  ).toBe('out\n')
  expect(
    chunks
      .filter((c) => c.stream === 'stderr')
      .map((c) => c.text)
      .join(''),
  ).toBe('err\n')
  expect(await proc.exited).toBe(3)
  expect(proc.alive()).toBe(false)
})

test('a process reports alive while it runs and its input reaches it', async () => {
  const proc = await sh('read line; echo got:$line')
  expect(proc.alive()).toBe(true)
  proc.write('hello\n')
  const text = (await collect(proc)).map((c) => c.text).join('')
  expect(text).toBe('got:hello\n')
  expect(await proc.exited).toBe(0)
})

test('closing the input ends a process that reads until the end of its input', async () => {
  const proc = await sh('cat')
  proc.write('abc')
  proc.closeInput()
  expect((await collect(proc)).map((c) => c.text).join('')).toBe('abc')
  expect(await proc.exited).toBe(0)
})

test('the process gets only the environment it is given', async () => {
  const proc = await runner.start({ cmd: ['sh', '-c', 'echo "[$ONLY]"'], cwd: process.cwd(), env: { PATH: env.PATH, ONLY: 'yes' } })
  expect((await collect(proc)).map((c) => c.text).join('')).toBe('[yes]\n')
})

test('a stop ends the whole process group, children included', async () => {
  const proc = await sh('sleep 60 & echo $!; wait')
  const first = proc.output()[Symbol.asyncIterator]()
  const childPid = Number(String((await first.next()).value.text).trim())
  expect(() => process.kill(childPid, 0)).not.toThrow()
  await proc.stop(500)
  expect(proc.alive()).toBe(false)
  await Bun.sleep(50)
  expect(() => process.kill(childPid, 0)).toThrow()
})

test('a stop kills a process that ignores the polite signal after the grace period', async () => {
  const proc = await sh('trap "" TERM; echo ready; while true; do sleep 1; done')
  const first = proc.output()[Symbol.asyncIterator]()
  await first.next()
  const started = Date.now()
  await proc.stop(300)
  expect(Date.now() - started).toBeLessThan(5000)
  expect(proc.alive()).toBe(false)
  expect(await proc.exited).toBeNull()
})

test('a background process runs on its own, with no output kept', async () => {
  const proc = await runner.start({ cmd: ['sh', '-c', 'echo lost; sleep 30'], cwd: process.cwd(), env, background: true })
  expect(await collect(proc)).toEqual([])
  expect(proc.alive()).toBe(true)
  proc.write('ignored')
  proc.closeInput()
  await proc.stop(300)
  expect(proc.alive()).toBe(false)
})

test('a process that asks for reaping has every process left in its group killed when it exits', async () => {
  const proc = await runner.start({ cmd: ['sh', '-c', 'sleep 60 & echo $!'], cwd: process.cwd(), env, reapOnExit: true })
  const childPid = Number(String((await proc.output()[Symbol.asyncIterator]().next()).value.text).trim())
  expect(await proc.exited).toBe(0)
  await Bun.sleep(100)
  expect(() => process.kill(childPid, 0)).toThrow()
})

test('a process that does not ask for reaping leaves its children running', async () => {
  const proc = await runner.start({ cmd: ['sh', '-c', 'sleep 60 > /dev/null 2>&1 & echo $!'], cwd: process.cwd(), env })
  const childPid = Number(String((await proc.output()[Symbol.asyncIterator]().next()).value.text).trim())
  await proc.exited
  expect(() => process.kill(childPid, 0)).not.toThrow()
  process.kill(childPid, 'SIGKILL')
})

test('a probe counts the processes below the leader, and a stop of the children ends them so the leader can finish', async () => {
  const proc = await sh('sleep 30 & sleep 30 & wait')
  await Bun.sleep(300)
  const probe = await proc.probe?.()
  expect(probe).toMatchObject({ ok: true, processes: 2 })
  await proc.stopChildren?.()
  expect(await proc.exited).toBe(0)
  await proc.stop()
})
