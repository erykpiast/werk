// The session tag of an agent that the pipeline starts. See #agents-cli-args.
import type { Event } from "./fold";

/** The events with the session tag added, whatever the actor. An event that holds a session of its own keeps it. Without a tag they are unchanged. */
export function tagSession(events: Event[], session: string | undefined): Event[] {
  if (session === undefined || session === "") return events;
  return events.map((event) => ({ session, ...event }));
}
