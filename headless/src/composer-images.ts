/** The most an image may weigh, in bytes. The server holds the same limit (#chat-images). */
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024

/** The token that stands for the image of a number in the text. */
export const imageToken = (n: number): string => `[Image #${n}]`

const TOKEN = /\[Image #(\d+)\]/g

/** The text with the token of the next image put at the caret, and the caret after it. */
export function insertImageToken(text: string, caret: number, n: number): { text: string; caret: number } {
  const token = imageToken(n)
  return { text: `${text.slice(0, caret)}${token}${text.slice(caret)}`, caret: caret + token.length }
}

/** The text after the image of a number is removed: its token goes, and each later image moves down one number. */
export const removeImageToken = (text: string, n: number): string =>
  text.replace(TOKEN, (token, digits: string) => {
    const at = Number(digits)
    if (at === n) return ''
    return at > n ? imageToken(at - 1) : token
  })

export interface ComposerImage {
  /** A name that this page gives the chip, whatever the image's number becomes. */
  id: string
  state: 'uploading' | 'stored' | 'refused'
  /** The stored name, once the server has stored the image. */
  name?: string
  /** The reason on a refused chip. */
  reason?: string
}

/** The number of each image is its place in the list, from 1. */
export const imageNumber = (images: readonly ComposerImage[], id: string): number => images.findIndex((image) => image.id === id) + 1

/** Removes one image: its chip, its token, and the number of every later image. */
export function removeImage(text: string, images: readonly ComposerImage[], id: string): { text: string; images: ComposerImage[] } {
  const n = imageNumber(images, id)
  if (n === 0) return { text, images: [...images] }
  return { text: removeImageToken(text, n), images: images.filter((image) => image.id !== id) }
}

/** The reason that the page gives for an image over the limit, before any upload. Undefined when the size is fine. */
export const sizeProblem = (bytes: number): string | undefined =>
  bytes > MAX_IMAGE_BYTES ? `the image is larger than ${MAX_IMAGE_BYTES / (1024 * 1024)} MB` : undefined

export interface Prepared {
  text: string
  images: { token: string; name: string }[]
}

/**
 * The text and the images that a send carries. A refused image is not sent, so its token leaves the text and the later numbers move down.
 * An image whose token the person deleted from the text is not sent either. Every image must be stored or refused: none may still upload.
 */
export function prepareSend(text: string, images: readonly ComposerImage[]): Prepared {
  let words = text
  const sent: { token: string; name: string }[] = []
  let kept = [...images]
  for (const image of images) {
    const n = imageNumber(kept, image.id)
    const token = imageToken(n)
    if (image.state === 'stored' && image.name !== undefined && words.includes(token)) {
      sent.push({ token, name: image.name })
    } else {
      words = removeImageToken(words, n)
      kept = kept.filter((other) => other.id !== image.id)
    }
  }
  return { text: words, images: sent }
}
