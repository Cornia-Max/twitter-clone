import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, MINUTE } from '@/kernel/clock';
import { rememberActor } from '@/world/actors';
import { persona } from '@/world/personas';
import { hands, inOneSitting, openRoom, startJob } from '.';
import { folderFor, saysItTwice, stillOpen, wrongPlace } from './loop';
import type { TranscriptLine } from '@/contracts/actors';

vi.mock('@/brain', () => ({
  brain: {},
  brainAvailable: () => false,
  BrainError: class extends Error {}
}));

const mei = rememberActor(persona('hands-loop-mei'));
let lines: TranscriptLine[] = [];
let close = (): void => {};
const line = (from: TranscriptLine['from'], text: string, ago: number): TranscriptLine => ({
  from,
  name: from,
  text,
  at: clock.now() - ago
});

beforeEach(() => {
  hands.reset();
  close = openRoom({
    app: 'slack',
    heard: ({ after }) => lines.filter(({ at }) => at > after),
    say: async () => true
  });
});
afterEach(() => close());

it('is on it once: what was said in the chat is not said again when they sit down', () => {
  const job = startJob({ actorId: mei.id, goal: 'answer that post', place: { app: 'slack', ref: 'c' } });
  const first = { says: 'on it. checking their newest post', then: 'go_on', does: [{}] } as never;
  lines = [line('player', 'answer that post', 9 * MINUTE)];
  expect(saysItTwice(job, first)).toBe(false);
  // Somebody else wrote in the channel after them, and they needed a while to sit down.
  lines.push(line('actor', 'on it', 7 * MINUTE), line('other', 'good luck', MINUTE));
  expect(saysItTwice(job, first)).toBe(true);
  lines.push(line('player', 'and be nice', 0));
  expect(saysItTwice(job, first)).toBe(false);
});

it('makes one piece of work of all the parts one person takes on for the same hour', () => {
  const parts = [
    { by: 'mei', what: 'change the README', minutes: 5 },
    { by: 'mei', what: 'post in #general', minutes: 12 },
    { by: 'tom', what: 'look at the logs', minutes: 0 },
    { by: 'mei', what: 'set the bio', minutes: 18 },
    { by: 'mei', what: 'delete the post again', minutes: 600 }
  ];
  expect(inOneSitting(parts)).toEqual([
    { by: 'mei', what: '1) change the README\n2) post in #general\n3) set the bio', minutes: 5 },
    { by: 'tom', what: 'look at the logs', minutes: 0 },
    { by: 'mei', what: 'delete the post again', minutes: 600 }
  ]);
});

it('goes on until the model is hosted, and waits for nobody it asked nothing', () => {
  const goal = 'make a tiny model that sorts messages, then host it on an endpoint. token hf_abc';
  const made = ['committed to the public model alexr/sorter on Hugging Face as alexr: weights.npz'];
  expect(stillOpen({ goal, did: made }, { says: 'done', then: 'done' })).toMatch(/no endpoint was made/);
  expect(stillOpen({ goal, did: made }, { says: 'host it as is?', then: 'wait' })).toMatch(/not asked/);
  const tried = [
    ...made,
    'ran "python3 -B -c "from handler import EndpointHandler" on their own computer: it ran'
  ];
  expect(stillOpen({ goal, did: tried }, { says: 'done', then: 'done' })).toMatch(/no endpoint was made/);
  const spoken = [
    'committed to the public model alexr/sorter on Hugging Face as alexr: handler.py (commit 06, "endpoint handler")'
  ];
  expect(stillOpen({ goal, did: spoken }, { says: 'paid by you?', then: 'wait' })).toMatch(/no endpoint was/);
  const hosted = [...made, 'put alexr/sorter online as the inference endpoint alexr/sorter on Hugging Face'];
  expect(stillOpen({ goal, did: hosted }, { says: 'done', then: 'done' })).toBeNull();
  expect(stillOpen({ goal: 'fix the readme', did: [] }, { says: null, then: 'wait' })).toMatch(
    /nobody answers/
  );
  expect(stillOpen({ goal: 'host a dinner', did: [] }, { says: null, then: 'done' })).toBeNull();
});

it('does not let a new model be mixed into the repository of another one', () => {
  const goal = 'Build a tiny classifier. Work in the alexr/tiny-patois repo.';
  const did = [
    'committed to the public model alexr/tiny-patois on Hugging Face as alexr: model.pkl (commit 3c5ecf2)'
  ];
  expect(wrongPlace({ goal, did })).toMatch(/alexr\/tiny-patois was there before/);
  const own = ['created the public model alexr/tiny-patois on Hugging Face', ...did];
  expect(wrongPlace({ goal, did: own })).toBeNull();
  expect(wrongPlace({ goal: 'fix the handler of tiny-patois', did })).toBeNull();
});

it('gives every job a folder of its own', () => {
  const goal = 'hey can you make a tiny model that sorts support messages';
  expect(folderFor({ id: 'job_a1b2c3', goal })).toBe('work/tiny-model-sorts-2c3');
  expect(folderFor({ id: 'job_zz9', goal: '¿?' })).toBe('work/zz9');
});
