import { describe, expect, it, vi } from 'vitest';
import { brain } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { pendingTasks, schedule } from '@/kernel/scheduler';
import { slices } from '@/kernel/slice';
import { fastForward } from '@/kernel/world';
import { rememberActor } from '../actors';
import { companies } from '../company';
import { employerActor } from '../employers';
import { bondLine, stanceOf } from '../fame';
import { holdings } from '../holdings';
import { persona } from '../personas';
import { seats } from '../seats';
import { secrets } from '../settings';
import { knowingTheName } from './door';
import { spokenByTheName, startFanLife, step } from './life';
import { setBuyers, setRegulars } from './who';
import { openMarks, standMark } from './mark';
import { bondOf, campOf, editCamp, fans, forgetTheIdle, moodOf } from './state';
import { mentions } from './words';
import type { Fame } from '../fame';

const ID = 'org:anthropic.com';
const FAME: Fame = {
  ...{ id: ID, name: 'Anthropic', at: 0, known: 'everybody', names: ['Claude'] },
  // Asked often enough: nobody is asked about it again here.
  ...{ full: true, tries: 3 },
  settled: ['makes the Claude models'],
  fans: ['Claude Code in the terminal'],
  users: ['Hits the limit at the worst time'],
  ...{ rivals: ['Swears by GPT'], critics: ['Too dear'], jokes: [] },
  shares: { fan: 50, user: 25, other: 5, rival: 10, critic: 10 }
};
const begin = (): void => {
  fans.set((s) => void Object.assign(s, { camps: {}, asked: [] }));
  slices.importAll({ ...slices.exportAll(), fame: { byId: { [ID]: { ...FAME, at: Date.now() } } } });
  openMarks(true);
};
const people = Array.from({ length: 60 }, (_, i) => rememberActor(persona(`fans-test:${i}`)));
const fan = people.find((one) => stanceOf(one, FAME) === 'fan')!;

describe('how somebody stands to a name', () => {
  it('is told wherever the name comes up, and nowhere else', () => {
    begin();
    const card = `<person>${fan.name}. ${standMark(fan)}</person>`;
    const chat = knowingTheName({ task: 'discord.talk', prompt: `${card}\nWhat do you do with Claude?` });
    expect(chat.prompt).toContain('How they stand: FAN of Anthropic');
    expect(chat.prompt).toContain('<standing>');
    const other = knowingTheName({ task: 'discord.talk', prompt: `${card}\nWho won last night?` });
    expect(other.prompt).not.toMatch(/⟦|FAN|<standing>/);
  });

  it('is also told in what was said before, when work goes on for many steps', () => {
    begin();
    const card = `<person>${fan.name}. ${standMark(fan)}</person>`;
    const { history, prompt } = knowingTheName({
      task: 'hands.step',
      history: [
        { role: 'user' as const, content: `${card}\nThe goal: a page about Claude.` },
        { role: 'assistant' as const, content: 'Opens the editor.' }
      ],
      prompt: 'The editor is open.'
    });
    expect(history.map(({ content }) => content).join()).toContain('How they stand: FAN of Anthropic');
    expect(JSON.stringify([history, prompt])).not.toContain('⟦');
  });

  it('stays the same person after a price rise, in every channel', () => {
    begin();
    editCamp(ID, (camp) => {
      camp.people[fan.id] = { heart: 'left', since: 0, why: 'the price went up twice', did: [] };
    });
    const { prompt } = knowingTheName({
      task: 'mail.reply',
      prompt: `${standMark(fan)} Anthropic wrote to them.`
    });
    expect(prompt).toContain('has LEFT it');
    expect(prompt).toContain('the price went up twice');
    expect(stanceOf(fan, FAME)).toBe('other');
  });

  it('gives a newspaper what everybody knows', () => {
    begin();
    const { prompt } = knowingTheName({ task: 'press.write', prompt: 'Anthropic brings out a new Claude.' });
    expect(prompt).toContain('is no news and no question');
  });
});

describe('what happens to a name', () => {
  it('fades', () => {
    begin();
    editCamp(ID, (camp) => void camp.moods.push({ at: Date.now(), by: -1, why: 'dearer' }));
    const [today, later] = [moodOf(ID, Date.now()), moodOf(ID, Date.now() + 40 * 86_400_000)];
    expect(today).toBeLessThan(-0.5);
    expect(Math.abs(later)).toBeLessThan(0.1);
  });

  it('moves nobody by more than one step, and nobody without a reason', () => {
    expect(step('fan', 'left', 'fan')).toBe('hurt');
    expect(step('hurt', 'left', 'fan')).toBe('left');
    expect(step('left', 'fan', 'fan')).toBe('back');
    expect(step(undefined, 'left', 'fan')).toBe('hurt');
    expect(step(undefined, 'hurt', 'fan', false)).toBe('fan');
    expect(step('hurt', 'fan', 'fan', false)).toBe('hurt');
    expect(bondOf(ID, 'nobody')).toBeUndefined();
  });

  it('makes no fan of whoever complains or can not stand it', () => {
    expect(step(undefined, 'fan', 'critic')).toBe('closer');
    expect(step(undefined, 'hurt', 'critic')).toBe('same');
    expect(step(undefined, 'closer', 'user')).toBe('same');
    expect(step(undefined, 'same', undefined)).toBe('same');
    // A company that starts out: won by a reason, by nothing else.
    expect(step(undefined, 'fan', undefined)).toBe('fan');
    expect(step(undefined, 'fan', undefined, false)).toBe('same');
    begin();
    const user = people.find((one) => stanceOf(one, FAME) === 'user')!;
    const bond = { since: 0, why: 'the limit in the middle of a draft', did: [] };
    editCamp(ID, (camp) => void (camp.people[user.id] = { ...bond, heart: 'hurt' }));
    expect(stanceOf(user, FAME)).toBe('user');
    expect(bondLine(user, FAME)).toMatch(/^uses Anthropic every day and is HURT by it/);
  });
});

describe('a name in a text', () => {
  it('is a word of its own', () => {
    expect(mentions('research in March', 'Arc')).toBe(false);
    expect(mentions('I love Arc!', 'Arc')).toBe(true);
    expect(mentions('no name', '')).toBe(false);
  });
});

describe('what people do by themselves', () => {
  const lead = (): void => {
    employerActor({ name: 'Anthropic', domain: 'anthropic.com' });
    seats.set(
      (s) =>
        void (s.byId[ID] = {
          ...{ companyId: ID, name: 'Anthropic', domain: 'anthropic.com', title: 'CEO', status: 'active' },
          ...{ since: 0, board: [], goals: [], minutes: [], notes: [], decisions: [], calendar: [] }
        } as never)
    );
    holdings.set(
      (s) =>
        void (s.items[ID] = {
          ...{ companyId: ID, name: 'Anthropic', share: 0, control: true, since: 0 },
          ...{ seat: { title: 'CEO', since: 0 }, domain: 'anthropic.com' }
        } as never)
    );
  };

  it('goes on after days on which nobody could be asked', async () => {
    begin();
    lead();
    secrets.set((s) => void (s.anthropicKey = ''));
    editCamp(ID, (camp) => void (camp.askedAt = clock.now()));
    const stop = startFanLife();
    await fastForward(6 * DAY);
    expect(pendingTasks('fans.look').map(({ payload }) => payload.why)).toEqual(['time']);
    for (const one of stop) one();
  });

  it('asks for every other day of a week that was skipped', async () => {
    begin();
    lead();
    secrets.set((s) => void (s.anthropicKey = 'test'));
    setRegulars(() => people);
    const asked: number[] = [];
    const json = vi.spyOn(brain, 'json').mockImplementation((async () => {
      asked.push(fans.get().camps[ID]?.askedAt ?? 0);
      return { people: {} };
    }) as never);
    const start = clock.now();
    editCamp(ID, (camp) => void (camp.askedAt = start));
    const stop = startFanLife();
    bus.emit('world.skipping', { from: start, to: start + 7 * DAY });
    await fastForward(7 * DAY);
    for (let i = 0; i < 20 && asked.length < 3; i++) await fastForward(1000);
    for (const one of stop) one();
    json.mockRestore();
    secrets.set((s) => void (s.anthropicKey = ''));
    const days = [...asked, campOf(ID)!.askedAt!].map((at) => (at - start) / DAY);
    expect(asked.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < days.length; i++) expect(days[i] - days[i - 1]).toBeGreaterThan(1);
  });

  it('wins people for an own small company by what it did for them, not by what it announces', async () => {
    begin();
    seats.set((s) => void (s.byId = {}));
    secrets.set((s) => void (s.anthropicKey = 'test'));
    const [helped, waiting] = people;
    const firm = {
      id: 'co_tides',
      name: 'Saltwick Tides',
      status: 'incorporated',
      description: 'Tide charts'
    };
    companies.set((s) => void Object.assign(s, { items: { [firm.id]: firm }, currentId: firm.id }));
    setBuyers(() => [helped, waiting].map((person) => ({ person, story: 'Paid $4.00.' })));
    let it_did = '';
    const json = vi.spyOn(brain, 'json').mockImplementation((async ({ prompt }: { prompt: string }) => {
      const who = /(p\d)[^:\n]*: /.exec(prompt.slice(prompt.indexOf(`${helped.name},`) - 12))?.[1];
      const nothing = { where: 'nowhere', subject: '', text: '', hours: 0 };
      return { people: [{ who, it_did, heart: 'fan', ...nothing }] };
    }) as never);
    const stop = startFanLife();
    const ask = async (why: 'time' | 'news', reason: string): Promise<string | undefined> => {
      it_did = reason;
      schedule('fans.look', { nameId: firm.id, why }, { in: 0, key: `test:${reason}` });
      await fastForward(DAY / 4);
      return bondOf(firm.id, helped.id)?.heart;
    };
    expect(await ask('time', `${helped.name.split(' ')[0]} thinks the chart is fine`)).not.toBe('fan');
    expect(await ask('news', 'said sorry to everybody')).not.toBe('fan');
    expect(await ask('time', 'rang the harbour office about two lines that did not match')).toBe('fan');
    expect(bondOf(firm.id, helped.id)?.why).toContain('harbour office');
    expect(bondOf(firm.id, waiting.id)).toBeUndefined();
    for (const one of stop) one();
    json.mockRestore();
    secrets.set((s) => void (s.anthropicKey = ''));
  });

  it('lets nobody speak for the company', () => {
    const names = ['Anthropic', 'Alex Rivera'];
    const by = (who: string, text: string): boolean => spokenByTheName(text, who, names);
    expect(by('Paul Riordan', 'Dear Paul,\n\nThe review is still coming.')).toBe(true);
    expect(by('Trish Morley', 'The free plan stays for now.\n\nThe Anthropic team')).toBe(true);
    expect(by('Satoshi Yamane', 'Thank you for saying it plainly, Satoshi. Pro is back.')).toBe(true);
    expect(by('José Núñez', 'Hi José, we heard you.')).toBe(true);
    expect(by('Paul Riordan', 'Dear Alex, thank you for telling us in advance.\n\nPaul Riordan')).toBe(false);
    expect(by('Paul Riordan', 'My students asked about it twice. Thank you, Paul.')).toBe(false);
    expect(
      by('Alex Webb', 'Dear Alex,\n\nwe share a name, and I wanted to say thank you.\n\nAlex Webb')
    ).toBe(false);
  });

  it('takes back what had hurt somebody together with the reason', async () => {
    begin();
    secrets.set((s) => void (s.anthropicKey = 'test'));
    const raised = 'raised the price without a word';
    editCamp(
      ID,
      (camp) =>
        void (camp.people[fan.id] = {
          heart: 'hurt',
          since: 0,
          why: raised,
          did: [{ at: 0, text: 'That hurts.', where: 'on X' }]
        })
    );
    const json = vi.spyOn(brain, 'json').mockImplementation((async ({ prompt }: { prompt: string }) => {
      const at = prompt.indexOf(`: ${fan.name},`);
      const who = prompt.slice(prompt.lastIndexOf('p', at - 1), at).split(' ')[0];
      const nothing = { where: 'nowhere', subject: '', text: '', hours: 0 };
      return {
        took: { how: 'relieved', what: 'n1' },
        people: [{ who, it_did: '', heart: 'fan', ...nothing }]
      };
    }) as never);
    const stop = startFanLife();
    const posted = 'The old price is back for everybody';
    schedule('fans.look', { nameId: ID, why: 'news', said: posted }, { in: 0, key: 'test:back' });
    await fastForward(DAY / 4);
    expect(bondOf(ID, fan.id)?.heart).toBe('fan');
    expect(bondOf(ID, fan.id)?.why).not.toContain(raised);
    for (const one of stop) one();
    json.mockRestore();
    secrets.set((s) => void (s.anthropicKey = ''));
  });

  it('forgets whoever was written down for doing nothing', () => {
    begin();
    const busy = { heart: 'fan' as const, since: 0, why: 'busy with the game server', did: [] };
    editCamp(ID, (camp) => void (camp.people[fan.id] = busy));
    forgetTheIdle();
    expect(bondOf(ID, fan.id)).toBeUndefined();
  });
});
