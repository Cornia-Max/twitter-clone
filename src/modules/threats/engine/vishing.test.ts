import { expect, it } from 'vitest';
import { digitsSaid } from './vishing';

const said = (...texts: string[]) => texts.map((text) => ({ from: 'player' as const, text, at: 0 }));

it('hears a code however it is read out', () => {
  expect(digitsSaid(said('it says 482 913'))).toBe('482913');
  expect(digitsSaid(said('four eight two, nine one three'))).toBe('482913');
  expect(digitsSaid([{ from: 'actor', text: '482913', at: 0 }])).toBe('');
});
