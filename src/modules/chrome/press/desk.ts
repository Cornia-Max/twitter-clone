import { paced } from '@/world/buzz';
import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { getActor, noteAbout } from '@/world/actors';
import { inHomeTime, worldBrief } from '@/world/brief';
import { deliverEmail, playerEmail } from '@/world/comms';
import { currentCompany } from '@/world/company';
import { headlines } from '@/world/headlines';
import { companyAddress, roleNamedIn } from '@/world/inname';
import { record } from '@/world/journal';
import { orgsIn } from '@/world/orgs';
import { playerName } from '@/world/player';
import { answerTime, interested, noticeIn, writingTime } from './choose';
import { outletById, outlets, reporterFor } from './outlets';
import { answerIn } from './quotes';
import { changeStory, press, storyById } from './state';
import type { Email } from '@/contracts/comms';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Headline } from '@/world/headlines';
import type { Outlet } from './outlets';
import type { Story } from './state';
import type {} from '@/contracts/events';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'chrome.press.desk': Record<string, never>;
    'chrome.press.write': { storyId: Id };
    'chrome.press.correct': { outletDomain: string; text: string };
  }
}

const SYSTEM = `You are the editors of several small newsrooms, each with its own readers. Every newsroom gets the events its desk picked up and decides alone what to do with each one.
What you can do:
- skip: not worth the readers' time. This is the normal answer for small things, repeats and announcements without substance.
- brief: a few sentences, for something worth knowing and nothing more.
- article: a real story, when the facts carry one.
- ask_first: an article for which the player should be asked before it runs, because it accuses them, because something decisive is missing, or because their side is the story. Only for events about the player.
- update: the event continues a story this newsroom already ran (listed under "ran"). Add to that one instead of writing again.
What a newsroom has under "in_work" is being written at this moment. Another event about the same thing is a skip for it.
For anything but skip give the angle: one sentence saying what the story is really about for these readers and what is odd or unanswered. The angle uses only facts given here.
For ask_first also write the reporter's mail to the player: a plain subject, then two to five sentences in which the reporter, who is not the player, speaks to the player with one to three concrete questions that the facts leave open. Say what you know and what the story is about. No flattery, no "I hope this finds you well", no signature and no deadline: both are added. hours: how long the player gets, 3 to 30, short when others will have it soon.
slip: newsrooms work fast. Now and then, in about one story of six, a reporter misreads one detail that others can check: a figure in the wrong unit, two dates swapped, a plan taken for a done thing, a part taken for the whole. Then stands is the passage of the event it is about, copied letter for letter and as short as possible, and read is what the reporter's notes say in its place, so that the sentence still reads well. Never an accusation, a crime, a private matter or a quotation. Normally both are empty.
An event marked settled is known to be so: it needs no further source, nobody treats it as a rumour or an unproven claim, and what it lacks in detail is no reason to skip it. A large one is a story for every newsroom that can say what it means for its own readers, also when politics is not its field.
Two newsrooms must not take the same angle. Do not make up facts, sources or documents.
big: for the events listed under <big>, name the real news organisations that would really send somebody, none to two, whose field and country it is, each with its own angle; for one marked settled at least one. Otherwise empty.`;

/** What the player has made true, and nobody has to find out any more. */
const isTrue = ({ tags }: Headline): boolean => tags.includes('story');

const line = (event: Headline): string =>
  `${oneLine(event.title)} ${oneLine(event.facts)}${event.url ? ` (${event.url})` : ''} [${event.kind}, ${event.about === 'player' ? 'about the player' : 'about others'}, weight ${event.importance.toFixed(2)}${isTrue(event) ? ', settled' : ''}, ${inHomeTime(event.at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}]`;

/** What a newsroom ran lately, for follow-ups. */
export const ranLately = (outlet: string, now: Ms, days = 45): { id: Id; title: string; at: Ms }[] =>
  press
    .get()
    .articles.filter(
      (a) => (outletById(outlet)?.domain ?? outlet) === a.outletDomain && now - a.publishedAt < days * DAY
    )
    .slice(0, 6)
    .map(({ id, title, publishedAt }) => ({ id, title, at: publishedAt }));

/** At most so many stories a day in one newsroom, unless something really big happens. */
const PER_DAY = 2;

interface Pitch {
  event: Headline;
  outlet: Outlet;
}

function pitches(now: Ms): Pitch[] {
  const waiting = new Set(press.get().inbox);
  const events = headlines.get().items.filter((event) => waiting.has(event.id) && now - event.at < 3 * DAY);
  return events.flatMap((event) =>
    interested(outlets(), event)
      .filter((outlet) => {
        const today = press
          .get()
          .stories.filter((s) => s.outlet === outlet.id && s.stage !== 'spiked' && now - s.startedAt < DAY);
        return (
          !today.some((s) => s.headlineId === event.id) && (today.length < PER_DAY || event.importance > 0.5)
        );
      })
      .map((outlet) => ({ event, outlet }))
  );
}

const done = (ids: Id[]): void => {
  const seen = new Set(ids);
  press.set((s) => void (s.inbox = s.inbox.filter((id) => !seen.has(id))));
};

/** The editors sit down over everything that came in since the last time. */
async function conference(at: Ms): Promise<void | { retryIn: Ms }> {
  const seen = press.get().inbox;
  const list = pitches(at).slice(0, 14);
  if (!list.length) return done(seen);
  if (!brainAvailable('ambient')) return { retryIn: 30 * MINUTE };
  const refs = list.map((_, i) => `s${i + 1}`) as [string, ...string[]];
  const big = [...new Set(list.map(({ event }) => event))].filter(isBig);
  const houses = orgsIn('media').filter(
    ({ domain }) => !press.get().stories.some((s) => s.outlet === domain && at - s.startedAt < 2 * DAY)
  );
  const rooms = [...new Set(list.map(({ outlet }) => outlet))];
  const ran = rooms.flatMap((outlet) => ranLately(outlet.id, at).map((a) => ({ ...a, outlet })));
  const inWork = press
    .get()
    .stories.filter(({ stage }) => stage === 'writing' || stage === 'asked')
    .flatMap((story) => {
      const outlet = rooms.find(({ id }) => id === story.outlet);
      return outlet ? [`${outlet.name}: ${oneLine(story.title)} (${oneLine(story.angle)})`] : [];
    });
  const events = [...new Set(list.map(({ event }) => event))];
  const { decisions, big: covered } = await brain.json({
    task: 'press.desk',
    lane: 'ambient',
    system: SYSTEM,
    maxTokens: 3000,
    schema: z.object({
      decisions: z
        .array(
          z.object({
            ref: z.enum(refs),
            decision: z.enum(['skip', 'brief', 'article', 'ask_first', 'update']),
            angle: z.string(),
            updates: z.enum(['none', ...ran.map((_, i) => `r${i + 1}`)]),
            subject: z.string().describe('ask_first only, otherwise empty'),
            letter: z.string().describe('ask_first only, otherwise empty'),
            hours: z.number(),
            slip: z.object({ stands: z.string(), read: z.string() })
          })
        )
        .describe('one per ref'),
      big: z.array(
        z.object({
          event: z.enum(['none', ...big.map((event) => `e${events.indexOf(event) + 1}`)]),
          organisation: z.enum(['none', ...houses.map(({ name }) => name)]),
          angle: z.string()
        })
      )
    }),
    prompt: `${worldBrief({ news: 0 })}
<newsrooms>
${rooms.map((outlet) => `${outlet.name}: ${outlet.voice}`).join('\n')}
</newsrooms>
<events>
${events.map((event, i) => `e${i + 1}: ${line(event)}`).join('\n')}
</events>
<ran>
${ran.map((a, i) => `r${i + 1}: ${a.outlet.name}: ${oneLine(a.title)}`).join('\n') || 'nothing yet'}
</ran>
${inWork.length ? `<in_work>\n${inWork.join('\n')}\n</in_work>\n` : ''}<to_decide>
${list.map(({ event, outlet }, i) => `${refs[i]}: ${outlet.name} on e${events.indexOf(event) + 1}`).join('\n')}
</to_decide>
${big.length ? `<big>${big.map((event) => `e${events.indexOf(event) + 1}`).join(', ')}</big>` : ''}
${playerEmail() ? '' : 'The player has no address anybody knows: ask_first is not possible.'}`
  });

  for (const decision of decisions) {
    const pitch = list[refs.indexOf(decision.ref)];
    if (!pitch || decision.decision === 'skip') continue;
    const { event, outlet } = pitch;
    const earlier = ran[Number(decision.updates.slice(1)) - 1];
    const updating = decision.decision === 'update' && earlier?.outlet === outlet ? earlier.id : undefined;
    const asks = decision.decision === 'ask_first' && event.about === 'player' && decision.letter.trim();
    const { stands, read } = decision.slip;
    const misread = !updating && !!read.trim() && !!stands.trim() && event.facts.includes(stands);
    const story = startStory({
      outlet: outlet.id,
      event,
      ...(misread && {
        title: event.title.replaceAll(stands, () => read),
        facts: event.facts.replaceAll(stands, () => read),
        slip: `it says "${read.trim()}", but it is "${stands.trim()}".`
      }),
      angle: decision.angle,
      kind: decision.decision === 'brief' ? 'brief' : 'article',
      articleId: updating,
      at
    });
    if (asks)
      askForComment(story.id, {
        subject: decision.subject,
        letter: decision.letter,
        hours: decision.hours,
        at: story.startedAt
      });
  }
  for (const { event, organisation, angle } of covered.slice(0, 2 * big.length)) {
    const org = houses.find(({ name }) => name === organisation);
    const about = events[Number(event.slice(1)) - 1];
    if (org && about && big.includes(about))
      startStory({
        outlet: org.domain,
        event: about,
        angle: angle.trim() || 'What happened, to whom, and why it matters.',
        kind: 'brief',
        at
      });
  }
  done(seen);
}

export function startStory(input: {
  outlet: string;
  event?: Headline;
  title?: string;
  facts?: string;
  angle: string;
  kind: 'article' | 'brief';
  importance?: number;
  articleId?: Id;
  authorId?: Id;
  slip?: string;
  at: Ms;
}): Story {
  const { event, outlet } = input;
  // The editors may sit down late, over a desk that has filled up since: nothing is written before it happened.
  const at = Math.max(input.at, event?.at ?? 0);
  const ours = outletById(outlet);
  const id = newId('story');
  const importance = input.importance ?? event?.importance ?? 0.1;
  const story: Story = {
    id,
    outlet,
    headlineId: event?.id,
    authorId: input.authorId ?? (ours && reporterFor(ours, event?.id ?? id).id),
    title: input.title ?? event?.title ?? '',
    facts: input.facts ?? event?.facts ?? '',
    angle: input.angle,
    kind: input.kind,
    importance,
    stage: 'writing',
    startedAt: at,
    answers: [],
    articleId: input.articleId,
    slip: input.slip
  };
  press.set((s) => void s.stories.unshift(story));
  schedule(
    'chrome.press.write',
    { storyId: id },
    { at: at + writingTime(story.kind, importance, id), key: `press:${id}` }
  );
  return story;
}

/** Writes to the player and holds the story until they answer or the time is up. */
export function askForComment(
  storyId: Id,
  input: { subject: string; letter: string; hours: number; at: Ms }
): Email | null {
  const story = storyById(storyId);
  const reporter = story?.authorId ? getActor(story.authorId) : undefined;
  const outlet = outletById(story?.outlet);
  const address = reporter?.handles.email;
  if (!story || !reporter || !address || !playerEmail()) return null;
  const deadline = input.at + answerTime(story.importance, input.hours);
  const by = inHomeTime(deadline, { weekday: 'long', hour: 'numeric', minute: '2-digit' });
  // About the company the player runs, a reporter writes to its press office.
  const about = roleNamedIn(`${story.title} ${story.facts}`);
  const email = deliverEmail({
    to: (about && companyAddress(about.companyId, 'press')) ?? undefined,
    from: { name: reporter.name, email: address },
    subject: input.subject.trim() || `Question for a story: ${story.title}`,
    text: `${input.letter.trim()}\n\nI need your answer by ${by}. Anything you write back can be quoted.\n\n${reporter.name}\n${outlet?.name ?? reporter.occupation ?? ''}`,
    actorId: reporter.id,
    provenance: reporter.real ? 'simulated' : 'fictional',
    at: input.at
  });
  if (!email) return null;
  changeStory(storyId, (s) => {
    s.stage = 'asked';
    s.question = input.letter.trim();
    s.deadline = deadline;
    s.threadId = email.threadId;
  });
  schedule('chrome.press.write', { storyId }, { at: deadline, key: `press:${storyId}` });
  noteAbout(
    reporter.id,
    `Asked the player for comment on "${story.title}", answer needed by ${by}. The story runs either way.`
  );
  record({
    text: `${reporter.name} of ${outlet?.name ?? 'a newspaper'} asked ${playerName()} for comment on a story: ${story.title}`,
    who: [reporter.id],
    weight: 0.35,
    at: input.at,
    key: `press:${storyId}:asked`
  });
  return email;
}

/** An answer to a reporter goes into the story, which then does not wait any longer than the writing takes. */
function hear(email: Email): void {
  const story = press
    .get()
    .stories.find((s) => s.threadId === email.threadId && (s.stage === 'asked' || s.stage === 'published'));
  const text = answerIn(email.text);
  if (!story || !text) return;
  changeStory(story.id, (s) => void s.answers.push({ at: email.at, text: text.slice(0, 4000) }));
  if (story.stage === 'published') {
    // Too late for the article: a short addition, once.
    if (story.answers.length || email.at - (story.deadline ?? 0) > 5 * DAY) return;
    schedule(
      'chrome.press.write',
      { storyId: story.id },
      { at: email.at + 40 * MINUTE, key: `press:${story.id}` }
    );
    return;
  }
  const at = Math.min(story.deadline ?? Infinity, email.at + rng(story.id).float(25, 70) * MINUTE);
  if (story.authorId)
    noteAbout(
      story.authorId,
      `Has the player's answer for "${story.title}" and is writing now: the piece goes online today at ${inHomeTime(at, { hour: 'numeric', minute: '2-digit' })} with what is known by then. Whatever is still needed for it has to be asked within minutes, or it is too late. Most reporters just thank and write.`
    );
  schedule('chrome.press.write', { storyId: story.id }, { at, key: `press:${story.id}` });
}

/** From this weight on a real news organisation would cover it as well. */
export const REAL_PRESS = 0.6;

/** What everybody knows is so is in the papers, whoever it is about. No house that exists reports a war that is none. */
const isBig = (event: Headline): boolean =>
  isTrue(event)
    ? event.importance >= 0.42 && !event.title.startsWith('SIMULATED')
    : event.importance >= REAL_PRESS && event.about === 'player';

/** Facts about the player that belong into nearly every story and are public. */
export function background(): string {
  const company = currentCompany();
  return company
    ? `${playerName()} runs ${company.name} (${company.sector}). ${oneLine(company.description)}`
    : `${playerName()} has no registered company.`;
}

function take(event: Headline): void {
  if (!interested(outlets(), event).length && event.importance < REAL_PRESS) return;
  press.set((s) => void s.inbox.push(event.id));
  const at = event.at + paced(noticeIn(event.importance));
  const [waiting] = pendingTasks('chrome.press.desk');
  // One conference for everything; a bigger event brings it forward.
  if (!waiting || waiting.at > at) schedule('chrome.press.desk', {}, { at, key: 'chrome.press.desk' });
}

const passing = (error: unknown): { retryIn: Ms } => {
  if (error instanceof BrainError) return { retryIn: error.problem === 'refused' ? 6 * HOUR : 20 * MINUTE };
  throw error;
};

export function openDesk(): Unsubscribe {
  /* One conference at a time. What comes in while the editors still talk, as when a week is skipped, is heard by the next
     one, which knows what has been given out by then. */
  let sitting: Promise<unknown> = Promise.resolve();
  const stops = [
    bus.on('headline', take),
    bus.on('mail.sent', hear),
    onTask('chrome.press.desk', (_, task) => {
      const next = sitting.then(() => conference(Math.max(task.at, clock.now() - DAY)).catch(passing));
      sitting = next.catch(() => undefined);
      return next;
    })
  ];
  return () => stops.forEach((stop) => stop());
}

export const askedFor = (story: Story): string =>
  story.answers.length
    ? story.answers.map(({ text }) => quoted(text)).join('\n    ')
    : 'no answer arrived before the deadline';
