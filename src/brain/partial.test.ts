import { expect, it } from 'vitest';
import { readSoFar } from './partial';

const WHOLE = {
  actions: [{ id: 'hang_up', amount: null, text: 'a "b" \\ c' }],
  says: 'Hi. It’s é\n2.5 [x], {y}',
  n: -1.5e3
};

it('reads every beginning of an answer without inventing anything', () => {
  const text = JSON.stringify(WHOLE).replace('é', '\\u00e9');
  let longest = '';
  for (let i = 1; i <= text.length; i++) {
    const now = readSoFar(text.slice(0, i)) as Partial<typeof WHOLE> | null;
    expect(now, text.slice(0, i)).toBeTypeOf('object');
    if (typeof now?.says !== 'string') continue;
    expect(now.actions).toEqual(WHOLE.actions);
    expect(WHOLE.says.startsWith(now.says)).toBe(true);
    expect(now.says.length).toBeGreaterThanOrEqual(longest.length);
    longest = now.says;
  }
  expect(readSoFar(text)).toEqual(WHOLE);
});
it('skips what stands before, and waits for the beginning', () => {
  expect(readSoFar('```json\n{"says": "Hel')).toEqual({ says: 'Hel' });
  expect(readSoFar('Hm')).toBeNull();
});
