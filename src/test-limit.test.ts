// #how-test-limit-fixed: no unit test raises its own time limit. The run's limit is one
// number for the whole run, and a test that sets a longer limit for itself hides one slow test.
// A test that needs longer is made faster. Quiet when wrong: a test with its own limit still
// passes, so this reads every unit test file and fails on a third argument to test() or it().
import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** The 1-based lines where a test() or it() call has a third argument: a number, or an options
 *  object, both of which set the limit of that one test. Strings, template text and comments
 *  are skipped, so a call quoted in text is not read as a call. */
export function ownLimits(source: string): number[] {
  const found: number[] = []
  const callStart = /(?:test|it)(?:\.(?:only|skip|todo|concurrent|failing|serial))*\(/y
  const lineOf = (index: number) => source.slice(0, index).split('\n').length
  /** Where the string or comment that starts at `i` ends, or `i` when none starts there. */
  const skip = (i: number): number => {
    const c = source[i]
    if (c === '/' && source[i + 1] === '/') return source.indexOf('\n', i) < 0 ? source.length : source.indexOf('\n', i)
    if (c === '/' && source[i + 1] === '*') return source.indexOf('*/', i + 2) < 0 ? source.length : source.indexOf('*/', i + 2) + 2
    if (c === "'" || c === '"') {
      for (let j = i + 1; j < source.length; j++) {
        if (source[j] === '\\') j++
        else if (source[j] === c || source[j] === '\n') return j + 1
      }
      return source.length
    }
    if (c === '`') {
      for (let j = i + 1; j < source.length; j++) {
        if (source[j] === '\\') j++
        else if (source[j] === '`') return j + 1
        else if (source[j] === '$' && source[j + 1] === '{') j = closing(j + 1) - 1
      }
      return source.length
    }
    return i
  }
  /** The index just after the bracket that closes the one at `open`. */
  const closing = (open: number): number => {
    let depth = 0
    for (let i = open; i < source.length; i++) {
      const next = skip(i)
      if (next !== i) {
        i = next - 1
        continue
      }
      if ('([{'.includes(source[i])) depth++
      else if (')]}'.includes(source[i]) && --depth === 0) return i + 1
    }
    return source.length
  }
  for (let i = 0; i < source.length; ) {
    const next = skip(i)
    if (next !== i) {
      i = next
      continue
    }
    callStart.lastIndex = i
    const m = /[\w$.]/.test(source[i - 1] ?? '') ? null : callStart.exec(source)
    if (!m) {
      i++
      continue
    }
    const open = i + m[0].length - 1
    const end = closing(open)
    let depth = 0
    let args = 1
    for (let j = open + 1; j < end - 1; j++) {
      const over = skip(j)
      if (over !== j) {
        j = over - 1
        continue
      }
      if ('([{'.includes(source[j])) depth++
      else if (')]}'.includes(source[j])) depth--
      else if (source[j] === ',' && depth === 0) args++
    }
    // A trailing comma after the callback opens no third argument.
    const tail = source
      .slice(open + 1, end - 1)
      .replace(/\/\/.*$/gm, '')
      .trimEnd()
    if (args - (tail.endsWith(',') ? 1 : 0) >= 3) found.push(lineOf(i))
    i = open + 1
  }
  return found
}

describe('the scan for a test with its own time limit (#how-test-limit-fixed)', () => {
  test('a number as the third argument is reported, on the line of the call', () => {
    expect(ownLimits("test('a', async () => {\n  await x()\n}, 30_000)\n")).toEqual([1])
    expect(ownLimits("it('a', () => {}, 5000)\ntest.skip('b', () => {}, 1)\n")).toEqual([1, 2])
  })

  test('an options object as the third argument is reported too', () => {
    expect(ownLimits("test('a', () => {}, { timeout: 30000 })\n")).toEqual([1])
  })

  test('a call with a callback only, or a trailing comma, is not reported', () => {
    expect(ownLimits("test('a, b', () => {\n  expect(f(1, 2, 3)).toBe([1, 2, 3])\n})\n")).toEqual([])
    expect(ownLimits("test(\n  'a',\n  () => {},\n)\n")).toEqual([])
    expect(ownLimits("test('a', () => { const o = { a: 1, b: 2, c: 3 }; g(o, 1, 2) })\n")).toEqual([])
  })

  test('a call quoted in a string, template text or a comment is not a call', () => {
    expect(ownLimits("const s = \"test('a', () => {}, 5000)\"\n// test('a', () => {}, 5000)\nconst t = `it('a', f, 1)`\n")).toEqual([])
  })

  test('a template with a placeholder that holds a bracket is read to its end', () => {
    const placeholder = ['${', 'f({ x: 1 })', '}'].join('')
    expect(ownLimits(`test(\`a ${placeholder} b\`, () => {}, 100)\n`)).toEqual([1])
  })
})

describe('the unit tests of werk', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.test.ts') ? [join(dir, e.name)] : [],
    )

  test('no test sets a time limit of its own', () => {
    const src = join(import.meta.dir)
    const own = files(src).flatMap((f) => ownLimits(readFileSync(f, 'utf8')).map((line) => `${f.slice(src.length + 1)}:${line}`))
    expect(own).toEqual([])
  })

  test('no test file changes the default limit of the run', () => {
    const src = join(import.meta.dir)
    const named = files(src)
      .filter((f) => !f.endsWith('test-limit.test.ts'))
      .filter((f) => /\b(?:setDefaultTimeout|jest\.setTimeout)\(/.test(readFileSync(f, 'utf8')))
    expect(named.map((f) => f.slice(src.length + 1))).toEqual([])
  })
})
