import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { imageProblem, isStoredImageName, sniffImage, storedImageName } from '@werk/chat'
import { OperationError } from '@werk/wire'

export interface Attachments {
  /** Stores an uploaded image under a new name. The size and the first bytes decide; the page's claimed type and file name are never read. */
  store(bytes: Uint8Array): string
  /** The path of a stored image, or a refusal when the name is not one that the server gave or no such file is stored. */
  pathOf(name: string): string
  /** The file of a stored image and its content type, or undefined for any name that is not a plain stored name. */
  read(name: string): { path: string; type: string } | undefined
}

const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }

/** The images of the chat, in a folder beside the map's log. The folder holds its own ignore file, so no image enters version control (#chat-images). */
export function createAttachments(folder: string): Attachments {
  const pathOf = (name: string): string => {
    const file = join(folder, name)
    if (!isStoredImageName(name) || !existsSync(file)) throw new OperationError(`no image "${name}" was stored`, 'bad-request')
    return file
  }
  return {
    store(bytes) {
      const problem = imageProblem(bytes)
      if (problem) throw new OperationError(problem, 'bad-request')
      mkdirSync(folder, { recursive: true })
      const ignore = join(folder, '.gitignore')
      if (!existsSync(ignore)) writeFileSync(ignore, '*\n')
      const name = storedImageName(Date.now(), randomBytes(6).toString('hex'), sniffImage(bytes) as NonNullable<ReturnType<typeof sniffImage>>)
      writeFileSync(join(folder, name), bytes)
      return name
    },
    pathOf,
    read(name) {
      if (!isStoredImageName(name) || !existsSync(join(folder, name))) return undefined
      return { path: join(folder, name), type: TYPES[name.slice(name.lastIndexOf('.') + 1)] ?? 'application/octet-stream' }
    },
  }
}
