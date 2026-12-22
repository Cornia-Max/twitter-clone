import { clock, MINUTE, SECOND } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule, squeeze } from '@/kernel/scheduler';
import { keepPace } from '@/world/pace';
import { post, react } from './messages';
import { channelOf, live, plans } from './state';
import type { Planned, UserId } from './types';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The next thing somebody in this conversation has made up their mind to say or do is due. */
    'slack.deliver': { channelId: Id };
  }
}

type Act = Extract<Planned, { type: 'act' }>;
let act: (channelId: Id, item: Act) => void = () => {};
export const whoActs = (how: typeof act): void => void (act = how);

const arm = (channelId: Id): void => {
  const next = plans.get().byChannel[channelId]?.[0];
  if (next) schedule('slack.deliver', { channelId }, { at: next.at, key: `slack:deliver:${channelId}` });
  else cancelTask(`slack:deliver:${channelId}`);
};

export function enqueue(channelId: Id, items: Planned[]): void {
  if (!items.length) return;
  plans.set((s) => {
    s.byChannel[channelId] = [...(s.byChannel[channelId] ?? []), ...items]
      .sort((a, b) => a.at - b.at)
      .slice(0, 90);
  });
  arm(channelId);
}

/**
 * The boss speaks, or something happens: what people were going to say anyway is off the table. Whoever is typing finishes,
 * and what somebody promised to do still happens.
 */
export function dropUnsaid(channelId: Id): void {
  const now = clock.now();
  if (!plans.get().byChannel[channelId]?.length) return;
  plans.set((s) => {
    s.byChannel[channelId] = s.byChannel[channelId].filter(
      (item) => item.type === 'act' || (item.type === 'say' && (item.typingFrom ?? item.at) <= now)
    );
  });
  arm(channelId);
}

export const pendingIn = (channelId: Id): Planned[] => plans.get().byChannel[channelId] ?? [];

function deliver(channelId: Id): void {
  const now = clock.now();
  const all = pendingIn(channelId);
  const due = all.filter(({ at }) => at <= now);
  plans.set((s) => {
    const rest = all.filter(({ at }) => at > now);
    if (rest.length) s.byChannel[channelId] = rest;
    else delete s.byChannel[channelId];
  });
  if (channelOf(channelId))
    for (const item of due) {
      if (item.type === 'say') post({ ...item.message, at: item.at });
      else if (item.type === 'react') react(channelId, item.messageId, item.emoji, item.by, 'add');
      else act(channelId, item);
    }
  arm(channelId);
}

/** How long somebody types at this, always the same for the same person. */
export const typingMs = (text: string, by: UserId): Ms =>
  clamp((text.length / rng(`typing:${by}`).float(6, 12)) * SECOND + 700, 1.3 * SECOND, 26 * SECOND);

export function typingIn(channelId: Id, plan: readonly Planned[], now: Ms, thread?: Id): UserId[] {
  const shown = live.get().typing[channelId] ?? {};
  return [
    ...new Set([
      ...plan.flatMap((item) =>
        item.type === 'say' &&
        !item.ambient &&
        item.message.thread === thread &&
        item.typingFrom !== undefined &&
        item.typingFrom <= now &&
        now < item.at
          ? [item.message.by]
          : []
      ),
      ...Object.entries(shown).flatMap(([id, until]) => (until > now ? [id] : []))
    ])
  ];
}

/** Answers come within the time the player chose. Small talk among colleagues keeps its own. */
function hasten(within: Ms): void {
  const now = clock.now();
  for (const [channelId, plan] of Object.entries(plans.get().byChannel)) {
    const mine = plan.filter(({ ambient }) => !ambient);
    const moments = squeeze(
      mine.map(({ at }) => at),
      within,
      now
    );
    if (!moments) continue;
    plans.set((s) => {
      const items = s.byChannel[channelId].filter(({ ambient }) => !ambient);
      items.forEach((item, i) => {
        if (item.typingFrom !== undefined) item.typingFrom -= item.at - moments[i];
        item.at = moments[i];
      });
      s.byChannel[channelId].sort((a, b) => a.at - b.at);
    });
    arm(channelId);
  }
}

export const startPlans = (): Unsubscribe[] => [
  onTask('slack.deliver', ({ channelId }) => deliver(channelId)),
  keepPace(hasten)
];
export const LONG_AGO = 2 * MINUTE;
