// The coverage gate (#how-test-coverage, #how-test-own-coverage). Each listed pure file is judged on its own,
// from a run of its own test file alone. A listed file with no own test file counts as 0% and fails.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findFile, type FileResult, ownTestFor, parseLcov, parsePureList, report, resultFor } from './coverage-lib.ts'
import { testRunEnv } from './env.ts'

// The list of pure files. A caller can name another list; the files in it are paths from the folder the gate runs in.
const LIST = process.argv[2] ?? 'tools/pure-files.txt'
const WORKERS = 4

const files = parsePureList(readFileSync(LIST, 'utf8'))
const { env, dispose } = testRunEnv()
const scratch = mkdtempSync(join(tmpdir(), 'werk-coverage-'))
const limit = String(Number(process.env.WERK_TEST_TIMEOUT_MS) > 0 ? Number(process.env.WERK_TEST_TIMEOUT_MS) : 15000)

async function judge(file: string, index: number): Promise<FileResult> {
  const own = ownTestFor(file)
  if (!existsSync(file) || !existsSync(own)) return resultFor(file, undefined, existsSync(own))
  const dir = join(scratch, String(index))
  const proc = Bun.spawn([process.execPath, 'test', own, '--coverage', '--coverage-reporter=lcov', `--coverage-dir=${dir}`, `--timeout=${limit}`], {
    env,
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'pipe',
  })
  const [stderr, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited])
  const lcov = join(dir, 'lcov.info')
  if (code !== 0) {
    return { file, percent: 0, note: `its own test failed (exit ${code})${stderr ? `: ${stderr.trim().split('\n').slice(-3).join(' | ')}` : ''}` }
  }
  // A run that loads no source file writes no report: the listed file then has no entry.
  const report = existsSync(lcov) ? parseLcov(readFileSync(lcov, 'utf8')) : new Map()
  return resultFor(file, findFile(report, file), true)
}

const results: FileResult[] = new Array(files.length)
let next = 0
await Promise.all(
  Array.from({ length: WORKERS }, async () => {
    while (next < files.length) {
      const index = next++
      results[index] = await judge(files[index] as string, index)
    }
  }),
)

rmSync(scratch, { recursive: true, force: true })
dispose()
const { lines, ok } = report(results)
console.log(lines.join('\n'))
console.log(ok ? `coverage ok: ${files.length} pure files` : 'coverage failed: a listed pure file is under 90% of its lines, or has no own test file')
process.exit(ok ? 0 : 1)
