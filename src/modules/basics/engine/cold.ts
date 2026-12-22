import { z } from 'zod';
import { brain, BrainError, brainAvailable } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { noteAbout, rememberActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { receiveSms, sms } from '@/world/comms';
import { localTime } from '@/world/orgs';
import { getPlayer } from '@/world/player';
import { inService, strangerAt } from './directory';
import { numberKey, threadKey } from './numbers';
import type { Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'basics.cold': Record<string, never>;
  }
}

const Cold = z.object({
  how: z.enum(['text', 'call']),
  area: z
    .string()
    .describe('area code the phone shows, three digits: the one of the number itself for people nearby'),
  name: z
    .string()
    .describe('first and last name of who writes or speaks, or of the firm when it is a machine'),
  job: z.string().describe('what they do for a living, for whom, where, 5 to 12 words'),
  voice: z.string().describe('language, slang, spelling and temper of their messages, up to 12 words'),
  sender: z
    .string()
    .describe('who really sends this and what they are after, one or two sentences, concrete'),
  words: z.string().describe('the text exactly as it arrives; for a call the first words after "hello?"'),
  reported: z.boolean().describe('a machine, seller or crook whose number many have already reported as spam')
});
/** What was written ahead by an older version does not say whether the number was reported. */
type Cold = Omit<z.infer<typeof Cold>, 'reported'> & { reported?: boolean };

/** Every number belonged to somebody before, and every number is dialled by machines. */
export const cold = createSlice('basics_cold', () => ({
  /** Written ahead, so that one question to Claude lasts for a couple of weeks. */
  stock: [] as Cold[],
  /** Who had this number before, as far as the messages for them tell. */
  before: '',
  /** What those who wrote are after, by thread. */
  after: {} as Record<string, string>
}));

const SYSTEM = `You write what reaches an ordinary new mobile number from people and machines who do not know whose it is. The owner of the phone is nobody special to them: they never use their name and know nothing about them.
What reaches such a number, among much else:
- Messages for the person who had this number before. The same person every time: their dentist, a cousin, a school, a debt collector, an ex, somebody they owe an answer.
- Messages with one wrong digit in the number: something from the middle of a life: a lift, a shopping list, a rota, a quarrel.
- The scams that are really going around at the moment, in their real wording and with their real small mistakes: parcel, toll, bank, job offer, a friendly stranger who "found you in the contacts", a child with a new number, crypto. They want an answer first ("Reply Y").
- Selling and asking: solar, warranties, a survey, a loan, a recruiter with the wrong profile.
How it reads:
- People write as they do write to somebody they know: short, no introduction, own spelling, often the language or slang of where the number is from. Machines write like machines. Never explain the joke, no placeholders.
- Nobody gives a web address, a payment code or another phone number: whoever wants an answer gets it at the number they write from.
- how: about every third is a call, the rest texts: old people, offices, sellers and whoever misdialled ring; parcels and job offers write.`;

/** Between this long and three times this long passes until the next one. */
const PAUSE = 26 * HOUR;
const plan = (from: Ms = clock.now()): void =>
  void schedule('basics.cold', {}, { at: awake(from + chaos.float(1, 3) * PAUSE), key: 'basics.cold' });

/** Not in the middle of the night. */
function awake(at: Ms): Ms {
  const { hour } = localTime(getPlayer()?.home.timezone ?? 'UTC', at);
  return hour < 8 ? at + (8 - hour) * HOUR + chaos.float(0, 90) * MINUTE : hour >= 21 ? at + 12 * HOUR : at;
}

async function write(): Promise<void> {
  const me = getPlayer();
  if (!me) return;
  const { before } = cold.get();
  const lately = sms
    .get()
    .messages.filter((m) => m.direction === 'in' && cold.get().after[threadKey(m.thread)])
    .slice(-8)
    .map(({ body }) => `- ${body.slice(0, 120)}`);
  const written = await brain.json({
    task: 'phone.cold',
    lane: 'ambient',
    system: SYSTEM,
    prompt: [
      worldBrief(),
      `The number: ${me.phone}, ${me.carrier}. Its owner lives in ${me.home.city}, ${me.home.country}.`,
      before
        ? `The person who had it before: ${before}`
        : 'Nobody knows yet who had the number before: decide that first.',
      lately.length > 0 && `Already arrived; nothing like it again:\n${lately.join('\n')}`,
      'Write six of them for the coming weeks, in the mix a real number gets.'
    ]
      .filter(Boolean)
      .join('\n'),
    schema: z.object({
      before: z.string().describe('the previous owner: name, age, life, one or two sentences'),
      messages: z.array(Cold)
    })
  });
  cold.set((s) => {
    s.before ||= written.before;
    s.stock.push(...written.messages.filter(({ words }) => words.trim() && !/https?:|www\.|\[/i.test(words)));
  });
}

/** One nobody has written from yet, with the area code it is said to have. */
function freshNumber(area: string): string {
  const mine = getPlayer()?.phone ?? '';
  const code = /^[2-9]\d\d$/.test(area) ? area : (/\(?(\d{3})\)?[ -]?555/.exec(mine)?.[1] ?? '212');
  const used = new Set([numberKey(mine), ...sms.get().messages.map(({ thread }) => threadKey(thread))]);
  const free = Array.from(
    { length: 100 },
    (_, i) => `+1 (${code}) 555-01${String(i).padStart(2, '0')}`
  ).filter((number) => inService(number) && !used.has(numberKey(number)));
  return free.length ? chaos.pick(free) : freshNumber(String(200 + chaos.int(0, 700)));
}

async function arrive(waited: Ms): Promise<void> {
  // What would have come long ago has been missed; the next one is on its way.
  if (!getPlayer() || waited > DAY) return plan();
  if (!cold.get().stock.length) {
    if (!brainAvailable('ambient')) return plan();
    try {
      await write();
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      return plan();
    }
  }
  const item = cold.get().stock[0];
  plan();
  if (!item) return;
  cold.set((s) => void s.stock.shift());
  const thread = freshNumber(item.area);
  const actor = rememberActor({
    ...strangerAt(thread),
    name: item.name,
    occupation: item.job,
    voice: item.voice,
    interests: []
  });
  noteAbout(actor.id, `Wrote to a number by mistake or on the off chance. ${item.sender}`);
  const situation = `${item.sender} They have no idea whose number this really is.`;
  if (item.how === 'call')
    return tryService('calls')?.ring({
      actorId: actor.id,
      situation,
      opening: item.words,
      spam: item.reported
    });
  cold.set((s) => {
    s.after[threadKey(thread)] = item.sender;
    const keys = Object.keys(s.after);
    for (const key of keys.slice(0, Math.max(0, keys.length - 60))) delete s.after[key];
  });
  receiveSms({ thread, threadName: thread, body: item.words, actorId: actor.id });
}

/** Why somebody wrote to this number out of nowhere, for when the player answers. */
export const coldReason = (key: string): string | undefined => cold.get().after[key];

export const startCold = (): Unsubscribe => {
  const stop = onTask('basics.cold', (_, { at }) => arrive(clock.now() - at));
  if (!pendingTasks('basics.cold').length) plan();
  return stop;
};
