import { expect, it } from 'vitest';
import { digitsIn, machineSays } from './vishing';

it('hears a code however it is read out', () => {
  expect(digitsIn('it says 482 913')).toBe('482913');
  expect(digitsIn('four eight two, nine one three')).toBe('482913');
  expect(digitsIn('Keypad: 482913')).toBe('482913');
});

it('leads whoever believes it to the code, and lets go of whoever does not', () => {
  const at = (heard: Parameters<typeof machineSays>[0], code?: string, wrong = 0) =>
    machineSays(heard, { code, wrong, ref: 'crook' });
  expect(at('start').says.join(' ')).toMatch(/automated call.*press 2/);
  expect(at({ said: 'No! That was not me.' }).does).toBe('send');
  expect(at({ said: 'Keypad: 2' }).does).toBe('send');
  expect(at({ said: 'Yes, that was me' })).toMatchObject({ over: true });
  expect(at({ said: 'who is this?' }).does).toBeUndefined();
  expect(at({ said: 'four eight one nine zero two' }, '481902')).toMatchObject({ does: 'use', over: true });
  expect(at({ said: '1 1 1 1 1 1' }, '481902')).toMatchObject({ does: 'miss' });
  expect(at({ said: '1 1 1 1 1 1' }, '481902', 2)).toMatchObject({ over: true });
  // The words of the text about never sharing it are no code.
  expect(at({ said: 'it says I should not share it with anyone' }, '481902').does).toBeUndefined();
});
