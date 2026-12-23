import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { inHomeTime } from '@/world/brief';
import { notify } from '@/world/comms';
import { mask } from '@/world/hands/doors';
import { getPlayer, playerName } from '@/world/player';
import { createAsk } from '../asks';
import { costOf, givesAway, judge, KINDS, promiseOf } from '../limits';
import { arrived, mayIn, plan, write } from '../look';
import { mostMoney, promisesMail, unproven, without } from '../reading';
import { actsBeside, matters } from '../registry';
import { autopilot, changeLine, changePilot, pilotOf, usedToday } from '../state';
import { matterText } from '../think';
import { bare, brief, bySelf, neutral, toYou } from './neutral';
import { agreedWith, botName, changeTalk, phoneTalks, talkOf } from './state';
import { inDigits, spokenDigits } from './sums';
import { readTime } from './when';
import { answerBy, forgetLine, lineText, saidText, widened } from './words';
import type { Id } from '@/contracts/common';
import type { Act, Input, LogLine, Matter, Pilot } from '../types';
import type { PhoneTalk, Said } from './state';
import type { Line } from './words';

/*
 * The line is dead. One question reads the whole talk: what came of it for the log, what has to be done now so that every
 * promise is kept, and what the player has to decide.
 */

const SYSTEM = `You are the assistant of one person, an AI, and have just hung up the phone. You had the call in their place. From what was really said you write down what came of it, and choose what has to be done now so that everything you promised on the phone happens. You have <matter> blocks with acts: the first one is the call itself, the others are open things with the same people.

- Only what was said counts, by whoever said it: what the other side asked for is their wish, never the person's. An offer nobody accepted is not agreed. A number the other side named is their number, not a deal.
- What you promised is done: a date goes into the calendar, a mail that was promised is written, a bill you said you would pay is paid, an open matter that was settled on the phone is answered with what was agreed. What you promised and no act here can do (a parcel, a repair, a visit) goes into "open", so that the person sees to it. What the other side promised to send is only noted. Nothing is done that was not said. Often nothing has to be done. Every act is for something that was really said on this call: a matter that did not come up stays as it is.
- An invoice you promised is written with its own act. Without such an act in the list nobody writes one: then the mail does not say that one comes.
- Only this call. Other calls and offers you know of have their own place: they are never in "why", "open" or "ask" here, and nobody is told on the phone what belongs to somebody else.
- What the person has to decide goes into "ask", once, with the words you will say when you ring back with a yes. Never two questions, and none when you decided it yourself on the line. A yes is always to the best offer they made in the call, not to their first one.
- What <words_of_the_person> say was decided by the person themselves: it is no question any more.
- Mails: as the assistant of the person, short, plain, the agreed facts with their numbers and dates, no gaps in square brackets, nothing that was not said. Nothing is done yet but what stands in what you were given: you will do it, you have not read, checked, found or sent it.

title: who, and what about, 3 to 8 words ("Spheron: price for 64 GPUs").
wanted: what they wanted, or what you wanted from them, one short sentence.
caller: the name the one on the other end gave for themselves on this call ("Nora Beck"), null when they gave none.
result: 2 to 7 words that say how it ended ("Agreed on $2.10 an hour", "Said no", "Took a message").
why: one or two plain sentences to the person, whom you call "you": what was agreed or not, and why. As a colleague tells it. After a call of the police, a court or an authority: who, about what, until when, and the number to ring back in digits. No ids, no field names.
open: what is still open, each in a few words, with who and until when. Usually none or one.
In title, result, why, open and because you speak to the person: "I" is you, "you" is the person. Never "the assistant", never their name, never "he" or "she" for them: "She wants to know whether you are coming", not "whether Alex is coming".
matters_much: true when the person should hear of it today: a date, money, a deadline, trouble, a message from somebody they know.
costs_usd, comes_in: what the talk binds the company to in all, in dollars; 0 when nothing was agreed, when they did not take your yes or hung up on it, and when it still waits for a decision or a paper.
acts: matter and act as given; text, usd and pick where the act needs them. label: 2 to 5 words that say what it does ("Put Thursday in the calendar"). why: half a sentence with what was said on the call that makes it necessary ("They want the price in writing").
ask: null, or because (why they have to decide it, one sentence), usd (what a yes costs in dollars, 0 when nothing), yes (2 to 4 words for the button: what YOU do when they tap it, never something they would have to do themselves: "Buy it for $3,300"), says_yes (word for word what you tell the other side when you ring them back with a yes, spoken to them, with the sum and the date: "Yes, we take the printer for $3,300, please bring it on Friday."), no (2 to 4 words), says_no (the same for a no).
kind: as for any matter: ownership, loan, rights, guilt, dismissal, closing, deleting, police_or_court, press, private, unlawful, trick, otherwise routine.`;

const After = z.object({
  title: z.string(),
  wanted: z.string(),
  caller: z.string().nullable(),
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
      pick: z.string().nullable(),
      label: z.string(),
      why: z.string()
    })
  ),
  ask: z
    .object({
      because: z.string(),
      usd: z.number(),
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

/** What the player has allowed themselves, sum included, is their decision and fills no limit of the day. */
const byTheirWord = ({ orders }: PhoneTalk, promised = 0): boolean =>
  promised > 0 && promised <= Math.max(0, ...(orders ?? []).map((one) => mostMoney(inDigits(one)) * 100));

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
    // One that was thought through while days passed ended when it would have ended.
    doneAt: Math.min(clock.now(), talk.at + talk.seconds * 1000 || clock.now()),
    ...(note && { note }),
    ...(d.promised && { promised: d.promised }),
    ...((talk.tookOver || byTheirWord(talk, d.promised)) && { approved: true }),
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

const FILE =
  /\b(?:case|file|docket|reference|ref|order|invoice|ticket|badge|account|policy|serial)\b[^.\d]{0,24}$/i;
/** The number somebody asked to be rung back on, in the way the phone writes it: the player needs it in the word about the call. */
export function numberLeft(lines: Said[]): string | undefined {
  const told = spokenDigits(lines.flatMap(({ by, text }) => (by === 'them' ? [text] : [])).join('\n'));
  const found = [...told.matchAll(/(?<![$\d.-])(?:\+|\(|\b)\d[\d ().,-]{5,}\d(?![\d:]|,\d{3}\b)/g)].filter(
    ({ 0: one, index }) => {
      const digits = one.replace(/\D/g, '');
      return (
        digits.length >= 7 &&
        digits.length <= 15 &&
        // No date, no sum in thousands, no file number.
        !/^\d{4}-\d{2}-\d{2}/.test(one) &&
        !/^\d{1,3}(?:,\d{3})+$/.test(one) &&
        !FILE.test(told.slice(0, index))
      );
    }
  );
  const last = found.at(-1);
  if (!last) return undefined;
  const digits = last[0].replace(/\D/g, '');
  const number =
    digits.length === 10 && /[a-z]/i.test(told) && /^[2-9]/.test(digits) && !/^\(/.test(last[0])
      ? `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`
      : last[0].replace(/(\d),? +(?=\d)/g, '$1 ').trim();
  const extension = /\b(?:extension|ext\.?|x) ?(\d{1,6})\b/i.exec(told.slice(last.index))?.[1];
  return extension ? `${number}, extension ${extension}` : number;
}

const UNTIL =
  /\b(?:by|until|before|till|no later than) (?:(?:this|next|end of|close of business)(?: on)? )?(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|tomorrow|tonight|today|noon|the (?:end|\d+)|(?:january|february|march|april|may|june|july|august|september|october|november|december) \d+)[^.,;!?\n]{0,28}/i;
/** Until when they want it, in their own words. */
export const untilWhen = (lines: Said[]): string | undefined =>
  lines.flatMap(({ by, text }) => (by === 'them' ? [UNTIL.exec(text)?.[0].trim()] : [])).findLast(Boolean);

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
  const set = talk && pilotOf(talk.companyId);
  if (!talk || talk.state === 'done') return true;
  const orders = talk.orders ?? [];
  // What the player said during the call, or before it, goes further than the limits.
  const pilot = set && widened(mayIn(set, own), orders);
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
  own = { ...own, acts: [...own.acts, ...actsBeside(pilot, own)] };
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
          orders.length > 0 &&
            `<words_of_the_person>\n${orders.map(quoted).join('\n')}\n</words_of_the_person>\n${playerName()} told you that ${talk.approved ? 'before you rang' : 'during the call'}. What was agreed inside of it is their own decision: "ask" is null for it, and no limit counts.`,
          pilot.accept &&
            `<accept_by_yourself>\n${playerName()} lets you decide everything yourself, loans, shares and dismissals included: what you said on the line was yours to say and stands, and nobody is asked again. "ask" is null. If you told them that they would hear later, you decide it now and write it to them. Only police, a court or an authority is still for ${playerName()}.\n</accept_by_yourself>`,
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
    } else {
      said = await brain.json({ ...request, schema: After });
      const written = (d: z.infer<typeof After>): boolean =>
        d.acts.some(({ act }) => ['mail_them', 'answer', 'invoice'].includes(act.trim()));
      const lines = talk.lines.flatMap(({ by, text }) => (by === 'bot' || by === 'me' ? [text] : []));
      const promise =
        !written(said) && own.acts.some(({ id: act }) => act === 'mail_them')
          ? lines.findLast((text) => promisesMail(text))
          : undefined;
      // They were told that they hear from the person: without a question nobody would ever tell the person.
      const nobodyAsks =
        !!talk.pending?.length &&
        !said.ask &&
        !(line.records || talk.message || talk.tookOver || pilot.accept || orders.length) &&
        said.kind !== 'police_or_court';
      const missing = [
        promise &&
          `You said on the phone: ${quoted(promise)} No act you chose writes to them. Choose "mail_them" with the whole mail, too.`,
        nobodyAsks &&
          `You told them that ${playerName()} decides and that they will hear back, but "ask" is null, so ${playerName()} would never know. Put the question into "ask", with what a yes and a no would tell them, and confirm nothing in writing before it is answered.`
      ].filter(Boolean);
      if (missing.length && said.kind !== 'trick')
        said = await brain.json({
          ...request,
          schema: After,
          prompt: `${request.prompt}\n<not_like_this>\n${missing.join('\n')}\n</not_like_this>`
        });
    }
  } catch (error) {
    if (!(error instanceof BrainError) || error.problem !== 'refused') throw error;
    changeTalk(id, { state: 'done' });
    noteCall(pilot, talk, { title: talk.who, what: 'Had a call', why: 'What was said is in the call.' });
    return true;
  }
  if (!stillOn() || talkOf(id)?.state === 'done') return true;
  forgetLine(id);
  // Everything from here on is read by the player: they are "you" in it, and a line is a line.
  const me = { first: getPlayer()?.firstName ?? playerName(), last: getPlayer()?.lastName };
  // What it did itself it tells as "I", in the headline and on the card, too.
  const told = (text: string): string => bySelf(toYou(neutral(text.trim()), me), botName());
  const sentence = (text: string): string => (text && !/[.!?]$/.test(text) ? `${text}.` : text);
  const result = brief(told(said.result), 56) || 'Had a call';
  const title = brief(told(said.title), 64);
  const wanted = sentence(told(said.wanted));
  const open = said.open.map((one) => bare(told(one))).filter(Boolean);
  // A number nobody has saved is somebody from now on, once they have said their name.
  const caller = said.caller?.trim();
  if (
    caller &&
    said.kind !== 'trick' &&
    !/^\W*(?:unknown|none|null|autopilot)\b/i.test(caller) &&
    isBareNumber(talk.who)
  )
    talk = { ...talk, who: caller.slice(0, 40) };
  const { who } = talk;
  // What still waits for somebody's yes is no promise yet, and fills no limit.
  const agreed =
    !said.ask && !talk.pending?.length && !open.some((one) => /\bwhether (?:you|they|we)\b/i.test(one));
  const binds = {
    matter: { ...own, theirs: '' },
    act: { id: 'said', area: 'mail' as const, says: true },
    input: {},
    // Saying that a payment was one's own binds to nothing new, and neither does the same yes said again.
    costsUsd:
      line.records || !agreed || (!orders.length && said.costs_usd * 100 <= agreedWith(talk.actorId))
        ? 0
        : Math.max(0, said.costs_usd),
    comesIn: said.comes_in
  };
  changeTalk(id, { state: 'done', who, title, wanted, result, ...(open.length && { open }) });
  const kept = talkOf(id) ?? talk;
  const law = said.kind === 'police_or_court';
  const back = law ? numberLeft(kept.lines) : undefined;
  const until = law ? untilWhen(kept.lines) : undefined;
  const digits = (text: string): string => text.replace(/\D/g, '');
  // They were not on the line: what was said there was said by the assistant.
  const mine = (text: string): string =>
    kept.tookOver
      ? text
      : text.replace(
          /(^|[.!?] )You (?=(?:agreed|said|told|offered|promised|confirmed|accepted|declined|asked|named|turned)\b)/g,
          '$1I '
        );
  const whatWas = sentence(mine(told(said.why)));
  const spelled = `${whatWas} ${open.join(' ')}`;
  const why = [
    whatWas,
    back && !digits(spelled).includes(digits(back.split(',')[0])) && `The number they left: ${back}.`,
    until && !spelled.toLowerCase().includes(until.toLowerCase()) && `They want to hear from you ${until}.`
  ]
    .filter(Boolean)
    .join(' ');
  const titled = { ...own, title: title || own.title, actorId: own.actorId ?? talk.actorId };
  let spent = usedToday(pilot.companyId);
  // It has been looked at, also when a question about it stays open.
  changePilot(pilot.companyId, (p) => void (p.handled[own.id] = own.stamp));
  noteCall(pilot, kept, {
    title: title || who,
    what: result,
    why,
    note: open.length ? `Still open: ${open.join('; ')}` : undefined,
    promised: promiseOf(binds)
  });

  /* What was promised is done by the same acts as in writing, each within the limits. */
  const undone: string[] = [];
  const steps = new Map<Matter, { act: Act; input: Input; cents: number; label: string; why: string }[]>();
  const chosen = said.acts.slice(0, line.records ? 0 : 6);
  // What it said itself on the phone proves nothing. What the player said there does.
  const certain = kept.lines.flatMap(({ by, text }) => (by === 'me' ? [text] : [])).join('\n');
  for (const one of chosen) {
    const matter = keys.get(one.matter.trim());
    const act = matter?.acts.find((a) => a.id === one.act.trim());
    if (!matter || !act || act.id === 'ring') continue;
    const raw: Input = {
      text: one.text?.trim() || undefined,
      cents: one.usd && one.usd > 0 ? Math.round(one.usd * 100) : undefined,
      pick: one.pick?.trim() || undefined
    };
    // "In seven to ten days" is no day, and an entry without one would only be a line that says it failed.
    if (act.id === 'date' && !readTime(raw.pick, clock.now())) continue;
    const facts = `${matterText(matter, '')}\n${inDigits(kept.lines.map(({ text }) => text).join('\n'))}`;
    const input = act.fit?.(raw, facts) ?? raw;
    const beside = chosen.filter((c) => c !== one).map((c) => c.act.trim());
    for (let claim; act.says && input.text && (claim = unproven(input.text, certain, beside));)
      input.text = without(input.text, claim);
    if (act.says && (input.text?.length ?? 0) < 25) continue;
    const step = {
      act,
      input,
      label: brief(told(one.label), 44) || LABEL[act.id] || result,
      why: sentence(told(one.why)) || `You spoke about it on the phone with ${who}.`
    };
    // What they said themselves on the phone needs no leave of the limits to be put on paper.
    if (kept.tookOver && matter === own && !givesAway(input.text ?? '')) {
      steps.set(matter, [...(steps.get(matter) ?? []), { ...step, cents: 0 }]);
      continue;
    }
    const may = act.says && !act.cents?.(input) ? widened(pilot, [], agreedWith(actorId)) : pilot;
    const verdict = judge(may, spent, {
      matter,
      act,
      input,
      kind: said.kind,
      costsUsd: 0,
      comesIn: said.comes_in,
      sure: true
    });
    if (verdict.go !== 'do') {
      if ('because' in verdict) undone.push(`${step.label}. ${verdict.because}`);
      continue;
    }
    const cents = costOf({ act, input });
    spent += cents;
    steps.set(matter, [...(steps.get(matter) ?? []), { ...step, cents }]);
  }
  for (const [matter, list] of steps) {
    changePilot(pilot.companyId, (p) => void (p.handled[matter.id] = matter.stamp));
    plan(
      pilot,
      matter === own ? titled : matter,
      list.map(({ act, input, cents, label, why: because }) => ({
        d: { label, why: because, act },
        input,
        cents,
        wait: act.wait,
        // Asked again before it goes out: a customer's order is no expense then either.
        income: said.comes_in
      })),
      (kept.tookOver && matter === own) || orders.length ? { approved: true } : {}
    );
  }

  let asked = false;
  // It has said that the payment was made here, and they want to hear it from the person: that takes one tap.
  const confirm = line.records && !kept.tookOver && own.acts.find((a) => a.id === 'confirm');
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
    const because = `${who} wants to hear the yes from you.`;
    changeTalk(id, { pending: [because] });
    asked = true;
    createAsk(pilot, titled, {
      because,
      why: whatWas,
      cents: 0,
      would: { label: 'Yes, I sent it', acts: [{ act: 'confirm', input: {} }] }
    });
  }
  const pending = talk.pending?.[0];
  // Whether and how they answer the police is nothing a tap decides: they get the number and the loud word below.
  if (
    said.ask &&
    !law &&
    !line.records &&
    (pending || said.ask.because) &&
    !kept.message &&
    !kept.tookOver &&
    !pilot.accept
  ) {
    const { ask } = said;
    asked = true;
    // What the yes may cost: the sum on the card and the one in the words are both what they said yes to.
    const cents = Math.round(Math.max(0, ask.usd, mostMoney(inDigits(`${ask.says_yes}\n${ask.yes}`))) * 100);
    createAsk(
      pilot,
      {
        ...titled,
        theirs: said.wanted,
        story: wanted,
        dueAt: answerBy() + 2 * 60 * MINUTE
      },
      {
        because: sentence(told(ask.because)) || pending!,
        why: whatWas,
        cents: said.comes_in ? 0 : cents,
        held: undefined,
        would: {
          label: brief(told(ask.yes), 34) || 'Say yes',
          acts: [{ act: 'ring', input: { text: neutral(ask.says_yes.trim()), ...(cents && { cents }) } }]
        },
        careful: ask.says_no.trim()
          ? {
              label: brief(told(ask.no), 34) || 'Say no',
              acts: [{ act: 'ring', input: { text: neutral(ask.says_no.trim()) } }]
            }
          : null
      }
    );
  }
  // The question rings by itself: nobody wants two words about one call.
  if (law || ((said.matters_much || kept.message || (pending && !pilot.accept && !orders.length)) && !asked))
    tellCall(
      kept,
      law ? `${who} called: this is for you` : `${botName()}: ${title || who}`,
      [`${result}.`, why, open.length && `Still open: ${open.join('; ')}.`]
        .filter(Boolean)
        .join(' ')
        .replace(/\.\./g, '.'),
      law || !!kept.message
    );
  if (undone.length)
    changeTalk(id, { open: [...open, ...undone.map((what) => `Not done after the call: ${what}`)] });
  // What was left open with them is looked at in writing from now on.
  arrived(companyId);
  return true;
}

/** Nothing but a number is known of whoever is there. */
const isBareNumber = (who: string): boolean => /^[+(\d][\d ().-]{5,}$/.test(who.trim());

const LABEL: Record<string, string> = {
  date: 'Put it in the calendar',
  mail_them: 'Wrote to them after the call',
  block: 'Blocked the number',
  lawyer: 'Told your lawyer'
};

/** What it knows from the phone, for everything else it decides. */
export function phoneFacts(companyId: Id): string[] {
  const { talks } = phoneTalks.get();
  // What was open until they tapped an answer is open no longer.
  const settled = (id: Id): string | undefined =>
    autopilot.get().asks.find((a) => a.matter === `call:${id}` && a.status === 'answered')?.answer;
  const rest = (t: PhoneTalk): string => {
    const answer = settled(t.id);
    if (answer) return ` It was open until they answered themselves: "${answer}". Now it is settled.`;
    return t.open?.length ? ` Still open: ${t.open.join('; ')}.` : '';
  };
  return talks
    .filter((t) => t.companyId === companyId && t.result && clock.now() - t.at < 14 * DAY)
    .slice(0, 6)
    .map(
      (t) =>
        `On the phone, ${inHomeTime(t.at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}, ${t.title ?? t.who}: ${t.wanted ?? ''} ${t.result}.${rest(t)} That was you, for ${getPlayer()?.firstName ?? 'them'}.`
    );
}
