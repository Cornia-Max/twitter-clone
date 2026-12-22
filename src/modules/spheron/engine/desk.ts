import { service } from '@/kernel/services';
import { openAccountDesk } from '@/world/account-desk/registry';
import { credit, usd } from '@/world/money';
import { me, SERVICE } from './account';
import { describeReservations, reservationChanges } from './reserve';
import type { Ability } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';

/** Dollars. Startups get this much to try things out; more needs a contract. */
const MOST_CREDIT = 2500;

const giveCredits = (): Ability => ({
  id: 'give_credits',
  what: `put free credits on the player's Spheron balance, as for startups worth winning or to make up for something. amount: US dollars, 25 to ${MOST_CREDIT}. text: what for, in a few words. Rare, and only once for the same reason.`,
  allow: ({ amount = 0 }) =>
    !me()
      ? 'they have no Spheron account yet'
      : amount >= 1 && amount <= MOST_CREDIT
        ? true
        : `credits are possible up to ${MOST_CREDIT} dollars`,
  run: ({ amount = 0, text = 'Credits' }) => {
    credit({
      accountId: service('cloud').openCredits('spheron'),
      amountCents: Math.round(amount * 100),
      merchant: 'Spheron',
      memo: text.slice(0, 80),
      category: 'compute'
    });
    return `${usd(Math.round(amount * 100))} in credits: ${text}`;
  }
});

/** What the staff of Spheron sees in its own console about the player, and changes there. */
export const openSpheronDesk = (): Unsubscribe =>
  openAccountDesk({
    service: SERVICE,
    domains: ['spheron.ai', 'spheron.network'],
    state: (account) =>
      [
        account
          ? `Console account ${account.displayName} <${account.email ?? 'no address'}>.`
          : 'No console account yet; they sign up at app.spheron.ai.',
        describeReservations() || 'No reserved cluster so far.'
      ].join('\n'),
    changes: () => [...reservationChanges(), giveCredits()],
    asksFor:
      'Single machines need no approval: whoever has credit deploys. Reserved clusters (from 64 GPUs) go to verified businesses only. For that the business has to send: certificate of incorporation, tax number, name and title of who signs, the company website, a short description of the workload with GPU type, number, start and term, and proof of funds (bank letter or statement, for a young company also of its owner) for more than 256 GPUs. Nothing else is asked for. The check takes 1 to 3 working days. A real product and money behind it is approved also when the company is young; then with a deposit. What the bank letter shows has to cover the deposit and the first month; the deposit makes up for a short history. An order that is far too big for the money that is there is approved smaller or with a higher deposit. Declined is only what looks false or has no money behind it.',
    place: {
      appId: SERVICE,
      path: '/verification',
      label: 'Business in the Spheron console',
      url: 'https://app.spheron.ai/verification'
    },
    // A cluster has its own contract and invoices here; a second paper about the same machines would bill them twice.
    instead: ['send_contract', 'offer_reservation', 'give_payment_details']
  });
