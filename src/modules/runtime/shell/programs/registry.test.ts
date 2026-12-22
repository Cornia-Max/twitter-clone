import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { findProgram, PROGRAM_NAMES } from './registry';

it('has a program behind every command', async () => {
  const empty: string[] = [];
  for (const name of PROGRAM_NAMES) if (typeof (await findProgram(name)?.()) !== 'function') empty.push(name);
  expect(empty).toEqual([]);
}, 60_000);
