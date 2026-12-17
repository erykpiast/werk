import { expect, test } from 'bun:test'
import { imageLines, imageProblem, isStoredImageName, MAX_IMAGE_BYTES, sniffImage, storedImageName } from './images.ts'

const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]
const bytes = (...values: number[]) => Uint8Array.from(values)
const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0))

test('the first bytes tell the kind, whatever the file is called', () => {
  expect(sniffImage(bytes(...png))).toBe('png')
  expect(sniffImage(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('jpg')
  expect(sniffImage(bytes(...ascii('GIF89a')))).toBe('gif')
  expect(sniffImage(bytes(...ascii('GIF87a')))).toBe('gif')
  expect(sniffImage(bytes(...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WEBP')))).toBe('webp')
  expect(sniffImage(bytes(...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WAVE')))).toBeUndefined()
  expect(sniffImage(bytes(...ascii('GIF90a')))).toBeUndefined()
  expect(sniffImage(Uint8Array.from(ascii('just some text')))).toBeUndefined()
})

test('an upload is refused when it is empty, too large or not an image', () => {
  expect(imageProblem(new Uint8Array())).toBe('the file is empty')
  expect(imageProblem(Uint8Array.from(ascii('hello')))).toContain('not a PNG')
  const big = new Uint8Array(MAX_IMAGE_BYTES + 1)
  big.set(png)
  expect(imageProblem(big)).toContain('20 MB')
  big.fill(0, 0)
  expect(imageProblem(bytes(...png))).toBeUndefined()
})

test('a stored name is the time and a random part, and only that shape is plain', () => {
  const name = storedImageName(1_700_000_000_000, 'a1b2c3d4e5f6', 'png')
  expect(name).toMatch(/^[0-9a-z]+-a1b2c3d4e5f6\.png$/)
  expect(isStoredImageName(name)).toBe(true)
  for (const bad of ['../x.png', 'a/b.png', 'x.png', `${name}.txt`, '', '.gitignore', 'a-b.png']) expect(isStoredImageName(bad)).toBe(false)
})

test('the turn lines map each token to its path and ask the agent to open each image', () => {
  expect(imageLines([])).toBe('')
  expect(
    imageLines([
      { token: '[Image #1]', path: '/p/a.png' },
      { token: '[Image #2]', path: '/p/b.jpg' },
    ]),
  ).toBe('[Image #1] is the image at /p/a.png\n[Image #2] is the image at /p/b.jpg\nOpen each image with your Read tool before you answer.')
})
