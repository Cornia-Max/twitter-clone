import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor, noteAbout } from '@/world/actors';
import { deliverEmail, greeting } from '@/world/comms';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { refund, usd } from '@/world/money';
import { ORGS, orgActor } from '@/world/orgs';
import { currentCompany } from '@/world/company';
import { playerName } from '@/world/player';
import { acquireDomain } from '../domains';
import { registrations } from '../state';
import { splitDomain } from '../tlds';
import { names } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Move } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'web.names.handover': { moveId: Id };
  }
}

/** Sends a name that has been paid for on its way. */
export function move(input: Omit<Move, 'id'>): Move {
  const id = newId('move');
  names.set((s) => void (s.moves[id] = { ...input, id }));
  schedule('web.names.handover', { moveId: id }, { at: input.dueAt, key: `names.handover:${id}` });
  return names.get().moves[id];
}

/** Marketplaces hold the names of their sellers already and hand them over within a day. */
export const marketTime = (name: string): Ms => rng(`market:${name}`).int(15, 1300) * 60_000;

export const onItsWay = (name: string): Move | undefined =>
  Object.values(names.get().moves).find((m) => m.name === name);

const letter = (subject: string, text: string, at: Ms): void =>
  void deliverEmail({
    from: { name: 'Namecheap', email: 'support@namecheap.com' },
    brand: 'namecheap',
    subject,
    text: `${greeting()}\n\n${text}`,
    category: 'updates',
    important: true,
    at
  });

function handOver(id: Id, at: Ms): void {
  const item = names.get().moves[id];
  if (!item) return;
  const { name, talkId, txnId, via } = item;
  const talk = talkId ? names.get().talks[talkId] : undefined;
  const holder = names.get().holders[name];
  names.set((s) => void delete s.moves[id]);

  // A few people sign and then do not do it. That is what the escrow is for.
  if (talk && holder && rng(`keeps:${talk.id}`).chance((1 - holder.reliable) * 0.6)) {
    if (txnId) refund(txnId);
    names.set((s) => {
      const t = s.talks[talk.id];
      t.stage = 'failed';
      t.lines.push({
        id: newId('line'),
        from: 'broker',
        text: `The owner did not transfer ${name}. ${usd(item.cents)} went back to you.`,
        at
      });
    });
    letter(
      `${name} was not transferred: your money is back`,
      `The owner of ${name} did not hand over the domain in time. The escrow is cancelled and ${usd(item.cents)} is on its way back to you.`,
      at
    );
    record({
      text: `The owner of ${name} did not hand over the domain ${playerName()} had paid for. The escrow paid the money back.`,
      who: [holder.actorId],
      weight: 0.3,
      mine: true,
      at
    });
    return;
  }

  acquireDomain(name, {
    autoRenew: item.autoRenew ?? false,
    privacy: item.privacy ?? true,
    source: item.source,
    at
  });
  names.set((s) => {
    delete s.gone[name];
    const t = talkId && s.talks[talkId];
    if (t) {
      t.stage = 'done';
      t.lines.push({
        id: newId('line'),
        from: 'broker',
        text: `${name} is in your Namecheap account. The owner has been paid.`,
        at
      });
    }
  });
  letter(
    `${name} is now in your account`,
    `The transfer of ${name} from ${via} is complete. The domain is yours.

Point it to your website or set up its DNS: https://ap.www.namecheap.com/Domains/DomainControlPanel/${name}/advancedns`,
    at
  );
  const price = talk?.agreedCents ?? item.cents;
  const owner = talk && holder && getActor(holder.actorId);
  if (owner) noteAbout(owner.id, `Sold the domain ${name} to an unnamed buyer for ${usd(price)}.`, 5, 5, at);
  record({
    text: `${playerName()} bought the domain ${name} for ${usd(price)}${owner?.real ? ` from ${owner.name}` : ` through ${via}`}.`,
    who: owner ? [owner.id] : [],
    weight: Math.min(0.6, 0.12 + price / 200_000_000),
    mine: true,
    at
  });
  // Sales of this size are listed in public, whoever is behind them.
  if (price >= 10_000_000)
    publishHeadline({
      title: `${name} sells for ${usd(price, { compact: true })}`,
      facts: `The domain name ${name} changed hands for ${usd(price)} through ${via}. ${registrations.get().names[name]?.createdAt ? `It was first registered in ${new Date(registrations.get().names[name].createdAt!).getFullYear()}. ` : ''}The buyer was not named.`,
      kind: 'other',
      about: 'world',
      importance: Math.min(0.5, 0.05 + price / 1_500_000_000),
      tags: ['domains'],
      at
    });
  warnBrands(name, at);
}

/** Whoever owns the mark in a name hears of it: registers are watched for exactly that. */
export function warnBrands(name: string, at: Ms): void {
  const { label } = splitDomain(name);
  const mine = currentCompany()
    ?.name.toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  const owners = ORGS.filter(({ name: org, domain }) => {
    const mark = org.toLowerCase().replace(/[^a-z0-9]/g, '');
    return mark.length >= 5 && mark !== mine && label.replace(/-/g, '').includes(mark) && domain !== name;
  }).slice(0, 2);
  if (!owners.length) return;
  tryService('agency')?.stir({
    actorIds: owners.map((org) => orgActor(org).id),
    about: `The trademark watch reports: the domain ${name}, which contains the name ${owners[0].name}, was registered by ${currentCompany()?.name ?? playerName()} on ${new Date(at).toDateString()}. Nothing is known yet about what it will be used for.`,
    within: 6 * DAY
  });
}

export const startMoves = (): Unsubscribe =>
  onTask('web.names.handover', ({ moveId }, { at }) => handOver(moveId, Math.min(at, clock.now())));
