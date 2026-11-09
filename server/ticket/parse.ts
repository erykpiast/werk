// Reads one ticket file into its fixed structure. See #plan-ticket-shape.

export const HEADER_KEYS = ["title", "cites", "blocked_by", "stories", "touches"] as const;
export type HeaderKey = (typeof HEADER_KEYS)[number];

export const SECTIONS = ["What to build", "Acceptance criteria", "Checks"] as const;
export type Section = (typeof SECTIONS)[number];

export type Ticket = {
  /** The file name, which names the ticket in every failure line. */
  name: string;
  text: string;
  /** The value of each header line that is present, trimmed. */
  header: Partial<Record<HeaderKey, string>>;
  /** The header keys in the order they appear. */
  headerOrder: HeaderKey[];
  /** The body lines under each section heading that is present. */
  sections: Partial<Record<Section, string[]>>;
  /** The section headings in the order they appear. */
  sectionOrder: Section[];
};

/** The number of a ticket: the leading digits of its file name, or undefined when it has none. */
export function ticketNumber(name: string): number | undefined {
  const match = /^\d+/.exec(name);
  return match === null ? undefined : Number(match[0]);
}

export function parseTicket(name: string, text: string): Ticket {
  const header: Ticket["header"] = {};
  const headerOrder: HeaderKey[] = [];
  const sections: Ticket["sections"] = {};
  const sectionOrder: Section[] = [];
  let current: Section | undefined;
  let inSections = false;
  for (const line of text.split("\n")) {
    const heading = /^##\s+(.*?)\s*$/.exec(line);
    if (heading) {
      inSections = true;
      const found = SECTIONS.find((s) => s.toLowerCase() === (heading[1] ?? "").toLowerCase());
      current = found;
      if (found && !sectionOrder.includes(found)) {
        sectionOrder.push(found);
        sections[found] = [];
      }
      continue;
    }
    if (inSections) {
      if (current) sections[current]?.push(line);
      continue;
    }
    const pair = /^([a-z_]+):[ \t]*(.*?)\s*$/.exec(line);
    const key = HEADER_KEYS.find((k) => k === pair?.[1]);
    if (pair && key && header[key] === undefined) {
      header[key] = pair[2] ?? "";
      headerOrder.push(key);
    }
  }
  return { name, text, header, headerOrder, sections, sectionOrder };
}

/** The comma-separated values of a header line; an empty line holds none. */
export function listOf(value: string | undefined): string[] {
  if (value === undefined) return [];
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");
}

/** The numbers of a header line, or undefined when one value is not a whole number. */
export function numbersOf(value: string | undefined): number[] | undefined {
  const items = listOf(value);
  if (items.some((item) => !/^\d+$/.test(item))) return undefined;
  return items.map(Number);
}
