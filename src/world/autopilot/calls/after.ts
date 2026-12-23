import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { inHomeTime } from '@/world/brief';
import { notify } from '@/world/comms';
import { mask } from '@/world/hands/doors';
import { getPlayer, playerName } from '@/world/player';
import { createAsk } from '../asks';
import { costOf, givesAway, judge, KINDS, promiseOf } from '../limits';
import { arrived, plan, write } from '../look';
import { matters } from '../registry';
import { autopilot, changeLine, changePilot, pilotOf, usedToday } from '../state';
import { matterText } from '../think';
import { neutral } from './neutral';
import { botName, changeTalk, phoneTalks, talkOf } from './state';
import { inDigits } from './sums';
import { answerBy, forgetLine, lineText, saidText } from './words';
import type { Id } from '@/contracts/common';
import type { Act, Input, LogLine, Matter, Pilot } from '../types';
import type { PhoneTalk, Said } from './state';
import type { Line } from './words';

/*
 * The line is dead. One question reads the whole talk: what came of it for the log, what has to be done now so that every
 * promise is kept, and what the player has to decide.
 */

const SYSTEM = `You are the assistant of one person, an AI, and have just hung up the phone. You had the call in their place. From what was really said you write down what came of it, and choose what has to be done now so that everything you promised on the phone happens. You have <matter> blocks with acts: the first one is the call itself, the others are open things with the same people.

- Only what was said counts. An offer nobody accepted is not agreed. A number the other side named is their number, not a deal.
- What you promised is done: a date goes into the calendar, a mail that was promised is written, a bill you said you would pay is paid, an open matter that was settled on the phone is answered with what was agreed. What the other side promised to send is only noted. Nothing is done that was not said. Often nothing has to be done.
- Only this call. Other calls and offers you know of have their own place: they are never in "why", "open" or "ask" here, and nobody is told on the phone what belongs to somebody else.
- What the person has to decide goes into "ask", once, with the words you will say when you ring back with a yes. Never two questions, and none when you decided it yourself on the line. A yes is always to the best offer they made in the call, not to their first one.
- Mails: as the assistant of the person, short, plain, the agreed facts with their numbers and dates, no gaps in square brackets, nothing that was not said.

title: who, and what about, 3 to 8 words ("Spheron: price for 64 GPUs").
wanted: what they wanted, or what you wanted from them, one short sentence.
result: 2 to 7 words that say how it ended ("Agreed on $2.10 an hour", "Said no", "Took a message").
why: one or two plain sentences to the person, whom you call "you": what was agreed or not, and why. As a colleague tells it. After a call of the police, a court or an authority: who, about what, until when, and the number to ring back in digits. No ids, no field names.
open: what is still open, each in a few words, with who and until when. Usually none or one.
In title, result, why, open and because you speak to the person: "I" is you, "you" is the person. Never "the assistant", never their name, never "he" or "she" for them: "She wants to know whether you are coming", not "whether Alex is coming".
matters_much: true when the person should hear of it today: a date, money, a deadline, trouble, a message from somebody they know.
costs_usd, comes_in: what the talk binds the company to in all, in dollars; 0 when nothing was agreed.
acts: matter and act as given; text, usd and pick where the act needs them.
ask: null, or because (why they have to decide it, one sentence), yes (2 to 4 words for the button: what YOU do when they tap it, never something they would have to do themselves), says_yes (word for word what you tell the other side when you ring them back with a yes, spoken to them), no, says_no (the same for a no).
kind: as for any matter: ownership, loan, rights, guilt, dismissal, closing, deleting, police_or_court, press, private, unlawful, trick, otherwise routine.`;

const After = z.object({
  title: z.string(),
  wanted: z.string(),
  result: z.string(),
  why: z.string(),
  open: z.array(z.string()),
  matters_much: z.boolean(),
  kind: z.enum(KINDS),
  costs_usd: z.number(),
  comes_in: z.boolean(),
  acts: z.array(
    z.object({
      matter: z.string(),
      act: z.string(),
      text: z.string().nullable(),
      usd: z.number().nullable(),
      pick: z.string().nullable()
    })
  ),
  ask: z
    .object({
      because: z.string(),
      yes: z.string(),
      says_yes: z.string(),
      no: z.string(),
      says_no: z.string()
    })
    .nullable()
});

/** While days pass in seconds nobody talks for minutes: the whole call is thought of at once. */
const WHOLE = `
This call has not been held yet. Days are passing quickly, so you write it as it would have gone, both sides, and then what came of it. <their_side> is what the one on the other end knows and wants: they follow it, you do not know it and only learn what they say. You are "bot": the assistant, which says at the start that it is one, comes to the point, haggles, keeps every limit in <limits> and leaves to the person what is theirs. "them" speaks like a real person on the phone. 6 to 14 turns, one or two short sentences each, sums with digits.`;
const Whole = After.extend({
  lines: z.array(z.object({ by: z.enum(['them', 'bot']), text: z.string() }))
});

export const callMatterId = (id: Id): Id => `call:${id}`;
/** Where the talk can be read. */
export const talkPath = ({ number, id }: Pick<PhoneTalk, 'number' | 'id'>): string =>
  `/history/${encodeURIComponent(number)}?call=${id}`;

const lengthOf = (seconds: number): string =>
  seconds < 60 ? `${seconds} sec` : `${Math.round(seconds / 60)} min`;

/** The line of the log. The one that made it ring them says what came of it instead of a second one. */
export function noteCall(
  pilot: Pilot,
  talk: PhoneTalk,
  d: {
    title: string;
    what: string;
    why: string;
    note?: string;
    status?: LogLine['status'];
    promised?: number;
  }
): LogLine {
  const place = { app: 'phone', path: talkPath(talk) };
  const from =
    talk.matter &&
    autopilot
      .get()
      .log.find((l) => l.matter === talk.matter && l.act === 'ring' && l.companyId === pilot.companyId);
  const note = [talk.seconds > 0 && `On the phone for ${lengthOf(talk.seconds)}`, d.note]
    .filter(Boolean)
    .join('. ');
  const more = {
    status: d.status ?? ('done' as const),
    doneAt: clock.now(),
    ...(note && { note }),
    ...(d.promised && { promised: d.promised }),
    ...(talk.tookOver && { approved: true }),
    ...place
  };
  if (from) {
    changeLine(from.id, { ...more, title: d.title, what: d.what, why: d.why });
    return { ...from, ...more };
  }
  return write(
    pilot,
    {
      id: callMatterId(talk.id),
      area: 'mail',
      title: d.title,
      stamp: talk.id,
      actorId: talk.actorId,
      ...place
    },
    { label: d.what, why: d.why, act: { id: 'call' } },
    { ...more, input: {}, cents: 0 }
  );
}

/** The number somebody asked to be rung back on, in the way the phone writes it: the player needs it in the word about the call. */
export function numberLeft(lines: Said[]): string | undefined {
  const told = inDigits(lines.flatMap(({ by, text }) => (by === 'them' ? [text] : [])).join('\n'));
  return told
    .match(/\+?\d{0,2}[ -]?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b/g)
    ?.at(-1)
    ?.trim();
}

export function tellCall(talk: PhoneTalk, title: string, body: string, loud = false): void {
  notify({
    appId: 'phone',
    title,
    body,
    path: talkPath(talk),
    group: `autopilot:call:${talk.id}`,
    silent: !loud
  });
}

/** Reads the talk, writes it down and starts what follows from it. False: try again later. */
export async function settleCall(
  id: Id,
  line: Line,
  own: Matter,
  /** The call was not held, only thought of. `side` is what they know, `held` gets what was said. */
  whole?: { side: string[]; held: (lines: Said[], seconds: number) => void }
): Promise<boolean> {
  let talk = talkOf(id);
  const pilot = talk && pilotOf(talk.companyId);
  if (!talk || talk.state === 'done') return true;
  const { companyId, run, actorId } = talk;
  const stillOn = (): boolean => {
    const now = pilotOf(companyId);
    return !!now?.on && now.run === run;
  };
  if (!pilot || !stillOn()) {
    changeTalk(id, { state: 'done' });
    forgetLine(id);
    return true;
  }
  const others = (await matters(pilot)).filter(
    (m) => actorId && m.actorId === actorId && m.id !== own.id && m.acts.length
  );
  const all = [own, ...others.slice(0, 5)];
  const keys = new Map(all.map((m, i) => [`m${i + 1}`, m]));
  let said: z.infer<typeof After>;
  const question = {
    task: 'autopilot.call.after',
    lane: 'react',
    maxTokens: whole ? 2600 : 1500,
    system: whole ? SYSTEM + WHOLE : SYSTEM
  } as const;
  try {
    const request = {
      ...question,
      prompt: mask(
        [
          lineText(pilot, line, talk.lines),
          ...[...keys].map(([key, m]) => matterText(m, key)),
          `<call>\n${talk.direction === 'in' ? `${talk.who} rang.` : `You rang ${talk.who}.`}${talk.goal ? ` Why: ${talk.goal}` : ''}${line.as ? ` On the line: ${line.as}.` : ''} It ended ${inHomeTime(clock.now(), { weekday: 'long', hour: 'numeric', minute: '2-digit' })}.${talk.tookOver ? ` ${playerName()} took the call over in the middle ("${playerName()}:" below) and finished it: what they said there is their own decision, no limit counts for it, and nothing is asked again. You write it like that: "You took over and ...".` : ''}\n</call>`,
          line.records &&
            `<records_were_right>\nThey asked whether a payment was made here, and it stands in <records>: ${playerName()} entered and sent it on this phone, so a yes was the plain truth, no decision of yours and no mistake. There is nothing to correct, nothing to ask and nothing to be sorry for: "ask" is null. ${own.acts.some((a) => a.id === 'confirm') ? `They keep it on hold because they want to hear it from ${playerName()}, that is their rule: ${playerName()} finds the question under "It asks you" and answers it with one tap. "open" and "why" say it like that, and nobody has to ring the bank.` : 'They have let it go, so it is settled: "open" is empty, and "why" says that they asked, that it stands in the bank app and that the money goes out.'}\n</records_were_right>`,
          talk.pending?.length
            ? `<for_the_person_to_decide>\n${talk.pending.map(oneLine).join('\n')}\n</for_the_person_to_decide>`
            : '',
          whole && line.moment,
          whole
            ? `<their_side>\n${whole.side.join('\n')}\n</their_side>`
            : `<said>\n${saidText(talk.lines, talk.who)}\n(The line is dead.)\n</said>`,
          whole ? 'How does the call go, and what comes of it?' : 'What came of it, and what is done now?'
        ]
          .filter(Boolean)
          .join('\n')
      )
    };
    if (whole) {
      const call = await brain.json({ ...request, schema: Whole });
      said = call;
      if (!stillOn()) return true;
      const lines = call.lines
        .filter(({ text }) => text.trim())
        .map(({ by, text }) => ({ by, text: neutral(text) }));
      const seconds = Math.round(lines.reduce((sum, { text }) => sum + 2 + text.length / 14, 0));
      whole.held(lines, seconds);
      talk = { ...talk, lines, seconds };
      changeTalk(id, { lines, seconds });
    } else said = await brain.json({ ...request, schema: After });
  } catch (error) {
    if (!(error instanceof BrainError) || error.problem !== 'refused') throw error;
    changeTalk(id, { state: 'done' });
    noteCall(pilot, talk, { title: talk.who, what: 'Had a call', why: 'What was said is in the call.' });
    return true;
  }
  if (!stillOn() || talkOf(id)?.state === 'done') return true;
  forgetLine(id);
  const result = said.result.trim() || 'Had a call';
  const open = said.open.map((one) => one.trim()).filter(Boolean);
  const binds = {
    matter: { ...own, theirs: '' },
    act: { id: 'said', area: 'mail' as const, says: true },
    input: {},
    // Saying that a payment was one's own binds to nothing new.
    costsUsd: line.records ? 0 : Math.max(0, said.costs_usd),
    comesIn: said.comes_in
  };
  changeTalk(id, {
    state: 'done',
    title: said.title.trim(),
    wanted: said.wanted.trim(),
    result,
    ...(open.length && { open })
  });
  const kept = talkOf(id) ?? talk;
  const back = said.kind === 'police_or_court' ? numberLeft(kept.lines) : undefined;
  const why = [said.why.trim(), back && !said.why.includes(back) && `The number they left: ${back}.`]
    .filter(Boolean)
    .join(' ');
  const titled = { ...own, title: said.title.trim() || own.title };
  let spent = usedToday(pilot.companyId);
  // It has been looked at, also when a question about it stays open.
  changePilot(pilot.companyId, (p) => void (p.handled[own.id] = own.stamp));
  noteCall(pilot, kept, {
    title: said.title.trim() || talk.who,
    what: result,
    why,
    note: open.length ? `Still open: ${open.join('; ')}` : undefined,
    promised: promiseOf(binds)
  });

  /* What was promised is done by the same acts as in writing, each within the limits. */
  const undone: string[] = [];
  const steps = new Map<Matter, { act: Act; input: Input; cents: number }[]>();
  for (const one of said.acts.slice(0, line.records ? 0 : 6)) {
    const matter = keys.get(one.matter.trim());
    const act = matter?.acts.find((a) => a.id === one.act.trim());
    if (!matter || !act || act.id === 'ring') continue;
    const raw: Input = {
      text: one.text?.trim() || undefined,
      cents: one.usd && one.usd > 0 ? Math.round(one.usd * 100) : undefined,
      pick: one.pick?.trim() || undefined
    };
    const facts = `${matterText(matter, '')}\n${inDigits(talk.lines.map(({ text }) => text).join('\n'))}`;
    const input = act.fit?.(raw, facts) ?? raw;
    // What they said themselves on the phone needs no leave of the limits to be put on paper.
    if (talk.tookOver && matter === own && !givesAway(input.text ?? '')) {
      steps.set(matter, [...(steps.get(matter) ?? []), { act, input, cents: 0 }]);
      continue;
    }
    const verdict = judge(pilot, spent, {
      matter,
      act,
      input,
      kind: said.kind,
      costsUsd: 0,
      comesIn: said.comes_in,
      sure: true
    });
    if (verdict.go !== 'do') {
      if ('because' in verdict) undone.push(verdict.because);
      continue;
    }
    const cents = costOf({ act, input });
    spent += cents;
    steps.set(matter, [...(steps.get(matter) ?? []), { act, input, cents }]);
  }
  for (const [matter, list] of steps) {
    changePilot(pilot.companyId, (p) => void (p.handled[matter.id] = matter.stamp));
    plan(
      pilot,
      matter === own ? titled : matter,
      list.map(({ act, input, cents }) => ({
        d: { label: LABEL[act.id] ?? result, why: `Agreed on the phone with ${talk.who}.`, act },
        input,
        cents,
        wait: act.wait,
        // Asked again before it goes out: a customer's order is no expense then either.
        income: said.comes_in
      })),
      talk.tookOver && matter === own ? { approved: true } : {}
    );
  }

  // It has said that the payment was made here, and they want to hear it from the person: that takes one tap.
  const confirm = line.records && !talk.tookOver && own.acts.find((a) => a.id === 'confirm');
  if (confirm && pilot.accept)
    plan(pilot, own, [
      {
        d: {
          label: 'Confirmed the payment',
          why: 'It stands in your bank app, you sent it yourself.',
          act: confirm
        },
        input: {},
        cents: 0
      }
    ]);
  else if (confirm) {
    const because = `${talk.who} wants to hear the yes from you.`;
    changeTalk(id, { pending: [because] });
    createAsk(pilot, titled, {
      because,
      why: said.why.trim(),
      cents: 0,
      would: { label: 'Yes, I sent it', acts: [{ act: 'confirm', input: {} }] }
    });
  }
  const law = said.kind === 'police_or_court';
  const pending = talk.pending?.[0];
  // Whether and how they answer the police is nothing a tap decides: they get the number and the loud word below.
  if (
    said.ask &&
    !law &&
    !line.records &&
    (pending || said.ask.because) &&
    !talk.message &&
    !talk.tookOver &&
    !pilot.accept
  )
    createAsk(
      pilot,
      {
        ...titled,
        theirs: said.wanted,
        story: `${said.wanted} ${said.why}`,
        dueAt: answerBy() + 2 * 60 * MINUTE
      },
      {
        because: said.ask.because.trim() || pending!,
        why: said.why.trim(),
        cents: 0,
        held: undefined,
        would: {
          label: said.ask.yes.trim() || 'Say yes',
          acts: [{ act: 'ring', input: { text: said.ask.says_yes.trim() } }]
        },
        careful: said.ask.says_no.trim()
          ? {
              label: said.ask.no.trim() || 'Say no',
              acts: [{ act: 'ring', input: { text: said.ask.says_no.trim() } }]
            }
          : null
      }
    );
  if (law || said.matters_much || talk.message)
    tellCall(
      kept,
      law ? `${talk.who} called: this is for you` : `${botName()}: ${said.title.trim()}`,
      [`${result}.`, why, open.length && `Still open: ${open.join('; ')}.`]
        .filter(Boolean)
        .join(' ')
        .replace(/\.\./g, '.'),
      law || !!talk.message
    );
  if (undone.length)
    changeTalk(id, { open: [...open, ...undone.map((why) => `Not done after the call: ${why}`)] });
  // What was left open with them is looked at in writing from now on.
  arrived(companyId);
  return true;
}

const LABEL: Record<string, string> = {
  date: 'Put it in the calendar',
  mail_them: 'Wrote to them after the call',
  block: 'Blocked the number',
  lawyer: 'Told your lawyer'
};

/** What it knows from the phone, for everything else it decides. */
export function phoneFacts(companyId: Id): string[] {
  const { talks } = phoneTalks.get();
  return talks
    .filter((t) => t.companyId === companyId && t.result && clock.now() - t.at < 14 * DAY)
    .slice(0, 6)
    .map(
      (t) =>
        `On the phone, ${inHomeTime(t.at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}, ${t.title ?? t.who}: ${t.wanted ?? ''} ${t.result}.${t.open?.length ? ` Still open: ${t.open.join('; ')}.` : ''} That was you, for ${getPlayer()?.firstName ?? 'them'}.`
    );
}
