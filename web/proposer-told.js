// #chat-proposer-told: which conversation hears that the person accepted its proposals, and
// when. Pure: the page holds the state and sends the messages.

/**
 * One successful ✓. `told` are the proposals it accepted and `pending` the ones still waiting,
 * each `{ id, convo, at }`. `held` is the cards already accepted for each conversation while
 * one of its proposals was still pending.
 *
 * A conversation hears the accept once none of its proposals is still pending, whenever it
 * made them. Until then its accepted cards are held. The person's messages do not end the
 * wait. `owned` names the cards that a conversation's proposals cover, so its Next line does
 * not answer them again.
 */
export function proposerTold({ told, pending, held }) {
  const owned = {}
  for (const p of told) owned[p.convo] = [...(owned[p.convo] ?? []), p.id]
  const nextHeld = { ...held }
  const send = []
  for (const [convo, ids] of Object.entries(owned)) {
    const accepted = [...new Set([...(nextHeld[convo] ?? []), ...ids])]
    if (pending.some((p) => p.convo === convo)) nextHeld[convo] = accepted
    else {
      delete nextHeld[convo]
      send.push({ convo, ids: accepted })
    }
  }
  return { held: nextHeld, owned, send }
}
