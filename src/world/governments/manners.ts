import { clock } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { overlap } from '../journal';
import { officeOf } from './index';
import { isoThere, namesDay, seatOf, whenNamed } from './seats';
import type { Actor, TranscriptLine } from '@/contracts/actors';

/* What a small model gets wrong when it plays somebody loud: the same tag line under every message, the same question
 * again, and a date in words that nobody has written down. All of that can be seen, so code sees it. */

const COMMON = new Set(
  `about above after again against alex almost already also always another answer anybody anything around because become
been before being better between bring brings brought call called calls came come comes coming could country countries day
days deal deals does doing done down each else enough even ever every everybody everyone everything exactly fast few first
five four from full gets getting give given gives going good great half happen hard have having hear heard help here high
hold home hour idea into jobs just keep know last later least less like little long look made make makes making many maybe
mean message million minute money more most much must need needs never next nobody nothing number numbers office once only
other over part people place point president prime minister put question ready real really right said same says second seen
send should show since small some somebody someone something soon start states still such sure take takes talk tell than
thank thanks that their them then there these they thing things think this those three through time today together
tomorrow took true under united until upon want wanted wants week well were what when where which while whole will with
without word words work working world would write yeah year years yes yesterday your yours`
    .split(/\s+/)
    .filter(Boolean)
);
const tokens = (text: string): string[] =>
  text
    // 'Portmore' in the middle of a sentence is a place, no habit.
    .replace(/(?<=[\p{Ll},] )\p{Lu}\p{Ll}[\p{L}'’-]*/gu, '_')
    .toLowerCase()
    .replace(/https?:\S+|[@#]\w+/g, ' ')
    .replace(/[’]/g, "'")
    .match(/[\p{L}_][\p{L}'-]*/gu) ?? [];
const telling = (word: string): boolean => word.length > 3 && !COMMON.has(word);

/** Every run of words in one message, once: single words that stand out, and turns of phrase. */
function runsOf(text: string): Set<string> {
  const runs = new Set<string>();
  for (const part of text.split(/[.!?;:\n]+/)) {
    const words = tokens(part);
    words.forEach((word, i) => {
      if (telling(word)) runs.add(word);
      for (const length of [2, 3, 4]) {
        const run = words.slice(i, i + length);
        if (run.length === length && (length > 2 || run.some(telling)) && run.some((w) => w.length > 3))
          runs.add(run.join(' '));
      }
    });
  }
  for (const run of runs) if (run.includes('_')) runs.delete(run);
  return runs;
}

/** What somebody has already said at least twice in this talk, longest first. What the other side brought up is no tic. */
export function wornOut(said: string[], heard: string[] = [], strict = false): string[] {
  const theirs = new Set(heard.flatMap((text) => tokens(text)));
  const seen = new Map<string, number>();
  for (const text of said.slice(-12)) for (const run of runsOf(text)) seen.set(run, (seen.get(run) ?? 0) + 1);
  // One word three times, two words twice; a whole phrase stands out the second time it comes.
  const enough = (run: string): number => {
    const length = run.split(' ').length;
    return length === 1 ? 3 : length === 2 || !strict ? 2 : 1;
  };
  const often = [...seen]
    .filter(([run, count]) => count >= enough(run) && run.split(' ').some((word) => !theirs.has(word)))
    .filter(([run]) => run.includes(' ') || !theirs.has(run))
    .map(([run]) => run)
    .sort((a, b) => b.split(' ').length - a.split(' ').length);
  // 'my friend' says it; 'my friend the' and 'friend' beside it say nothing more.
  return often
    .filter((run, i) => strict || !often.some((other, j) => j < i && ` ${other} `.includes(` ${run} `)))
    .slice(0, strict ? 400 : 12);
}

const linesOf = (talk: TranscriptLine[], from: 'actor' | 'player'): string[] =>
  talk.filter((line) => line.from === from).map(({ text }) => text);

/** A meeting face to face, as opposed to any other thing that falls on a Tuesday. */
const IN_PERSON =
  /\b(come (over|in|by|to|and see)|be there|see you|meet(ing)?|in person|visit|my office|your office|at the office|the oval|the house|the door|sit down|bring (it|them|the|your)|don['’]?t be late|do not be late|expect you|i(['’]ll| will) (come|be at|land))\b/i;
const TURNED_DOWN =
  /\b(can(no|['’])t|cannot|won['’]?t|will not|not (possible|going to happen|on my)|no time|no meeting|forget it|never)\b/i;

/** Homework for the other side: a question, 'bring me the numbers', 'then we talk'. Fine once; as a habit it is a form, not a person. */
const DEMAND =
  /\?|\b(tell|send|give|show|bring|name|get) (me|us|it|the|your|that|a)\b|\b(then|until|before|after that)\b[^.!?]{0,30}\b(talk|decide|listen|make of it)\b|\bi (need|want) to (hear|see|know)\b|\b(apportez|envoyez|donnez|dites)-moi\b/i;

/** Whether they set the other side a task in one of their last two answers. */
export function justAsked(talk: TranscriptLine[]): boolean {
  const mine: string[] = [];
  for (let i = talk.length - 1, turns = 0; i >= 0 && turns < 2; i--) {
    if (talk[i].from !== 'actor') continue;
    mine.push(talk[i].text);
    if (talk[i - 1]?.from !== 'actor') turns++;
  }
  return mine.some((text) => DEMAND.test(text));
}

const CLERK =
  /\b(send|give|show) (me|us) (the|your|a|some) ([\w,' ]{0,40})?(plans?|names?|numbers?|paperwork|details|documents?|proposal)\b|\b(bring|send|give|show) (me|us) (the|that|a|your) paper\b|\bin writing\b|\bon paper\b|\b(?:do|finish|file|complete|fill (?:out|in)|bring|send|show|need|want|see|get|with|without|until|after|first) (?:(?:me|us|all|the|your|that|a|some) ){0,3}paperwork\b|\bpaperwork (?:first|in order|done|ready)\b|\bno promises\b|\b(my|this) office (will|can|needs|has)\b/i;

/** Sentences, each with the space behind it. The full stop in 'Mr. Never Closes' ends none. */
const sentencesOf = (text: string): string[] =>
  (
    text.replace(/\b(Mr|Mrs|Ms|Dr|St|No)\./g, '$1\u2024').match(/[^.!?]+(?:[.!?]+["'”’)]*|$)\s*/g) ?? [text]
  ).map((part) => part.replace(/\u2024/g, '.'));

const DANGLING =
  /^\W*(until then|until|then|not before|and not before|that is all i ask|before that|pas avant|alors on parle)\b/i;

/**
 * A chat without the homework: once somebody has asked for something, their next answers say what they think, and the
 * sentences that ask again are left out. A small model asks at the end of every single message, whatever it is told.
 */
export function withoutHomework(actor: Actor, answer: string[], talk: TranscriptLine[]): string[] {
  const office = officeOf(actor);
  if (!office || office.kind === 'office') return answer;
  const again = justAsked(talk);
  let cut = false;
  const kept = answer
    .map((message) =>
      sentencesOf(message)
        .filter((sentence) => {
          const homework = CLERK.test(sentence) || (again && DEMAND.test(sentence));
          const drop = homework || (cut && DANGLING.test(sentence));
          cut = drop;
          return !drop;
        })
        .join('')
        .trim()
    )
    .filter(Boolean);
  // A bare "Good." is left of some: then the whole answer has to be written again.
  return kept.join(' ').split(/\s+/).length > 4 ? kept : answer;
}

/** Whether this answer agrees to a day on which the player comes, without anybody having written it down. */
function looseDate(actor: Actor, answer: string[], talk: TranscriptLine[], does: string[]): boolean {
  const office = officeOf(actor);
  const outside = tryService('outside');
  const words = answer.join(' ');
  if (!office || !outside || !words || does.some((id) => /^(invite_over|move_appointment|call_off)/.test(id)))
    return false;
  const asked = linesOf(talk, 'player').slice(-2).join(' ');
  if (
    !namesDay(words) &&
    !(namesDay(asked) && /\b(yes|fine|good|ok|okay|deal|done|come|bring|o['’]clock)\b/i.test(words))
  )
    return false;
  if (!IN_PERSON.test(`${words} ${asked}`) || TURNED_DOWN.test(words)) return false;
  return !outside
    .visits()
    .some(({ status, withIds }) => (status === 'open' || status === 'here') && withIds.includes(actor.id));
}

/** What is wrong with an answer before it is sent, for whoever writes it again. */
export function officeObjects(
  actor: Actor,
  answer: string[],
  talk: TranscriptLine[],
  does: string[]
): string | undefined {
  if (!officeOf(actor)) return undefined;
  if (looseDate(actor, answer, talk, does))
    return 'The answer names a day on which they come, but nothing is arranged: nobody at the door would know. Either use invite_over in this same answer, with exactly the day and hour that is said, or say no to the meeting and name no day.';
  const worn = wornOut(linesOf(talk, 'actor'), linesOf(talk, 'player'), true).filter(
    (run) => run.split(' ').length < 3 || run.split(' ').some(telling)
  );
  const words = ` ${tokens(answer.join(' ')).join(' ')} `;
  const again = worn.filter((run) => words.includes(` ${run} `));
  if (officeOf(actor)?.kind !== 'office' && CLERK.test(answer.join(' ')))
    return 'This is how a clerk writes ("send me the plan", "in writing", "the paperwork", "no promises"). They are the boss, on their own phone: they have an opinion about the thing itself, guess what is missing, and say what they want. Write it again as them.';
  if (officeOf(actor)?.kind !== 'office' && justAsked(talk) && DEMAND.test(answer.join(' ')))
    return 'They asked something or set a task the last time already, and here is another one ("tell me", "bring me", "then we talk", a question). This time without any of that: they take what they heard as given and say what they think, what they will do, what it reminds them of or what they offer, and stop there.';
  return again.length
    ? `The answer says once more what they have already said in this talk: "${again.slice(0, 4).join('", "')}". A person with this temper reacts to the newest message with something new. Write it again without these words and without the thought behind them.`
    : undefined;
}

/** The date they agreed on all the same, as the power that arranges it wants it. */
export function agreedDate(
  actor: Actor,
  answer: string[],
  talk: TranscriptLine[],
  does: string[]
): string | undefined {
  const office = officeOf(actor);
  if (!office || !looseDate(actor, answer, talk, does)) return undefined;
  const timezone = seatOf(office.country)?.timezone ?? 'UTC';
  const lines = [...answer].reverse().concat(
    talk
      .slice(-6)
      .reverse()
      .map(({ text }) => text)
  );
  const at = whenNamed(lines, clock.now(), timezone);
  const about = linesOf(talk, 'player')
    .slice(-2)
    .join(' ')
    .replace(/[|\s]+/g, ' ')
    .slice(0, 220);
  const how = /\b(video|zoom|on (a )?screen|remote)/i.test(lines.slice(0, 4).join(' '))
    ? 'by video'
    : 'in person';
  return at ? `${isoThere(at, timezone)} | ${how} | ${about}` : undefined;
}

/** Written down after every message, the same three facts come back as a refrain. Only what is new is remembered. */
export const newToThem = (actor: Actor, note: string | null): string | null =>
  note && officeOf(actor) && actor.relation.notes.slice(-6).some(({ text }) => overlap(note, text) > 0.55)
    ? null
    : note;
