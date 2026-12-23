import { expect, it } from 'vitest';
import { withoutEnvelope } from './comms';

it('takes the envelope off a letter, and nothing else', () => {
  expect(
    withoutEnvelope('From: Jane Roe, The Post\nTo: Alex\nSubject: Your log\n\nHello Alex,\nit holds.')
  ).toBe('Hello Alex,\nit holds.');
  expect(withoutEnvelope('Subject: Your log\nHello Alex')).toBe('Hello Alex');
  for (const said of [
    'To: whoever finds this. I am not angry.',
    'From: what I have seen, this holds.\nBest, Jane',
    'Hello,\nSubject: is what you asked for.',
    'Subject: only this line'
  ])
    expect(withoutEnvelope(said)).toBe(said);
});
