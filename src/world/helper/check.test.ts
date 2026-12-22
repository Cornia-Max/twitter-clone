import { describe, expect, it } from 'vitest';
import { bracketsIn, fit, gapsIn, inEnglish, mostMoney, openGap, rememberGaps, withGaps } from './check';

describe('withGaps', () => {
  const said = 'We can do 12 nodes at $18,400 a month, delivery on March 3, call at 3 pm on Tuesday.';
  it('leaves what was said', () => {
    const draft = 'Fine with $18,400 for 12 nodes, March 3 works. Tuesday 3pm is good.';
    expect(withGaps(draft, said, '')).toBe(draft);
  });
  it('turns what nobody said into a gap', () => {
    expect(withGaps('I can pay $15,000 by April 9.', said, '')).toBe('I can pay [amount] by [date].');
    expect(withGaps('Call me Friday at 10:30.', said, '')).toBe('Call me [day] at [time].');
    expect(withGaps('Before Wednesday 1:33 PM.', '', 'Decide by Wed, Dec 23, 1:33 PM')).toBe(
      'Before Wednesday 1:33 PM.'
    );
    expect(withGaps('We have 340 customers.', said, '')).toBe('We have [number] customers.');
  });
  it('lets through what follows from the words of the player', () => {
    expect(withGaps('Make it $14,720 and we have a deal.', `${said}\n20% less`, '')).toContain('$14,720');
    expect(withGaps('Half now: $9,200.', said, '')).toContain('$9,200');
  });
  it('knows short forms and facts', () => {
    expect(withGaps('Our EIN is 99-1234567.', said, 'EIN: 99-1234567')).toBe('Our EIN is 99-1234567.');
    expect(withGaps('Not under $2M.', '$2,000,000 is what I want', '')).toBe('Not under $2M.');
  });
  it('keeps links, lists, small numbers and gaps that are there', () => {
    const draft = '1. See https://a.io/v2/450 for it\n2. We are 3 people\n3. Start on [start date], 2027';
    expect(withGaps(draft, 'Our page: a.io/v2/450', '')).toBe(draft);
  });
  it('lets no telephone number through that nobody gave', () => {
    expect(withGaps('Call me at +1 (876) 555-0123.', 'My phone: +1 (876) 555-0188', '')).toBe(
      'Call me at [phone number].'
    );
    expect(withGaps('Call me at 876-555-0188.', '', 'Phone: +1 (876) 555-0188')).toBe(
      'Call me at 876-555-0188.'
    );
    expect(withGaps('It costs 1 000 000 in all', '1 000 000 is the price', '')).toBe(
      'It costs 1 000 000 in all'
    );
  });
  it('lets no address through that nobody gave', () => {
    expect(withGaps('Write to help@acme.io.', 'I am at Acme', '')).toBe('Write to [email address].');
    expect(withGaps('Write to help@acme.io.', '', 'help@acme.io')).toBe('Write to help@acme.io.');
    expect(withGaps('It is on https://acme.io/status', 'nothing', '')).toBe('It is on [link]');
  });
});

it('counts only gaps the helper left', () => {
  expect(openGap('Hello [name of the bank]')).toBeNull();
  rememberGaps('Hello [name of the bank]');
  expect(openGap('Hello [name of the bank]')).toContain('[name of the bank]');
  expect(gapsIn('[mine] and [name of the bank]')).toEqual(['[name of the bank]']);
  expect(bracketsIn('[a link](https://x.y)')).toEqual([]);
});

it('finds the largest sum', () => expect(mostMoney('from $40 to $2.5k, 9000 users')).toBe(2500));

it('cuts at the end of a sentence', () => {
  expect(fit('One is done. Two is not done yet at all.', 24)).toBe('One is done.');
  expect(fit('short', 20)).toBe('short');
});

it('knows who needs a translation', () => {
  expect(inEnglish('lol another kid with a landing page and no code. you have not rented a single GPU')).toBe(
    true
  );
  expect(inEnglish('Können Sie mir bis Mittwoch sagen, ob Sie bestellen?')).toBe(false);
  expect(inEnglish('¿Me puedes mandar la factura hoy por la tarde?')).toBe(false);
  expect(inEnglish('请今天付款 thanks')).toBe(false);
  expect(inEnglish('No.')).toBe(true);
});
