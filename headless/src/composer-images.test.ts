import { expect, test } from 'bun:test'
import { type ComposerImage, insertImageToken, MAX_IMAGE_BYTES, prepareSend, removeImage, removeImageToken, sizeProblem } from './composer-images.ts'

const img = (id: string, state: ComposerImage['state'], name?: string): ComposerImage => ({ id, state, ...(name ? { name } : {}) })

test('a token goes in at the caret and the caret moves after it', () => {
  expect(insertImageToken('ab cd', 2, 1)).toEqual({ text: 'ab[Image #1] cd', caret: 12 })
})

test('removing an image removes its token and moves every later number down', () => {
  expect(removeImageToken('[Image #1] a [Image #2] b [Image #3]', 2)).toBe('[Image #1] a  b [Image #2]')
  const images = [img('p', 'stored', 'a.png'), img('q', 'stored', 'b.png'), img('r', 'uploading')]
  const next = removeImage('x [Image #1] y [Image #2] z [Image #3]', images, 'p')
  expect(next.text).toBe('x  y [Image #1] z [Image #2]')
  expect(next.images.map((i) => i.id)).toEqual(['q', 'r'])
  expect(removeImage('t', images, 'gone')).toEqual({ text: 't', images })
})

test('the size is checked before the upload', () => {
  expect(sizeProblem(MAX_IMAGE_BYTES)).toBeUndefined()
  expect(sizeProblem(MAX_IMAGE_BYTES + 1)).toBe('the image is larger than 20 MB')
})

test('a send carries each stored name with its token, and drops a refused image and a token the person deleted', () => {
  const images = [img('a', 'stored', 'one.png'), img('b', 'refused'), img('c', 'stored', 'three.png'), img('d', 'stored', 'four.png')]
  const sent = prepareSend('see [Image #1] and [Image #2] and [Image #3]', images)
  expect(sent).toEqual({
    text: 'see [Image #1] and  and [Image #2]',
    images: [
      { token: '[Image #1]', name: 'one.png' },
      { token: '[Image #2]', name: 'three.png' },
    ],
  })
  expect(prepareSend('plain', [])).toEqual({ text: 'plain', images: [] })
})
