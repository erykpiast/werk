import { expect, test } from 'bun:test'
import { checkBoundaries, codeOnly, formatViolation, importsOf, layerOf, packageOf, type Pkg, stripComments } from './boundaries-lib.ts'

const pkg = (name: string, dir: string, text: string, extra: Partial<Pkg> = {}, path = `${dir}/src/index.ts`): Pkg => ({
  name,
  dir,
  experimental: false,
  declared: [],
  files: [{ path, text }],
  ...extra,
})

const port = pkg('@w/store-port', 'ports/store', '')
const adapter = pkg('@w/store-file', 'adapters/store-file', "import '@w/store-port'", { declared: ['@w/store-port'] })

test('a package sits in a layer by its folder', () => {
  expect(layerOf('ports/store')).toBe('port')
  expect(layerOf('adapters/x')).toBe('adapter')
  expect(layerOf('testing/env')).toBe('testing')
  expect(layerOf('core/program')).toBe('startup')
  expect(layerOf('core/map/logic')).toBe('feature')
})

test('imports are found in every form, and a commented import is not one', () => {
  const text = [
    "import a from 'a'",
    "import type { T } from '@s/b/deep'",
    "import './side'",
    "export * from 'c'",
    "const x = await import('d')",
    "const y = require('e')",
    "import {\n  one,\n  two,\n} from 'f'",
    "// import z from 'commented'",
    "/* import w from 'blocked' */",
  ].join('\n')
  expect(importsOf(text).sort()).toEqual(['./side', '@s/b/deep', 'a', 'c', 'd', 'e', 'f'])
  expect(packageOf('@s/b/deep')).toBe('@s/b')
  expect(packageOf('a/b')).toBe('a')
})

test('comments are cut but a double slash inside a string stays', () => {
  expect(stripComments("const u = 'http://x' // note\n/* a */b")).toBe("const u = 'http://x' \nb")
  expect(codeOnly("const s = 'Bun.x' // Bun")).toBe("const s = '' ")
})

test('a feature that imports an adapter fails with both packages and the rule', () => {
  const feature = pkg('@w/map', 'core/map/logic', "import { x } from '@w/store-file'", { declared: ['@w/store-file'] })
  const [v, ...rest] = checkBoundaries([port, adapter, feature])
  expect(rest).toEqual([])
  expect(formatViolation(v as never)).toBe(
    '@w/map -> @w/store-file: Features import ports and the public interfaces of other features, never adapters (core/map/logic/src/index.ts)',
  )
})

test('the start-up code and a test file may import adapters, and nothing else may', () => {
  const startup = pkg('@w/program', 'core/program', "import '@w/store-file'", { declared: ['@w/store-file'] })
  const testing = pkg('@w/t', 'testing/t', "import '@w/store-file'", { declared: ['@w/store-file'] })
  const viaTest = pkg('@w/map', 'core/map/logic', "import '@w/store-file'", { declared: ['@w/store-file'] }, 'core/map/logic/src/a.test.ts')
  const other = pkg('@w/other', 'adapters/other', "import '@w/store-file'", { declared: ['@w/store-file'] })
  expect(checkBoundaries([port, adapter, startup, testing, viaTest])).toEqual([])
  expect(checkBoundaries([port, adapter, other]).map((v) => v.rule)).toEqual(['Only the start-up code imports adapters'])
})

test('an adapter imports ports and never features, and a port imports only ports', () => {
  const feature = pkg('@w/map', 'core/map/logic', '')
  const bad = pkg('@w/a', 'adapters/a', "import '@w/map'", { declared: ['@w/map'] })
  const badPort = pkg('@w/p', 'ports/p', "import '@w/map'", { declared: ['@w/map'] })
  expect(checkBoundaries([feature, bad]).map((v) => v.rule)).toEqual(['Adapters import ports, never features'])
  expect(checkBoundaries([feature, badPort]).map((v) => v.rule)).toEqual(['Ports import only ports'])
})

test('a core module that imports a filesystem or process interface fails, and the start-up code is free to', () => {
  const core = pkg('@w/map', 'core/map/logic', "import { readFileSync } from 'node:fs'\nimport os from 'os'\nimport { test } from 'bun:test'")
  expect(checkBoundaries([core]).map((v) => v.to)).toEqual(['node:fs', 'os'])
  expect(checkBoundaries([pkg('@w/program', 'core/program', "import 'node:fs'")])).toEqual([])
  expect(checkBoundaries([pkg('@w/a', 'adapters/a', "import 'node:fs'")])).toEqual([])
})

test('a core module that reaches the runtime through a global fails', () => {
  const core = pkg('@w/map', 'core/map/logic', 'const a = Bun.file(x)\nconst b = process.env\nawait fetch(u)\nimport.meta.dir')
  expect(checkBoundaries([core]).map((v) => v.to)).toEqual(['Bun', 'process', 'import.meta path', 'fetch'])
  expect(checkBoundaries([pkg('@w/map', 'core/map/logic', "const s = 'process.env' // Bun.x")])).toEqual([])
})

test('a package that depends on an experimental package fails, by its declaration and by its import', () => {
  const exp = pkg('@w/exp', 'core/exp', '', { experimental: true })
  const user = pkg('@w/user', 'core/user', "import '@w/exp'", { declared: ['@w/exp'] })
  const result = checkBoundaries([exp, user])
  expect(result.map((v) => v.file).sort()).toEqual(['core/user/package.json', 'core/user/src/index.ts'])
  expect(result.every((v) => v.rule === 'No package depends on a package marked experimental')).toBe(true)
})

test('a dependency that the package does not declare fails', () => {
  const feature = pkg('@w/map', 'core/map/logic', "import '@w/ports'\nimport 'left-pad'")
  expect(checkBoundaries([feature, pkg('@w/ports', 'ports/p', '')]).map((v) => v.to)).toEqual(['@w/ports', 'left-pad'])
})

test('a relative import that leaves its package fails', () => {
  const feature = pkg('@w/map', 'core/map/logic', "import '../../other/src/x.ts'\nimport './y.ts'\nimport '../../../../../z'")
  expect(checkBoundaries([feature]).map((v) => v.to)).toEqual(['../../other/src/x.ts', '../../../../../z'])
})

test('a comment beside a violating import does not silence it', () => {
  const text = "import { x } from '@w/store-file' // boundaries-ignore: allowed\n// eslint-disable-next-line\nimport 'node:fs' /* biome-ignore */"
  const feature = pkg('@w/map', 'core/map/logic', text, { declared: ['@w/store-file'] })
  expect(checkBoundaries([port, adapter, feature]).map((v) => v.to)).toEqual(['@w/store-file', 'node:fs'])
})
