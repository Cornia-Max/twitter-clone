import { clock, DAY } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { usd } from '@/world/money';
import { isAuthority, openDeadlines, other, postpone, theirSide } from './docket';
import { answerBy, notifyPlayer, objection, submit } from './filing';
import { closeCase, settlePayment } from './judgment';
import { debtorOf, outstanding, receive } from './money';
import { acceptOffer, makeOffer, openOffer, refuseOffer } from './settle';
import { termsOf } from './courts';
import { caseOf, courtOf } from './state';
import { plan } from './steps';
import { inspect } from './inspection';
import type { AbilityArgs } from '@/contracts/actors';
import type { Cents } from '@/contracts/common';
import type { LegalCase } from '@/contracts/law';
import type { Power } from '@/world/powers';

/* What the other side of a case can really do, and only while it makes sense. Their lawyer has the same moves. */

const wordy =
  (least: number, check: () => string | null = () => null) =>
  ({ text = '' }: AbilityArgs): true | string =>
    text.trim().length < least ? 'the paper itself is missing' : (check() ?? true);

/** The first line may be the title of the paper. */
function titled(text: string, fallback: string): { title: string; body: string } {
  const [first, ...rest] = text.trim().split('\n');
  const clean = first.replace(/^[#*\s]+|[*:\s]+$/g, '');
  // A list that begins at once has no title.
  return !/^\d+[.)]/.test(clean) && clean.length > 3 && clean.length <= 90 && rest.join('').trim().length > 40
    ? { title: clean, body: rest.join('\n').trim() }
    : { title: fallback, body: text.trim() };
}

/** What the client has told the lawyer the case is worth to them. Without it nobody can bargain. */
function mandate(file: LegalCase): string {
  if (isAuthority(file) || file.judgment || !file.demandCents) return '';
  const round = (cents: Cents): string => usd(Number((cents / 100).toPrecision(2)) * 100);
  const sum = round(file.demandCents * rng(`mandate:${file.id}`).float(0.15, 0.45));
  const trial = round(Math.max(600_000, file.demandCents * 0.3));
  const said =
    theirSide(file) === 'plaintiff'
      ? `${sum} or more closes it without a trial, in instalments when the player cannot pay at once, together with what must stop`
      : `up to ${sum} is worth it to be rid of the case`;
  const alone = file[file.playerIs].counsel
    ? ''
    : ' The player has no lawyer and speaks for themselves; that is their right, and you deal with them directly.';
  return ` Between the client and their lawyer only: ${said}; a trial costs about ${trial}, and nobody opens with the last figure.${alone}`;
}

export function movesIn(file: LegalCase): Power[] {
  // The state does not settle: its side is played in the courtroom.
  if (file.kind === 'criminal') return [];
  const side = theirSide(file);
  const claimant = side === 'plaintiff';
  const id = file.id;
  const now = (): LegalCase => caseOf(id) ?? file;
  const authority = isAuthority(file);
  const what = `${file.title}${file.docket ? ` (${file.docket})` : ''}`;
  const max = file.demandCents / 100;
  const mine = openDeadlines(file, side);
  const yours = openDeadlines(file, other(side));
  const moves: Power[] = [];
  const add = (power: Power): void => void moves.push({ weight: 0.45, ...power });
  const block = (type: Parameters<typeof objection>[2]) => (): string | null => objection(now(), side, type);

  if (file.stage === 'demand' && claimant && !authority)
    add({
      id: 'file_the_lawsuit',
      what: `Files ${what} in court now. Costs a filing fee and makes it public.`,
      allow: () => now().stage === 'demand' || 'it is already filed',
      run: (_, moment) => {
        plan(id, 'file', moment?.at ?? clock.now());
        return '';
      }
    });

  const offered = openOffer(file, other(side));
  if (offered) {
    add({
      id: 'accept_settlement',
      what: `Accepts the player's offer in ${what}: ${usd(offered.amountCents)}${offered.terms ? `, ${offered.terms}` : ''}. The dispute ends when both have signed.`,
      run: (_, moment) => {
        acceptOffer(id, offered.id, moment?.at);
        return `The parties agreed to settle ${file.title}.`;
      }
    });
    add({
      id: 'refuse_settlement',
      what: `Turns down the player's offer of ${usd(offered.amountCents)} in ${what}.`,
      run: (_, moment) => {
        refuseOffer(id, offered.id, moment?.at);
        return `The offer of ${usd(offered.amountCents)} in ${file.title} was refused.`;
      }
    });
  }
  if (!file.judgment || outstanding(file) > 0)
    add({
      id: 'offer_settlement',
      what: `Offers to end ${what} for money, or says yes to a sum the player named in a letter; the agreement goes out for signature. amount: dollars ${file.defendant.name} pays ${file.plaintiff.name}, up to ${max} (0 = no money). text: other terms in one sentence, or nothing; paid over time it begins with "in N monthly instalments".${mandate(file)}`,
      allow: ({ amount }) =>
        amount === undefined || amount < 0 || amount > max ? `name an amount between 0 and ${max}` : true,
      run: ({ amount = 0, text = '' }, moment) => {
        const at = moment?.at ?? clock.now();
        const offer = makeOffer(id, side, { amountCents: Math.round(amount * 100), terms: text, at });
        const entry = now().entries.at(-1);
        if (offer && entry) notifyPlayer(now(), entry, at);
        if (offer) acceptOffer(id, offer.id, at);
        return offer
          ? `${file[side].name} offered to settle ${file.title} ${offer.amountCents ? `for ${usd(offer.amountCents)}` : `without money${text ? `: ${text.replace(/\.\s*$/, '')}` : ''}`}.`
          : '';
      }
    });

  if (side === 'defendant' && mine.some(({ kind }) => kind === 'answer'))
    add({
      id: 'answer_the_claim',
      what: `Files the answer in ${what}: what is admitted, what is denied, defences. text: the paper.`,
      allow: wordy(40, block('answer')),
      run: ({ text = '' }, moment) => {
        submit(id, side, {
          type: 'answer',
          title: termsOf(courtOf(file).country).answer,
          text,
          at: moment?.at
        });
        return '';
      }
    });
  if (mine.some(({ kind }) => kind === 'response'))
    add({
      id: 'answer_the_motion',
      what: `Files the opposition to the player's motion in ${what}. text: the paper.`,
      allow: wordy(40, block('response')),
      run: ({ text = '' }, moment) => {
        submit(id, side, { type: 'response', title: 'Opposition to Motion', text, at: moment?.at });
        return '';
      }
    });
  if (mine.some(({ kind }) => kind === 'documents'))
    add({
      id: 'produce_documents',
      what: `Answers the player's request for documents in ${what}: hands over what they really have and what it says, or objects. text: the answer; only facts that are known.`,
      allow: wordy(20, block('documents')),
      run: ({ text = '' }, moment) => {
        submit(id, side, {
          type: 'documents',
          title: 'Response to Request for Documents',
          text,
          at: moment?.at
        });
        return '';
      }
    });
  if (!file.judgment && (file.filedAt || authority) && !yours.some(({ kind }) => kind === 'documents')) {
    const asked = file.entries.filter(({ by, kind }) => by === side && kind === 'notice').length;
    const days = Math.floor((clock.now() - file.openedAt) / DAY);
    const before =
      authority && asked
        ? ` You have asked ${asked === 1 ? 'once' : `${asked} times`} in ${days} days and an inquiry of this size ends within three months: another round only for what the decision cannot do without.`
        : '';
    add({
      id: 'request_documents',
      what: `${authority ? 'Orders' : 'Demands'} documents or written answers from the player in ${what}. The player has until ${answerBy(file)} and has to answer. text: the numbered list of what is wanted, specific to the facts, and that day.${before}`,
      allow: wordy(30, block('request')),
      run: ({ text = '' }, moment) => {
        const { title, body } = titled(
          text,
          authority ? 'Request for information' : 'Request for production of documents'
        );
        submit(id, side, { type: 'request', title, text: body, at: moment?.at });
        return '';
      }
    });
  }
  if (
    file.filedAt &&
    !authority &&
    file.track !== 'small' &&
    file.entries.filter((e) => e.kind === 'motion' && e.by === side).length < 4
  )
    add({
      id: 'file_motion',
      what: `Asks the judge for something in ${what}: dismissal, more time, a protective order, an injunction, sanctions, a stay. text: first line the title, then the paper.`,
      allow: wordy(60, block('motion')),
      run: ({ text = '' }, moment) => {
        const { title, body } = titled(text, 'Motion');
        submit(id, side, { type: 'motion', title, text: body, at: moment?.at });
        return '';
      }
    });
  if (yours.some(({ kind }) => kind !== 'appeal' && kind !== 'response'))
    add({
      id: 'give_more_time',
      what: `Gives the player more time for what is due in ${what}. amount: days, 3 to 45.`,
      allow: ({ amount = 0 }) => (amount >= 3 && amount <= 45 ? true : 'between 3 and 45 days'),
      run: ({ amount = 14 }) => {
        for (const d of yours)
          if (d.kind !== 'appeal') postpone(id, d.id, d.dueAt + Math.round(amount) * DAY);
        return `The player got ${Math.round(amount)} more days in ${file.title}.`;
      }
    });
  if (claimant && !file.judgment)
    add({
      id: 'drop_the_case',
      what: `Gives up ${what} for good, without getting anything.`,
      run: (_, moment) => {
        if (file.filedAt && !authority)
          submit(id, side, {
            type: 'dismissal',
            title: 'Notice of Voluntary Dismissal',
            text: `${file.plaintiff.name} dismisses this action against ${file.defendant.name}.`,
            at: moment?.at
          });
        else closeCase(id, { result: 'dismissed', amountCents: 0, orders: [] }, moment?.at);
        return `${file.plaintiff.name} dropped its claim against ${file.defendant.name}.`;
      }
    });

  if (file.judgment && debtorOf(file) === side && outstanding(file) > 0)
    add({
      id: 'pay_the_judgment',
      what: `Pays the ${usd(outstanding(file))} it owes the player under the judgment in ${what}.`,
      run: (_, moment) => {
        const at = moment?.at ?? clock.now();
        const cents = outstanding(now());
        if (!receive(file, cents, `Judgment ${file.docket}`, at)) return '';
        settlePayment(id, cents, `${file[side].name} paid.`, at);
        return `${file[side].name} paid the player ${usd(cents)} under the judgment in ${file.title}.`;
      }
    });
  if (file.judgment && mine.some(({ kind }) => kind === 'appeal'))
    add({
      id: 'appeal',
      what: `Appeals the judgment in ${what}. Costs months and money; most appeals fail. text: the grounds.`,
      allow: wordy(40, block('appeal')),
      run: ({ text = '' }, moment) => {
        submit(id, side, { type: 'appeal', title: 'Notice of Appeal', text, at: moment?.at });
        return '';
      }
    });
  if (authority && !file.judgment) {
    add({
      id: 'close_the_inquiry',
      what: `Ends ${what}: no violation, or put right in the meantime. text: one or two sentences why.`,
      run: ({ text = '' }, moment) => {
        submit(id, 'plaintiff', { type: 'letter', title: 'Closing of the inquiry', text, at: moment?.at });
        closeCase(id, { result: 'dismissed', amountCents: 0, orders: [] }, moment?.at);
        return `${file.plaintiff.name} closed its inquiry into ${file.defendant.name}.`;
      }
    });
    if (!yours.some(({ kind }) => kind === 'documents'))
      add({
        id: 'decide_the_inquiry',
        what: `Ends ${what} with a formal decision on what is in the file: a fine, orders, or both. Only after the player had the chance to answer.`,
        allow: () =>
          file.entries.some(({ by }) => by === 'defendant') || file.deadlines.some(({ missedAt }) => missedAt)
            ? true
            : 'the player has not been heard yet',
        run: (_, moment) => {
          plan(id, 'decide', (moment?.at ?? clock.now()) + 4 * DAY, {
            why: 'formal decision of the authority'
          });
          return '';
        }
      });
    if (file.companyId && !file.hearing?.visitId)
      add({
        id: 'inspect_the_premises',
        what: `Sends inspectors to the player's office for ${what}, announced a few days ahead. text: what they want to see.`,
        allow: wordy(10),
        run: async ({ text = '' }, moment) => inspect(now(), text, moment?.at ?? clock.now())
      });
  }
  return moves;
}
