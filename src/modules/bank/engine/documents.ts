import { clock } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import { money, usd } from '@/world/money';
import { getPlayer, playerName } from '@/world/player';
import { accountOf, ending, nameOf } from './accounts';
import { pointsLeft } from './credit-card';
import { longDate, slashDate } from './notice';
import { PAGE, Pdf } from './pdf';
import { postsAt } from './settle';
import type { Txn } from '@/contracts/money';
import type { Statement } from './types';

const BLUE = '#005eb8';
const RIGHT = PAGE.width - PAGE.margin;

function letterhead(subtitle: string): Pdf {
  return new Pdf((pen, page) => {
    pen.text('CHASE', PAGE.margin, 44, { size: 20, font: 'bold', colour: BLUE });
    pen.text(subtitle, RIGHT, 38, { size: 8.5, align: 'right', colour: '#414042' });
    pen.line(PAGE.margin, 54, RIGHT, 54, { width: 1.4, colour: BLUE });
    pen.text(`Page ${page}`, RIGHT, PAGE.height - 30, { size: 7.5, align: 'right', colour: '#717171' });
    pen.text(
      'Simulated bank document. Not issued by JPMorgan Chase Bank, N.A.',
      PAGE.margin,
      PAGE.height - 30,
      {
        size: 7.5,
        colour: '#717171'
      }
    );
  });
}

const address = (): string[] => {
  const home = getPlayer()?.home;
  return home
    ? [[home.city, home.region !== home.city && home.region].filter(Boolean).join(', '), home.country]
    : [];
};

/** What moved the balance in that period, oldest first. */
export const statementTxns = (s: Statement): Txn[] =>
  money
    .get()
    .txns.filter(
      (t) => t.accountId === s.accountId && t.status !== 'declined' && t.at > s.from && t.at <= s.to
    )
    .sort((a, b) => a.at - b.at);

export function statementPdf(s: Statement): Blob {
  const account = accountOf(s.accountId);
  const credit = s.kind === 'credit';
  const pdf = letterhead(`${longDate(s.from + 1)} through ${longDate(s.to)}`);
  const { pen } = pdf;
  const holder = account?.holder ?? playerName();
  pdf.y = 78;
  pen.text(holder.toUpperCase(), PAGE.margin, 84, { size: 10, font: 'bold' });
  address().forEach((line, i) => pen.text(line.toUpperCase(), PAGE.margin, 97 + i * 12, { size: 9 }));
  pen.text(account ? nameOf(account) : '', RIGHT, 84, { size: 10, font: 'bold', align: 'right' });
  pen.text(`Account number: ${account ? account.number.replace(/\d(?=\d{4})/g, 'X') : ''}`, RIGHT, 97, {
    size: 9,
    align: 'right'
  });

  pdf.y = 140;
  const section = (title: string): void => {
    pdf.room(40);
    pdf.y += 16;
    pdf.pen.rect(PAGE.margin, pdf.y, RIGHT - PAGE.margin, 18, BLUE);
    pdf.pen.text(title, PAGE.margin + 6, pdf.y + 12.5, { size: 10, font: 'bold', colour: '#ffffff' });
    pdf.y += 20;
  };
  const line = (label: string, value: string, bold = false): void => {
    pdf.row(
      [
        { text: label, x: PAGE.margin + 6, font: bold ? 'bold' : 'regular' },
        { text: value, x: RIGHT - 6, align: 'right', font: bold ? 'bold' : 'regular' }
      ],
      9,
      15
    );
    pdf.pen.line(PAGE.margin, pdf.y, RIGHT, pdf.y, { width: 0.3, colour: '#cccccc' });
  };
  section(credit ? 'ACCOUNT SUMMARY' : 'CHECKING SUMMARY');
  if (credit) {
    line('Previous balance', usd(s.openingCents));
    line('Payments and credits', usd(-s.inCents));
    line('Purchases', `+${usd(s.outCents)}`);
    line('Fees charged', `+${usd(s.feesCents)}`);
    line('Interest charged', `+${usd(s.interestCents)}`);
    line('New balance', usd(s.closingCents), true);
    if (s.minimumCents) line('Minimum payment due', usd(s.minimumCents), true);
    if (s.dueAt) line('Payment due date', longDate(s.dueAt), true);
    if (account) line('Credit limit', usd(account.creditLimitCents ?? 0));
    if (account) line('Points available today', pointsLeft(account).toLocaleString('en-US'));
    if (s.minimumCents)
      pdf.paragraph(
        'Late payment warning: if we do not receive your minimum payment by the date listed above, you may have to pay a late fee of up to $40.00.',
        { size: 8, colour: '#414042' }
      );
  } else {
    line('Beginning balance', usd(s.openingCents));
    line('Deposits and additions', usd(s.inCents));
    line('Withdrawals and payments', usd(-(s.outCents - s.feesCents)));
    line('Fees', usd(-s.feesCents));
    if (s.interestCents) line('Interest paid this period, included in deposits', usd(s.interestCents));
    line('Ending balance', usd(s.closingCents), true);
  }
  section('TRANSACTION DETAIL');
  const txns = statementTxns(s);
  let balance = s.openingCents;
  pdf.row(
    [
      { text: 'DATE', x: PAGE.margin + 6, font: 'bold' },
      { text: 'DESCRIPTION', x: PAGE.margin + 56, font: 'bold' },
      { text: 'AMOUNT', x: RIGHT - 90, align: 'right', font: 'bold' },
      { text: credit ? '' : 'BALANCE', x: RIGHT - 6, align: 'right', font: 'bold' }
    ],
    8
  );
  for (const t of txns) {
    balance += t.amountCents;
    const card = t.cardId ? money.get().cards[t.cardId] : undefined;
    const what = `${card ? 'Card Purchase ' : ''}${t.merchant}${card ? ` Card ${card.last4}` : ''}`;
    pdf.row([
      { text: slashDate(t.at).slice(0, 5), x: PAGE.margin + 6 },
      { text: what.length > 62 ? `${what.slice(0, 60)}…` : what, x: PAGE.margin + 56 },
      { text: usd(credit ? -t.amountCents : t.amountCents), x: RIGHT - 90, align: 'right' },
      { text: credit ? '' : usd(balance), x: RIGHT - 6, align: 'right' }
    ]);
    pdf.pen.line(PAGE.margin, pdf.y, RIGHT, pdf.y, { width: 0.2, colour: '#dddddd' });
  }
  if (!txns.length) pdf.paragraph('There was no activity in this period.', { x: PAGE.margin + 6 });
  return pdf.build(`${account ? nameOf(account) : 'Chase'} statement ${longDate(s.to)}`);
}

export function receiptPdf(txn: Txn): Blob {
  const account = accountOf(txn.accountId);
  const card = txn.cardId ? money.get().cards[txn.cardId] : undefined;
  const pdf = letterhead('Transaction receipt');
  pdf.y = 80;
  pdf.paragraph(txn.merchant, { size: 16, font: 'bold' });
  pdf.paragraph(usd(txn.amountCents), { size: 22, colour: BLUE });
  pdf.y += 14;
  const rows: [string, string][] = [
    ['Transaction date', longDate(txn.at)],
    [
      'Status',
      txn.status === 'pending'
        ? 'Pending'
        : txn.status === 'refunded'
          ? 'Refunded'
          : `Posted ${longDate(postsAt(txn))}`
    ],
    ['Account', account ? `${nameOf(account)} ${ending(account)}` : ''],
    ...(card ? ([['Card', `${card.label} ...${card.last4}`]] as [string, string][]) : []),
    ...(txn.memo ? ([['Description', txn.memo]] as [string, string][]) : []),
    ['Transaction ID', txn.id]
  ];
  for (const [label, value] of rows) {
    pdf.row(
      [
        { text: label, x: PAGE.margin, colour: '#414042' },
        { text: value.slice(0, 80), x: PAGE.margin + 130, font: 'bold' }
      ],
      10,
      22
    );
    pdf.pen.line(PAGE.margin, pdf.y + 3, RIGHT, pdf.y + 3, { width: 0.3, colour: '#cccccc' });
  }
  pdf.y += 20;
  pdf.paragraph(`Printed on ${longDate(clock.now())}.`, { size: 8, colour: '#717171' });
  return pdf.build(`Receipt ${txn.merchant}`);
}

/** Letter an employer or a marketplace asks for before it pays into an account. */
export function directDepositPdf(accountId: string): Blob {
  const account = accountOf(accountId)!;
  const pdf = letterhead('Direct deposit authorization');
  pdf.y = 84;
  pdf.paragraph('Direct Deposit Form', { size: 16, font: 'bold' });
  pdf.y += 8;
  pdf.paragraph(`${account.holder} authorizes direct deposit into the following account:`, { size: 10 });
  pdf.y += 10;
  for (const [label, value] of [
    ['Bank', 'JPMorgan Chase Bank, N.A.'],
    ['Account type', account.kind === 'savings' ? 'Savings' : 'Checking'],
    ['Routing number', account.routing],
    ['Account number', account.number],
    ['Date', longDate(clock.now())]
  ])
    pdf.row(
      [
        { text: label, x: PAGE.margin, colour: '#414042' },
        { text: value, x: PAGE.margin + 130, font: 'bold' }
      ],
      11,
      24
    );
  return pdf.build('Direct deposit form');
}

/** Saves a document in the phone's downloads and returns its path. */
export async function saveDocument(name: string, blob: Blob): Promise<string> {
  const path = `/Download/${name.replace(/[^\w.() -]+/g, '-')}`;
  await vfs.write('phone', path, new Uint8Array(await blob.arrayBuffer()));
  return path;
}
