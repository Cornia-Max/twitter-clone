import { expect, it } from 'vitest';
import { withoutOwnName } from './chat-manners';

it('drops the name that stands above the message anyway', () => {
  const sam = 'Sam Whitfield';
  expect(withoutOwnName('Sam here. the status page is wrong', sam)).toBe('The status page is wrong');
  expect(withoutOwnName('Hi Alex, Sam from support here: two tickets', sam)).toBe('Hi Alex, two tickets');
  expect(withoutOwnName('Sam Whitfield here, got a minute?', sam)).toBe('Got a minute?');
});

it('leaves everything else as it was said', () => {
  const sam = 'Sam Whitfield';
  for (const text of ['Sam is here with me', 'Priya here thinks so', 'Sam here.', 'i am here. what now'])
    expect(withoutOwnName(text, sam)).toBe(text);
});
