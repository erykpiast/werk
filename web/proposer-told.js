// #chat-proposer-told: which conversation hears that the person accepted its proposals, and
// when. Pure: the page holds the state and sends the messages.

/**
 * One successful ✓. `told` are the proposals it accepted and `pending` the ones still waiting,
 * each `{ id, convo, at }`. `held` is the cards already accepted for each conversation since
 * the person's last message to it, and `since` is the time of that message per conversation.
 *
 * A conversation hears the accept once none of its proposals made since its last message
 * from the person is still pending. Until then its accepted cards are held. `owned` names the
 * cards that a conversation's proposals cover, so its Next line does not answer them again.
 */
export function proposerTold({ told, pending, held, since }) {
  const after = (p) => p.at >= (since[p.convo] ?? '')
  const owned = {}
  for (const p of told) if (after(p)) owned[p.convo] = [...(owned[p.convo] ?? []), p.id]
  const nextHeld = { ...held }
  const send = []
  for (const [convo, ids] of Object.entries(owned)) {
    const accepted = [...new Set([...(nextHeld[convo] ?? []), ...ids])]
    if (pending.some((p) => p.convo === convo && after(p))) nextHeld[convo] = accepted
    else {
      delete nextHeld[convo]
      send.push({ convo, ids: accepted })
    }
  }
  return { held: nextHeld, owned, send }
}
