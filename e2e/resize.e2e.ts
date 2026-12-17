import type { Page } from '@playwright/test'
import { expect, shoot, test } from './support/fixture.ts'

const chatWidth = async (page: Page) => Math.round((await page.locator('[data-pane="right"]').boundingBox())?.width ?? 0)

/** Drags the border by a distance in pixels, left when negative. */
async function drag(page: Page, by: number) {
  const box = await page.locator('[data-handle]').boundingBox()
  if (!box) throw new Error('the drag handle has no box')
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + by / 2, y, { steps: 5 })
  await page.mouse.move(x + by, y, { steps: 5 })
  await page.mouse.up()
}

test('dragging the border resizes the panes within the minimum widths, and a reload keeps the chat width', async ({ page, werk }) => {
  await page.setViewportSize({ width: 1400, height: 800 })
  await page.goto(`${werk.url}/map`)
  await expect(page.locator('[data-handle]')).toHaveAttribute('aria-valuenow', '384')
  expect(await chatWidth(page)).toBe(384)

  await drag(page, -200)
  expect(await chatWidth(page)).toBe(584)
  await expect(page.locator('[data-handle]')).toHaveAttribute('aria-valuenow', '584')
  await shoot(page, 'map chat pane widened')

  await page.reload()
  expect(await chatWidth(page)).toBe(584)

  // The chat pane keeps 320 pixels, and the left pane keeps 480.
  await drag(page, 2000)
  expect(await chatWidth(page)).toBe(320)
  await drag(page, -3000)
  expect(await chatWidth(page)).toBe(1400 - 480)
  expect(Math.round((await page.locator('[data-pane="left"]').boundingBox())?.width ?? 0)).toBe(480)
  await page.reload()
  expect(await chatWidth(page)).toBe(1400 - 480)
})

test('the arrow keys move the border from the handle', async ({ page, werk }) => {
  await page.setViewportSize({ width: 1400, height: 800 })
  await page.goto(`${werk.url}/map`)
  await page.locator('[data-handle]').focus()
  await page.keyboard.press('ArrowLeft')
  expect(await chatWidth(page)).toBe(400)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  expect(await chatWidth(page)).toBe(368)
  await page.reload()
  expect(await chatWidth(page)).toBe(368)
})
