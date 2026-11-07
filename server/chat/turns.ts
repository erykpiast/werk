// The turn assigner: which turn each part of a reply belongs to. See #chat-turns.

const TURN_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;
const SERVER_PREFIX = "srv-";

/** A turn name is short and plain, because it goes into every event and into the page. */
export function validTurnName(name: unknown): name is string {
  return typeof name === "string" && TURN_NAME.test(name) && !name.startsWith(SERVER_PREFIX);
}

export type TurnAssigner = {
  /** Keeps a sent turn. Returns false, and keeps nothing, when a turn of that name is still open. */
  send: (turn: string) => boolean;
  /** The turn the next part of a reply belongs to: the oldest open one, or a new turn the server names. */
  part: () => { turn: string; opened: boolean };
  /** Ends the oldest open turn and returns its name. */
  end: () => string | undefined;
  /** Ends every open turn, oldest first. */
  endAll: () => string[];
  /** The open turns, oldest first. */
  open: () => string[];
};

export function makeTurnAssigner(): TurnAssigner {
  const open: string[] = [];
  let named = 0;
  return {
    send(turn) {
      if (open.includes(turn)) return false;
      open.push(turn);
      return true;
    },
    part() {
      const oldest = open[0];
      if (oldest !== undefined) return { turn: oldest, opened: false };
      named += 1;
      const turn = `${SERVER_PREFIX}${named}`;
      open.push(turn);
      return { turn, opened: true };
    },
    end: () => open.shift(),
    endAll: () => open.splice(0),
    open: () => [...open],
  };
}
