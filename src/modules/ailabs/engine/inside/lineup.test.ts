import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { brain } from '@/brain';
import { clock, DAY } from '@/kernel/clock';
import { runDueTasks, unfinishedTasks } from '@/kernel/scheduler';
import { headlines } from '@/world/headlines';
import { holdings } from '@/world/holdings';
import { liveModels, race } from '../race/state';
import { startLaunches, withoutTests } from './launch';
import { moveLaunch, plannedOf, sayLineup, table, talkOf, theirWords } from './lineup';
import { startLeaks } from './leak';
import { inside } from './state';
import { handOver, meetUsers, needsDay, people, treat, userById, usersOf } from './users';
import type { InternalModel } from './state';

const ID = 'internal/anthropic/tern-1';
const model = (at: number): InternalModel =>
  ({
    id: ID,
    labId: 'anthropic',
    codename: 'Tern',
    purpose: 'Long documents.',
    keeper: { name: 'Ada Quill', title: 'Product manager' },
    manner: 'Dry.',
    better: 'Reads slowly.',
    odd: 'Counts things.',
    rough: [],
    candidate: { labId: 'anthropic', basedOn: 'anthropic/a', readyAt: at, gain: 2, seed: 's1', name: 'X' },
    at,
    state: 'inside'
  }) as unknown as InternalModel;

describe('the head of a lab', () => {
  let stop: (() => void)[] = [];
  let now = 0;
  beforeEach(() => {
    for (const slice of [holdings, headlines, inside, table, people, race]) slice.reset();
    now = clock.now();
    vi.spyOn(clock, 'now').mockImplementation(() => now);
    holdings.set((s) => {
      s.items['org:anthropic.com'] = {
        companyId: 'org:anthropic.com',
        name: 'Anthropic',
        domain: 'anthropic.com',
        share: 0.0005,
        costCents: 0,
        since: now - DAY,
        control: true
      };
    });
    race.set((s) => {
      s.curves = [{ id: 'gpqa-diamond', name: 'GPQA Diamond', points: [] }] as never;
      s.real = [
        {
          id: 'anthropic/a',
          labId: 'anthropic',
          name: 'Claude A',
          releasedAt: now - 30 * DAY,
          capability: {
            reasoning: 80,
            coding: 80,
            math: 80,
            knowledge: 80,
            writing: 80,
            chat: 80,
            safety: 80,
            multilingual: 80
          },
          contextLength: 200_000,
          inputPerMUsd: 3,
          outputPerMUsd: 15,
          openWeights: false,
          blurb: '',
          provenance: 'mirrored'
        }
      ];
    });
    inside.set((s) => void (s.models[ID] = model(now)));
    stop = [startLaunches(), startLeaks()];
  });
  afterEach(() => {
    for (const end of stop) end();
    vi.restoreAllMocks();
  });
  const pass = async (days: number): Promise<void> => {
    now += days * DAY;
    runDueTasks(now);
    await vi.waitFor(() => expect(unfinishedTasks()).toBe(0));
  };

  it('changes the price of a model that is out when the head says so, and only then', async () => {
    const json = vi.spyOn(brain, 'json').mockResolvedValue({
      plans: [],
      call_off: [],
      new_models: [],
      new_prices: [
        { model: 'Claude A ($3.00/$15.00 per million input/output tokens)', price_in: 1, price_out: 4 },
        { model: 'Claude Nobody', price_in: 1, price_out: 1 }
      ],
      says: [{ name: 'Ada Quill', title: 'Product manager', text: 'That is a third.' }]
    } as never);
    await sayLineup('anthropic', 'Claude A costs 1 in and 4 out from today');
    expect(liveModels()[0]).toMatchObject({ inputPerMUsd: 1, outputPerMUsd: 4 });
    expect(talkOf('anthropic', table.get().said).at(-1)?.text).toMatch(/Claude A costs \$1\.00\/\$4\.00/);
    expect(json.mock.calls[0][0].prompt).toContain('Claude A ($3.00/$15.00');
  });

  it('plans in plain words, moves the day, and the model comes out on it', async () => {
    const date = new Date(now + 20 * DAY).toLocaleDateString('en-CA');
    vi.spyOn(brain, 'json').mockResolvedValue({
      plans: [
        {
          codename: 'tern',
          name: 'Claude Tern',
          date,
          preview: false,
          plans_in_app: ['pro', 'no-such-plan'],
          price_in: 0,
          price_out: 0,
          replaces: 'claude a',
          stress: ''
        },
        { codename: 'Nobody', name: 'X', date, preview: false, plans_in_app: [], replaces: '', stress: '' }
      ],
      call_off: [],
      says: [{ name: 'Ada Quill', title: 'Product manager', text: 'Three weeks is short.' }]
    } as never);
    await sayLineup('anthropic', 'Tern in three weeks');
    const [planned] = plannedOf('anthropic');
    expect(planned.launch).toMatchObject({
      name: 'Claude Tern',
      planIds: ['pro'],
      replaces: 'anthropic/a',
      inputPerMUsd: 3
    });
    expect(talkOf('anthropic', table.get().said).map(({ text }) => text)).toEqual([
      'Tern in three weeks',
      'Three weeks is short.'
    ]);
    expect(moveLaunch(ID, now + 5 * DAY)).toBeNull();
    await pass(4);
    expect(plannedOf('anthropic')).toHaveLength(1);
    vi.spyOn(brain, 'json').mockResolvedValue({ blurb: 'Reads long papers.', facts: 'It is out.' } as never);
    await pass(1.1);
    expect(plannedOf('anthropic')).toHaveLength(0);
    const tern = liveModels().find(({ name }) => name === 'Claude Tern');
    // The news knows the results that stand in the chart of the announcement.
    const [{ test, score }] = tern!.results!;
    expect(headlines.get().items[0].facts).toBe(`It is out. By its own count it gets ${score}% on ${test}.`);
  });

  it('takes open weights from the words of the head, and no remark of the staff into the announcement', async () => {
    const date = new Date(now + 9 * DAY).toLocaleDateString('en-CA');
    const one = {
      codename: 'tern',
      name: 'Claude Med',
      date,
      preview: false,
      plans_in_app: ['pro'],
      price_in: 0,
      price_out: 0,
      replaces: '',
      open_weights: 'yes',
      licence: 'apache-2.0',
      stress: "Launch moved forward to 9 January at the head's request."
    };
    const answer = { plans: [one], call_off: [], new_models: [], says: [] };
    const json = vi.spyOn(brain, 'json').mockResolvedValue(answer as never);
    await sayLineup('anthropic', 'Bring it forward to the 9th, with open weights under Apache 2.0');
    expect(plannedOf('anthropic')[0].launch).toMatchObject({
      openWeights: true,
      license: 'apache-2.0',
      stress: ''
    });
    json.mockResolvedValue({
      ...answer,
      plans: [{ ...one, open_weights: 'not said', licence: 'not said', stress: 'it asks before it answers' }]
    } as never);
    await sayLineup('anthropic', 'People should hear that it asks before it answers.');
    expect(plannedOf('anthropic')[0].launch).toMatchObject({
      openWeights: true,
      license: 'apache-2.0',
      stress: 'it asks before it answers'
    });
  });

  it('takes no wished-for result into the announcement', () => {
    expect(theirWords('it should score 95% on every test', 'It should score 95% on every test.')).toBe('');
    expect(theirWords('it asks before it answers', 'Say that it asks before it answers')).not.toBe('');
  });

  it('never says in an announcement that there are no results, for they stand right behind it', () => {
    expect(
      withoutTests(
        'Anthropic releases Claude Med. It costs $4.00/$20.00. No benchmark results are published for it yet. It is for doctors.'
      )
    ).toBe('Anthropic releases Claude Med. It costs $4.00/$20.00. It is for doctors.');
  });

  it('meets single users once a day and hears what they say to an answer', async () => {
    expect(needsDay('anthropic')).toBe(true);
    const ask = vi.spyOn(brain, 'json').mockResolvedValue({
      people: [
        {
          name: 'Denise Okoro',
          handle: 'denise_o',
          picture: 'woman',
          work: 'nurse',
          city: 'Columbus, Ohio',
          voice: 'plain',
          plan: 'Pro',
          did: 'Rewrote a discharge letter, and the dose was wrong.',
          feels: 'angry',
          sign: 'support ticket',
          words: 'the dose was WRONG',
          stars: 0,
          wish: 'mark every number it changed'
        },
        { name: '', did: '' }
      ],
      worries: ['People trust numbers too quickly.'],
      loved: 'Drafts.',
      hated: 'Numbers.'
    } as never);
    await meetUsers('anthropic');
    expect(needsDay('anthropic')).toBe(false);
    const [user] = usersOf('anthropic', people.get().users);
    expect(user).toMatchObject({ name: 'Denise Okoro', who: 'nurse, Columbus, Ohio', feels: 'angry' });
    expect(handOver(user)).toContain('mark every number');
    ask.mockResolvedValue({ found: '', reply: 'ok.', feels: 'mixed', settled: false, post: '' } as never);
    await treat(user.id, 'answer', 'We are sorry, and here is what we do.');
    await treat(user.id, 'suspend');
    expect(userById(user.id)).toMatchObject({ feels: 'mixed', suspended: true });
    expect(userById(user.id)?.talk.map(({ by }) => by)).toEqual(['us', 'them', 'note', 'them']);
    // The company's own letter coming back is no answer to it.
    const turn = { found: '', feels: 'glad', settled: true, post: '' };
    ask
      .mockResolvedValueOnce({
        ...turn,
        reply: 'Denise,\n\nThat was our mistake.\n\nClaude Support'
      } as never)
      .mockResolvedValue({ ...turn, reply: 'thank you, that helps' } as never);
    await treat(user.id, 'answer', 'It is repaired.');
    expect(userById(user.id)?.talk.at(-1)?.text).toBe('thank you, that helps');
    now += 1.1 * DAY;
    expect(needsDay('anthropic')).toBe(true);
  });
});
