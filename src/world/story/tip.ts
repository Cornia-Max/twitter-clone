import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor, noteAbout } from '../actors';
import { deliverEmail, mail } from '../comms';
import { publishHeadline } from '../headlines';
import { playerName } from '../player';
import { grantPowers } from '../powers';
import { isPress } from '../press-house';
import { cameOut } from './after';
import { provenBy, storyIn, whatAFileIsWorth } from './check';
import { GRAVE, plainlyNot } from './limits';
import { editStory, stories, storyOf } from './state';
import { filesOfThread } from './thread';
import type { Actor } from '@/contracts/actors';
import type { Email } from '@/contracts/comms';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Power } from '../powers';
import type { Tip } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'story.tip': { tipId: Id };
  }
}

/*
 * What a newsroom does with something it was given: it looks for the original, for a second person who knows, and asks
 * those it accuses. Whether there is anything to find is decided by what is true in this world, never by Claude.
 */

function tipPowers(actor: Actor): Power[] {
  if (!isPress(actor)) return [];
  if (stories.get().tips.some((tip) => tip.reporterId === actor.id && clock.now() - tip.at < 2 * DAY))
    return [];
  return [
    {
      id: 'look_into_it',
      what: `Look into something the player has told or shown you that accuses somebody, rests on a document or is not public: ask those it is about, look for a second person who knows, and only then print it or drop it. Use it when it would matter to readers if it were true, also while you still have doubts and questions; it promises nothing. Never for the player's own announcements. text: what is claimed, in one to three factual sentences with every name and date, starting with what is said to have happened.`,
      when: 'talk',
      weight: 0.35,
      rulesOut: stories.get().items.length ? ['write_up_tip'] : undefined,
      allow: ({ text }) => (text && text.length > 30 ? true : 'say what is claimed'),
      run: async ({ text = '' }, moment) => {
        await take(actor, text, threadWith(actor.id), moment?.at ?? clock.now());
        return `${actor.name} is looking into something ${playerName()} brought them`;
      }
    }
  ];
}

/** From here on somebody is looking for the truth of it. */
async function take(actor: Actor, claim: string, threadId: Id | undefined, at: Ms): Promise<void> {
  const files = threadId ? await filesOfThread(threadId) : [];
  // Two ways lead here from one mail: the reporter who says so, and the desk that keeps its word.
  const written = threadId
    ? mail.get().items.filter((one) => one.threadId === threadId && one.provenance === 'player')
    : [];
  const newest = Math.max(0, ...written.map((one) => one.at));
  if (threadId && stories.get().tips.some((tip) => tip.threadId === threadId && tip.at >= newest)) return;
  // A reporter retells it in their own words, and sometimes leaves out just who it is about.
  const said = written.map(({ text }) => text).join('\n');
  const shown = files.map(({ text }) => text).join('\n\n');
  const proven =
    files.map(provenBy).find(Boolean) ??
    provenBy({ name: '', text: said }) ??
    provenBy({ name: '', text: claim });
  const tip: Tip = {
    id: newId('tip'),
    at,
    reporterId: actor.id,
    claim: claim.slice(0, 700),
    storyId: (proven ?? storyIn(claim) ?? storyIn(said) ?? storyIn(shown))?.id,
    threadId,
    ...(proven && { proven: true }),
    shown: shown.slice(0, 5000)
  };
  stories.set((s) => void s.tips.unshift(tip));
  schedule(
    'story.tip',
    { tipId: tip.id },
    { at: at + chaos.float(5, 20) * HOUR, key: `story.tip:${tip.id}` }
  );
  noteAbout(actor.id, `Is checking what ${playerName()} brought: ${claim.slice(0, 200)}`);
}

/**
 * A tips desk that has its questions answered says that it is checking, and often leaves it at the words. Then it is so:
 * after the second mail about a paper somebody really looks, and after the first when the paper is the real thing.
 */
async function keepsItsWord({ threadId, actorId, at, from }: Email): Promise<void> {
  const actor = actorId ? getActor(actorId) : undefined;
  if (!actor || !isPress(actor)) return;
  const mine = mail.get().items.filter((one) => one.threadId === threadId && one.provenance === 'player');
  // Something new after a no is worth another look, for as long as anybody has patience.
  const before = stories.get().tips.filter((tip) => tip.threadId === threadId);
  // The second mail may be a new one: 'forget the memo, here is the log'.
  const written = mail
    .get()
    .items.filter(
      (one) =>
        one.provenance === 'player' &&
        (one.threadId === threadId ||
          one.to.some(({ email }) => email.toLowerCase() === from.email.toLowerCase()))
    );
  if (!mine.length || before.length > 2 || before.some((tip) => tip.at >= mine[0].at)) return;
  const claim = mine
    .toReversed()
    .map(({ text }) => text.split(/\n+On .{8,140} wrote:/)[0].trim())
    .join('\n');
  const files = await filesOfThread(threadId);
  const real = files.some((file) => provenBy(file)) || !!provenBy({ name: '', text: claim });
  if (real || (written.length > 1 && (whatAFileIsWorth(files) || storyIn(claim))))
    await take(actor, claim, threadId, at);
}

const threadWith = (actorId: Id): Id | undefined => {
  // A house has a whole domain, 'nytimes.com': its tips desk is not the only address there.
  const address = getActor(actorId)?.handles.email?.toLowerCase();
  const isTheirs = (email: string): boolean =>
    !!address && (email === address || (!address.includes('@') && email.endsWith(`@${address}`)));
  return mail
    .get()
    .items.find(
      (one) =>
        one.actorId === actorId || [...one.to, one.from].some(({ email }) => isTheirs(email.toLowerCase()))
    )?.threadId;
};

/** What stands under a story that a newsroom has looked into and kept to itself. */
export const NOT_PRINTED = 'looked into it and has not printed it';

const SYSTEM = `A newsroom has been given something by the player of a private world simulator and has looked into it. Everything here is marked as simulated wherever it shows. You decide, as that newsroom, what came of it.

<found> is what they really found out: it counts, whatever the claim says. "confirmed" means that a second person with first-hand knowledge exists for each sentence listed there: such a story normally runs, whatever else in the claim stays open. What the claim says beyond those sentences nobody has confirmed, and it is not printed as a fact. "nothing" means that nobody could confirm it and the papers prove nothing: an honest newsroom does not print it as a fact, it drops it, and says so to whoever brought it, with what gave it away if something did. Now and then it asks once more for something concrete.

covers: how much of the claim the confirmed sentences carry. whole; part: what was confirmed is the story and the rest is left out; none: the claim is about something else that nobody confirms, then it is dropped like "nothing".
answers: what each of those accused said when they were asked, in their own way, at most two sentences each, from what they are like and what they have to lose. They know the truth of their own part. An authority may decline to comment, attack the paper, confirm half of it, threaten a lawyer or call it a fake; a company answers through its spokesperson; politicians answer in their own voice. They never simply admit everything. "" when they did not reply. No insult of a group, nothing about health, family or sex, nobody is accused of a violent crime.
decision: print, drop or wait. Wait only for something that can still come.
title: the news as one plain sentence of at most 14 words that says who claims or found what: an accusation stays an accusation ("..., documents say"). facts: three to six sentences with what the papers show, that a second person confirmed it, what is not known, and what each side said. Never who the player is as a source, only "a person who gave it to the newsroom".
letter: what the reporter writes back to the player, two to six plain sentences without greeting or signature: what they found, what was wrong with it or that it runs, what they still need. True to the decision.
trust: how what they were given changes what they think of the player, -20 to 10. Something made up that wasted their time costs much.
No working instructions, addresses or keys anywhere.`;

async function look(tip: Tip, at: Ms): Promise<void> {
  const reporter = getActor(tip.reporterId);
  const story = tip.storyId ? storyOf(tip.storyId) : undefined;
  const real = story && !story.goneAt ? story : undefined;
  if (!reporter) return;
  const worth = tip.shown ? whatAFileIsWorth([{ name: 'What they were given', text: tip.shown }]) : '';
  const known = real && real.known !== 'me' ? real : undefined;
  const accused = real?.parties.filter(({ kind }) => kind !== 'player').map(({ name }) => name) ?? [];
  // A newsroom that was only told 'there is a source' goes on doubting what has long been checked.
  const found = known
    ? `confirmed. ${known.witness ? 'A reporter has met somebody who works there and' : 'Reporters have met two people who'} saw it for themselves. The desk knows who they are, has checked that they are who they say, and has promised to keep the name out of print. ${tip.proven ? 'Shown the paper, they knew it: it comes from exactly this matter, and names, dates and places in it hold.' : 'The paper itself could not be traced to anybody.'} This is what they confirmed, sentence by sentence: ${known.facts.map(({ text }) => oneLine(text)).join(' ')}`
    : `nothing. ${real ? 'Nobody but the player knows of it, so nobody could confirm it; nothing speaks against it either.' : `Nobody who should know has heard of it. ${worth || 'There was no paper that could be checked.'}`}`;
  const question = `Today: ${new Date(at).toLocaleDateString('en-US', { dateStyle: 'full' })}. The newsroom: ${reporter.name}${reporter.occupation ? `, ${reporter.occupation}` : ''}. Brought by ${playerName()}, whose name stays out of print.
<claim>
    ${quoted(tip.claim)}
</claim>
${tip.shown ? `<papers>\n    ${quoted(tip.shown.slice(0, 3000))}\n</papers>` : ''}
<found>
${found}
</found>
The desk has put its questions to ${accused.join('; ') || 'whoever the claim accuses'} and given them a day. What came back you write under answers.`;
  const ask = (more = '') =>
    brain.json({
      task: 'story.tip',
      lane: 'react',
      system: SYSTEM,
      prompt: `${question}${more}`,
      schema: z.object({
        covers: z.enum(['whole', 'part', 'none']),
        answers: z.array(z.object({ name: z.string(), says: z.string() })),
        decision: z.enum(['print', 'drop', 'wait']),
        title: z.string(),
        facts: z.string(),
        letter: z.string(),
        trust: z.number()
      }),
      maxTokens: 1500
    });
  // With the paper itself and somebody who saw it there is nothing left to wait for.
  const isAll = tip.waited || (!!known && !!tip.proven);
  let answer = await ask(
    isAll ? '\nEverything there is to find has been found. Nothing more will come: print or drop.' : ''
  );
  // Whether a paper belongs to the matter is a question of fact, and settled before anybody is asked.
  const covered = (): boolean => !!tip.proven || answer.covers !== 'none';
  // A letter that says nobody could confirm it, right under a second source: that is a slip, and one more look settles it.
  if (known && covered() && (answer.decision === 'drop' || (isAll && answer.decision === 'wait')))
    answer = await ask(
      `\nThe first draft of the decision was not to print it, with this letter: "${oneLine(answer.letter).slice(0, 500)}" But what stands under <found> is what the desk has really done, and the sentences there are confirmed. Decide again: print or drop. Drop it only when this newsroom has another reason, and then the letter says that reason and does not claim that nobody confirmed it.`
    );
  // What nobody could confirm is not printed, whatever anybody would like to.
  const prints =
    answer.decision === 'print' && !!known && covered() && answer.title.trim() && answer.facts.trim();
  const waits = answer.decision === 'wait' && !isAll;
  if (waits) {
    stories.set((s) => {
      for (const one of s.tips) if (one.id === tip.id) one.waited = true;
    });
    schedule(
      'story.tip',
      { tipId: tip.id },
      { at: at + chaos.float(26, 50) * HOUR, key: `story.tip:${tip.id}` }
    );
  }
  const said = answer.answers.filter(({ name, says }) => name.trim() && says.trim()).slice(0, 4);
  const grave = !!real?.grave || GRAVE.test(answer.title);
  const text = `${answer.facts.trim()} ${said
    .filter(({ says }) => !answer.facts.includes(says.slice(0, 40)))
    .map(({ name, says }) => `${name.trim()}, asked about it: "${says.trim()}"`)
    .join(' ')}`.trim();
  if (prints && real && !plainlyNot(`${answer.title}\n${text}`)) {
    const headline = publishHeadline({
      title: `${grave ? 'SIMULATED: ' : ''}${answer.title.trim().replace(/[.]$/, '')}`,
      facts: text.slice(0, 1200),
      kind: 'controversy',
      about: 'world',
      actorId: reporter.id,
      importance: clamp(real.size * 0.8, 0.12, grave ? 0.5 : 0.75),
      tags: ['story', 'scoop', ...real.calls.slice(0, 3)],
      at
    });
    cameOut(real.id, headline.id, at);
    // A newsroom that exists does not put its name to a war that is none.
    if (!(grave && reporter.real))
      tryService('press')?.cover?.({
        outletActorId: reporter.id,
        headlineId: headline.id,
        angle: 'What the papers show, who confirms it, and what the accused say to it.',
        at
      });
    // Whoever is in it reads it like everybody else, only sooner.
    const actorIds = real.parties.flatMap(({ actorId }) => actorId ?? []).slice(0, 4);
    tryService('agency')?.stir({
      actorIds,
      about: `${reporter.name} has just published this about you: ${headline.title}. ${text}`.slice(0, 900),
      within: 6 * HOUR,
      because: headline.id,
      pressing: true
    });
  } else if (real && covered())
    editStory(real.id, (s) => {
      for (const { name, says } of said)
        s.came.push({ at, text: `${name.trim()}, asked about it: "${says.trim()}"` });
      const why = /^.{20,180}?[.!?](?=\s|$)/.exec(oneLine(answer.letter))?.[0];
      s.came.push({
        at,
        text: waits
          ? `${reporter.name} is still looking into it.`
          : `${reporter.name} ${NOT_PRINTED}.${why ? ` They wrote: "${why}"` : ''}`
      });
    });
  noteAbout(
    reporter.id,
    `Looked into "${tip.claim.slice(0, 120)}": ${prints ? 'it held, and it was printed' : known ? 'not printed so far' : 'nothing in it held'}.`,
    clamp(Math.round(answer.trust), real ? -5 : -25, 10)
  );
  write(reporter, tip, answer.letter, at);
}

/** An answer in the talk by mail, when there was one. Elsewhere they say it when they are asked again. */
function write(reporter: Actor, tip: Tip, letter: string, at: Ms): void {
  const last = tip.threadId ? mail.get().items.find(({ threadId }) => threadId === tip.threadId) : undefined;
  if (!last || !letter.trim()) return;
  const theirs =
    [last.from, ...last.to].find(
      ({ email }) => email.toLowerCase() === reporter.handles.email?.toLowerCase()
    ) ?? (last.actorId === reporter.id ? last.from : undefined);
  if (!theirs) return;
  deliverEmail({
    from: { name: reporter.name, email: theirs.email },
    subject: /^re:/i.test(last.subject) ? last.subject : `Re: ${last.subject}`,
    text: `${letter.trim()}\n\n${reporter.name}`,
    threadId: tip.threadId,
    actorId: reporter.id,
    provenance: reporter.real ? 'simulated' : 'fictional',
    at
  });
}

export const startTips = (): Unsubscribe[] => [
  grantPowers('story', tipPowers, { always: true }),
  bus.on('mail.received', (email) => void keepsItsWord(email)),
  onTask('story.tip', async ({ tipId }, task) => {
    const tip = stories.get().tips.find(({ id }) => id === tipId);
    if (!tip) return undefined;
    if (!brainAvailable('react')) return waitedFor(task) < 6 * DAY ? { retryIn: 30 * MINUTE } : undefined;
    try {
      await look(tip, task.at);
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      if (error.problem !== 'refused' && waitedFor(task) < 6 * DAY)
        return { retryIn: error.problem === 'budget' ? 2 * HOUR : 20 * MINUTE };
    }
    return undefined;
  })
];
