// Helpers of group E.
export function splitArgs(s: string): string[] {
	const out: string[] = [];
	const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g;
	let m: RegExpExecArray | null;
	while ((m = re.exec(s))) out.push(m[1] ?? m[2] ?? m[3] ?? "");
	return out;
}
/** The commands printed after "fix:" in a refusal, with the leading "werk " cut off. */
export function fixCommands(text: string): string[] {
	return text
		.split("\n")
		.map((l) => /fix:\s*(.*)$/.exec(l)?.[1]?.trim())
		.filter((x): x is string => !!x);
}
export const dateToday = () => new Date().toISOString().slice(0, 10);
