/** The largest image that the server stores, in bytes (#chat-images). */
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024

export type ImageKind = 'png' | 'jpg' | 'gif' | 'webp'

const startsWith = (bytes: Uint8Array, signature: readonly number[], at = 0) => signature.every((byte, index) => bytes[at + index] === byte)

/** The kind of image that the first bytes show, or undefined. The type the page claims and the file name are never read. */
export function sniffImage(bytes: Uint8Array): ImageKind | undefined {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png'
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpg'
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38]) && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61) return 'gif'
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return 'webp'
  return undefined
}

/** The reason for an image over the limit. */
export const IMAGE_TOO_LARGE = `the image is larger than ${MAX_IMAGE_BYTES / (1024 * 1024)} MB`

/** Why an upload is refused, or undefined when it can be stored. */
export function imageProblem(bytes: Uint8Array): string | undefined {
  if (bytes.length === 0) return 'the file is empty'
  if (bytes.length > MAX_IMAGE_BYTES) return IMAGE_TOO_LARGE
  if (sniffImage(bytes) === undefined) return 'the file is not a PNG, JPEG, GIF or WebP image'
  return undefined
}

/** A new file name: the time and a random part, then the extension of the kind. The random part is hex that the caller draws. */
export const storedImageName = (now: number, random: string, kind: ImageKind): string => `${now.toString(36)}-${random}.${kind}`

const STORED_NAME = /^[0-9a-z]+-[0-9a-f]{12}\.(?:png|jpg|gif|webp)$/

/** Whether a name has the shape of a name that the server gives: one plain file name, with no folder part. */
export const isStoredImageName = (name: string): boolean => STORED_NAME.test(name)

export interface SentImage {
  /** The token in the message, such as [Image #1]. */
  token: string
  /** The stored name that the upload answered with. */
  name: string
}

/** The lines that start the turn after the message: one for each token with its path, and the ask to open each image. */
export function imageLines(images: readonly { token: string; path: string }[]): string {
  if (images.length === 0) return ''
  const lines = images.map((image) => `${image.token} is the image at ${image.path}`)
  return `${lines.join('\n')}\nOpen each image with your Read tool before you answer.`
}
