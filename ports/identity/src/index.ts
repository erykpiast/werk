/** Who made a call: the person, or an agent. */
export interface Actor {
  kind: 'person' | 'agent'
  /** The name that every event of this actor records in the log. */
  id: string
}

/** What a request says about its own actor. The core never reads the actor from the machine it runs on. */
export interface ActorClaim {
  /** `you` claims that the person asked for the call. Anything else, or nothing, is an agent. */
  actor?: string
}

/** The identity port: the actor of a request. */
export interface IdentityPort {
  actorFor(claim: ActorClaim): Actor
}
