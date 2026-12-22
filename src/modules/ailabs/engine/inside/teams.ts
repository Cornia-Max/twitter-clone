import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { newId } from '@/kernel/ids';
import { clock, DAY } from '@/kernel/clock';
import { recall } from '@/world/journal';
import { labEntry } from '../race/labs';
import { liveModels, modelById } from '../race/state';
import { once } from './cast';
import { chairOf } from './lab';
import { colleague, staffLines } from './staff';
import { editInternal, internalById } from './state';

const SYSTEM = `Several people of an AI lab say what they think of a model of theirs that is not released yet, to the head of the company, who will decide about it. The lab's inside is invented for a game: nobody here is a real person, and nothing refers to real projects, plans or rumours.
You get the model, the people who work there and what they remember. Each speaks for their own job and from their own experience with it, in spoken words, one or two sentences, with something concrete that happened to them or to somebody they let try it. They disagree with each other. Somebody is for it, somebody is against letting it out now and means it, somebody uses it every day and would miss it.
Among them are, each once: safety, legal or policy, product, support, and one or two who simply work with it daily (a colleague from sales, a writer, somebody at the front desk). Take people from <staff> where the job fits, otherwise invent somebody from further down.
Concerns about safety stay general: say what kind of worry it is and what it would need, never a method, a prompt, an example of misuse or a dangerous detail. No scores, no percentages, nothing about how the model was made.
A weak model gets lukewarm words. Nobody praises for the sake of it, nobody flatters the boss.
open: what is not settled yet before it could go out, each as a short question somebody has to answer.`;

const Said = z.object({
  voices: z
    .array(
      z.object({
        name: z.string(),
        title: z.string(),
        team: z.string().describe('Safety, Legal, Product, Support, or where they work'),
        stance: z.enum(['for', 'against', 'torn']).describe('about letting it out now'),
        text: z.string().describe('one or two sentences')
      })
    )
    .describe('5 or 6'),
  open: z.array(z.string()).describe('2 to 4 questions, at most 16 words each')
});

export const teamsKey = (id: string): string => `teams:${id}`;

/** Collects what the teams think of a model. Kept, so that they do not change their minds with every look. */
export const askTeams = (id: string): Promise<void> =>
  once(teamsKey(id), async () => {
    const model = internalById(id);
    const chair = model && chairOf(model.labId);
    const entry = model && labEntry(model.labId);
    if (!model || !chair || !entry) return;
    const base = modelById(model.candidate.basedOn);
    const newest = liveModels().find(({ labId }) => labId === model.labId);
    const known = recall({ actorId: chair.companyId, about: `${model.codename} release model`, limit: 6 });
    const { voices, open } = await brain.json({
      task: 'ailabs.inside.teams',
      lane: 'live',
      system: SYSTEM,
      prompt: [
        `<company>${entry.name}</company>`,
        `<staff>\n${staffLines(model.labId, true) || 'Not known by name yet: invent all of them.'}\n</staff>`,
        `<model>\nThe staff call it ${oneLine(model.codename)}. ${oneLine(model.purpose)}\nBuilt on ${oneLine(base?.name ?? 'an older model')}. ${model.candidate.gain < 0.8 ? 'It is hardly better than that one.' : model.candidate.gain < 2.5 ? 'It is a little better than that one.' : model.candidate.gain < 5 ? 'It is clearly better than that one.' : 'It is far better than anybody expected.'}\nLooked after by ${oneLine(model.keeper.name)}, ${oneLine(model.keeper.title)}.\nHow it talks: ${oneLine(model.manner)}\nBetter: ${oneLine(model.better)}\nOdd: ${oneLine(model.odd)}\nRough edges: ${model.rough.map(oneLine).join(' / ')}\n${model.candidate.readyAt > clock.now() + 2 * DAY ? `The teams want until ${new Date(model.candidate.readyAt).toDateString()} to finish it.` : 'It is finished.'}\n</model>`,
        newest &&
          `<last_release>${oneLine(newest.name)}, ${new Date(newest.releasedAt).toDateString()}</last_release>`,
        known.length && `<what_happened_here>\n${known.join('\n')}\n</what_happened_here>`
      ]
        .filter(Boolean)
        .join('\n\n'),
      schema: Said,
      maxTokens: 1800
    });
    const clean = voices
      .filter(({ text }) => text.trim())
      .slice(0, 7)
      .map(({ name, title, team, stance, text }) => ({
        id: newId('voice'),
        who: colleague(model.labId, name, title),
        team: oneLine(team).slice(0, 40),
        stance,
        text: oneLine(text).slice(0, 420)
      }));
    if (!clean.length) throw new BrainError('bad_output', 'Nobody said anything.');
    editInternal(id, (draft) => {
      draft.voices = clean;
      draft.open = open
        .map((line) => oneLine(line).slice(0, 160))
        .filter(Boolean)
        .slice(0, 4);
    });
  });
