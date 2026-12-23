import { describe, expect, it } from 'vitest';
import { slices } from '@/kernel/slice';
import { rememberActor } from '../actors';
import { stanceOf } from '../fame';
import { persona } from '../personas';
import { knowingTheName } from './door';
import { step } from './life';
import { openMarks, standMark } from './mark';
import { bondOf, editCamp, fans, moodOf } from './state';
import type { Fame } from '../fame';

const ID = 'org:anthropic.com';
const FAME: Fame = {
  ...{ id: ID, name: 'Anthropic', at: 0, known: 'everybody', names: ['Claude'] },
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

  it('moves nobody by more than one step', () => {
    expect(step('fan', 'left', true)).toBe('hurt');
    expect(step('hurt', 'left', true)).toBe('left');
    expect(step('left', 'fan', false)).toBe('back');
    expect(step(undefined, 'left', true)).toBe('hurt');
    expect(bondOf(ID, 'nobody')).toBeUndefined();
  });
});
