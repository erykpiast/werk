// #proj-address, #proj-display: what belongs to one project stays in it. A pasted image is read
// from the address of its own project, and a draft never shows in another project's chat.
import { expect, test } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// A 1×1 PNG.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

test('a pasted image and a draft stay in their own project', async ({ page }) => {
  await page.route('https://esm.sh/**', (route) => route.abort())
  await page.goto('/')
  await expect(page.locator('#sections .home-top h2').first()).toHaveText('Fixture map')
  const first = new URL(page.url()).pathname.split('/')[2]
  const token = await page.locator('meta[name="werk-token"]').getAttribute('content')
  const post = (path: string, data: object) => page.request.post(path, { headers: { 'x-werk-token': token! }, data: JSON.stringify(data) })

  const folder = mkdtempSync(join(tmpdir(), 'werk-e2e-second-'))
  const added = await (await post('/api/projects/add', { root: folder, init: true })).json()
  expect(added.ok).toBe(true)
  const second = encodeURIComponent(added.project.name)
  try {
    const input = page.locator('#chat-input')
    await input.fill('a draft of the first project ')
    await input.evaluate((el, data) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
      const clipboardData = new DataTransfer()
      clipboardData.items.add(new File([bytes], 'shot.png', { type: 'image/png' }))
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    }, PNG)
    const shot = page.locator('#shots img')
    await expect(shot).toHaveAttribute('src', new RegExp(`^/p/${first}/api/image\\?name=`))
    await expect.poll(() => shot.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1)
    const draft = await input.inputValue()
    await page.screenshot({ path: join(import.meta.dirname, 'evidence', 'project-isolation.png'), fullPage: true })

    await page.goto(`/p/${second}/map`)
    await expect(page.locator('#project-btn')).toContainText(added.project.name)
    await expect(page.locator('#chat-logs .chat-log:not([hidden])')).toBeAttached()
    await expect(input).toHaveValue('')

    await page.goto(`/p/${first}/map`)
    await expect(input).toHaveValue(draft)
  } finally {
    // The server is shared by every spec file: the list goes back to the fixture alone.
    await post('/api/projects/remove', { name: added.project.name })
    rmSync(folder, { recursive: true, force: true })
  }
})

test('the × of the project list asks nothing about a card', async ({ page }) => {
  await page.route('https://esm.sh/**', (route) => route.abort())
  await page.goto('/')
  await expect(page.locator('#sections .home-top h2').first()).toHaveText('Fixture map')
  const token = await page.locator('meta[name="werk-token"]').getAttribute('content')
  const folder = mkdtempSync(join(tmpdir(), 'werk-e2e-third-'))
  const added = await (
    await page.request.post('/api/projects/add', {
      headers: { 'x-werk-token': token! },
      data: JSON.stringify({ root: folder, init: true }),
    })
  ).json()
  expect(added.ok).toBe(true)
  const dialogs: string[] = []
  page.on('dialog', (d) => {
    dialogs.push(d.message())
    void d.dismiss()
  })
  try {
    await page.locator('#project-btn').click()
    const row = page.locator(`#project-menu .pj-row[data-name="${added.project.name}"]`)
    await row.hover()
    await row.locator('.pj-x').click()
    await expect(row).toHaveCount(0)
    expect(dialogs).toEqual([])
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
