import { acceptCard, announceDone, announceRefused, isMissingFact, pressBuild, removeCard, showMapWarning } from '@werk/headless'
import type { CallError } from '@werk/headless'

/** The reading that the person picked for each card with a pending edit. The pick holds for the card across redraws (#align-diff-result). */
const picks = new Map<string, string>()

/** Puts each pick back on its card after the page was drawn again. */
export function applyReadings(root: ParentNode): void {
  for (const hero of root.querySelectorAll<HTMLElement>('[data-hero][data-reading]')) {
    const pick = picks.get(hero.dataset.hero ?? '')
    if (pick) showReading(hero, pick)
  }
}

function showReading(hero: HTMLElement, reading: string): void {
  hero.dataset.reading = reading
  for (const button of hero.querySelectorAll<HTMLElement>('[data-reading-pick]'))
    button.setAttribute('aria-pressed', String(button.dataset.readingPick === reading))
}

const messageOf = (error: unknown): string => (error as CallError).message

/**
 * The clicks of the map's two writes, an accept and a remove, and of the parts that only change what the page shows: the confirmation of a removal and the reading of a pending edit.
 * `redraw` reads the page again, so the page shows the result from its own answer and does not wait for the live channel (#ui-accept-btn).
 * It answers whether the click was one of these.
 */
export async function onMapClick(target: Element | null, redraw: () => Promise<void>): Promise<boolean> {
  const accept = target?.closest<HTMLElement>('[data-accept]')
  if (accept) {
    const id = accept.dataset.accept ?? ''
    if (accept.hasAttribute('disabled')) return true
    accept.setAttribute('disabled', '')
    try {
      await acceptCard(id)
    } catch (error) {
      accept.removeAttribute('disabled')
      // A refusal for a fact that a decided card lacks goes to the chat, where the agent can supply it. Any other failure keeps the warning.
      if (isMissingFact(error)) announceRefused(document, { id, text: messageOf(error) })
      else showMapWarning(document, `Accept refused: ${messageOf(error)}`)
      return true
    }
    announceDone(document, { op: 'accept', id })
    await redraw()
    return true
  }

  // The press of Build or Resume starts a run of the card's subtree. It changes no card, so it is no write of the map (#ui-build-button).
  const build = target?.closest<HTMLElement>('[data-build]')
  if (build) {
    if (build.hasAttribute('disabled')) return true
    build.setAttribute('disabled', '')
    const refused = await pressBuild(build.dataset.build ?? '', build.dataset.buildAction === 'resume' ? 'resume' : 'build')
    if (refused !== undefined) {
      build.removeAttribute('disabled')
      showMapWarning(document, `${build.dataset.buildAction === 'resume' ? 'Resume' : 'Build'} refused: ${refused}`)
      return true
    }
    await redraw()
    return true
  }

  const open = target?.closest<HTMLElement>('[data-remove-open]')
  if (open) {
    const hero = open.closest<HTMLElement>('[data-hero]')
    const confirm = hero?.querySelector<HTMLElement>('[data-confirm="remove"]')
    if (confirm) confirm.hidden = !confirm.hidden
    return true
  }
  const cancel = target?.closest<HTMLElement>('[data-remove-cancel]')
  if (cancel) {
    const confirm = cancel.closest<HTMLElement>('[data-confirm="remove"]')
    if (confirm) confirm.hidden = true
    return true
  }
  const remove = target?.closest<HTMLElement>('[data-remove-do]')
  if (remove) {
    const id = remove.dataset.id ?? ''
    if (remove.hasAttribute('disabled')) return true
    remove.setAttribute('disabled', '')
    try {
      await removeCard(id, remove.dataset.removeDo === 'reparent')
    } catch (error) {
      remove.removeAttribute('disabled')
      showMapWarning(document, `Remove refused: ${messageOf(error)}`)
      return true
    }
    announceDone(document, { op: 'remove', id })
    await redraw()
    return true
  }

  const pick = target?.closest<HTMLElement>('[data-reading-pick]')
  if (pick) {
    const hero = pick.closest<HTMLElement>('[data-hero]')
    if (hero) {
      picks.set(hero.dataset.hero ?? '', pick.dataset.readingPick ?? '')
      showReading(hero, pick.dataset.readingPick ?? '')
    }
    return true
  }
  return false
}
