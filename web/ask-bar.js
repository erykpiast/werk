/**
 * #chat-approval: the bar above the composer, where the person answers what agents wait for.
 * The inbox tab, the assistant's, lists the requests of every conversation and subagent, so the
 * person answers them without a visit to another tab. Another tab lists its own.
 */
import { answerMessage, answerPicks, cardOf, convoName, convoOf, listFor, requestHTML, sinceText } from './waiting.js'

/**
 * `active` gives the tab in view and `label` a tab's label. `goTo` shows a tab. `changed` runs
 * after the list of open requests changes. `stashed` holds half-filled forms from before a
 * reload of the page.
 */
export function createAskBar({ bar, inbox, active, label, goTo, changed, stashed }) {
  // Picks in forms, kept outside the DOM, so a redraw does not clear a half-filled form.
  // Keyed by request id, then by question, to a set of labels. #chat-tabs-reload.
  const picks = new Map(
    Object.entries(stashed).map(([id, byQ]) => [id, new Map(byQ.map(([qi, picked]) => [Number(qi), new Set(picked)]))]),
  )
  let all = []
  /** The drawn cards by request id, and how often each one's picks changed by a click. */
  const drawn = new Map()
  const clicked = new Map()

  const picksOf = (id) => {
    if (!picks.has(id)) picks.set(id, new Map())
    return picks.get(id)
  }

  function cardFor(a, tab) {
    const name = convoName(convoOf(a), label(convoOf(a)))
    const key = JSON.stringify([tab, name, clicked.get(a.id) ?? 0])
    const old = drawn.get(a.id)
    // A card that has not changed stays as it is, with its focus and its disabled buttons.
    if (old?.key === key) return old.el
    const holder = document.createElement('div')
    holder.innerHTML = requestHTML(a, { picks: picks.get(a.id), name, away: convoOf(a) !== tab })
    const el = holder.firstElementChild
    drawn.set(a.id, { key, el })
    return el
  }

  function paintSince() {
    const now = Date.now()
    for (const el of bar.querySelectorAll('[data-since]')) el.textContent = sinceText(el.dataset.since, now)
  }

  function render() {
    const tab = active()
    const list = listFor(all, tab, inbox)
    // The keys answer only a request of the tab itself. A request of another tab that arrives
    // while the person types must not take a key press that was not meant for it.
    const head = list.find((a) => convoOf(a) === tab)
    const cards = list.map((a) => {
      const el = cardFor(a, tab)
      el.classList.toggle('head', a === head)
      return el
    })
    for (const child of [...bar.children]) if (!cards.includes(child)) child.remove()
    cards.forEach((el, i) => {
      if (bar.children[i] !== el) bar.insertBefore(el, bar.children[i] ?? null)
    })
    bar.hidden = !cards.length
    paintSince()
  }

  /** The server's list of every open request. */
  function apply(open) {
    all = open ?? []
    const ids = new Set(all.map((a) => a.id))
    for (const map of [picks, drawn, clicked]) for (const id of map.keys()) if (!ids.has(id)) map.delete(id)
    render()
    changed()
  }

  const askOf = (el) => {
    const id = el.closest('[data-ask]')?.dataset.ask
    return all.find((a) => a.id === id)
  }

  bar.addEventListener('click', async (e) => {
    const go = e.target.closest('[data-go]')
    if (go) {
      goTo(go.dataset.go)
      return
    }
    const option = e.target.closest('[data-opt]')
    if (option) {
      const a = askOf(option)
      const qi = Number(option.dataset.qi)
      const q = a && cardOf(a).questions?.[qi]
      if (!q) return
      const chosen = picksOf(a.id).get(qi) ?? new Set()
      const value = option.dataset.opt
      if (q.multiSelect) {
        chosen.has(value) ? chosen.delete(value) : chosen.add(value)
      } else {
        // Single-select: this pick replaces whatever was chosen for this question.
        chosen.clear()
        chosen.add(value)
      }
      picksOf(a.id).set(qi, chosen)
      clicked.set(a.id, (clicked.get(a.id) ?? 0) + 1)
      render()
      return
    }

    const button = e.target.closest('[data-answer]')
    // The second click of a double click lands on the card that moved into this place.
    if (!button || e.detail > 1) return
    const a = askOf(button)
    if (!a) return
    const body = { id: a.id, decision: button.dataset.answer }
    if (button.hasAttribute('data-answers')) {
      const questions = cardOf(a).questions ?? []
      body.message = answerMessage(questions, picksOf(a.id))
      body.picks = answerPicks(questions, picksOf(a.id))
    }
    // Answer once. A second click on a resolved id is harmless, but the wait reads as broken.
    const buttons = button.closest('[data-ask]').querySelectorAll('[data-answer]')
    for (const b of buttons) b.disabled = true
    try {
      const res = await fetch('/api/ask/answer', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) throw new Error('the answer was not taken')
    } catch {
      for (const b of buttons) b.disabled = false
    }
  })

  // Typing "Other" text updates the picks directly, with no redraw, which would drop the
  // input's focus and cursor mid-keystroke.
  bar.addEventListener('input', (e) => {
    const input = e.target.closest('.ask-other-input')
    if (!input) return
    const a = askOf(input)
    const qi = Number(input.dataset.qi)
    const q = a && cardOf(a).questions?.[qi]
    if (!q) return
    const labels = new Set((q.options ?? []).map((o) => o.label))
    // Single-select: typing replaces any picked option, as a click on a letter does.
    // Multi-select: typing replaces only the previous typed value.
    const kept = q.multiSelect ? [...(picksOf(a.id).get(qi) ?? [])].filter((v) => labels.has(v)) : []
    const chosen = new Set(kept)
    const value = input.value.trim()
    if (value) chosen.add(value)
    picksOf(a.id).set(qi, chosen)
    input.closest('.ask-opt-row')?.classList.toggle('selected', Boolean(value))
  })

  // A denied call is the one keystroke that must always work. Cmd+Enter allows, Escape denies.
  document.addEventListener('keydown', (e) => {
    const head = !bar.hidden && bar.querySelector('.ask.head')
    if (!head) return
    if (e.key !== 'Escape' && !(e.key === 'Enter' && (e.metaKey || e.ctrlKey))) return
    e.preventDefault()
    const wanted = e.key === 'Escape' ? '[data-answer="deny"]:not([data-answers])' : '[data-answers], [data-answer="allow"]'
    head.querySelector(wanted)?.click()
  })

  setInterval(() => {
    if (!bar.hidden) paintSince()
  }, 1000)

  return {
    apply,
    render,
    /** Whether an agent of this conversation waits for the person. */
    waits: (name) => all.some((a) => convoOf(a) === name),
    any: () => all.length > 0,
    /** The half-filled forms, to keep over a reload of the page. */
    stash: () => Object.fromEntries([...picks].map(([id, byQ]) => [id, [...byQ].map(([qi, picked]) => [qi, [...picked]])])),
  }
}
