import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp, rng } from '@/kernel/rng';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { actorCard, actors, getActor, noteAbout, rememberActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { notify } from '@/world/comms';
import { deskFor } from '@/world/desks';
import { recall, record } from '@/world/journal';
import { credit, usd } from '@/world/money';
import { persona } from '@/world/personas';
import { getPlayer, playerName } from '@/world/player';
import { mainAccount } from './accounts';
import { chasePush } from './notice';
import { payPalAccount, receiveOnPayPal } from './paypal';
import { bank } from './state';
import type { Actor } from '@/contracts/actors';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { MoneyRequest } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'bank.requests': Record<string, never>;
  }
}

export const isEmail = (text: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text.trim());
/** Numbers in this world are 555-01xx; anything else could ring somebody real. */
export const phoneDigits = (text: string): string | null => {
  const digits = text.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return /^\d{3}55501\d{2}$/.test(digits) ? digits : null;
};
const samePhone = (a: string | undefined, digits: string): boolean =>
  !!a && a.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '') === digits;

/** People the player knows well enough to be suggested when sending money. */
export function acquaintances(): Actor[] {
  return Object.values(actors.get().byId)
    .filter(
      (a) => a.kind === 'persona' && a.relation.familiarity >= 5 && (a.handles.email || a.handles.phone)
    )
    .sort((a, b) => (b.relation.lastContactAt ?? 0) - (a.relation.lastContactAt ?? 0));
}

/**
 * Whoever is behind an email address or a phone number: somebody known, or the invented stranger who has had that
 * address all along. Real organisations are not reachable for person-to-person payments.
 */
export function personBehind(handle: string, name: string): Actor | string {
  const me = getPlayer();
  const email = isEmail(handle) ? handle.trim().toLowerCase() : null;
  const digits = email ? null : phoneDigits(handle);
  if (!email && !digits) return 'Enter a valid U.S. mobile number or email address.';
  if (digits && samePhone(me?.phone, digits)) return 'You cannot send money to yourself.';
  if (email && deskFor(email)) return 'This address belongs to a company that is not enrolled.';
  const known = Object.values(actors.get().byId).find((a) =>
    email ? a.handles.email?.toLowerCase() === email : samePhone(a.handles.phone, digits!)
  );
  if (known)
    return known.kind === 'persona' ? known : 'This address belongs to a company that is not enrolled.';
  const person = persona(email ? `mail:${email}` : `phone:${digits}`);
  return rememberActor({
    ...person,
    name: name.trim() || person.name,
    handles: email ? { email } : { phone: handle.trim() },
    avatarUrl: undefined
  });
}

/** Nine out of ten people who have a US bank account can receive Zelle right away. */
export const isEnrolled = (actor: Actor): boolean => rng(`zelle:${actor.id}`).chance(0.9);

/* ----------------------------------------------------- requests -------------------------------------------------- */

export function requestMoney(
  input: Pick<MoneyRequest, 'rail' | 'actorId' | 'handle' | 'amountCents' | 'note'> &
    Partial<Pick<MoneyRequest, 'items' | 'dueAt' | 'number'>>
): MoneyRequest {
  const now = clock.now();
  const actor = getActor(input.actorId);
  const request: MoneyRequest = {
    ...input,
    id: newId('req'),
    name: actor?.name ?? input.handle,
    sentAt: now,
    status: 'open'
  };
  bank.set((s) => void s.requests.unshift(request));
  record({
    text: `${playerName()} ${input.rail === 'invoice' ? 'sent an invoice' : 'asked'} ${request.name} for ${usd(input.amountCents)}: ${input.note.slice(0, 120)}`,
    who: [input.actorId],
    weight: 0.2
  });
  thinkAboutRequests(now);
  return request;
}

/** Requests that somebody still has to make up their mind about are decided together, in one call. */
function thinkAboutRequests(now: Ms): void {
  const soonest = now + chaos.float(0.2, 5) * HOUR;
  const waiting = pendingTasks('bank.requests')[0]?.at ?? Infinity;
  if (soonest < waiting) schedule('bank.requests', {}, { at: soonest, key: 'bank.requests' });
}

export function remindOf(id: Id): boolean {
  const request = bank.get().requests.find((r) => r.id === id);
  const now = clock.now();
  if (request?.status !== 'open' || now - (request.remindedAt ?? request.sentAt) < DAY) return false;
  bank.set((s) => {
    const target = s.requests.find((r) => r.id === id);
    if (target) target.remindedAt = now;
  });
  thinkAboutRequests(now);
  return true;
}

const close = (id: Id, patch: Partial<MoneyRequest>): void =>
  bank.set((s) => {
    const target = s.requests.find((r) => r.id === id);
    if (target) Object.assign(target, patch, { closedAt: clock.now() });
  });
export const cancelRequest = (id: Id): void => close(id, { status: 'canceled' });

const PAYER = `Several people got a request for money from the player. For each decide what this person really does with it.
Would they pay? Only if they owe it, promised it, got something for it, or are close and generous. A stranger who gets a request out of nothing ignores it or declines, sometimes with a remark. An invoice for work that nobody ordered is not paid. An invoice for something that was really delivered normally is, on time or a little late; people also pay a part, or ask for something first.
do: pay, decline, or wait (no reaction for now). amountDollars is what they pay, never more than was asked. note is what they write with it, in their own voice, or empty.`;
const Answers = z.object({
  answers: z.array(
    z.object({
      ref: z.string(),
      do: z.enum(['pay', 'decline', 'wait']),
      amountDollars: z.number(),
      note: z.string()
    })
  )
});

const undecided = (now: Ms): MoneyRequest[] =>
  bank
    .get()
    .requests.filter(
      (r) => r.status === 'open' && now - r.sentAt < 45 * DAY && !!getActor(r.actorId)?.simulatable
    )
    .slice(0, 12);

onTask('bank.requests', async () => {
  const now = clock.now();
  const open = undecided(now);
  if (!open.length) return;
  if (!brainAvailable('react')) return { retryIn: HOUR };
  try {
    const { answers } = await brain.json({
      task: 'bank.requests',
      lane: 'react',
      system: PAYER,
      schema: Answers,
      prompt: `${worldBrief({ news: 3 })}
${open
  .map((r, i) => {
    const actor = getActor(r.actorId)!;
    return `<request ref="r${i + 1}">
<person>
${actorCard(actor)}
${recall({ actorId: actor.id, about: r.note, limit: 5 }).join('\n')}
</person>
Asked through ${r.rail === 'zelle' ? 'Zelle' : r.rail === 'paypal' ? 'PayPal' : 'a PayPal invoice'} for ${usd(r.amountCents)}, ${Math.round((now - r.sentAt) / HOUR)} hours ago${r.remindedAt ? ', and reminded since' : ''}.
What it says: ${r.note || 'nothing'}${r.items?.length ? `\nItems: ${r.items.map((item) => `${item.quantity} x ${item.name} at ${usd(item.priceCents)}`).join('; ')}` : ''}
</request>`;
  })
  .join('\n')}`
    });
    for (const answer of answers) {
      const request = open[Number(answer.ref.replace(/\D/g, '')) - 1];
      if (!request || bank.get().requests.find((r) => r.id === request.id)?.status !== 'open') continue;
      if (answer.do === 'decline') {
        close(request.id, { status: 'declined', reply: answer.note || undefined });
        tell(request, `${request.name} declined your request for ${usd(request.amountCents)}`, answer.note);
        noteAbout(request.actorId, `Declined to pay ${playerName()} ${usd(request.amountCents)}.`, -1);
      } else if (answer.do === 'pay') {
        const cents = clamp(Math.round(answer.amountDollars * 100), 100, request.amountCents);
        if (!receive(request, cents, answer.note)) continue;
        close(request.id, { status: 'paid', paidCents: cents, reply: answer.note || undefined });
        noteAbout(request.actorId, `Paid ${playerName()} ${usd(cents)}.`, 1);
      }
    }
  } catch (error) {
    if (error instanceof BrainError) return { retryIn: 30 * MINUTE };
    throw error;
  }
  // Whoever did nothing thinks of it again in a few days.
  if (undecided(now).length) return { retryIn: chaos.float(1.5, 3.5) * DAY };
});

function tell(request: MoneyRequest, title: string, body: string): void {
  if (request.rail === 'zelle') chasePush('Zelle', body ? `${title}: "${body}"` : title, '/transfer/zelle');
  else
    notify({
      appId: 'paypal',
      title: 'PayPal',
      body: body ? `${title}: "${body}"` : title,
      path: '/activity',
      group: 'paypal'
    });
}

function receive(request: MoneyRequest, cents: Cents, note: string): boolean {
  if (request.rail === 'zelle') {
    const account = mainAccount('personal');
    if (!account) return false;
    credit({
      accountId: account.id,
      amountCents: cents,
      merchant: `Zelle payment from ${request.name}`,
      memo: note || request.note,
      category: 'income',
      ref: `request:${request.id}`
    });
    tell(request, `${request.name} sent you ${usd(cents)}`, note);
    return true;
  }
  if (!payPalAccount()) return false;
  receiveOnPayPal({
    from: request.name,
    amountCents: cents,
    note: note || request.note,
    commercial: request.rail === 'invoice',
    ref: `request:${request.id}`
  });
  return true;
}
