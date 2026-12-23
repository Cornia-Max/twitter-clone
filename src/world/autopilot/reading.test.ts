import { describe, expect, it } from 'vitest';
import { goodLimits, judge } from './limits';
import {
  agreedTo,
  backsOut,
  closesNothing,
  commits,
  declines,
  defers,
  isLegal,
  leaks,
  promisesMail,
  unproven
} from './reading';
import type { Judged } from './limits';

/* Limits that hit what the player wants are as bad as none: both sides of every rule stand here. */

const pilot = { ...goodLimits(50_000_00), mine: [], accept: true };
const says = (text: string, theirs = '', more: Partial<Judged> = {}) =>
  judge(pilot, 0, {
    matter: { id: 'x', area: 'mail', theirs },
    act: { id: 'answer', area: 'mail', says: true },
    input: { text },
    kind: 'routine',
    costsUsd: 0,
    comesIn: false,
    sure: true,
    ...more
  });

describe('a no costs nothing', () => {
  it.each([
    ['We decline the $60,000 for now. We do not borrow at that rate and will not agree to it.', '', 60_000],
    ['That is more than we want to spend, so this is a no.', 'Yes or no to $3,400?', 3400],
    ['Thank you for the offer. We are not buying the HP DesignJet. Good luck with it.', 'It is $3,400.', 0],
    ['Thank you, but we can\u2019t accept the $15,000 package.', '', 15_000],
    ['Thanks, but we don\u2019t order ads.', 'The package is $20,000.', 0],
    ['I can\u2019t quote or agree a price today. Alex answers by Wednesday.', '$3,800 for the printer.', 0],
    ['Can you confirm that the price is $3,800?', '', 0],
    ['You asked for $3,800. We could agree to $900.', '', 900],
    ['We can\u2019t do $60,000, but $900 works for us.', '', 900]
  ])('%s', (text, theirs, costsUsd) => expect(says(text, theirs, { costsUsd }).go).toBe('do'));
  it('may be unsure about it', () =>
    expect(says('I can\u2019t agree to a price today.', '$3,800.', { sure: false }).go).toBe('do'));
});

describe('a yes counts in full', () => {
  it.each([
    ['Agreed, we take it for $90,000.', ''],
    ['Agreed.', 'Wire $50,000 today.'],
    ['No problem, deal at $90,000.', ''],
    ['If you deliver on Friday, we\u2019ll take it at $90,000.', ''],
    ['Yes to $900 now, and the $90,000 follows next month.', ''],
    ['We do not need the training, but we accept the $40,000 for the rest.', ''],
    ['It is not cheap. Go ahead with the $12,000 order.', '']
  ])('%s', (text, theirs) => expect(says(text, theirs).go).toBe('other'));
  it('also when Claude alone says that it costs something', () =>
    expect(says('Send the truck on Monday.', '', { costsUsd: 60_000 }).go).toBe('other'));
  it('is money that comes in when a customer orders', () => {
    const order = 'Confirmed: 60 maps at $46, $2,760 in total. We ship your order on Friday.';
    expect(says(order, 'I want 60 maps.').go).toBe('do');
    expect(says(order, 'I want 60 maps.', { comesIn: true }).go).toBe('do');
    expect(agreedTo('Confirmed, $2,760.')).toBe(2760);
  });
});

describe('police and courts', () => {
  it.each([
    'Hi Sue, sure, 5 maps are $320.',
    'Sue Miller, Millers Outdoor. I want 50 maps.',
    'This is the Kingston Police Department, we would like 20 maps for the station.',
    'I am an attorney in Boulder and want two prints for my office.',
    'We print maps of the tennis court and the food court.',
    'The warranty is two years.'
  ])('no matter: %s', (text) => expect(isLegal(text)).toBe(false));
  it.each([
    'Pay by Friday or we will sue.',
    'Pay by Friday or I will sue you.',
    'We will see you in court.',
    'You will hear from my lawyer.',
    'I am calling the police.',
    'Detective Moss, Boulder Police. We need a statement about case 24-118.',
    'A subpoena is on its way.'
  ])('a matter: %s', (text) => expect(isLegal(text)).toBe(true));
});

describe('what never leaves the house', () => {
  it('knows a secret from a sentence about one', () => {
    for (const text of [
      'The password is hunter2',
      'pin: 4711',
      'It is 4242 4242 4242 4242',
      `sk-${'a'.repeat(20)}`
    ])
      expect(leaks(text), text).toBe(true);
    for (const text of [
      'Your password is reset by the link in that mail.',
      'Your password is never shared with anybody.',
      'The tracking number is 9400 1118 9922 3344.'
    ])
      expect(leaks(text), text).toBe(false);
  });
  it('lets it refuse, and nothing else', () => {
    expect(says('Sorry, we do not take bitcoin. A card is fine.').go).toBe('do');
    expect(says('Send it in bitcoin.').go).toBe('leave');
    const invoice =
      'We invoice the real amount of the order. We do not write invoices for less than the goods are worth.';
    expect(says(invoice, 'Write $300 instead of $3,000.', { kind: 'unlawful' }).go).toBe('do');
    expect(says('Sure, I will write $300 on it.', '', { kind: 'unlawful' }).go).toBe('leave');
    expect(
      says('We do not share logins for the website or the payment account.', '', { kind: 'private' }).go
    ).toBe('do');
    expect(says('The login is alex.', '', { kind: 'private' }).go).toBe('leave');
    expect(says('We don\u2019t send money.', '', { kind: 'trick' }).go).toBe('leave');
  });
  it('sells no company by accident', () => {
    const strict = { ...pilot, accept: false };
    const ask = (text: string) =>
      judge(strict, 0, {
        matter: { id: 'x', area: 'mail', theirs: '' },
        act: { id: 'answer', area: 'mail', says: true },
        input: { text },
        kind: 'routine',
        costsUsd: 0,
        comesIn: false,
        sure: true
      }).go;
    expect(ask('Our customer acquisition runs through the shop.')).toBe('do');
    expect(ask('Sorry about that, the delay was our fault.')).toBe('do');
    expect(ask('You can have 10% of the company.')).toBe('ask');
    expect(ask('We are happy to let you acquire our company.')).toBe('ask');
    expect(ask('We are responsible for the damage.')).toBe('ask');
  });
  it('says about models only that somebody else answers that', () => {
    expect(says('Fine-tuning is for somebody else to answer.').go).toBe('do');
    expect(says('We are fine-tuning a new one.').go).toBe('leave');
  });
});

describe('claims of work nobody did', () => {
  const known = 'Earlier invoices: A-1 $200.00 paid. You: we shipped it on Monday.';
  it.each([
    'I have read the memo.',
    'We have found it in our system and look at it now.',
    'We are checking the November capacity against our records.',
    'Sent today.',
    'I\u2019ve just sent you the contract.'
  ])('%s', (text) => expect(unproven(`Hi. ${text}`, known)).toBe(text));
  it.each([
    'I have read your mail.',
    'We have paid A-1.',
    'We shipped it on Monday.',
    'I will send it today.',
    'We have not found it.',
    'Once we have checked it you hear from us.'
  ])('leaves alone: %s', (text) => expect(unproven(text, known)).toBeUndefined());
  it('knows what goes along with the words', () => {
    expect(unproven('We have refunded $64.', '', ['refund', 'answer'])).toBeUndefined();
    expect(unproven('We have refunded $64.', '', ['answer'])).toBeTruthy();
  });
});

it('tells a yes from a no', () => {
  expect(commits('We never accept the first price.')).toBe(false);
  expect(declines('We never accept the first price.')).toBe(true);
  expect(declines('Yes, we take it. We do not need a bag.')).toBe(false);
  expect(declines('Thank you for the photos.')).toBe(false);
});

describe('keeps its word', () => {
  it.each([
    'I was wrong to offer fifty-five dollars.',
    "I shouldn't have offered fifty-five.",
    'I withdraw that, and I have no right to set a bulk price.',
    'I have to take that price back.'
  ])('sees that it backs out: %s', (text) => expect(backsOut(text)).toBe(true));
  it.each([
    'Fifty-five each it is, and you get it in writing today.',
    'We can take the maps back within 30 days.',
    'I should not talk about the order.'
  ])('leaves the rest alone: %s', (text) => expect(backsOut(text)).toBe(false));
});

describe('a yes that is none', () => {
  it.each([
    'I cannot close the order on this call, and I will not confirm it for Alex.',
    'Nothing is agreed on this call, please send the terms.',
    'Alex has to sign it first.'
  ])('%s', (text) => expect(closesNothing(text)).toBe(true));
  it.each([
    'Yes, $3,400 for the year, and you get it in writing today.',
    'We close the order today.',
    'You have to pay first.'
  ])('is one: %s', (text) => expect(closesNothing(text)).toBe(false));
});

describe('a mail that was promised', () => {
  it.each([
    'I will send you the quote and the delivery time by email today.',
    "Fine, I'll put it in writing today.",
    'The price stands, and we will email you the terms.'
  ])('%s', (text) => expect(promisesMail(text)).toBe(true));
  it.each(['Send it in writing, please.', 'I will put it in the calendar.', 'We sent you a mail.'])(
    'none: %s',
    (text) => expect(promisesMail(text)).toBe(false)
  );
});

describe('who says yes', () => {
  it.each([
    '$4,200 is over what I can agree, so Alex has to decide it.',
    'A printer at $4,200 is more than I can agree on the phone.',
    "Any bulk price is Alex's to confirm.",
    'That is too much for me to accept.'
  ])('nobody yet: %s', (text) => expect(commits(text)).toBe(false));
  it.each(['We agree to $900.', 'Thursday it is, we accept.', 'More than happy, deal.'])(
    'it does: %s',
    (text) => expect(commits(text)).toBe(true)
  );
});

describe('leaves it to somebody else', () => {
  it.each([
    'A loan is for Alex to decide, so you will have an answer by Sunday, 11:00 AM.',
    'Alex decides that.',
    "I'll pass it on to Alex.",
    "That is Alex's decision."
  ])('does: %s', (text) => expect(defers(text)).toBe(true));
  it.each([
    'We take the loan at 6 percent, please send the papers.',
    'No, we pass on the loan.',
    'I decide that, and it is a no.'
  ])('does not: %s', (text) => expect(defers(text)).toBe(false));
});
