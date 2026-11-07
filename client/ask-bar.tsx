// The question bar: the calls that the permission engine could not settle, and the questions of the
// agent as forms. See #chat-approval and #chat-question-form.
import { useEffect, useRef, useState } from "react";
import type { Form, PublicAsk } from "../server/chat/ask";
import { letter, pickStore, ready, setOther, toggle } from "./ask-form";
import type { AnswerInput } from "./chat-api";
import { Button } from "./ui/button";

export type AskBarProps = {
  asks: PublicAsk[];
  /** Sends the decision. True when the server took it. */
  onAnswer: (input: AnswerInput) => Promise<boolean>;
};

function FormFields({ ask, form, busy }: { ask: PublicAsk; form: Form; busy: boolean }) {
  const [picks, setPicks] = useState(() => pickStore.get(ask.id, form));
  const change = (next: typeof picks) => {
    pickStore.set(ask.id, next);
    setPicks(next);
  };
  return (
    <div data-part="ask-form" className="space-y-3">
      {form.questions.map((question, qi) => (
        <fieldset key={question.question} data-part="ask-question" className="space-y-1">
          <legend className="text-sm font-medium">
            {question.header === "" ? null : (
              <span className="mr-2 rounded bg-neutral-200 px-1.5 py-0.5 text-xs">
                {question.header}
              </span>
            )}
            {question.question}
          </legend>
          {question.options.map((option, oi) => {
            const checked = picks[qi]?.labels.includes(option.label) === true;
            return (
              <label key={option.label} className="flex items-start gap-2 text-sm">
                <input
                  type={question.multi ? "checkbox" : "radio"}
                  name={`${ask.id}-${qi}`}
                  checked={checked}
                  disabled={busy}
                  onChange={() => change(toggle(picks, form, qi, option.label))}
                  onClick={() => {
                    // A radio that is already picked clears when it is clicked again.
                    if (!question.multi && checked) change(toggle(picks, form, qi, option.label));
                  }}
                />
                <span>
                  <span className="font-medium">
                    {letter(oi)}. {option.label}
                  </span>
                  {option.description === "" ? null : (
                    <span className="block text-xs text-neutral-500">{option.description}</span>
                  )}
                </span>
              </label>
            );
          })}
          <label className="flex items-center gap-2 text-sm">
            <span className="font-medium">{letter(question.options.length)}. Other</span>
            <input
              type="text"
              aria-label={`Other answer for ${question.question}`}
              className="flex-1 rounded border border-neutral-200 px-1 py-0.5"
              value={picks[qi]?.other ?? ""}
              disabled={busy}
              onChange={(event) => change(setOther(picks, qi, event.target.value))}
            />
          </label>
        </fieldset>
      ))}
    </div>
  );
}

export function AskBar({ asks, onAnswer }: AskBarProps) {
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const taken = useRef(new Set<string>());

  async function act(ask: PublicAsk, input: Omit<AnswerInput, "id">) {
    // One click closes the bar: a second press while the first travels does nothing.
    if (taken.current.has(ask.id)) return;
    taken.current.add(ask.id);
    setBusy(new Set(taken.current));
    const ok = await onAnswer({ id: ask.id, ...input });
    if (ok) {
      pickStore.drop(ask.id);
      return;
    }
    taken.current.delete(ask.id);
    setBusy(new Set(taken.current));
  }
  const actRef = useRef(act);
  actRef.current = act;

  const first = asks[0];
  useEffect(() => {
    if (!first) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        void actRef.current(first, { decision: "deny" });
      } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        if (!first.form) return void actRef.current(first, { decision: "allow" });
        const picks = pickStore.get(first.id, first.form);
        if (ready(picks)) void actRef.current(first, { decision: "answer", picks });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [first]);

  if (asks.length === 0) return null;
  return (
    <div data-part="ask-bar" className="space-y-2 border-t border-neutral-200 bg-amber-50 p-3">
      {asks.map((ask, index) => {
        const waiting = busy.has(ask.id);
        const { form } = ask;
        return (
          <div
            key={ask.id}
            data-part="ask"
            data-ask={ask.id}
            data-first={index === 0}
            className="space-y-2"
          >
            {form ? (
              <>
                <FormFields ask={ask} form={form} busy={waiting} />
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={waiting}
                    onClick={() =>
                      void act(ask, { decision: "answer", picks: pickStore.get(ask.id, form) })
                    }
                  >
                    Submit answer
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={waiting}
                    onClick={() => void act(ask, { decision: "deny" })}
                  >
                    Decline
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm">
                  The agent wants to run <strong data-part="ask-tool">{ask.tool}</strong>
                </p>
                <pre
                  data-part="ask-call"
                  className="max-h-40 overflow-auto rounded bg-neutral-900 p-2 text-xs text-neutral-100"
                >
                  <code>{ask.call}</code>
                </pre>
                {ask.reason === "" ? null : (
                  <p data-part="ask-reason" className="text-xs text-neutral-600">
                    {ask.reason}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    disabled={waiting}
                    onClick={() => void act(ask, { decision: "allow" })}
                  >
                    Allow once
                  </Button>
                  {ask.rule === undefined ? null : (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="border border-neutral-300"
                      disabled={waiting}
                      onClick={() => void act(ask, { decision: "always" })}
                    >
                      Always allow <code data-part="ask-rule">{ask.rule}</code>
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={waiting}
                    onClick={() => void act(ask, { decision: "deny" })}
                  >
                    Deny
                  </Button>
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
