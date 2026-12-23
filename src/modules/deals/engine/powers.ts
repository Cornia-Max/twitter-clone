import { clock, DAY } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { pendingTasks } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import {
  agreementsWith,
  breachAgreement,
  closeClaim,
  extendObligation,
  giveNotice,
  isOpen,
  isStanding,
  meetObligation,
  offerSettlement,
  payOwed,
  withdrawAgreement
} from '@/world/agreements';
import { currentCompany } from '@/world/company';
import { usd } from '@/world/money';
import { talkWith } from '@/world/partners';
import { SEND_CONTRACT, allowContract } from './ability';
import { mailsWith, orderDraft, spokenWith } from './draft';
import { DEALS } from './parties';
import { askAgain } from './perform';
import type { Actor } from '@/contracts/actors';
import type { Agreement, Obligation } from '@/contracts/agreements';
import type { Ms } from '@/contracts/common';
import type { Moment, Power } from '@/world/powers';

interface Item {
  /** What the other side calls it: 1, 2, 3 over all running contracts. */
  n: number;
  agreement: Agreement;
  duty: Obligation;
}

/** Every duty of the running contracts with somebody, numbered. */
export const itemsOf = (all: Agreement[]): Item[] =>
  all
    .filter(({ status }) => status === 'signed')
    .flatMap((agreement) => agreement.obligations.map((duty) => ({ agreement, duty })))
    .map((item, i) => ({ n: i + 1, ...item }));

const unfinished = ({ duty }: Item): boolean =>
  !isStanding(duty) && (duty.status === 'open' || duty.status === 'missed');
const list = (items: Item[]): string =>
  items
    .map(
      ({ n, duty }) =>
        `${n} = ${duty.text}${duty.status === 'missed' ? ' (overdue)' : duty.dueAt ? ` (due ${new Date(duty.dueAt).toLocaleDateString('en-CA')})` : ''}`
    )
    .join('; ');
const at = (moment?: Moment): Ms => moment?.at ?? clock.now();

/** Everybody can put something in writing; what else they can do follows from the contracts they have with the player. */
export function contractPowers(actor: Actor): Power[] {
  if (!actor.simulatable) return [];
  const all = agreementsWith(actor.id).filter(({ owner }) => owner === DEALS);
  const offered = all.find(({ status, sentBy }) => status === 'offered' && sentBy !== 'player');
  const running = all.filter(({ status }) => status === 'signed');
  const items = itemsOf(running);
  const byPlayer = items.filter((item) => item.duty.by === 'player' && unfinished(item));
  const byThem = items.filter((item) => item.duty.by === 'counterparty' && unfinished(item));
  const pick = (from: Item[], amount?: number): Item | undefined =>
    from.find(({ n }) => n === amount) ?? (from.length === 1 ? from[0] : undefined);
  const powers: Power[] = [];

  const claimed = all.find(({ claim }) => claim && isOpen(claim));
  if (claimed?.claim) {
    const { claim, id, title } = claimed;
    powers.push(
      {
        id: 'settle_claim',
        what: `offer to end the dispute over "${title}" for less than the ${usd(claim.amountCents)} the player owes. amount: the sum in dollars you would accept instead. Only for a reason, and never your lowest number first.`,
        allow: ({ amount }) =>
          amount && amount > 0 && amount * 100 < claim.amountCents
            ? true
            : `a sum below ${usd(claim.amountCents)}`,
        run: ({ amount = 0 }, moment) => {
          const cents = Math.round(amount * 100);
          offerSettlement(id, 'claim', cents, `${actor.name} would settle for ${usd(cents)}`, at(moment));
          return `${actor.name} offered to settle "${title}" for ${usd(cents)}.`;
        }
      },
      {
        id: 'drop_claim',
        what: `give up the ${usd(claim.amountCents)} the player owes over "${title}". Rare: they were wrong, or it is not worth it.`,
        run: (_, moment) => {
          closeClaim(id, 'dismissed', `${actor.name} dropped the claim`, at(moment));
          return `${actor.name} dropped the claim over "${title}".`;
        }
      }
    );
  }
  const owing = all.find(({ owed }) => owed && isOpen(owed));
  if (owing?.owed) {
    const { owed, id, title } = owing;
    powers.push(
      {
        id: 'pay_owed',
        what: `pay the player what they demand for your breach of "${title}" (${usd(owed.amountCents)}), all of it at once.`,
        run: (_, moment) =>
          payOwed(id, undefined, at(moment))
            ? `${actor.name} paid ${usd(owed.amountCents)} for breaking "${title}".`
            : 'The payment could not be sent: the player has no bank account.'
      },
      {
        id: 'offer_less',
        what: `offer the player a smaller sum to end the dispute over "${title}" (they demand ${usd(owed.amountCents)}). amount: dollars.`,
        allow: ({ amount }) =>
          amount && amount > 0 && amount * 100 < owed.amountCents
            ? true
            : `a sum below ${usd(owed.amountCents)}`,
        run: ({ amount = 0 }, moment) => {
          const cents = Math.round(amount * 100);
          offerSettlement(id, 'owed', cents, `${actor.name} offers ${usd(cents)}`, at(moment));
          return `${actor.name} offered ${usd(cents)} to end the dispute over "${title}".`;
        }
      }
    );
  }

  if (byPlayer.length)
    powers.push(
      {
        id: 'accept_performance',
        when: 'talk',
        what: `confirm that the player did something they owe you, after you have seen it for yourself (a report, a file, work, proof). Not on their word alone. amount: its number. ${list(byPlayer)}`,
        allow: ({ amount }) => (pick(byPlayer, amount) ? true : 'say which one'),
        run: ({ amount }, moment) => {
          const item = pick(byPlayer, amount);
          if (!item) return '';
          meetObligation(item.agreement.id, item.duty.id, `${actor.name} accepted: ${item.duty.text}`, {
            at: at(moment)
          });
          return `${actor.name} accepted what the player did: ${item.duty.text}`;
        }
      },
      {
        id: 'extend_deadline',
        what: `give the player more time for something they owe you. amount: its number. text: the new date as YYYY-MM-DD. ${list(byPlayer)}`,
        allow: ({ amount, text }) =>
          !pick(byPlayer, amount)
            ? 'say which one'
            : Number.isFinite(Date.parse(text ?? ''))
              ? true
              : 'say until when',
        run: ({ amount, text = '' }, moment) => {
          const item = pick(byPlayer, amount);
          if (!item) return '';
          const now = at(moment);
          const until = clamp(
            Date.parse(text.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? text),
            now + DAY,
            now + 365 * DAY
          );
          extendObligation(item.agreement.id, item.duty.id, until, undefined, now);
          return `${actor.name} gave the player until ${new Date(until).toLocaleDateString('en-US')} for: ${item.duty.text}`;
        }
      }
    );
  if (byThem.length)
    powers.push({
      id: 'do_your_part',
      when: 'talk',
      what: `really do now what you owe the player, instead of when it suits you. amount: its number. ${list(byThem)}`,
      allow: ({ amount }) => (pick(byThem, amount) ? true : 'say which one'),
      run: ({ amount }, moment) => {
        const item = pick(byThem, amount);
        if (!item) return '';
        askAgain(item.agreement.id, item.duty.id, DAY, at(moment));
        return `${actor.name} is getting on with it: ${item.duty.text}`;
      }
    });
  if (offered)
    powers.push(
      {
        id: 'revise_contract',
        when: 'talk',
        what: `send a new version of "${offered.title}", which the player has not signed yet. Only for changes you really accept; you may ask for something in return or refuse. text: every change, with numbers.`,
        allow: allowContract,
        run: ({ text }) => {
          orderDraft({
            actorId: actor.id,
            email: offered.counterpartyEmail,
            companyId: offered.companyId,
            transcript: mailsWith(actor),
            terms: text,
            previousId: offered.id
          });
          return `${actor.name} is having "${offered.title}" changed: ${text}`;
        }
      },
      {
        id: 'withdraw_contract',
        what: `take back "${offered.title}" before the player signs it: they haggle too much, somebody better came along, or you no longer trust them. Nothing in it is owed before both have signed, so money that has not come yet is no reason. text: the reason.`,
        run: ({ text }, moment) => {
          withdrawAgreement(offered.id, text, at(moment));
          return `${actor.name} withdrew the contract "${offered.title}"${text ? `: ${text}` : '.'}`;
        }
      }
    );
  const [first] = running;
  if (first) {
    const named = (text?: string): Agreement =>
      running.find(({ title }) => text?.toLowerCase().includes(title.toLowerCase())) ?? first;
    const titles = running.map(({ title }) => `"${title}"`).join(', ');
    const default_ = items.find(({ duty }) => duty.by === 'player' && duty.status === 'missed');
    if (default_ || running.some(({ noticeMs, noticeBy }) => noticeMs !== undefined && !noticeBy))
      powers.push({
        id: 'end_contract',
        what: `end a running contract with the player (${titles}): with the notice it allows${default_ ? ', or right away for breach because the player is in default' : ''}. For a real reason: money, trust, strategy, something they did. text: title and reason.`,
        weight: 0.5,
        run: ({ text }, moment) => {
          const agreement = named(text);
          const broken = agreement.obligations.find(
            ({ by, status }) => by === 'player' && status === 'missed'
          );
          if (broken) breachAgreement(agreement.id, broken.text, at(moment));
          else if (!giveNotice(agreement.id, 'counterparty', at(moment)))
            return `"${agreement.title}" cannot be ended without cause.`;
          return `${actor.name} ended "${agreement.title}"${text ? `: ${text}` : '.'}`;
        }
      });
    powers.push({
      id: 'renegotiate_contract',
      when: 'talk',
      what: `send a changed version of a running contract (${titles}). The old one stays in force until the player signs the new one. Only for changes you want yourself or have agreed to. text: title and every change.`,
      allow: allowContract,
      run: ({ text }) => {
        const agreement = named(text);
        orderDraft({
          actorId: actor.id,
          email: agreement.counterpartyEmail,
          companyId: agreement.companyId,
          transcript: mailsWith(actor),
          terms: text,
          previousId: agreement.id
        });
        return `${actor.name} is having a new version of "${agreement.title}" drawn up: ${text}`;
      }
    });
  }
  // Whoever is selling their company to the player has the papers of that sale drawn up by the market, an office that
  // hears complaints has nothing to sell, and lawyers in a case settle it there.
  const selling = tryService('market')
    ?.pursuits()
    .some(({ companyId, stage }) => companyId === actor.id && stage !== 'owned' && stage !== 'over');
  const law = tryService('law');
  if (selling || law?.hearsComplaints?.(actor.id) || law?.roleOf?.(actor.id)) return powers;
  // On their own initiative they would send the paper once more that is being written, waits for a signature or
  // was signed a moment ago.
  const settled =
    !!offered ||
    running.some(({ signedAt = 0 }) => clock.now() - signedAt < 14 * DAY) ||
    pendingTasks('deals.draft').some(({ payload }) => payload.actorId === actor.id);
  powers.push({
    ...SEND_CONTRACT,
    ...(settled && { when: 'talk' as const }),
    toPlayer: true,
    allow: allowContract,
    weight: 0.4,
    run: ({ amount, text }, moment) => {
      orderDraft(
        {
          actorId: actor.id,
          companyId: talkWith(actor.id) ? talkWith(actor.id)?.companyId : currentCompany()?.id,
          transcript: spokenWith(actor),
          terms: text
        },
        amount,
        at(moment)
      );
      return `${actor.name} is having a contract drawn up for the player: ${text}`;
    }
  });
  return powers;
}
