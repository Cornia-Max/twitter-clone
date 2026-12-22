import { clock, DAY } from '@/kernel/clock';
import { inHomeTime } from '@/world/brief';
import { oneLine } from '@/brain/quote';
import { customers, homeOf } from '@/world/account-desk/files';
import { payInvoice } from '@/world/account-desk/settle';
import { agreements, payClaim, payObligation } from '@/world/agreements';
import { getActor } from '@/world/actors';
import { companies } from '@/world/company';
import { mail } from '@/world/comms';
import { placeOf } from '@/world/helper/state';
import { resolveSource, usd } from '@/world/money';
import { listPaymentSources } from '@/ui/payment-sources';
import { addSource } from './registry';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Act, Done, Matter, Pilot } from './types';

/* Money the company owes: invoices at other companies, instalments and claims under contracts. */

const day = (at: Ms): string => inHomeTime(at, { weekday: 'short', month: 'short', day: 'numeric' });

/** The company pays from its own accounts. Only one that has none is paid for by its owner. */
export function payer(cents: Cents): ReturnType<typeof listPaymentSources>[number] | undefined {
  const all = listPaymentSources().filter(({ disabled }) => !disabled);
  const own = all.filter(({ account }) => account.owner === 'business');
  return (own.length ? own : all).find(({ availableCents }) => availableCents >= cents);
}

const booked = (source: PaySource): Pick<Done, 'app' | 'path'> => {
  const { account } = resolveSource(source);
  return account ? { app: 'bank', path: `/account/${account.id}` } : {};
};

/** Paying from whatever has enough, or saying that nothing has. */
function pays(
  cents: Cents,
  what: string,
  pay: (source: PaySource) => { ok: true } | { ok: false; message: string }
): Act {
  const from = payer(cents);
  return {
    id: 'pay',
    area: 'bills',
    cents: () => cents,
    what: from
      ? `pays ${usd(cents)} from ${from.title}: ${what}`
      : `pays ${usd(cents)}: ${what}. No account has enough, so this fails right now`,
    run: (_, on) => {
      const source = payer(cents)?.source;
      if (!source) throw new Error(`No account has ${usd(cents)}.`);
      if (!on()) throw new Error('Called off.');
      const result = pay(source);
      if (!result.ok) throw new Error(result.message);
      return { cents, ...booked(source) };
    }
  };
}

const wait = (what: string): Act => ({ id: 'later', area: 'bills', still: true, what, run: () => ({}) });

/** Says no to an invoice where the two of them write to each other. */
function disputes(actorId: Id, about: string): Act[] {
  const thread = mail
    .get()
    .items.filter((m) => m.actorId === actorId && m.folder !== 'drafts' && m.folder !== 'trash')
    .sort((a, b) => b.at - a.at)[0]?.threadId;
  const place = placeOf('gmail');
  if (!thread || !place) return [];
  return [
    {
      id: 'dispute',
      area: 'bills',
      says: true,
      what: `writes a mail to them, in "text", that disputes ${about}: what is wrong with it and what you want instead`,
      run: async ({ text = '' }, on) => {
        if (!text.trim()) throw new Error('There was nothing to send.');
        if (!on()) throw new Error('Called off.');
        const problem = await place.send(thread, text, []);
        if (problem) throw new Error(problem);
        const sent = mail
          .get()
          .items.find((m) => m.threadId === thread && m.provenance === 'player' && m.sendAt);
        return {
          app: 'gmail',
          path: place.path(thread),
          undo: sent && { kind: 'mail', ref: sent.id, until: sent.sendAt }
        };
      }
    }
  ];
}

function invoices(pilot: Pilot): Matter[] {
  const company = companies.get().items[pilot.companyId];
  if (!company) return [];
  const names = [company.name, company.legalName];
  return Object.values(customers.get().files)
    .filter(({ holder }) => names.includes(holder))
    .flatMap((file) =>
      file.invoices
        .filter(({ status }) => status === 'open')
        .map((invoice): Matter => {
          const who = getActor(file.actorId);
          const name = who?.name ?? 'Somebody';
          const late = invoice.dueAt < clock.now();
          return {
            id: `bill:invoice:${file.actorId}:${invoice.id}`,
            area: 'bills',
            title: `${name}: invoice ${invoice.number}`,
            actorId: file.actorId,
            at: invoice.issuedAt,
            dueAt: invoice.dueAt,
            // Looked at when it comes and once more shortly before it is due.
            stamp: `open:${late ? 'late' : invoice.dueAt - clock.now() < 2 * DAY ? 'due' : 'new'}`,
            facts: oneLine(
              `Invoice ${invoice.number} from ${name} for ${invoice.text}: ${usd(invoice.amountCents)}, issued ${day(invoice.issuedAt)}, due ${day(invoice.dueAt)}${late ? ' and overdue' : ''}. What it is about with them: ${file.subject}, ${file.status}. Agreed terms: ${file.terms.map(({ label, value }) => `${label} ${value}`).join('; ') || 'none'}. Earlier invoices: ${
                file.invoices
                  .filter(({ id }) => id !== invoice.id)
                  .slice(-4)
                  .map((i) => `${i.number} ${usd(i.amountCents)} ${i.status}`)
                  .join('; ') || 'none'
              }.`
            ),
            app: 'chrome',
            path: who && homeOf(who) ? `https://${homeOf(who)}/customer` : '/',
            acts: [
              pays(invoice.amountCents, `invoice ${invoice.number}`, (source) =>
                payInvoice(file.actorId, invoice.id, source)
              ),
              ...disputes(file.actorId, `invoice ${invoice.number}`),
              wait('pays nothing yet. You come back to it shortly before it is due')
            ]
          };
        })
    );
}

function duties(pilot: Pilot): Matter[] {
  const soon = clock.now() + 3 * DAY;
  return Object.values(agreements.get().items)
    .filter((a) => a.companyId === pilot.companyId && ['signed', 'breached', 'terminated'].includes(a.status))
    .flatMap((a) => {
      const base = {
        area: 'bills' as const,
        actorId: a.counterpartyId,
        app: 'docusign',
        path: `/agreements/${a.id}`
      };
      const owed = a.obligations.flatMap((o): Matter[] => {
        if (a.status !== 'signed' || o.by !== 'player' || !['open', 'missed'].includes(o.status)) return [];
        if (o.check?.kind !== 'payment' || (o.dueAt ?? Infinity) > soon) return [];
        const cents = o.check.amountCents;
        return [
          {
            ...base,
            id: `bill:duty:${a.id}:${o.id}`,
            title: `${a.counterpartyName}: ${o.text}`,
            at: a.signedAt ?? a.offeredAt,
            dueAt: o.dueAt,
            stamp: `${o.status}:${o.done ?? 0}`,
            facts: oneLine(
              `Under the contract "${a.title}" with ${a.counterpartyName} the company must: ${o.text}. ${usd(cents)}, due ${o.dueAt ? day(o.dueAt) : 'now'}${o.status === 'missed' ? ' and missed' : ''}.${a.penaltyCents ? ` Breaking it costs ${usd(a.penaltyCents)}.` : ''} What they did so far: ${
                a.obligations
                  .filter(({ by }) => by === 'counterparty')
                  .map((x) => `${x.text} (${x.status})`)
                  .join('; ') || 'nothing agreed'
              }.`
            ),
            acts: [
              pays(cents, o.text, (source) => payObligation(a.id, o.id, source)),
              ...disputes(a.counterpartyId, 'this payment'),
              wait('pays nothing now')
            ]
          }
        ];
      });
      const { claim } = a;
      if (claim?.status === 'open') {
        const cents = claim.settleForCents ?? claim.amountCents;
        owed.push({
          ...base,
          id: `bill:claim:${a.id}`,
          title: `${a.counterpartyName} demands ${usd(claim.amountCents)}`,
          at: clock.now(),
          dueAt: claim.dueAt,
          stamp: `claim:${cents}`,
          facts: oneLine(
            `${a.counterpartyName} demands ${usd(claim.amountCents)} under "${a.title}": ${claim.reason}. ${claim.settleForCents ? `They would settle for ${usd(claim.settleForCents)}. ` : ''}If nobody pays by ${day(claim.dueAt)} they sue.`
          ),
          acts: [
            {
              ...pays(cents, `their claim under "${a.title}"`, (source) => payClaim(a.id, source)),
              own: 'Paying a claim admits it, and not paying ends in court.'
            },
            wait('does nothing for now')
          ]
        });
      }
      return owed;
    });
}

export const startBills = (): Unsubscribe[] => [
  addSource({ id: 'bill', list: (pilot) => [...invoices(pilot), ...duties(pilot)] })
];
