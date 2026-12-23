import { expect, it } from 'vitest';
import { getActor } from '@/world/actors';
import { listedActor } from './register';

it('gives a company its name as soon as somebody knows it, also when it was met by its ticker', () => {
  expect(listedActor('stock:GPRO')!.name).toBe('GPRO');
  expect(listedActor('stock:GPRO', 'GoPro, Inc.')!.name).toBe('GoPro');
  expect(listedActor('stock:GPRO')!.name).toBe('GoPro');
  expect(getActor('stock:GPRO')!.name).toBe('GoPro');
  // The ticker is the name: nothing to correct, and nothing written again.
  const ibm = listedActor('stock:IBM', 'IBM');
  expect(listedActor('stock:IBM', 'IBM')).toBe(ibm);
});
