// Board events as the loops write them, for the step 33 tests.
export const planned = (n: number, title: string, extra: object = {}) => ({
	type: "planned",
	id: `v0/0${n}`,
	title,
	blockers: [],
	column: "ready",
	...extra,
});
export const moved = (n: number, to: string) => ({
	type: "moved",
	id: `v0/0${n}`,
	to,
	actor: "loop",
});
export const id = (n: number) => `v0/0${n}`;

/** Five planned tickets: 1 done, 2 merging, 3 building, 4 ready, 5 blocked. */
export function fiveTickets(): object[] {
	return [
		planned(1, "Ticket one"),
		planned(2, "Ticket two"),
		planned(3, "Ticket three"),
		planned(4, "Ticket four"),
		planned(5, "Ticket five", {
			column: "blocked",
			reason: "waits for ticket four",
		}),
		moved(1, "building"),
		moved(1, "merging"),
		moved(1, "done"),
		moved(2, "building"),
		moved(2, "merging"),
		moved(3, "building"),
	];
}
