import { expect, it } from 'vitest';
import { emptyScreen, print } from './screen';

const shown = (...parts: string[]): string[] => parts.reduce(print, emptyScreen).rows;

it('lets a progress bar rewrite its line', () => {
  expect(shown('  0%|  | 0/2', '\r 50%|# | 1/2', '\r100%|##| 2/2\n', 'done\n')).toEqual([
    '100%|##| 2/2',
    'done',
    ''
  ]);
});

it('keeps what a shorter text does not cover', () => {
  expect(shown('abcdef\rxy')).toEqual(['xycdef']);
  expect(shown('abcdef\r\x1b[Kxy')).toEqual(['xy']);
});

it('draws nested bars on their own lines', () => {
  expect(shown('outer 0', '\n\rinner 1\x1b[A', '\n\rinner 2\x1b[A', '\router 1')).toEqual([
    'outer 1',
    'inner 2'
  ]);
});

it('drops colours', () => {
  expect(shown('\x1b[34m\x1b[1mwandb\x1b[0m: hi')).toEqual(['wandb: hi']);
});
