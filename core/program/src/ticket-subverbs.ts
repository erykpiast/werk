import { createVerbRegistry, type Verb } from './registry.ts'

const registry = createVerbRegistry()

/** A subverb module calls this once, from its own module. The ticket verb holds no list of its operations (#build-ticket-subverbs). */
export const registerSubverb = (verb: Verb) => registry.register(verb)
export const subverbRegistry = registry
