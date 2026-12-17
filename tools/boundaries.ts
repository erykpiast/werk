// The boundary check task (#how-arch-fitness). It runs inside the lint task, so the merge loop and CI need no new check name.
// It reads every workspace package of the folder it runs in, prints one line per violation and exits 1 on any.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { checkBoundaries, formatViolation, type Pkg, type SourceFile } from './boundaries-lib.ts'

const root = process.argv[2] ?? process.cwd()

function sourceFiles(dir: string, base: string): SourceFile[] {
  const files: SourceFile[] = []
  for (const entry of readdirSync(join(root, dir))) {
    if (entry === 'node_modules') continue
    const path = `${dir}/${entry}`
    if (statSync(join(root, path)).isDirectory()) files.push(...sourceFiles(path, base))
    else if (/\.(?:ts|tsx|mts)$/.test(entry)) files.push({ path, text: readFileSync(join(root, path), 'utf8') })
  }
  return files
}

/** The folders that the workspace globs of the root package file name. A glob is a folder, or a folder and a star. */
function workspaceDirs(globs: string[]): string[] {
  return globs.flatMap((glob) => {
    if (!glob.endsWith('/*')) return existsSync(join(root, glob, 'package.json')) ? [glob] : []
    const parent = glob.slice(0, -2)
    if (!existsSync(join(root, parent))) return []
    return readdirSync(join(root, parent))
      .filter((entry) => existsSync(join(root, parent, entry, 'package.json')))
      .map((entry) => `${parent}/${entry}`)
  })
}

const rootFile = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { workspaces?: string[] }
const packages: Pkg[] = workspaceDirs(rootFile.workspaces ?? []).map((dir) => {
  const file = JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8')) as {
    name: string
    werk?: { experimental?: boolean }
    dependencies?: Record<string, string>
    devDependencies?: Record<string, string>
    peerDependencies?: Record<string, string>
    optionalDependencies?: Record<string, string>
  }
  const declared = [file.dependencies, file.devDependencies, file.peerDependencies, file.optionalDependencies].flatMap((group) =>
    Object.keys(group ?? {}),
  )
  return { name: file.name, dir, experimental: file.werk?.experimental === true, declared, files: sourceFiles(dir, dir) }
})

const violations = checkBoundaries(packages)
for (const violation of violations) console.log(formatViolation(violation))
if (violations.length > 0) {
  console.error(`boundaries failed: ${violations.length} violation${violations.length === 1 ? '' : 's'}`)
  process.exit(1)
}
console.log(`boundaries ok: ${packages.length} packages`)
