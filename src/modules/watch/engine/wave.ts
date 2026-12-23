import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp } from '@/kernel/rng';
import { cancelTask, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { inHomeTime, worldBrief } from '@/world/brief';
import { currentCompany } from '@/world/company';
import { standMark } from '@/world/fans/mark';
import { controls } from '@/world/holdings';
import { recall } from '@/world/journal';
import { carry } from './act';
import { looksPerDay, mostNews, noticedAfter, roundSize } from './interest';
import { meet, slot, Someone } from './people';
import { laterOn } from './read';
import { changeById, editMatter, matterById, saidById, turnAway, watch } from './state';
import { acquaintances, audience, handleOf, isOurs, nameOf, PLAYER, subjectCard } from './subjects';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Change, Matter, Said, Voice } from './state';

const SYSTEM = `You play the public that watches a company, a site or a person: people who notice what was changed or promised, each for a reason of their own. You decide who cares and what they really do.
Who comes by depends on what it is: a customer checking a price before paying, somebody who recommended it to a friend, a competitor, a trade journalist, somebody who compares versions of terms for a living or as a hobby, somebody who was about to sign up. Give each a reason to have looked at exactly this, now. <seats> are bare facts about people nobody has met; whoever takes a seat becomes one particular person that fits them. <known> are people who have had to do with them before; they come first when it was them who relied on it.
Most people shrug. Use as few people as would really do something, none when nobody would: small, fair or kind changes go by without a word. Never more than the number under "at most". Nobody speaks for the crowd, no two say the same, and they do not all have the same opinion: somebody may defend it.
What each may do, leave the rest empty:
- post: what they write on X, the way this person writes: from four words to three sentences. The quote and the day only when they would. Tag @handle when they want an answer. No hashtags, no slogans, no summary of the case, never like a press release. picture: true when they put the two versions of the page next to each other.
- mail_subject, mail: what they write to the company, when <contact> says there is a way. As long as such a mail is: two to eight sentences, with what they want.
- money_back: dollars they want back, only what they can really have paid; 0 otherwise.
- leaves: they stop using or paying for it.
- complaint: what they tell the office in charge of false advertising or consumers, in two sentences; only when it is worth the trouble to them.
- deed: something else they do that has consequences for others, in one sentence: collect everybody who paid, call a journalist, tell the player's partner. At most one person has one. Telling friends, bookmarking, taking a screenshot or not coming back is none.
- mood: how they now feel about the player, -60 to 20.
- minutes: after how many minutes they do it. The first is at 0, others take minutes to a day.
With old pages in everybody's hands a denial makes it worse. An honest answer with a remedy calms most, not all; an apology without one calms few. Whoever was satisfied goes under settled.
verdict: only for a promise whose day has come. kept when <facts> or <page_now> show it was done, broken when they show it was not or when nothing at all shows it, unclear when they contradict each other.
title: what people hold against them, or thank them for, in under nine words, no verdict of your own.
turned: how many of 100 customers this really drives away: 0 for most things, 1 to 5 for a price or a term that got worse, more only for a betrayal.
news: what a trade reporter would pass on to the desk: title under 14 words, facts in two to four sentences with the exact quotes, days and what people say, all from here. importance 0 to 1: 0.02 a tiny site changed its price, 0.1 a niche talks about it, 0.3 trade press, 0.6 national news, 0.9 everybody. Empty title when no newsroom would touch it, which is usual.
Quote only words that stand here, letter for letter. Do not invent numbers, events, other customers' names or what the player thinks. Real private people do not appear; politicians, deaths and crimes do not either.`;

const dayOf = (at: Ms): string => inHomeTime(at, { month: 'long', day: 'numeric', year: 'numeric' });
const quote = (said: Said): string =>
  `"${oneLine(said.words)}" (${oneLine(said.where)}, ${dayOf(said.at)}${said.dueAt ? `, due by ${dayOf(said.dueAt)}` : ''}) [${said.state}${said.note ? `: ${oneLine(said.note)}` : ''}]`;

export const difference = ({ parts, where, at, before }: Change): string =>
  `${oneLine(where)}, changed on ${dayOf(at)}${before ? `; the version before is from ${dayOf(before)}` : ''}\n${parts
    .map(
      ({ was, now, what }) =>
        `- before: ${was ? `"${oneLine(was)}"` : '(nothing)'}\n  now: ${now ? `"${oneLine(now)}"` : '(gone)'}\n  means: ${oneLine(what)}`
    )
    .join('\n')}`;

/** What the page says right now, when it is one of the player's. */
const pageNow = (url: string): string => {
  const { host = '', pathname = '/' } = URL.canParse(url) ? new URL(url) : {};
  return watch.get().pages[`${host}${pathname === '/' ? '/' : pathname}`]?.versions.at(-1)?.text ?? '';
};

/** How somebody outside can write to them: without an address on the page there is no mail. */
function contactOf(by: Id, url: string): { line: string; mail: 'mail' | 'support' | null; to?: string } {
  if (!isOurs(by)) return { line: 'their support form', mail: 'support' };
  if (controls(by)) return { line: 'a support form, read by its staff', mail: 'support' };
  const to = [...pageNow(url).matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)].map(([address]) => address)[0];
  if (to) return { line: `the page gives ${to}`, mail: 'mail', to };
  return { line: 'no address anywhere; only X is left', mail: null };
}

type Cause = 'change' | 'due' | 'answer' | 'silence';
const CAUSE: Record<Cause, string> = {
  change: 'Somebody has just noticed the difference.',
  due: 'The day by which this was promised is over. Somebody remembers and looks what became of it.',
  answer:
    'They have responded, see <answers>. How do those who spoke up take it, and does anybody new come in?',
  silence:
    'Some days have gone by without a word to those who spoke up. Who lets it rest, who comes back to it, and does anybody go further now?'
};

interface Round {
  cause: Cause;
  by: Id;
  name: string;
  url: string;
  host?: string;
  change?: Change;
  said: Said[];
  matter?: Matter;
  stakes: number;
  at: Ms;
}

async function round(input: Round): Promise<{ matter?: Matter; verdict: string }> {
  const { cause, by, name, url, host, change, said, stakes, at } = input;
  const people = audience(by, host);
  const size = roundSize(people);
  const spoke = input.matter?.voices.filter((voice) => voice.at <= at) ?? [];
  const earlier = [...new Map(spoke.map((voice) => [voice.actorId, voice])).values()].slice(-6);
  const near = isOurs(by)
    ? acquaintances(earlier.map(({ actorId }) => actorId)).filter(
        ({ id }) => !earlier.some(({ actorId }) => actorId === id)
      )
    : [];
  const known = [
    ...earlier.map(({ actorId, name: who, who: what }) => ({ id: actorId, line: `${who}, ${what}` })),
    ...near
  ];
  const seedOf = (i: number): string =>
    `watch:${input.matter?.id ?? change?.id ?? said[0]?.id}:${input.matter?.rounds ?? 0}:${i}`;
  const seats = Array.from({ length: size }, (_, i) => slot(seedOf(i)));
  const refs = [...known.map((_, i) => `k${i + 1}`), ...seats.map((_, i) => `n${i + 1}`)];
  const contact = contactOf(by, url);
  const page = pageNow(url);
  const handle = handleOf(by);
  const facts =
    cause === 'due' || cause === 'silence'
      ? recall({
          about: `${name} ${said.map(({ words, about }) => `${words} ${about}`).join(' ')}`,
          limit: 10,
          at
        })
      : [];
  const answer = await brain.json({
    task: 'watch.people',
    lane: isOurs(by) ? 'react' : 'ambient',
    system: SYSTEM,
    maxTokens: 3200,
    schema: z.object({
      people: z.array(
        z.object({
          ref: z.enum(refs as [string, ...string[]]),
          ...Someone,
          why: z.string().describe('who they are to them and why they looked, under 14 words'),
          post: z.string(),
          picture_of_both: z.boolean(),
          mail_subject: z.string(),
          mail: z.string(),
          money_back: z.number(),
          leaves: z.boolean(),
          complaint: z.string(),
          deed: z.string(),
          mood: z.number(),
          minutes: z.number()
        })
      ),
      settled: z.array(z.enum(['none', ...known.map((_, i) => `k${i + 1}`)] as [string, ...string[]])),
      verdict: z.enum(['none', 'kept', 'broken', 'unclear']),
      title: z.string(),
      turned: z.number(),
      news: z.object({ title: z.string(), facts: z.string(), importance: z.number() })
    }),
    prompt: `${worldBrief({ news: 3, at })}
<about>
${oneLine(subjectCard(by, name, host))}${handle ? ` On X: @${handle}.` : ''}
</about>
<contact>${contact.line}</contact>
${change ? `<change>\n${difference(change)}\n</change>` : ''}
${said.length ? `<said>\n${said.map(quote).join('\n')}\n</said>` : ''}
${page ? `<page_now>\n    ${quoted(page.slice(0, 1200))}\n</page_now>` : ''}
${facts.length ? `<facts>\n${facts.join('\n')}\n</facts>` : ''}
${
  spoke.length
    ? `<so_far>\n${spoke
        .slice(-8)
        .map((v) => `${oneLine(v.name)} (${v.how}): ${oneLine(v.text).slice(0, 260)}`)
        .join('\n')}\n</so_far>`
    : ''
}
${
  input.matter?.answers.length
    ? `<answers>\n${input.matter.answers
        .slice(-4)
        .map((a) => `${dayOf(a.at)}, ${oneLine(a.where)}: ${oneLine(a.text)}`)
        .join('\n')}\n</answers>`
    : ''
}
<known>
${known.map(({ line }, i) => `k${i + 1}: ${oneLine(line)}. ${standMark(known[i])}`).join('\n') || 'nobody'}
</known>
<seats>
${seats.map((line, i) => `n${i + 1}: ${line}`).join('\n')}
</seats>
At most ${size + (earlier.length ? 2 : 0)} people. ${CAUSE[cause]}`
  });

  const id = input.matter?.id ?? newId('matter');
  const plans: { voice: Voice; subject: string; picture: boolean; mood: number }[] = [];
  for (const one of answer.people.slice(0, size + 2)) {
    const index = refs.indexOf(one.ref);
    const actorId = index < known.length ? known[index].id : meet(seedOf(index - known.length), one).id;
    const actorName = nameOf(actorId);
    const when = at + clamp(Number.isFinite(one.minutes) ? one.minutes : 0, 0, 36 * 60) * MINUTE;
    const add = (how: Voice['how'], text: string, more: Partial<Voice> = {}): void => {
      if (!text.trim()) return;
      plans.push({
        voice: {
          id: newId('voice'),
          actorId,
          name: actorName,
          who: one.why.trim(),
          how,
          text: text.trim(),
          at: when + plans.length * 1000,
          ...more
        },
        subject: how === 'mail' ? one.mail_subject.trim() : '',
        picture: how === 'post' && one.picture_of_both && !!change,
        mood: clamp(Number.isFinite(one.mood) ? one.mood : 0, -60, 20)
      });
    };
    const wants =
      one.money_back > 0 ? { wantsCents: Math.round(clamp(one.money_back, 0, 100_000) * 100) } : {};
    const mail = contact.mail ? one.mail : '';
    if (contact.mail) add(contact.mail, mail, { ...wants, left: one.leaves });
    add('post', one.post || (!contact.mail ? one.mail : ''), {
      ...(!mail.trim() && wants),
      left: one.leaves
    });
    if (isOurs(by)) add('office', one.complaint);
    // Each is a question for the referee: one a round is what it may cost.
    if (!plans.some(({ voice }) => voice.how === 'deed')) add('deed', one.deed);
  }
  const voices = plans.map(({ voice }) => voice);
  const settled = new Set(answer.settled.flatMap((ref) => known[Number(ref.slice(1)) - 1]?.id ?? []));
  const verdict = cause === 'due' ? answer.verdict : 'none';
  const praise = verdict === 'kept';
  if (!voices.length && !input.matter && !answer.news.title.trim()) return { verdict };

  const matter: Matter = {
    id,
    by,
    name,
    title: answer.title.trim() || said[0]?.about || change?.parts[0]?.what || name,
    at,
    changeId: change?.id,
    saidIds: said.map((one) => one.id),
    voices: [],
    answers: [],
    rounds: 0,
    status: praise ? 'quiet' : 'open'
  };
  watch.set((s) => {
    let mine = s.matters.find((one) => one.id === id);
    if (!mine) {
      s.matters.unshift(matter);
      [mine] = s.matters;
    }
    mine.rounds++;
    mine.voices.push(...voices);
    for (const voice of mine.voices) if (settled.has(voice.actorId) && voice.at <= at) voice.settledAt ??= at;
  });
  for (const { voice, subject, picture, mood } of plans)
    carry({
      matterId: id,
      voiceId: voice.id,
      ...(subject && { subject }),
      ...(contact.to && { to: contact.to }),
      picture,
      mood,
      at: voice.at
    });

  const turned = clamp(answer.turned, 0, 60) / 100;
  if (turned > 0 && !praise && isOurs(by)) {
    const why = `${oneLine(matter.title)}`;
    if (host) turnAway({ host, share: turned, why, at });
    const firm = by === PLAYER ? currentCompany()?.id : by;
    if (firm)
      tryService('hq')?.affect(firm, { on: 'customers', by: -turned, rampDays: 12, fadeDays: 150, why, at });
  }
  if (isOurs(by) && by !== PLAYER && !praise && stakes >= 0.25)
    tryService('hq')?.affect(by, {
      on: 'reputation',
      by: -0.04 * stakes,
      rampDays: 2,
      fadeDays: 60,
      why: `${oneLine(matter.title)}`,
      at
    });
  const importance = Math.min(clamp(answer.news.importance, 0, 1), mostNews(people));
  if (answer.news.title.trim() && importance >= 0.03 && !input.matter?.headlineId)
    schedule(
      'watch.news',
      {
        matterId: id,
        title: answer.news.title.trim(),
        facts: answer.news.facts.trim(),
        importance,
        url
      },
      { at: at + chaos.float(20, 90) * MINUTE, key: `watch.news:${id}` }
    );
  return { matter: matterById(id), verdict };
}

/** Whoever spoke up waits for an answer, and comes back to it once when none comes. */
function waitForAnswer(matter: Matter | undefined, at: Ms): void {
  if (!matter || matter.status !== 'open' || !isOurs(matter.by) || !matter.voices.length) return;
  if (matter.rounds > 2) return;
  schedule(
    'watch.again',
    { matterId: matter.id, why: 'silence' },
    { at: at + chaos.float(1.5, 4) * DAY, key: `watch.again:${matter.id}` }
  );
}

const hostOf = (change: Change): string | undefined =>
  change.place === 'post' || change.place === 'press' ? undefined : change.where.split('/')[0];

async function notice(changeId: Id, at: Ms): Promise<void> {
  const change = changeById(changeId);
  if (!change || change.seenAt || change.undoneAt) return;
  const said = change.broke.flatMap((id) => saidById(id) ?? []);
  // The same story in another place belongs to the one people are talking about already.
  const running = watch
    .get()
    .matters.find(
      (one) =>
        one.by === change.by &&
        one.status === 'open' &&
        at - one.at < 10 * DAY &&
        one.saidIds.some((id) => change.broke.includes(id))
    );
  const { matter } = await round({
    cause: 'change',
    by: change.by,
    name: change.name,
    url: change.url,
    host: hostOf(change),
    change,
    said,
    matter: running,
    stakes: change.stakes,
    at
  });
  watch.set((s) => {
    const mine = s.changes.find(({ id }) => id === changeId);
    if (mine) mine.seenAt = at;
  });
  waitForAnswer(matter, at);
}

async function due(saidId: Id, asked: boolean, at: Ms): Promise<void> {
  const said = saidById(saidId);
  if (!said || said.state !== 'stands') return;
  const host = said.place === 'site' || said.place === 'terms' ? said.where.split('/')[0] : undefined;
  // Promised in one breath for the same day: one question about all of it.
  const together = watch
    .get()
    .said.filter(
      ({ by, url, dueAt, state }) =>
        by === said.by && url === said.url && dueAt === said.dueAt && state === 'stands'
    );
  if (!asked) {
    if (together[0].id !== saidId) return;
    const wait = noticedAfter(looksPerDay(audience(said.by, host), said.weight) * 1.5);
    if (wait !== null)
      schedule('watch.due', { saidId, asked: true }, { at: at + wait, key: `watch.due:${saidId}` });
    return;
  }
  const { matter, verdict } = await round({
    cause: 'due',
    by: said.by,
    name: said.name,
    url: said.url,
    host,
    said: together,
    stakes: said.weight,
    at
  });
  watch.set((s) => {
    if (verdict !== 'kept' && verdict !== 'broken') return;
    for (const mine of s.said)
      if (mine.state === 'stands' && together.some(({ id }) => id === mine.id))
        Object.assign(mine, {
          state: verdict,
          stateAt: at,
          ...(verdict === 'broken' && { note: 'The day passed and nobody has seen it.' })
        });
  });
  waitForAnswer(matter, at);
}

async function comeBack(matterId: Id, why: 'answer' | 'silence', at: Ms): Promise<void> {
  const matter = matterById(matterId);
  if (!matter || matter.status !== 'open' || matter.outageId) return;
  if (matter.rounds > 5 || matter.voices.every(({ settledAt }) => settledAt))
    return editMatter(matterId, (m) => Object.assign(m, { status: 'quiet', quietAt: at }));
  const change = changeById(matter.changeId ?? '');
  const said = matter.saidIds.flatMap((id) => saidById(id) ?? []);
  const before = matter.voices.length;
  const { matter: after } = await round({
    cause: why,
    by: matter.by,
    name: matter.name,
    url: change?.url ?? said[0]?.url ?? '',
    host: change ? hostOf(change) : undefined,
    change,
    said,
    matter,
    stakes: change?.stakes ?? said[0]?.weight ?? 0.3,
    at
  });
  if (why === 'answer') return waitForAnswer(after, at);
  // Whoever still wants something and got no answer thinks about what else can be done, with a lawyer if need be.
  const angry = matter.voices.filter(
    ({ settledAt, wantsCents, paidCents }) => !settledAt && wantsCents && !paidCents
  );
  if (angry.length)
    tryService('agency')?.stir({
      actorIds: [...new Set(angry.map(({ actorId }) => actorId))].slice(0, 2),
      about: `${nameOf(matter.by)} has not answered them about this: ${matter.title}. ${said.map(quote).join(' ')}`,
      within: 2 * DAY
    });
  if (after && after.voices.length === before)
    editMatter(matterId, (m) => Object.assign(m, { status: 'quiet', quietAt: at }));
}

/** What nobody has said anything about for a while is over, whether it was put right or not. */
export function calmDown(now: Ms): void {
  const tired = watch
    .get()
    .matters.filter(
      ({ status, at, voices, answers }) =>
        status === 'open' &&
        now - Math.max(at, ...voices.map((v) => v.at), ...answers.map((a) => a.at)) > 14 * DAY
    );
  for (const { id } of tired) {
    cancelTask(`watch.again:${id}`);
    editMatter(id, (m) => Object.assign(m, { status: 'quiet', quietAt: now }));
  }
}

const TOO_LATE = 6 * HOUR;
export function startWaves(): Unsubscribe[] {
  const guarded =
    <P>(run: (payload: P, at: Ms) => Promise<void>, ours: (payload: P) => boolean) =>
    async (payload: P, task: { at: Ms; since?: Ms }): Promise<void | { retryIn: Ms }> => {
      if (!brainAvailable(ours(payload) ? 'react' : 'ambient')) return { retryIn: 20 * MINUTE };
      // After an absence it happened when it was due, not now.
      const at = clock.now() - task.at < TOO_LATE ? clock.now() : task.at;
      try {
        await run(payload, at);
      } catch (error) {
        return laterOn(error, waitedFor(task));
      }
    };
  return [
    onTask(
      'watch.notice',
      guarded(
        ({ changeId }, at) => notice(changeId, at),
        ({ changeId }) => isOurs(changeById(changeId)?.by ?? '')
      )
    ),
    onTask('watch.due', (payload, task) =>
      payload.asked
        ? guarded(
            ({ saidId }: { saidId: Id }, at) => due(saidId, true, at),
            ({ saidId }) => isOurs(saidById(saidId)?.by ?? '')
          )(payload, task)
        : due(payload.saidId, false, task.at)
    ),
    onTask(
      'watch.again',
      guarded(
        ({ matterId, why }, at) => comeBack(matterId, why, at),
        () => true
      )
    )
  ];
}
