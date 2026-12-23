import { beforeEach, expect, it } from 'vitest';
import { clock } from '@/kernel/clock';
import { deputyFor } from '@/world/helper';
import { goodLimits } from './limits';
import { changePilot, autopilot } from './state';
import { startPilot, stopPilot } from './stop';
import { coversTalk, startTalks } from './talks';
import type { Talk } from '@/world/helper';

const talk = (more: Partial<Talk> = {}): Talk => ({
  app: 'gmail',
  ref: 't1',
  with: 'Dana',
  actorId: 'dana',
  lines: [{ mine: false, text: 'Friday?', at: clock.now() }],
  stamp: 'm1',
  place: 'An email.',
  ...more
});

beforeEach(() => autopilot.reset());

it('answers what it covers as long as it is on, so that "Answer for me" keeps still', () => {
  const stops = startTalks();
  expect(deputyFor(talk())).toBeUndefined();
  startPilot('acme', 'Acme', { ...goodLimits(100_000_00), aim: '' });
  expect(deputyFor(talk())?.name).toBe('Acme');
  expect(deputyFor(talk())?.path).toContain('acme');
  expect(coversTalk(talk({ companyId: 'other' }))).toBeUndefined();
  expect(coversTalk(talk({ ref: 'draft:1' }))).toBeUndefined();
  changePilot('acme', (p) => void (p.areas.mail = 'off'));
  expect(coversTalk(talk())).toBeUndefined();
  expect(coversTalk(talk({ app: 'console', companyId: 'acme' }))).toBeTruthy();
  changePilot('acme', (p) => {
    p.areas.mail = 'alone';
    p.mine = [{ id: 'dana', label: 'Dana' }];
  });
  expect(coversTalk(talk())).toBeUndefined();
  expect(coversTalk(talk({ actorId: 'lee' }))).toBeTruthy();
  stopPilot('acme');
  expect(deputyFor(talk({ actorId: 'lee' }))).toBeUndefined();
  stops.forEach((stop) => stop());
});
