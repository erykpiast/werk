const FILE_EXTENSIONS = 'ts|tsx|js|jsx|mjs|cjs|json|jsonc|md|txt|yml|yaml|toml|css|html|sh|py|lock|wgrid|sql|env'
const BARE_FILE = new RegExp(`^[\\w-]+(\\.[\\w-]+)*\\.(${FILE_EXTENSIONS})$`)
const ENDS_IN_EXTENSION = /\.[A-Za-z0-9]{1,5}$/

/** Whether one word of prose reads as a file path: a rooted path, a folder path, or a file name with a known extension. */
export function looksLikePath(word: string): boolean {
  const token = word.replace(/^[`'"([]+|[`'",.;:)\]]+$/g, '')
  if (token === '' || token.includes('://')) return false
  if (/^(\.{1,2}\/|~\/|\/)[^\s/]/.test(token)) return true
  if (token.includes('/')) {
    const parts = token.split('/')
    if (parts.length > 2) return true
    return ENDS_IN_EXTENSION.test(parts[parts.length - 1] ?? '')
  }
  return BARE_FILE.test(token)
}

/** Whether a line of text names a file path anywhere in it. */
export function namesPath(line: string): boolean {
  return line.split(/[\s,]+/).some(looksLikePath)
}

/** Whether a module name reads as a path: it holds a separator, or a word of it is a path or ends in a file extension. */
export function nameReadsAsPath(name: string): boolean {
  return /[\\/]/.test(name) || name.split(/\s+/).some((word) => looksLikePath(word) || ENDS_IN_EXTENSION.test(word))
}
