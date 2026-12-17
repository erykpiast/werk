import type { Page } from '@playwright/test'
import { expect, shoot, test } from './support/fixture.ts'

/** At each pane's minimum width: the window holds the left pane at 480 pixels and the chat pane at 320. */
const MINIMUM = { width: 800, height: 700 }

/** Every element whose content is wider or taller than its box, minus the boxes that scroll or cut their text with an ellipsis on purpose. */
async function spills(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = []
    for (const el of document.querySelectorAll<HTMLElement>('[data-frame] *')) {
      if (el instanceof SVGElement) continue
      const style = getComputedStyle(el)
      if (style.display === 'inline' || style.display === 'contents') continue
      const label = `${el.tagName.toLowerCase()}${el.dataset.card ? `[${el.dataset.card}]` : ''} "${(el.textContent ?? '').trim().slice(0, 40)}"`
      if (style.textOverflow === 'ellipsis') {
        // A one-line label that is cut shows its full text on hover.
        const full = el.closest('[title]')?.getAttribute('title')?.trim()
        if (el.scrollWidth > el.clientWidth && full !== (el.textContent ?? '').trim() && full === undefined) found.push(`${label}: cut with no title`)
        continue
      }
      const scrollsX = style.overflowX === 'auto' || style.overflowX === 'scroll'
      const scrollsY = style.overflowY === 'auto' || style.overflowY === 'scroll'
      if (!scrollsX && el.scrollWidth > el.clientWidth + 1) found.push(`${label}: content ${el.scrollWidth} wide in a box ${el.clientWidth} wide`)
      if (!scrollsY && el.scrollHeight > el.clientHeight + 1) found.push(`${label}: content ${el.scrollHeight} high in a box ${el.clientHeight} high`)
    }
    return found
  })
}

/** Every control that leaves its pane, or that another element covers. */
async function strayControls(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = []
    const panes = [...document.querySelectorAll<HTMLElement>('[data-pane]')].map((pane) => ({ pane, rect: pane.getBoundingClientRect() }))
    const frame = document.querySelector('[data-frame]')?.getBoundingClientRect()
    for (const el of document.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [role="tab"], [role="separator"]')) {
      // A control that the page does not draw now, such as a link of the hover overlay, has nothing to cover or to leave.
      if (!el.checkVisibility({ visibilityProperty: true })) continue
      const rect = el.getBoundingClientRect()
      const name = `${el.tagName.toLowerCase()}[${el.getAttribute('role') ?? el.getAttribute('href') ?? ''}]`
      // The drag handle sits on the border, so it belongs to the frame, not to one pane.
      const home = el.getAttribute('role') === 'separator' ? frame : panes.find(({ pane }) => pane.contains(el))?.rect
      if (!home) found.push(`${name}: in no pane`)
      else if (rect.left < home.left - 1 || rect.right > home.right + 1 || rect.top < home.top - 1 || rect.bottom > home.bottom + 1)
        found.push(`${name}: leaves its pane`)
      const at = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      if (!at || !(el === at || el.contains(at))) found.push(`${name}: covered by ${at?.tagName.toLowerCase()}`)
    }
    return found
  })
}

for (const scheme of ['light', 'dark'] as const) {
  for (const path of ['/map', '/map/long-card']) {
    test(`at the minimum width of each pane, text stays in its box and every control stays whole: ${path} in ${scheme}`, async ({ page, werk }) => {
      await page.emulateMedia({ colorScheme: scheme })
      await page.addInitScript(() => localStorage.setItem('werk:chat-width', '320'))
      await page.setViewportSize(MINIMUM)
      await page.goto(`${werk.url}${path}`)
      await expect(page.locator('[data-handle]')).toHaveAttribute('aria-valuenow', '320')
      expect(Math.round((await page.locator('[data-pane="left"]').boundingBox())?.width ?? 0)).toBe(480)
      expect(Math.round((await page.locator('[data-pane="right"]').boundingBox())?.width ?? 0)).toBe(320)
      expect(await spills(page)).toEqual([])
      expect(await strayControls(page)).toEqual([])
      await shoot(page, `minimum width ${path} ${scheme}`)
    })
  }
}
