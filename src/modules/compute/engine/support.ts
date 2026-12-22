import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { usd } from '@/world/money';
import { actorOfDomain, openDesk } from '@/world/desks';
import { SKUS } from './catalog';
import { mails } from './mail';
import { balanceNow, burnRate, extendGrace, grantCredit, paidIn } from './market/billing';
import { POLICY, providerOf } from './market/providers';
import { offerReservation, quoteReservation, readTerms, TERMS } from './market/reservations';
import { liveMachines, machineById } from './machines';
import { sync } from './sim';
import { core, hazardState, history } from './state';
import type { CloudProvider, Hazard } from '@/contracts/compute';
import type { Ability } from '@/contracts/actors';
import type { Cents, Ms } from '@/contracts/common';

interface Outage {
  hazard: Hazard;
  downMs: Ms;
  /** The GPU time that was lost, at the player's price. */
  worthCents: Cents;
}

/** Outages of the last month that really hit this customer, are over, and were not made good yet. */
function outages(provider: CloudProvider): Outage[] {
  const now = clock.now();
  const { credited } = core.get();
  return Object.values(hazardState.get().items)
    .filter((h) => h.kind !== 'maintenance' && h.startsAt > now - 30 * DAY && !credited[h.id])
    .map((hazard) => {
      let downMs = 0;
      let worthCents = 0;
      for (const id of hazard.machineIds) {
        const machine = machineById(id);
        if (!machine || providerOf(machine) !== provider) continue;
        const changes = history.get().status[id] ?? [];
        changes.forEach((change, i) => {
          const end = changes[i + 1]?.at;
          if (change.status !== 'offline' || !end || change.at < hazard.startsAt - MINUTE) return;
          if (change.at > (hazard.endsAt ?? now) + HOUR) return;
          downMs += end - change.at;
          worthCents += (machine.hourlyCents * (end - change.at)) / HOUR;
        });
      }
      return { hazard, downMs, worthCents: Math.round(worthCents) };
    })
    .filter(({ downMs, worthCents }) => downMs >= 5 * MINUTE && worthCents >= 1)
    .sort((a, b) => b.worthCents - a.worthCents);
}

const hours = (ms: Ms): string => `${Math.round((ms / HOUR) * 10) / 10} h`;

function facts(provider: CloudProvider): string {
  const { providers, spendLimitCents, reservations } = core.get();
  const { name, noun } = POLICY[provider];
  const mine = liveMachines().filter((m) => providerOf(m) === provider);
  const held = Object.values(reservations).filter((r) => r.provider === provider && r.status !== 'ended');
  const open = outages(provider);
  if (!providers[provider].accountId)
    return `This person has never paid ${name} anything and runs nothing here.`;
  return [
    `Prepaid credits ${usd(Math.floor(balanceNow(provider)))}, spending ${usd(Math.round(burnRate(provider)))}/hour, ${usd(paidIn(provider))} paid in so far.`,
    mine.length
      ? `${noun}s: ${mine
          .slice(0, 8)
          .map(
            (m) =>
              `${m.name} (${m.gpuCount}x ${m.skuId}, ${m.status}${m.statusReason ? `: ${m.statusReason}` : ''})`
          )
          .join('; ')}.`
      : `No ${noun}s.`,
    provider === 'runpod' && `Spend limit ${usd(spendLimitCents)}/hour.`,
    providers[provider].emptySince &&
      'The account ran out of credits; nothing can run until it is topped up.',
    held.length && `Reserved: ${held.map((r) => `${r.gpuCount}x ${r.skuId} (${r.status})`).join(', ')}.`,
    open.length
      ? `Outages on our side in the last 30 days without a credit: ${open
          .slice(0, 4)
          .map(
            ({ hazard, downMs, worthCents }) =>
              `${hazard.title}, ${hours(downMs)} down, ${usd(worthCents)} of GPU time`
          )
          .join('; ')}.`
      : 'No outage on our side in the last 30 days that is still without a credit.'
  ]
    .filter(Boolean)
    .join(' ');
}

function abilities(provider: CloudProvider): Ability[] {
  const { name, atZero } = POLICY[provider];
  const list: Ability[] = [];
  if (provider === 'runpod') {
    // What was paid in is the only thing that proves a customer can carry a higher bill.
    const most = Math.max(core.get().spendLimitCents * 1.5, paidIn(provider));
    list.push({
      id: 'raise_spend_limit',
      what: `raise the hourly spend limit. amount: the new limit in US dollars per hour, at most ${Math.floor(most / 100)} with this payment history. Only for a customer who explains what they run.`,
      allow: ({ amount = 0 }) => {
        const cents = Math.round(amount * 100);
        if (cents <= core.get().spendLimitCents) return 'the limit is already at least that high';
        return cents <= most ? true : `the payment history allows ${usd(Math.floor(most))} per hour at most`;
      },
      run: ({ amount = 0 }) => {
        const cents = Math.round(amount * 100);
        core.set((s) => {
          s.spendLimitCents = cents;
          s.limitRequest = null;
        });
        mails.limitDecided(cents, true);
        return `The spend limit is ${usd(cents)} per hour now.`;
      }
    });
  }
  const [worst] = outages(provider);
  if (worst)
    list.push({
      id: 'credit_outage',
      what: `give credits for the outage "${worst.hazard.title}" (${hours(worst.downMs)} down, ${usd(worst.worthCents)} of GPU time). amount: US dollars, up to ${((worst.worthCents * 3) / 100).toFixed(2)}. Downtime itself was never billed; this is goodwill for a customer who asks and was really affected.`,
      allow: ({ amount = 0 }) =>
        amount > 0 && amount * 100 <= worst.worthCents * 3 ? true : 'the amount is not covered by the outage',
      run: ({ amount = 0 }) => {
        sync();
        const cents = Math.round(amount * 100);
        core.set((s) => void (s.credited[worst.hazard.id] = cents));
        grantCredit(provider, cents, `Credit for ${worst.hazard.title}`);
        return `${usd(cents)} was added to the ${name} credits.`;
      }
    });
  const { emptySince, graceExtended } = core.get().providers[provider];
  if (emptySince && atZero === 'stop' && !graceExtended)
    list.push({
      id: 'keep_data',
      what: 'the account is out of credits and its volumes are about to be deleted: keep them 5 days longer. Once per case.',
      run: () => {
        const until = extendGrace(provider, 5);
        return until
          ? `The volumes are kept until ${new Date(until).toLocaleDateString('en-US', { dateStyle: 'long' })}.`
          : 'There was nothing left to keep.';
      }
    });
  list.push({
    id: 'offer_reservation',
    what: `send a contract for reserved GPUs through DocuSign: a fixed monthly price below the hourly one, guaranteed capacity. Only after the customer said which GPU, how many and how long. amount: number of GPUs. text: GPU id and term, like "h100-sxm, 3 months". Terms: ${TERMS.join(', ')} months; discount 8% to 40% by term and size, computed by the system. GPU ids: ${SKUS.map((s) => s.id).join(', ')}.`,
    allow: ({ amount, text }) => {
      const terms = readTerms(provider, amount, text);
      if (typeof terms === 'string') return terms;
      const quote = quoteReservation(terms);
      return typeof quote === 'string' ? quote : true;
    },
    run: ({ amount, text }) => {
      const terms = readTerms(provider, amount, text);
      const quote = typeof terms === 'string' ? terms : quoteReservation(terms);
      if (typeof quote === 'string') return `No contract was sent: ${quote}.`;
      const domain = POLICY[provider].support.split('@')[1];
      offerReservation(quote, actorOfDomain(domain)?.id ?? `org:${domain}`);
      return `A contract over ${quote.gpuCount}x ${quote.skuId} for ${quote.months} months at ${usd(quote.monthlyCents)} per month (${Math.round(quote.discount * 100)}% off) was sent through DocuSign.`;
    }
  });
  return list;
}

export const supportOf = (provider: CloudProvider): { facts: string; abilities: Ability[] } => ({
  facts: facts(provider),
  abilities: abilities(provider)
});

/** Spheron's desk is opened by the module that builds its console, from the same facts and abilities. */
export const openDesks = (): (() => void)[] => [
  openDesk({
    id: 'runpod.support',
    org: 'Runpod',
    service: 'runpod',
    addresses: ['help@runpod.io', 'support@runpod.io', 'sales@runpod.io', 'runpod.io'],
    role: 'Customer support of a GPU cloud, answering tickets by email and chat. Friendly engineers who know Docker, CUDA and PyTorch. They ask for the Pod id, look at the logs, and answer within a few hours; billing and limits are checked against the payment history. They do not refund GPU time that was used.',
    facts: () => facts('runpod'),
    abilities: () => abilities('runpod')
  }),
  openDesk({
    id: 'vast.support',
    org: 'Vast.ai',
    service: 'vast',
    addresses: ['support@vast.ai', 'contact@vast.ai', 'vast.ai'],
    role: 'Support of a GPU marketplace. A small team that answers briefly. Machines belong to independent hosts, so they often point to the reliability score of the host and suggest renting another machine. Unused credits can be discussed, used time is not refunded.',
    facts: () => facts('vast'),
    abilities: () => abilities('vast')
  })
];
