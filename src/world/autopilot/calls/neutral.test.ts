import { describe, expect, it, test } from 'vitest';
import { brief, bySelf, neutral, neutralFor, toYou } from './neutral';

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

describe('cards the player reads', () => {
  const me = { first: 'Alex', last: 'Rivera' };
  it.each([
    ["That is Alex's call, not a bot's.", "That is your call, not a bot's."],
    ['You took over and Alex agreed.', 'You took over and you agreed.'],
    ['Alex Rivera decides whether it is worth it.', 'You decide whether it is worth it.'],
    ['They want to hear it from Alex.', 'They want to hear it from you.'],
    ['Sandra asks whether Alex is coming.', 'Sandra asks whether you are coming.']
  ])('%s', (text, said) => expect(toYou(text, me)).toBe(said));
  it('keeps a button short', () => {
    expect(
      brief('Accept 50 maps at $40 each, delivered by January 20, and send the invoice to the shop.', 34)
    ).toBe('Accept 50 maps at $40 each');
    expect(brief('Yes, buy the HP DesignJet at $3,800 today and ask for the terms.', 34)).toBe(
      'Yes, buy the HP DesignJet'
    );
    expect(brief('Say no.', 34)).toBe('Say no');
    expect(brief('Agreed to the $2,900 yearly ink deal once the written terms arrive', 56)).toBe(
      'Agreed to the $2,900 yearly ink deal'
    );
  });
});

describe('neutralFor', () => {
  it.each([
    [
      'Alex Rivera has your request and will decide on any statement himself.',
      'Alex Rivera has your request and will decide on any statement themselves.'
    ],
    ['Tom is ill. He comes on Friday.', 'Tom is ill. He comes on Friday.'],
    [
      'Alex decides it. I cannot promise he does it today.',
      'Alex decides it. I cannot promise they do it today.'
    ],
    ['It is for Alex. Nothing is paid until he signs.', 'It is for Alex. Nothing is paid until they sign.'],
    ['Alex knows. Tom is ill, and he stays home.', 'Alex knows. Tom is ill, and he stays home.'],
    ['Alex met Tom Hale, and he agreed.', 'Alex met Tom Hale, and he agreed.']
  ])('%s', (text, out) => expect(neutralFor(text, 'Alex')).toBe(out));
});

test.each([
  ["That is above the bot's limit.", 'That is above my limit.'],
  ['Autopilot did not agree to the payment', 'I did not agree to the payment'],
  ['The assistant said no.', 'I said no.'],
  ["It is final. Autopilot's yes stands.", 'It is final. My yes stands.'],
  ['You can switch Autopilot off.', 'You can switch Autopilot off.']
])('tells it itself: %s', (text, out) => expect(bySelf(text, 'Autopilot')).toBe(out));
