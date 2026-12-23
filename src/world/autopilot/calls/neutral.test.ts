import { expect, test } from 'vitest';
import { neutral } from './neutral';

test.each([
  ['Alex decides whether he is coming.', 'Alex decides whether they are coming.'],
  [
    "That is his call, and he decides it himself. I'll tell him.",
    "That is their call, and they decide it themselves. I'll tell them."
  ],
  [
    "He's out. He'll ring when he tries again, she also has a car.",
    "They're out. They'll ring when they try again, they also have a car."
  ],
  ['The shelf is here, this helps them.', 'The shelf is here, this helps them.'],
  ['Does he want it? Is she in?', 'Do they want it? Are they in?'],
  ["He doesn't know, he always asks.", "They don't know, they always ask."]
])('%s', (from, to) => expect(neutral(from)).toBe(to));
