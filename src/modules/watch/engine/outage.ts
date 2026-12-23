import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { oneLine } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor } from '@/world/actors';
import { inHomeTime, worldBrief } from '@/world/brief';
import { isOnline } from '@/os/api';
import { currentCompany } from '@/world/company';
import { heldOutages } from '@/world/levers';
import { findOrg, orgActor } from '@/world/orgs';
import { playerName } from '@/world/player';
import { siteOf } from '@/world/sites';
import { duration } from '@/ui/format';
import { carry } from './act';
import { mostNews, noticedAfter, roundSize, triedPerDay } from './interest';
import { meet, slot, Someone } from './people';
import { laterOn } from './read';
import { editMatter, editOutage, matterById, outageById, turnAway, watch } from './state';
import { acquaintances, audience, handleOf, isOurs, PLAYER, subjectCard } from './subjects';
import type {} from '@/contracts/status';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Matter, Outage, Report, Voice } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** People run into something that does not work, still or no longer. */
    'watch.outage': { outageId: Id; stage: 'found' | 'still' | 'over' };
  }
}

export const SITE = 'notjustme.live';

const SYSTEM = `Something people use has stopped working, still does not, or works again. You play those who run into it.
reports are what users type into Not Just Me, a public site where people report that something is down: first name or nickname, town and country, and what exactly does not work for them, in 3 to 14 words, each in their own way, some in another language, some with typos. They know only what they see on their own screen, not the cause. For something the whole world uses most are American and the rest from everywhere; where the player lives says nothing about them.
posts are what people write on X. "is it down for everyone or just me", a joke, rage because of a deadline, the workaround that did not work, somebody who switches to a rival, somebody dry who has seen many of these. From three words to three sentences, never like a press release, no hashtags. <status> is what the company says publicly: people read it and quote it, most of all when it says that everything works while it does not, when it says nothing new for hours, or when it is vague. Tag @handle when they want to be heard. At the end they pick the explanation apart: what it leaves out, what it admits, what was said last time; some just say it is back.
How many speak depends on how many use it: for a tiny site one person or none, for a famous product as many as allowed. Whoever is affected at work, at night or on another continent is so in their own way. <seats> are bare facts about people nobody has met; whoever takes one becomes one particular person that fits them. <known> have had to do with them before.
leaves: this person has had enough and moves on. turned: how many of 100 customers this drives away for good, usually 0, 1 or 2 after many hours or the third time in a month.
title: what is not working, as people would head it, in under eight words.
minutes: how long after the first one each of them speaks.
Never give numbers of users, requests, reports or traffic: nobody outside knows them. Do not invent a cause, an attack, a leak or words of the company. Quote only what stands in <status>.`;

const clockTime = (at: Ms): string =>
  inHomeTime(at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/**
 * What does not work at the player's companies, and what works again. The words of a failure stay in posts, news and
 * memories: without its end next to them people go on talking for days as if it were still going on.
 */
export const outageLines = (now: Ms): string[] =>
  watch
    .get()
    .outages.filter(
      ({ by, from, endedAt }) => from <= now && (!endedAt || now - endedAt < 10 * DAY) && isOurs(by)
    )
    .toSorted((a, b) => b.from - a.from)
    .slice(0, 2)
    .map(({ name, what, from, endedAt }) =>
      endedAt && endedAt <= now
        ? `${name} failed on ${clockTime(from)} for ${duration(Math.max(MINUTE, endedAt - from))} (${oneLine(what)}). That is over: since ${clockTime(endedAt)}, ${duration(Math.max(MINUTE, now - endedAt))} ago, everything works. Whoever mentions it now speaks of the past.`
        : `${name} does not work right now, for ${duration(Math.max(MINUTE, now - from))} already: ${oneLine(what)}.`
    );

/** At most so many outages of others a day that people are played for. */
const OTHERS = 5;

function begin(input: Omit<Outage, 'reports' | 'rounds'>, now: Ms): void {
  if (outageById(input.id)) return;
  watch.set((s) => void s.outages.unshift({ ...input, reports: [], rounds: 0 }));
  const ours = isOurs(input.by);
  if (!ours) {
    const today = watch.get().others.filter((at) => Math.abs(now - at) < DAY).length;
    if (today >= OTHERS) return;
    watch.set((s) => void s.others.push(now));
  }
  const wait = noticedAfter(triedPerDay(audience(input.by, input.statusUrl ? undefined : input.domain)));
  if (wait === null) return;
  // The first ones think it is them.
  const at = input.from + wait - 6 * MINUTE + chaos.float(2, 7) * MINUTE;
  if (at < (input.endedAt ?? input.until ?? Infinity))
    schedule(
      'watch.outage',
      { outageId: input.id, stage: 'found' },
      { at: Math.max(at, input.from), key: `watch.outage:${input.id}` }
    );
}

function end(outage: Outage, at: Ms): void {
  if (outage.endedAt) return;
  editOutage(outage.id, (one) => void (one.endedAt = at));
  // Nobody noticed it, or it was over in no time: nobody talks about it afterwards.
  if (!outage.rounds || at - outage.from < 25 * MINUTE)
    return editOutage(outage.id, (one) => void (one.closed = true));
  schedule(
    'watch.outage',
    { outageId: outage.id, stage: 'over' },
    { at: at + chaos.float(15, 60) * MINUTE, key: `watch.outage:${outage.id}` }
  );
}

/** Sites of the player that nobody can open, and why. Null while the phone itself is offline and cannot tell. */
function deadSites(): { host: string; by: Id; what: string }[] | null {
  const web = tryService('web');
  if (!web || !isOnline()) return null;
  const { pages, broken } = watch.get();
  return Object.entries(pages).flatMap(([key, { by }]) => {
    const host = key.slice(0, key.indexOf('/'));
    if (!key.endsWith(`${host}/`) || !isOurs(by)) return [];
    if (broken[host]) return [{ host, by, what: broken[host].what }];
    const answer = web.resolve(`https://${host}/`);
    if (answer.kind === 'deployment' && answer.projectId) return [];
    if (answer.kind === 'offline') return [{ host, by, what: `the browser says ${answer.reason}` }];
    if (answer.kind === 'nxdomain') return [{ host, by, what: 'the address cannot be found any more' }];
    if (answer.kind === 'parked') return [{ host, by, what: 'the address leads to a parking page' }];
    return answer.kind === 'deployment' ? [{ host, by, what: 'the page answers 404 not found' }] : [];
  });
}

/** Every minute: what is not working, and what works again. Costs nothing while everything does. */
export function lookAround(now: Ms): void {
  const { lookedAt } = watch.get();
  const since = Math.max(lookedAt || now - 2 * HOUR, now - 14 * DAY);
  const failing = tryService('status')?.outages?.(Math.min(since, now - 2 * MINUTE)) ?? [];
  // What somebody else holds up is no failure, but people run into it all the same.
  const products = [
    ...failing,
    ...heldOutages(Math.min(since, now - 2 * MINUTE), now).filter(
      ({ id }) => !failing.some((one) => one.id === id)
    )
  ];
  for (const { id, domain, endedAt, said, ...rest } of products) {
    const org = findOrg(domain);
    if (!org) continue;
    const known = outageById(id);
    if (!known) begin({ id, by: orgActor(org).id, domain, ...rest, said, ...(endedAt && { endedAt }) }, now);
    else {
      if (known.said.length !== said.length) editOutage(id, (one) => void (one.said = said));
      if (endedAt) end(known, endedAt);
    }
  }
  const dead = deadSites();
  for (const { host, by, what } of dead ?? []) {
    if (watch.get().outages.some((one) => one.domain === host && !one.endedAt)) continue;
    begin({ id: newId('down'), by, name: host, domain: host, what, from: now, said: [] }, now);
  }
  for (const outage of watch.get().outages) {
    if (outage.endedAt) continue;
    if (outage.until) {
      if (outage.until <= now) end(outage, outage.until);
    } else if (outage.id.startsWith('pause:')) {
      if (!products.some(({ id }) => id === outage.id)) end(outage, now);
    } else if (!outage.statusUrl && dead && !dead.some(({ host }) => host === outage.domain))
      end(outage, now);
  }
  // Saved once in a while only: a minute more or less makes no difference.
  if (now - lookedAt > 10 * MINUTE) watch.set((s) => void (s.lookedAt = now));
}

async function speak(outage: Outage, stage: 'found' | 'still' | 'over', at: Ms): Promise<void> {
  const { id, by, name, domain, what, from, statusUrl, endedAt } = outage;
  const ours = isOurs(by);
  const host = statusUrl ? undefined : domain;
  const people = audience(by, host);
  const size = roundSize(people);
  const small = people < 1500;
  const seedOf = (i: number): string => `down:${id}:${outage.rounds}:${i}`;
  const near = ours ? acquaintances([]).slice(0, 3) : [];
  const seats = Array.from({ length: size }, (_, i) => slot(seedOf(i)));
  const refs = [...near.map((_, i) => `k${i + 1}`), ...seats.map((_, i) => `n${i + 1}`)];
  const said = outage.said.filter((one) => one.at <= at);
  const handle = handleOf(by);
  const matter = watch.get().matters.find(({ outageId }) => outageId === id);
  const already = [...outage.reports.slice(-4), ...(matter?.voices.slice(-5) ?? [])].map(
    ({ name: who, text }) => `${oneLine(who)}: ${oneLine(text).slice(0, 180)}`
  );
  const lately = watch
    .get()
    .outages.filter(
      (one) => one.id !== id && one.domain === domain && from - one.from < 30 * DAY && one.rounds
    )
    .map(
      (one) => `${clockTime(one.from)}${one.endedAt ? `, lasted ${duration(one.endedAt - one.from)}` : ''}`
    );
  const answer = await brain.json({
    task: 'watch.down',
    lane: ours ? 'react' : 'ambient',
    system: SYSTEM,
    maxTokens: 2600,
    schema: z.object({
      reports: z.array(
        z.object({ name: z.string(), place: z.string(), text: z.string(), minutes: z.number() })
      ),
      posts: z.array(
        z.object({
          ref: z.enum(refs as [string, ...string[]]),
          ...Someone,
          text: z.string(),
          minutes: z.number(),
          leaves: z.boolean()
        })
      ),
      title: z.string(),
      turned: z.number()
    }),
    prompt: `${worldBrief({ news: 2, at })}
<about>
${oneLine(subjectCard(by, name, host))}${handle ? ` On X: @${handle}.` : ''}
</about>
<trouble>
${oneLine(what)}. Since ${clockTime(from)}, now ${duration(Math.max(MINUTE, (endedAt && endedAt <= at ? endedAt : at) - from))} long.${endedAt && endedAt <= at ? ` It works again since ${clockTime(endedAt)}.` : ''}${lately.length ? ` Earlier in the last month: ${lately.join('; ')}.` : ''}
</trouble>
<status>
${
  said.map((one) => `${clockTime(one.at)}: ${oneLine(one.text)}`).join('\n') ||
  (statusUrl
    ? `${statusUrl} says: All Systems Operational.`
    : 'There is no status page. Nobody has said anything.')
}
</status>
${already.length ? `<so_far>\n${already.join('\n')}\n</so_far>` : ''}
<known>
${near.map(({ line }, i) => `k${i + 1}: ${oneLine(line)}`).join('\n') || 'nobody'}
</known>
<seats>
${seats.map((line, i) => `n${i + 1}: ${line}`).join('\n')}
</seats>
${stage === 'over' ? 'It is over. No reports any more, only posts.' : `Up to ${small ? 1 : stage === 'found' ? 8 : 5} reports.`} Up to ${size} posts. ${{ found: 'People are just finding out; the company may not even know.', still: 'It has been like this for a while now.', over: 'What do people make of it, and of the explanation if there is one?' }[stage]}`
  });

  const minutes = (value: number): Ms => clamp(Number.isFinite(value) ? value : 0, 0, 90) * MINUTE;
  const latest = outageById(id)?.endedAt ?? Infinity;
  const reports: Report[] =
    stage === 'over'
      ? []
      : answer.reports
          .slice(0, small ? 1 : 8)
          .map((one) => ({
            id: newId('rep'),
            name: one.name.trim().slice(0, 40),
            place: one.place.trim().slice(0, 60),
            text: one.text.trim().slice(0, 200),
            at: at + minutes(one.minutes) / 2
          }))
          .filter((one) => one.text && one.at < latest);
  const plans = answer.posts.slice(0, size).flatMap(({ text, minutes: after, ref, leaves, ...who }) => {
    if (!text.trim()) return [];
    const index = refs.indexOf(ref);
    const actorId = index < near.length ? near[index].id : meet(seedOf(index - near.length), who).id;
    const voice: Voice = {
      id: newId('voice'),
      actorId,
      name: getActor(actorId)?.name ?? who.name,
      who: who.work.trim() || 'uses it',
      how: 'post',
      text: text.trim(),
      at: at + minutes(after),
      left: leaves
    };
    return [voice];
  });
  editOutage(id, (one) => {
    one.reports.push(...reports);
    one.reports = one.reports.slice(-60);
    one.rounds++;
    if (stage === 'over') one.closed = true;
  });
  if (plans.length) {
    const matterId = matter?.id ?? newId('matter');
    watch.set((s) => {
      const known = s.matters.find((one) => one.id === matterId);
      if (known) known.voices.push(...plans);
      else
        s.matters.unshift({
          id: matterId,
          by,
          name,
          title: answer.title.trim() || `${name} is down`,
          at,
          saidIds: [],
          outageId: id,
          voices: plans,
          answers: [],
          rounds: 1,
          status: 'open'
        } satisfies Matter);
    });
    if (stage === 'over') editMatter(matterId, (m) => Object.assign(m, { status: 'quiet', quietAt: at }));
    for (const voice of plans)
      carry({
        matterId,
        voiceId: voice.id,
        picture: false,
        mood: ours ? (voice.left ? -20 : -6) : 0,
        at: voice.at
      });
    // Failures of the labs reach the newsrooms by themselves, see their status page.
    if (ours && host && people >= 1500 && !matterById(matterId)?.headlineId)
      schedule(
        'watch.news',
        {
          matterId,
          title: `${name} is down`,
          facts: `${host}, run by ${playerName()}, has not been working since ${clockTime(from)}: ${what}.`,
          importance: Math.min(0.16, mostNews(people)),
          url: `https://${host}`
        },
        { at: at + 40 * MINUTE, key: `watch.news:${matterId}` }
      );
  }
  const turned = clamp(answer.turned, 0, 30) / 100;
  if (ours && turned) {
    const why = `${name} did not work for ${duration(Math.max(MINUTE, at - from))}`;
    if (host) turnAway({ host, share: turned, why, at });
    const firm = by === PLAYER ? currentCompany()?.id : by;
    if (firm)
      tryService('hq')?.affect(firm, { on: 'customers', by: -turned, rampDays: 5, fadeDays: 60, why, at });
  }
  // While it lasts people come back to it, ever more seldom.
  if (stage !== 'over' && outage.rounds < (ours ? 2 : 0))
    schedule(
      'watch.outage',
      { outageId: id, stage: 'still' },
      {
        at: at + [50 * MINUTE, 4 * HOUR, 20 * HOUR][outage.rounds] * chaos.float(0.8, 1.3),
        key: `watch.outage:${id}`
      }
    );
}

/** The player says on the site that it does not work for them either. */
export function reportAs(outageId: Id, text: string, place: string): void {
  editOutage(
    outageId,
    (one) =>
      void one.reports.push({
        id: newId('rep'),
        name: playerName(),
        place,
        text: text.slice(0, 200),
        at: clock.now()
      })
  );
}

export function startOutages(): Unsubscribe[] {
  return [
    // A bank, a cloud, a shop: whatever the world decides has stopped working.
    bus.on('headline', ({ kind, actorId, title, facts, at, tags, id }) => {
      const actor = kind === 'outage' && actorId ? getActor(actorId) : undefined;
      // The labs have status pages, and what goes round here already is known.
      const labs = tryService('race')?.labs() ?? [];
      if (!actor || tags.includes('promise') || labs.some((lab) => tags.includes(lab.id))) return;
      const domain = siteOf(actor.id);
      if (!domain || !actor.simulatable) return;
      if (watch.get().outages.some((one) => one.domain === domain && !one.endedAt)) return;
      begin(
        {
          id: `news:${id}`,
          by: actor.id,
          name: actor.name,
          domain,
          what: facts.includes(title) ? facts.slice(0, 240) : title,
          from: at - 10 * MINUTE,
          until: at + chaos.float(1, 6) * HOUR,
          said: []
        },
        at
      );
    }),
    onTask('watch.outage', async ({ outageId, stage }, task) => {
      const outage = outageById(outageId);
      if (!outage || outage.closed) return;
      const over = outage.endedAt !== undefined && outage.endedAt <= task.at;
      if (stage !== 'over' && over) return;
      if (waitedFor(task) > DAY) return;
      if (!brainAvailable(isOurs(outage.by) ? 'react' : 'ambient')) return { retryIn: 10 * MINUTE };
      try {
        await speak(outage, stage, clock.now() - task.at < 10 * MINUTE ? clock.now() : task.at);
      } catch (error) {
        return laterOn(error, waitedFor(task));
      }
    })
  ];
}
