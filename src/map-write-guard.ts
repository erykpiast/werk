/**
 * #map-manager-only-writer: the assistant and every subagent it starts may not change the map
 * log. Their environment carries the assistant's role (#how-agent-role), and a subagent
 * inherits it, so one check on the role covers both. Reads stay open, and every other role —
 * normal tabs, the builders, the map manager, the person's own commands — writes as before.
 * Pure: a role in, a refusal or nothing out.
 */

/** #ui-diagram-sync-agents: the diagram agents read the map. They change neither the map nor
 *  the map manager's queue, whatever the project's settings allow them to run. */
const READ_ONLY_ROLES = new Set(['sysdiag-scout', 'sysdiag-updater'])

const readOnly = (role: string) => `the ${role} agent reads the map and never changes it: say in your report what should change.`

/** Why `werk request` refuses this role. The assistant asks for its map changes that way. */
export function mapRequestRefusal(role: string | undefined): string | undefined {
  return role && READ_ONLY_ROLES.has(role) ? readOnly(role) : undefined
}

/** Verbs that are the person's own. The project's settings ask before each of them
 *  (#how-cc-perms), and that question would stop the map manager's queue. */
const PERSON_VERBS = new Set(['accept', 'remove', 'restore'])

/** #map-manager: why the map manager may not run this verb, also with `--actor you` and also
 *  after someone allowed the call. It proposes, and the person accepts in the map. */
export function personVerbRefusal(role: string | undefined, verb: string | undefined): string | undefined {
  if (role !== 'map-manager' || !verb || !PERSON_VERBS.has(verb)) return undefined
  return (
    `the map manager does not run "werk ${verb}": accept, remove and restore are the person's. ` +
    'It proposes, and the person accepts in the map. Propose a removal with:\n' +
    '    werk propose <id> --remove [--reparent]'
  )
}

export function mapWriteRefusal(role: string | undefined): string | undefined {
  if (role !== 'assistant') return mapRequestRefusal(role)
  return (
    'the assistant does not change the map itself: the map manager writes every map change. ' +
    'Send the decision to it with:\n' +
    '    werk request "<the decision in one sentence>" --from <first message> --to <last message> --topic <tN>'
  )
}
