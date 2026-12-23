import { brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor, rememberActor } from '@/world/actors';
import { inHomeTime, worldBrief } from '@/world/brief';
import { receiveSms } from '@/world/comms';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { persona } from '@/world/personas';
import { homePlace, meetNeighbours } from './home';
import { thinkStreet } from './mind';
import { crime, log } from './state';
import type {} from '@/contracts/social';
import type { Ms } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'crime.cable': { what: 'power' | 'line'; hours: number };
    'crime.news': { what: 'power' | 'line'; hours: number; homes: number };
    'crime.street': { what: 'power' | 'line'; hours: number; homes: number };
  }
}

/* Cable is worth its copper. Who lives behind it finds out at the next light switch. */

const clockIn = (at: Ms): string => inHomeTime(at, { weekday: 'long', hour: 'numeric', minute: '2-digit' });

export const cable = ({ what, hours, at }: { what: 'power' | 'line'; hours: number; at?: Ms }): void =>
  void schedule('crime.cable', { what, hours }, { at: at ?? clock.now() });

export function followStreet(): void {
  onTask('crime.cable', ({ what, hours }, { at }) => {
    const place = homePlace();
    const local = tryService('local');
    if (!place || (what === 'power' ? local?.outage() : local?.lineOutage?.())) return;
    const r = rng(`cable:${at}`);
    const homes = r.int(9, 140) * 10;
    tryService('locality')?.cutHome({
      cause: what === 'power' ? 'cable stolen from our lines' : 'cable stolen along the street',
      hours,
      at,
      line: what === 'line',
      stolen: true,
      homes
    });
    crime.set((s) => {
      s.cables.push({ at, what });
      if (s.cables.length > 20) s.cables.shift();
    });
    if (what === 'line') log({ kind: 'line', text: 'The internet line went down', at });
    schedule('crime.news', { what, hours, homes }, { at: at + 2 * HOUR });
    schedule('crime.street', { what, hours, homes }, { at: at + 12 * MINUTE });
  });

  onTask('crime.news', ({ what, hours, homes }, { at }) => {
    const place = homePlace();
    if (!place) return;
    const missing = what === 'power' ? 'power' : 'internet';
    const takes =
      hours < 20 ? 'most of a day' : hours < 36 ? 'about a day' : `about ${Math.round(hours / 24)} days`;
    publishHeadline({
      title: `Cable theft leaves ${homes} homes in ${place.city} without ${missing}`,
      facts: `Thieves took cable in a residential street of ${place.city}. It happened on ${clockIn(at - 2 * HOUR)}. About ${homes} homes have no ${what === 'power' ? 'electricity' : 'internet or home phone'}. A crew has to put in new cable, which is expected to take ${takes}. Nobody was arrested.`,
      kind: 'outage',
      about: 'world',
      importance: 0.06,
      tags: ['cable theft', place.city, `${missing} outage`],
      at
    });
  });

  onTask('crime.street', async ({ what, hours, homes }, task) => {
    const place = homePlace();
    if (!place) return;
    // Yesterday's trouble is told by the news; nobody writes about it any more.
    if (waitedFor(task) > Math.min(hours * HOUR, DAY)) return;
    if (!brainAvailable('ambient')) return { retryIn: 20 * MINUTE };
    await meetNeighbours();
    const people = (tryService('locality')?.neighbours() ?? [])
      .flatMap(({ id, role }) => {
        const actor = getActor(id);
        return actor && !actor.relation.blockedPlayer ? [{ actor, role }] : [];
      })
      .slice(0, 6);
    try {
      const answer = await thinkStreet(
        [
          worldBrief({ news: 0 }),
          `<event>\n${homes} homes in the player's street in ${place.city} have had no ${what === 'power' ? 'power' : 'internet and home phone (mobile phones work, power is there)'} since ${clockIn(task.at - 12 * MINUTE)}, twelve minutes ago: the cable was stolen. The company says it takes about ${Math.round(hours)} hours.\n</event>`,
          `<neighbours>\n${people.map(({ actor, role }, i) => `${i}: ${actor.name}, ${role}. ${oneLine(actor.voice)}`).join('\n') || 'none known: texts stays empty'}\n</neighbours>`
        ].join('\n')
      );
      const now = Math.max(task.at, Math.min(clock.now(), task.at + hours * HOUR));
      for (const { who, minutes, text } of answer.texts.slice(0, 2)) {
        const known = people[who]?.actor;
        if (!known?.handles.phone || !text.trim()) continue;
        receiveSms({
          thread: known.handles.phone,
          threadName: known.name,
          actorId: known.id,
          body: text.trim().slice(0, 320),
          at: Math.min(clock.now(), Math.max(now, task.at + clamp(minutes, 5, 240) * MINUTE))
        });
      }
      const seed = `cable:${task.at}`;
      const name = oneLine(answer.post.name).slice(0, 40);
      const author = rememberActor({
        ...persona(seed),
        ...(name && {
          name,
          handles: {
            x: `${name
              .normalize('NFKD')
              .replace(/[^A-Za-z]/g, '')
              .slice(0, 11)}${rng(seed).int(10, 999)}`
          }
        }),
        occupation: oneLine(answer.post.job).slice(0, 80),
        interests: [],
        location: `${place.city}, ${place.country}`
      });
      tryService('social')?.postAs({
        actorId: author.id,
        text: answer.post.text.slice(0, 270),
        importance: 0.25
      });
    } catch (error) {
      if (error instanceof BrainError && error.problem === 'refused') return;
      return { retryIn: 20 * MINUTE };
    }
    record({
      text: `Thieves took cable in the player's street in ${place.city}; ${homes} homes were without ${what === 'power' ? 'power' : 'internet'}.`,
      public: true,
      weight: 0.25,
      at: task.at,
      key: `cable:${task.at}`
    });
  });
}
