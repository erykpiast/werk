import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, shoot, test } from './support/fixture.ts'
import { initWith, result, text } from './support/replies.ts'

const composer = (page: Page) => page.getByRole('textbox', { name: 'Message' })
const options = (page: Page) => page.locator('[role="option"][data-option]')

// A one-pixel PNG, so that the chip's thumbnail is a real image.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg=='

/** Pastes one file into the composer, as the clipboard of a browser would hand it over. */
async function paste(page: Page, name: string, type: string, base64: string) {
  await composer(page).focus()
  await page.evaluate(
    ({ name, type, base64 }) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
      const data = new DataTransfer()
      data.items.add(new File([bytes], name, { type }))
      document.querySelector('textarea')?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    },
    { name, type, base64 },
  )
}

test('a slash word lists the commands that the agent named, a path opens no menu, and a hash word lists the card with that id first', async ({
  page,
  chatWerk,
}) => {
  chatWerk.play([initWith(['compact', 'review', 'resume']), ...text('m1', 'hi'), result()])
  await page.goto(`${chatWerk.url}/map/checkout-retry`)
  await composer(page).fill('hello')
  await composer(page).press('Enter')
  await expect(page.locator('[data-turn-end]')).toBeVisible()

  await composer(page).fill('look at /re')
  await expect(options(page)).toHaveText([/review/, /resume/])
  await shoot(page, 'composer slash menu')
  await composer(page).fill('look at src/a')
  await expect(options(page)).toHaveCount(0)

  await composer(page).fill('see #checkout-r')
  await expect(options(page).first()).toHaveAttribute('data-option', 'checkout-retry')
  await composer(page).press('Enter')
  await expect(composer(page)).toHaveValue('see #checkout-retry ')
  await expect(options(page)).toHaveCount(0)
})

test('a pasted PNG shows a chip, uploads at once, and the sent turn names the stored path', async ({ page, chatWerk }) => {
  chatWerk.play([initWith([]), ...text('m1', 'seen'), result()])
  await page.goto(`${chatWerk.url}/map/checkout-retry`)
  await composer(page).fill('bug: ')
  await paste(page, 'shot.png', 'image/png', PNG)
  await expect(composer(page)).toHaveValue('bug: [Image #1]')
  await expect(page.locator('[data-chip="stored"]')).toHaveCount(1)
  await shoot(page, 'composer image chip')
  await composer(page).press('Enter')

  await expect(page.locator('[data-image="[Image #1]"] img')).toBeVisible()
  await expect(page.locator('[data-turn-end]')).toBeVisible()
  const stored = readdirSync(join(chatWerk.dir, '.werk', 'attachments')).filter((name) => name.endsWith('.png'))
  expect(stored).toHaveLength(1)
  const log = readFileSync(join(chatWerk.dir, '.werk', 'chat', 'chat.jsonl'), 'utf8')
  expect(log).toContain(join(chatWerk.dir, '.werk', 'attachments', stored[0] as string))
})

test('a text file renamed to .png is refused on its chip and not sent', async ({ page, chatWerk }) => {
  chatWerk.play([initWith([]), ...text('m1', 'ok'), result()])
  await page.goto(`${chatWerk.url}/map/checkout-retry`)
  await paste(page, 'notes.png', 'image/png', btoa('this is only text'))
  const chip = page.locator('[data-chip="refused"]')
  await expect(chip).toContainText('not a PNG, JPEG, GIF or WebP image')
  await shoot(page, 'composer refused chip')
  await composer(page).fill('see this')
  await composer(page).press('Enter')
  await expect(page.locator('[data-turn-end]')).toBeVisible()
  await expect(page.locator('[data-image]')).toHaveCount(0)
  expect(readFileSync(join(chatWerk.dir, '.werk', 'chat', 'chat.jsonl'), 'utf8')).not.toContain('is the image at')
})
