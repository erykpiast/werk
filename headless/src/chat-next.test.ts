import { expect, test } from 'bun:test'
import { nextReplies } from './chat-next.ts'

const cases: [string, string[]][] = [
  ['Next: reply "go, 1" or "go, 2".', ['go, 1', 'go, 2']],
  ['Next: click ✓ on the card, or say "next".', ['next']],
  ['Next: pick 1, 2 or 3.', ['1', '2', '3']],
  ['Next: the title should say "paused"', []],
  ['the title should say "paused"', []],
  ['Next: say "merge it" or "later"', ['merge it', 'later']],
  ['Next: say "merge it", or tell me "later".', ['merge it', 'later']],
  ['**Next:** say **"merge it"**.', ['merge it']],
  ['Next: say “merge it” and then answer with `skip`.', ['merge it', 'skip']],
  ['Next: say 1, 2 or "decide".', ['1', '2', 'decide']],
  ['Next: say 1.', []],
  ['Next: pick option A or B.', ['A', 'B']],
  ['Next: pick option A.', []],
  ['Next: click "Accept" and pick "OK" or "Cancel".', []],
  ['Next: say "ok" or say "ok".', ['ok']],
  ['Next: say "✓" or "yes"', ['yes']],
  ['Next: reply with "yes" or "no"', ['yes', 'no']],
  ['No offer here, say "x"', []],
  ['Earlier line\nNext: say "go"\n', ['go']],
  ['Next: say "go"\nA later line with no offer', []],
  ['Next: click "Accept", or "x"', []],
  ['Next: say "a" otherwise answer "b".', ['a', 'b']],
]

for (const [text, want] of cases) test(`${text} -> ${want.length} replies`, () => expect(nextReplies(text)).toEqual(want))
