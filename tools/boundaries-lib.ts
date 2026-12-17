// The boundary check (#how-arch-fitness, #how-arch-fitness-strict, #how-arch-experimental-leaf).
// It reads the import graph of the workspace packages. It has no list of allowed violations, and it never reads a
// comment as an instruction: comments are cut out of the source before any import is looked at.

export type Layer = 'port' | 'adapter' | 'startup' | 'testing' | 'feature'

export interface SourceFile {
  /** Path from the repository root. */
  path: string
  text: string
}

export interface Pkg {
  name: string
  /** Folder of the package, from the repository root. */
  dir: string
  /** True when the package file marks the package experimental. */
  experimental: boolean
  /** Every package the package file declares, of every kind. */
  declared: string[]
  files: SourceFile[]
}

export interface Violation {
  from: string
  to: string
  rule: string
  file: string
}

/** Where a package sits, by its folder. The program is the start-up code; a folder that is none of the others holds features. */
export function layerOf(dir: string): Layer {
  if (dir.startsWith('ports/')) return 'port'
  if (dir.startsWith('adapters/')) return 'adapter'
  if (dir.startsWith('testing/')) return 'testing'
  if (dir === 'core/program') return 'startup'
  return 'feature'
}

/** The core does no I/O. The program is the start-up code, so it is not held to this. */
export const isIoFree = (dir: string) => dir.startsWith('core/') && dir !== 'core/program'

const isTestFile = (path: string) => /\.test\.tsx?$/.test(path)

/** Source with every comment cut out, keeping the strings. */
export function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\/|(^|[^:'"`\\])\/\/.*$/gm, (_m, lead: string | undefined) => lead ?? '')
}

/** Source with comments cut out and the text of quoted strings emptied, for a scan of code only. */
export function codeOnly(text: string): string {
  return stripComments(text).replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, "''")
}

/** The module names that a file imports: static, re-exported, dynamic and required. */
export function importsOf(text: string): string[] {
  const code = stripComments(text)
  const found: string[] = []
  const patterns = [/\b(?:import|export)\s+(?:type\s+)?(?:[^'"`;]*?\sfrom\s*)?['"]([^'"]+)['"]/g, /\b(?:import|require)\(\s*['"]([^'"]+)['"]\s*\)/g]
  for (const pattern of patterns) for (const match of code.matchAll(pattern)) found.push(match[1] as string)
  return [...new Set(found)]
}

/** The package name that a module name points into. */
export function packageOf(specifier: string): string {
  const parts = specifier.split('/')
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] as string)
}

const NODE_BUILTINS = new Set([
  'assert',
  'buffer',
  'child_process',
  'cluster',
  'console',
  'constants',
  'crypto',
  'dgram',
  'dns',
  'domain',
  'events',
  'fs',
  'http',
  'http2',
  'https',
  'module',
  'net',
  'os',
  'path',
  'perf_hooks',
  'process',
  'punycode',
  'querystring',
  'readline',
  'repl',
  'stream',
  'string_decoder',
  'sys',
  'timers',
  'tls',
  'tty',
  'url',
  'util',
  'v8',
  'vm',
  'worker_threads',
  'zlib',
])

/** A module of the runtime, not of a package: node:, bun, bun: and the bare names of Node's modules. */
export const isRuntimeModule = (specifier: string) =>
  specifier.startsWith('node:') || specifier === 'bun' || specifier.startsWith('bun:') || NODE_BUILTINS.has(packageOf(specifier))

const GLOBALS: [RegExp, string][] = [
  [/\bBun\b/, 'Bun'],
  [/\bprocess\./, 'process'],
  [/\bimport\.meta\.(?:dir|dirname|file|filename|path)\b/, 'import.meta path'],
  [/\bfetch\s*\(/, 'fetch'],
  [/\bnew\s+(?:WebSocket|XMLHttpRequest)\b/, 'network'],
]

const posixDir = (path: string) => path.split('/').slice(0, -1).join('/')

/** A relative specifier resolved against the folder of the importing file, or null when it climbs out of the root. */
function resolveRelative(fromFile: string, specifier: string): string | null {
  const parts = posixDir(fromFile) === '' ? [] : posixDir(fromFile).split('/')
  for (const part of specifier.split('/')) {
    if (part === '..') {
      if (parts.length === 0) return null
      parts.pop()
    } else if (part !== '.') parts.push(part)
  }
  return parts.join('/')
}

export function checkBoundaries(packages: Pkg[]): Violation[] {
  const byName = new Map(packages.map((pkg) => [pkg.name, pkg]))
  const seen = new Set<string>()
  const violations: Violation[] = []
  const add = (from: string, to: string, rule: string, file: string) => {
    const key = `${from}\0${to}\0${rule}\0${file}`
    if (seen.has(key)) return
    seen.add(key)
    violations.push({ from, to, rule, file })
  }

  for (const pkg of packages) {
    const layer = layerOf(pkg.dir)
    for (const dep of pkg.declared) {
      if (dep !== pkg.name && byName.get(dep)?.experimental) {
        add(pkg.name, dep, 'No package depends on a package marked experimental', `${pkg.dir}/package.json`)
      }
    }
    for (const file of pkg.files) {
      const testFile = isTestFile(file.path)
      for (const specifier of importsOf(file.text)) {
        if (specifier.startsWith('.')) {
          const target = resolveRelative(file.path, specifier)
          if (target === null || !(target === pkg.dir || target.startsWith(`${pkg.dir}/`))) {
            add(pkg.name, specifier, 'A relative import stays inside its own package', file.path)
          }
          continue
        }
        if (isRuntimeModule(specifier)) {
          if (isIoFree(pkg.dir) && specifier !== 'bun:test')
            add(pkg.name, specifier, 'The core uses no filesystem, process, network or runtime interface', file.path)
          continue
        }
        const name = packageOf(specifier)
        if (name === pkg.name) continue
        if (!pkg.declared.includes(name)) add(pkg.name, name, 'A package imports only a package that it declares', file.path)
        const target = byName.get(name)
        if (!target) continue
        if (target.experimental) add(pkg.name, name, 'No package depends on a package marked experimental', file.path)
        const targetLayer = layerOf(target.dir)
        // A test file is the start-up code of its own test, so it may build the unit under test with an adapter.
        const mayUseAdapters = layer === 'startup' || layer === 'testing' || testFile
        if (targetLayer === 'adapter' && !mayUseAdapters) {
          const rule =
            layer === 'feature'
              ? 'Features import ports and the public interfaces of other features, never adapters'
              : 'Only the start-up code imports adapters'
          add(pkg.name, name, rule, file.path)
        } else if (layer === 'adapter' && (targetLayer === 'feature' || targetLayer === 'startup') && !testFile) {
          add(pkg.name, name, 'Adapters import ports, never features', file.path)
        } else if (layer === 'port' && targetLayer !== 'port' && !testFile) {
          add(pkg.name, name, 'Ports import only ports', file.path)
        }
      }
      if (isIoFree(pkg.dir)) {
        const code = codeOnly(file.text)
        for (const [pattern, label] of GLOBALS) {
          if (pattern.test(code)) add(pkg.name, label, 'The core uses no filesystem, process, network or runtime interface', file.path)
        }
      }
    }
  }
  return violations
}

/** One line per violation: the importing package, the imported one, the rule, and the file. */
export const formatViolation = (v: Violation) => `${v.from} -> ${v.to}: ${v.rule} (${v.file})`
