import { clock, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { record } from '@/world/journal';
import { credit, money, usd } from '@/world/money';
import { businessDay, localText } from '../../shared/zone';
import { balanceCents } from './fees';
import { mailPlayer, managePath, ring } from './messages';
import { change, gofundme, myCampaign } from './state';
import type { Cents, Id, Unsubscribe } from '@/contracts/common';
import type { MoneyAccount } from '@/contracts/money';
import type { Outcome } from './campaigns';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'gofundme.bank': { accountId: Id };
    'gofundme.transfer': { campaignId: Id; transferId: Id };
  }
}

const no = (message: string): Outcome => ({ ok: false, message });
const plain = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Accounts money can be sent to. */
export const bankAccounts = (): MoneyAccount[] =>
  Object.values(money.get().accounts).filter(
    ({ kind, status }) => (kind === 'checking' || kind === 'savings') && status === 'active'
  );

export const maskOf = ({ number }: Pick<MoneyAccount, 'number'>): string => `••${number.slice(-4)}`;

/** "Set up transfers": the bank and the name on the account are checked, which takes a working day. */
export function setUpBank(accountId: Id, holder: string): Outcome {
  const account = bankAccounts().find(({ id }) => id === accountId);
  if (!account) return no('Choose a checking or savings account.');
  if (holder.trim().length < 2) return no('Enter the name on the account.');
  const at = clock.now();
  const readyAt = businessDay(at, 1, 11);
  gofundme.set((s) => {
    s.bank = {
      accountId,
      holder: holder.trim(),
      bank: `${account.name} ${maskOf(account)}`,
      at,
      readyAt,
      status: 'checking'
    };
  });
  schedule('gofundme.bank', { accountId }, { at: readyAt, key: 'gofundme.bank' });
  return { ok: true };
}

function finishBank(accountId: Id, at: number): void {
  const { bank } = gofundme.get();
  if (bank?.accountId !== accountId || bank.status !== 'checking') return;
  const account = money.get().accounts[accountId];
  const fits = account?.status === 'active' && plain(account.holder) === plain(bank.holder);
  const problem = fits
    ? undefined
    : account?.status === 'active'
      ? 'The name you entered is not the name on this bank account.'
      : 'This bank account is not open.';
  gofundme.set((s) => {
    if (!s.bank) return;
    s.bank.status = fits ? 'ready' : 'failed';
    if (problem) s.bank.problem = problem;
  });
  ring({
    title: fits ? 'Bank account verified' : 'We couldn’t verify your bank account',
    body: problem ?? 'You can transfer the money you raised now.',
    path: '/transfers',
    group: 'gofundme:bank',
    at
  });
  mailPlayer({
    subject: fits ? 'Your bank account is verified' : 'We couldn’t verify your bank account',
    paragraphs: [
      problem
        ? `${problem} Check the details and try again.`
        : `Transfers go to ${bank.bank}. They take two to five business days to arrive.`
    ],
    button: { label: 'Open transfers', path: '/transfers' },
    at
  });
}

/** Sends everything that is there to the bank, or straight to whom it was raised for. A charity gets it in no other way. */
export function withdraw(
  campaignId: Id,
  straight = false
): { ok: true; cents: Cents; arrivesAt: number } | { ok: false; message: string } {
  const campaign = myCampaign(campaignId);
  const { bank } = gofundme.get();
  if (!campaign || campaign.status === 'removed')
    return { ok: false, message: 'This fundraiser is no longer available.' };
  if (campaign.status === 'review')
    return { ok: false, message: 'Transfers are paused while we review this fundraiser.' };
  const charity = campaign.beneficiary === 'charity';
  const direct = charity || (straight && campaign.beneficiary === 'other');
  if (!direct && !bank) return { ok: false, message: 'Set up transfers first.' };
  if (!direct && bank && bank.status !== 'ready')
    return {
      ok: false,
      message:
        bank.status === 'checking'
          ? `Your bank account is being verified until ${localText(bank.readyAt, { weekday: 'long', month: 'short', day: 'numeric' })}.`
          : (bank.problem ?? 'Your bank account could not be verified.')
    };
  const cents = balanceCents(campaign);
  if (cents < 1_00) return { ok: false, message: 'There is no money to transfer yet.' };
  const at = clock.now();
  const id = newId('payout');
  const target = direct
    ? `${campaign.beneficiaryName}${charity ? ' (PayPal Giving Fund)' : ''}`
    : (bank?.bank ?? '');
  const arrivesAt = businessDay(at, charity ? chaos.int(9, 16) : chaos.int(2, 4), 6) + chaos.int(0, 3) * HOUR;
  change(campaignId, (c) => {
    c.transfers.unshift({
      id,
      at,
      arrivesAt,
      cents,
      accountId: direct ? '' : (bank?.accountId ?? ''),
      bank: target,
      ...(direct && { direct }),
      status: 'on_its_way'
    });
  });
  schedule(
    'gofundme.transfer',
    { campaignId, transferId: id },
    { at: arrivesAt, key: `gofundme.transfer:${id}` }
  );
  record({
    text: direct
      ? `${usd(cents)} from the GoFundMe "${campaign.title}" went straight to ${campaign.beneficiaryName}.`
      : `${campaign.organizer} withdrew ${usd(cents)} from the GoFundMe "${campaign.title}" to their own bank account${campaign.beneficiary === 'other' ? `, though it is for ${campaign.beneficiaryName}` : ''}.`,
    weight: 0.2,
    mine: true
  });
  mailPlayer({
    subject: `${usd(cents)} is on its way`,
    paragraphs: [
      `We have sent ${usd(cents)} from “${campaign.title}” to ${target}. It should arrive by ${localText(arrivesAt, { weekday: 'long', month: 'long', day: 'numeric' })}.`,
      'Tell your donors what the money is used for: it is the update they look forward to most.'
    ],
    button: { label: 'Post an update', path: managePath(campaignId, 'updates') }
  });
  return { ok: true, cents, arrivesAt };
}

export function finishTransfer(campaignId: Id, transferId: Id, at: number): void {
  const transfer = myCampaign(campaignId)?.transfers.find(({ id }) => id === transferId);
  if (transfer?.status !== 'on_its_way') return;
  const account = money.get().accounts[transfer.accountId];
  const lands = transfer.direct || (!!account && account.status !== 'closed');
  change(campaignId, (c) => {
    const target = c.transfers.find(({ id }) => id === transferId);
    if (target) target.status = lands ? 'arrived' : 'returned';
  });
  if (lands && !transfer.direct)
    credit({
      accountId: transfer.accountId,
      amountCents: transfer.cents,
      merchant: 'GoFundMe',
      memo: myCampaign(campaignId)?.title,
      category: 'payout',
      ref: `gofundme:${transferId}`,
      at
    });
  ring({
    title: !lands
      ? 'A transfer came back'
      : transfer.direct
        ? `${usd(transfer.cents)} arrived`
        : `${usd(transfer.cents)} arrived in your bank account`,
    body: lands
      ? transfer.bank
      : `${transfer.bank} could not accept it. The money is back on your fundraiser.`,
    path: managePath(campaignId, 'transfers'),
    group: `gofundme:${campaignId}`,
    at
  });
}

export const startPayouts = (): Unsubscribe[] => [
  onTask('gofundme.bank', ({ accountId }, { at }) => finishBank(accountId, at)),
  onTask('gofundme.transfer', ({ campaignId, transferId }, { at }) =>
    finishTransfer(campaignId, transferId, at)
  )
];
