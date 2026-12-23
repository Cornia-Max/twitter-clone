import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { schedule } from '@/kernel/scheduler';
import { currentAccount, liftRestriction, restrictAccount } from '@/world/accounts';
import { actorOfDomain } from '@/world/desks';
import { deliverEmail, greeting } from '@/world/comms';
import { money, usd } from '@/world/money';
import { grantPowers } from '@/world/powers';
import { web } from '../../../engine';
import { refundAbility } from '../../shared/refunds';
import { startHelp } from '../../shared/support';
import { bringBack } from './offline';
import { currentPlan, invoicesIn, proSubscription, teamUsage } from './plan';
import { contentsOf, nothingFound } from './review';
import { currentScope, SERVICE, vercel } from './state';
import type { Actor } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';
import type { Power } from '@/world/powers';

export const SUPPORT = 'vercel.support';

function facts(): string {
  const scope = currentScope();
  if (!scope) return 'The writer has no Vercel account.';
  const now = clock.now();
  const subscription = proSubscription();
  const used = teamUsage(now - 30 * DAY, now);
  const { offline, repos } = vercel.get();
  return [
    `Team "${scope.name}" (${scope.slug}), ${scope.account.email}, account since ${new Date(scope.account.createdAt).toDateString()}, plan ${currentPlan()}.`,
    subscription?.trialUntil && subscription.trialUntil > now
      ? `In the Pro trial until ${new Date(subscription.trialUntil).toDateString()}.`
      : subscription &&
        `Pro since ${new Date(subscription.startedAt).toDateString()}, status ${subscription.status}, next invoice ${new Date(subscription.nextAt).toDateString()}.`,
    scope.account.restriction &&
      `The account is ${scope.account.restriction.kind} since ${new Date(scope.account.restriction.since).toDateString()}: ${scope.account.restriction.reason} That sentence is the whole report: it came without a number and names nothing else. The addresses only show that the account is suspended; what the projects hold stands below, read from their files.`,
    `Last 30 days: ${(used.transfer / 1e9).toFixed(2)} GB transfer, ${used.requests} edge requests, ${used.invocations} function invocations.`,
    ...Object.values(web.get().projects)
      .slice(0, 8)
      .map((p) => {
        const last = p.deployments[0];
        return `Project ${p.name} (${p.framework}, ${p.defaultHost}${repos[p.id] ? `, git ${repos[p.id].fullName}` : ''}): ${p.deployments.length} deployments, last one ${last ? `${last.status}${last.error ? ` "${last.error}"` : ''}` : 'none'}, domains ${p.domains.map((d) => `${d.name} ${d.verified ? 'valid' : 'not configured'}`).join(', ') || 'none'}${offline[p.id] ? `, OFFLINE because of ${offline[p.id].cause}` : ''}.${contentsOf(p.id) ? ` Its live deployment: ${contentsOf(p.id)}.` : ''}`;
      }),
    ...invoicesIn(money.get().txns)
      .slice(0, 5)
      .map((t) => `Invoice ${t.id}: ${usd(-t.amountCents)}, ${new Date(t.at).toDateString()}, ${t.status}`)
  ]
    .filter(Boolean)
    .join('\n');
}

const desk = (): Unsubscribe =>
  startHelp({
    desk: {
      id: SUPPORT,
      org: 'Vercel',
      service: SERVICE,
      addresses: ['support@vercel.com', 'vercel.com'],
      role: 'customer support of Vercel. Precise engineers who look at the deployment and the domain configuration first, quote the exact error, and link to the documentation. Hobby users get help through the community and answers take a day or more; Pro users get answers within hours. Fees are not refundable by the terms, except for a first month right after an unwanted renewal or upgrade. A project that is down for a legal request comes back only through the legal team at dmca@vercel.com, by a reply to its notice: either the owner has published a version without the reported material and says so, or they send a counter-notice. A suspended account is judged by what its projects hold, which they look up themselves: when what the report names is not there, the account comes back at once; when it is there, it stays suspended and they name the file.',
      facts,
      abilities: () => {
        const list = [];
        const subscription = proSubscription();
        const now = clock.now();
        const refunds = refundAbility({
          merchant: 'Vercel',
          match: (t) => t.ref === 'vercel:pro',
          days: 14,
          rule: 'Fees are normally final. An exception is possible within 14 days for a renewal or upgrade nobody wanted, once per customer.'
        });
        if (refunds) list.push(refunds);
        const account = currentAccount(SERVICE);
        if (account?.restriction?.kind === 'suspended' && nothingFound())
          list.push({
            id: 'close_report',
            what: 'close the report as unfounded and give the account back now. The files of every project were read: no form, no field for a password or a card. Where the suspension is about what a page does, that settles it here: no papers, no numbers, no review, no second mail before it. Not for a suspension over money or abuse.',
            run: () => {
              liftRestriction(account.id);
              return "Vercel closed the report as unfounded; the player's account and all its projects are back online.";
            }
          });
        if (subscription?.trialUntil && subscription.trialUntil > now)
          list.push({
            id: 'extend_trial',
            what: 'extend the running Pro trial once, for somebody who is really evaluating and says what is missing. amount: extra days, 1 to 14',
            allow: ({ amount }: { amount?: number }) =>
              !amount || amount < 1 || amount > 14
                ? ('between 1 and 14 days' as const)
                : subscription.trialUntil! - subscription.startedAt > 15 * DAY
                  ? ('this trial was already extended' as const)
                  : (true as const),
            run: ({ amount = 7 }: { amount?: number }) => {
              const until = subscription.trialUntil! + Math.round(amount) * DAY;
              money.set((s) => {
                s.subscriptions[subscription.id].trialUntil = until;
                s.subscriptions[subscription.id].nextAt = until;
              });
              schedule(
                'money.renew',
                { subscriptionId: subscription.id },
                { at: until, key: `renew:${subscription.id}` }
              );
              return `Vercel extended the player's Pro trial until ${new Date(until).toDateString()}.`;
            }
          });
        const held = Object.entries(vercel.get().offline).filter(
          ([, { cause }]) => cause === 'rules' || cause === 'limits'
        );
        if (held.length)
          list.push({
            id: 'lift_hold',
            what: `put a project back online that was switched off for its usage or a breach of the terms, when the cause is gone or it was a mistake. text: the project name, one of ${held.map(([id]) => web.get().projects[id]?.name).join(', ')}`,
            allow: ({ text }: { text?: string }) =>
              held.some(([id]) => web.get().projects[id]?.name === text?.trim())
                ? (true as const)
                : ('needs the name of a project that is held' as const),
            run: ({ text }: { text?: string }) => {
              const [id] = held.find(([key]) => web.get().projects[key]?.name === text?.trim()) ?? [];
              return id && bringBack(id) ? `Vercel put ${text} back online.` : 'Nothing was held any more.';
            }
          });
        return list;
      }
    },
    situation: (now) =>
      `The player writes a support case in the Vercel dashboard. It is ${new Date(now).toUTCString()}. Their plan is ${currentPlan()}. Messages are short and technical, no letter form.`,
    delay: () => (currentPlan() === 'pro' ? [2 * MINUTE, 3 * HOUR] : [40 * MINUTE, 20 * HOUR]),
    open: { appId: 'vercel', path: '/support' }
  });

function powers(actor: Actor): Power[] {
  const account = currentAccount(SERVICE);
  if (!account || actor.kind !== 'org' || actorOfDomain('vercel.com')?.id !== actor.id) return [];
  const now = clock.now();
  const reversed = money
    .get()
    .txns.filter(
      (t) => t.ref === 'vercel:pro' && t.amountCents < 0 && t.status === 'refunded' && now - t.at < 90 * DAY
    );
  const list: Power[] = [];
  if (reversed.length > 1 && !account.restriction)
    list.push({
      id: 'vercel_suspend',
      what: `suspend the player's Vercel account, which takes all their projects offline. Cause on record: ${reversed.length} payments went back after the plan had been used. text: the reason given to the player, one sentence`,
      allow: ({ text }) => (text ? true : 'needs the reason'),
      weight: 0.7,
      run: ({ text = '' }, moment) => {
        restrictAccount(account.id, {
          kind: 'suspended',
          reason: text,
          label: 'Vercel',
          contact: 'support@vercel.com',
          at: moment?.at
        });
        return `Vercel suspended the player's account: ${text}`;
      }
    });
  const used = teamUsage(now - 30 * DAY, now);
  if (currentPlan() === 'hobby' && !vercel.get().trialUsed && used.requests > 200_000)
    list.push({
      id: 'vercel_offer_trial',
      when: 'alone',
      what: `write to the player that their sites are growing (${used.requests} requests in 30 days on the free plan) and invite them to try Pro free for 14 days. text: the mail, at most 90 words, no placeholders`,
      allow: ({ text }) => (text ? true : 'needs the text of the mail'),
      run: ({ text = '' }, moment) => {
        deliverEmail({
          from: { name: 'Vercel', email: 'team@vercel.com' },
          brand: 'vercel',
          subject: 'Your projects are growing',
          text: `${greeting()}\n\n${text}\n\nStart the trial: https://vercel.com/dashboard/settings/billing`,
          category: 'promotions',
          actorId: actor.id,
          provenance: 'simulated',
          at: moment?.at
        });
        return 'Vercel invited the player to try the Pro plan.';
      }
    });
  return list;
}

export const startSupportDesk = (): Unsubscribe[] => [desk(), grantPowers('web', powers)];
