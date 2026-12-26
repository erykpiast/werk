/**
 * #chat-approval: the list of what agents wait for from the person, as the pane shows it. Each
 * request carries its card, so this draws every kind the same way. Pure: requests in, an order,
 * names and HTML out.
 */

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

export const convoOf = (a) => a.convo || 'main'

/** The requests a tab lists, the oldest first. The inbox tab lists those of every
 *  conversation; another tab lists its own. */
export function listFor(all, tab, inbox) {
  return all.filter((a) => tab === inbox || convoOf(a) === tab).sort((a, b) => String(a.at ?? '').localeCompare(String(b.at ?? '')))
}

/** A conversation as the person knows it. `label` is its tab's label, a card id. */
export function convoName(convo, label) {
  if (convo === 'assistant' || convo === 'main') return convo
  if (convo === 'map-manager') return 'map manager'
  return `#${label}`
}

/** The subagent that asks, by its task's description. Empty for the conversation's own agent. */
export function subagentName(a) {
  if (!a.agent) return ''
  return a.agent.name ? `subagent ${a.agent.name}` : 'a subagent'
}

const two = (n) => String(n).padStart(2, '0')

/** Since when the agent waits: the clock time, and how long that is. */
export function sinceText(at, now) {
  const from = new Date(at)
  if (!at || Number.isNaN(from.getTime())) return ''
  const minutes = Math.max(0, Math.floor((now - from.getTime()) / 60_000))
  const long = minutes < 1 ? 'under 1 min' : minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
  return `since ${two(from.getHours())}:${two(from.getMinutes())} · ${long}`
}

/** A request stored by an agent that is older than its cards, as after a hot reload: only a
 *  permission question or a question of the agent can be one. */
function olderCard(a) {
  const questions = a.tool === 'AskUserQuestion' && Array.isArray(a.input?.questions) ? a.input.questions : []
  if (questions.length)
    return {
      says: 'Asks a question.',
      questions,
      buttons: [
        { answer: 'deny', text: 'Decline', look: 'deny' },
        { answer: 'deny', text: 'Submit answer', look: 'submit', answers: true },
      ],
    }
  const always = a.always
    ? [{ answer: 'always', text: 'Always allow', code: a.always.label, hint: `Stops asking about ${a.always.label}` }]
    : []
  return {
    subject: a.tool,
    says: 'wants to run.',
    detail: a.label,
    buttons: [{ answer: 'allow', text: 'Allow once' }, ...always, { answer: 'deny', text: 'Deny', look: 'deny' }],
  }
}

export const cardOf = (a) => a.card ?? olderCard(a)

const letterFor = (i) => String.fromCharCode(65 + i)

function questionHTML(q, qi, picked) {
  const options = q.options ?? []
  const rows = options
    .map((o, oi) => {
      const on = picked.has(o.label)
      return `<li class="ask-opt-row${on ? ' selected' : ''}">
        <button type="button" class="ask-opt-letter${on ? ' selected' : ''}" data-qi="${qi}" data-opt="${esc(o.label)}">${letterFor(oi)}</button>
        <div class="ask-opt-text">
          <div class="ask-opt-label">${esc(o.label)}</div>
          ${o.description ? `<div class="ask-opt-desc">${esc(o.description)}</div>` : ''}
        </div>
      </li>`
    })
    .join('')
  // The one picked value that is not an option is the typed answer.
  const labels = new Set(options.map((o) => o.label))
  const typed = [...picked].find((v) => !labels.has(v)) ?? ''
  const hint = options.length ? 'Other — type your own answer' : 'Type your answer'
  return `<div class="ask-question">
    <div class="ask-question-text">${esc(q.question)}</div>
    <ul class="ask-opt-list">${rows}<li class="ask-opt-row ask-opt-other${typed ? ' selected' : ''}">
      <input type="text" class="ask-other-input" data-qi="${qi}" placeholder="${hint}" value="${esc(typed)}">
    </li></ul>
  </div>`
}

function buttonHTML(b) {
  const attrs = `data-answer="${esc(b.answer)}"${b.answers ? ' data-answers' : ''}${b.look ? ` class="${esc(b.look)}"` : ''}${b.hint ? ` title="${esc(b.hint)}"` : ''}`
  return `<button type="button" ${attrs}>${esc(b.text)}${b.code ? ` <code>${esc(b.code)}</code>` : ''}</button>`
}

/**
 * One request: who asks and since when, then its card. `picks` holds what is picked in its
 * form, by question. `name` is the conversation's name. With `away`, the name opens that tab.
 */
export function requestHTML(a, { picks = new Map(), name, away = false }) {
  const card = cardOf(a)
  const questions = card.questions ?? []
  const who = away ? `<button type="button" class="ask-go" data-go="${esc(convoOf(a))}">${esc(name)}</button>` : `<b>${esc(name)}</b>`
  const sub = subagentName(a)
  return `<div class="ask${questions.length ? ' qa' : ''}" data-ask="${esc(a.id)}">
    <div class="ask-who">${who}${sub ? `<span class="ask-sub">${esc(sub)}</span>` : ''}<span class="ask-since" data-since="${esc(a.at)}"></span></div>
    <div class="ask-head">${card.subject ? `<b>${esc(card.subject)}</b> ` : ''}${esc(card.says)}</div>
    ${questions.map((q, qi) => questionHTML(q, qi, picks.get(qi) ?? new Set())).join('')}
    ${card.detail ? `<pre class="ask-cmd">${esc(card.detail)}</pre>` : ''}
    ${
      // Claude Code's own word for why its permission engine could not settle this call. Shown
      // raw, because werk does not know every value it can take.
      a.reason ? `<div class="ask-why">Claude Code could not decide: <code>${esc(a.reason)}</code></div>` : ''
    }
    <div class="ask-buttons${questions.length ? ' qa' : ''}">${card.buttons.map(buttonHTML).join('')}</div>
  </div>`
}

/** "For \"<question>\": <picked labels>", one line per question, for the model to read. */
export function answerMessage(questions, picks) {
  return questions
    .map((q, qi) => {
      const picked = [...(picks.get(qi) ?? [])]
      return `For "${q.question}": ${picked.length ? picked.join(', ') : '(no answer picked)'}`
    })
    .join('\n')
}

/** The picks as one list for each question, for a reply that needs the values. */
export const answerPicks = (questions, picks) => questions.map((_, qi) => [...(picks.get(qi) ?? [])])
