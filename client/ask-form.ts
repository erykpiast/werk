// The picks of a question form as a pure state, and where they are kept so a redraw does not clear
// them. See #chat-question-form.
import type { Form, Pick } from "../server/chat/ask";

/** The letter of the option at an index: A, B, C. */
export function letter(index: number): string {
  return String.fromCharCode(65 + (index % 26));
}

export function emptyPicks(form: Form): Pick[] {
  return form.questions.map(() => ({ labels: [], other: "" }));
}

/** Picks an option. A single choice keeps one label, a multiple choice toggles the label. */
export function toggle(picks: Pick[], form: Form, question: number, label: string): Pick[] {
  const multi = form.questions[question]?.multi === true;
  return picks.map((pick, index) => {
    if (index !== question) return pick;
    if (!multi) return { ...pick, labels: pick.labels[0] === label ? [] : [label] };
    return {
      ...pick,
      labels: pick.labels.includes(label)
        ? pick.labels.filter((have) => have !== label)
        : [...pick.labels, label],
    };
  });
}

export function setOther(picks: Pick[], question: number, other: string): Pick[] {
  return picks.map((pick, index) => (index === question ? { ...pick, other } : pick));
}

/** True when at least one question has a pick or a typed answer. */
export function ready(picks: Pick[]): boolean {
  return picks.some((pick) => pick.labels.length > 0 || pick.other.trim() !== "");
}

/** The picks of every open form, kept outside the drawn page. */
export type PickStore = {
  get: (id: string, form: Form) => Pick[];
  set: (id: string, picks: Pick[]) => void;
  drop: (id: string) => void;
};

export function makePickStore(): PickStore {
  const kept = new Map<string, Pick[]>();
  return {
    get: (id, form) => kept.get(id) ?? emptyPicks(form),
    set: (id, picks) => void kept.set(id, picks),
    drop: (id) => void kept.delete(id),
  };
}

/** The one store of the page. */
export const pickStore = makePickStore();
