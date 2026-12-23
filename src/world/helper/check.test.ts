import { describe, expect, it } from 'vitest';
import {
  asGuess,
  bracketsIn,
  fit,
  gapsIn,
  inEnglish,
  mostMoney,
  openGap,
  pastIn,
  rememberGaps,
  withGaps,
  withoutTheirs
} from './check';
import { helper } from './state';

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

describe('days and times', () => {
  // A Tuesday in the afternoon.
  const now = Date.UTC(2026, 11, 22, 20, 0);
  const same = (draft: string, said: string): void => expect(withGaps(draft, said, '', now)).toBe(draft);
  it('takes different spellings of a time for the same', () => {
    same('2pm is fine.', "Shall we say 2 o'clock?");
    same('Somewhere between 9 and 11 am.', 'I can come between 9 and 11.');
    same('At 4 pm then.', 'Are you there at 4 today?');
    same('Fine, 12 pm.', 'See you at noon.');
    expect(withGaps('Fine, 3 pm.', 'See you at noon.', '', now)).toBe('Fine, [time].');
  });
  it('works out weekdays from dates and dates from weekdays', () => {
    same('Thursday works.', 'Can you do December 24?');
    same('December 24 works.', 'Can you do Thursday?');
    same('From April 1 on, the same rent.', 'The lease runs out on March 31.');
    same('Wednesday it is.', 'Tomorrow?');
    expect(withGaps('Friday works.', 'Can you do December 24?', '', now)).toBe('[day] works.');
  });
  it('knows a way to speak', () => {
    same("I'm 100% fine.", 'How are you?');
    expect(withGaps('I give you 15% off.', 'How are you?', '', now)).toBe('I give you [percent] off.');
  });
  it('sees that a time of today is over', () => {
    expect(pastIn('I will be at the office at 4 today.', Date.UTC(2026, 11, 22, 19, 40))).toBeTruthy();
    expect(pastIn('I will be at the office at 4 today.', Date.UTC(2026, 11, 22, 9, 0))).toBeUndefined();
    expect(pastIn('I will be there at 4 on Friday.', Date.UTC(2026, 11, 22, 19, 40))).toBeUndefined();
  });
});

describe('gaps are for what only the player knows', () => {
  it('leaves to the other side what they are asked for', () => {
    expect(
      withoutTheirs('Yes. Please send [topic and agenda], [who books the flights] and [nights of hotel].')
    ).toBe('Yes. Please send topic and agenda, who books the flights and nights of hotel.');
    expect(withoutTheirs('Tell me the [delivery date and the carrier].')).not.toContain('[');
    expect(withoutTheirs('We start on [start date].')).toContain('[start date]');
    expect(withoutTheirs('I can send [amount] now.')).toContain('[amount]');
  });
  it('keeps the first guess for a gap', () => {
    const text = asGuess("I'm eating fine, just tired from work. I call you tonight.", [
      { words: "I'm eating fine, just tired from work.", gap: 'how you are' }
    ]);
    expect(text).toBe('[how you are]. I call you tonight.');
    expect(helper.get().guesses['[how you are]']).toBe("I'm eating fine, just tired from work");
  });
  it('sees numbers that are joined to a word, and leaves decisions alone', () => {
    expect(withGaps('We had a 109-minute outage.', 'An outage?', '')).toBe(
      'We had a [number]-minute outage.'
    );
    expect(withGaps('The 14-day limit is short.', 'You have 14 days.', '')).toBe(
      'The 14-day limit is short.'
    );
    expect(asGuess('We stay on the floor.', [{ words: 'We stay', gap: 'whether you want to stay' }])).toBe(
      'We stay on the floor.'
    );
  });
});
