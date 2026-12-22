import { clock } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import { deliverEmail } from './comms';
import { money, usd } from './money';
import { printPaper } from './papers/print';
import type { Cents, Ms } from '@/contracts/common';

/** Forms about the year before that whoever kept the player's money sends them and the IRS in January. */
export interface TaxForm {
  id: string;
  form: '1099-INT' | '1099-K';
  title: string;
  year: number;
  payer: string;
  recipient: string;
  issuedAt: Ms;
  /** What stands in the numbered boxes. */
  boxes: [string, string][];
}
export type FormSender = 'chase' | 'paypal' | 'stripe';

const PAYER: Record<FormSender, { name: string; from: string; mail: string; where: string }> = {
  chase: {
    name: 'JPMorgan Chase Bank, N.A.',
    from: 'Chase',
    mail: 'no.reply.alerts@chase.com',
    where: 'It is also in the Chase Mobile app under Statements & documents.'
  },
  paypal: {
    name: 'PayPal, Inc.',
    from: 'service@paypal.com',
    mail: 'service@paypal.com',
    where: 'It is also in your account settings.'
  },
  stripe: {
    name: 'Stripe Payments Company',
    from: 'Stripe',
    mail: 'support@stripe.com',
    where: 'It is also in the Dashboard: https://dashboard.stripe.com/settings/tax-forms'
  }
};
/** Below it nobody has to report interest. */
const LEAST_INTEREST: Cents = 1_000;
/** A 1099-K is for more than that in more than so many payments. */
export const CARD_FORM = { cents: 2_000_000, payments: 200 };
const MONTHS = 'January February March April May June July August September October November December'.split(
  ' '
);

/** The last day of January, or the Monday after it. */
const issueDay = (year: number): Ms => {
  const last = Date.UTC(year + 1, 0, 31, 15);
  const weekday = new Date(last).getUTCDay();
  return last + (weekday === 6 ? 2 : weekday === 0 ? 1 : 0) * 86_400_000;
};
const yearOf = (at: Ms): number => new Date(at).getUTCFullYear();

/** Every form of that company up to now, newest first. */
export function taxForms(sender: FormSender, now: Ms = clock.now()): TaxForm[] {
  const { accounts, txns } = money.get();
  const own = Object.values(accounts).filter((a) => a.institution === sender);
  if (!own.length) return [];
  const forms: TaxForm[] = [];
  const first = yearOf(Math.min(...own.map((a) => a.openedAt)));
  for (let year = yearOf(now) - 1; year >= first; year--) {
    const issuedAt = issueDay(year);
    if (issuedAt > now) continue;
    const base = { year, issuedAt, payer: PAYER[sender].name };
    const booked = txns.filter(
      (t) => yearOf(t.at) === year && t.amountCents > 0 && t.status !== 'declined' && t.status !== 'refunded'
    );
    if (sender === 'chase') {
      const personal = own.filter((a) => a.owner === 'personal' && a.kind !== 'credit' && a.kind !== 'loan');
      const ids = new Set(personal.map((a) => a.id));
      const interest = booked
        .filter((t) => t.category === 'interest' && ids.has(t.accountId))
        .reduce((sum, t) => sum + t.amountCents, 0);
      if (interest >= LEAST_INTEREST)
        forms.push({
          ...base,
          id: `${sender}-int-${year}`,
          form: '1099-INT',
          title: 'Interest Income',
          recipient: personal[0].holder,
          boxes: [
            ['1  Interest income', usd(interest)],
            ['2  Early withdrawal penalty', usd(0)],
            ['4  Federal income tax withheld', usd(0)]
          ]
        });
      continue;
    }
    for (const account of own) {
      const paid = booked.filter((t) => t.accountId === account.id && t.category === 'sales');
      const total = paid.reduce((sum, t) => sum + t.amountCents, 0);
      if (total <= CARD_FORM.cents || paid.length <= CARD_FORM.payments) continue;
      forms.push({
        ...base,
        id: `${account.id}-k-${year}`,
        form: '1099-K',
        title: 'Payment Card and Third Party Network Transactions',
        recipient: account.holder,
        boxes: [
          ['1a  Gross amount of payments', usd(total)],
          ['3  Number of payment transactions', paid.length.toLocaleString('en-US')],
          ['4  Federal income tax withheld', usd(0)],
          ...MONTHS.map((name, month): [string, string] => [
            `5${'abcdefghijkl'[month]}  ${name}`,
            usd(
              paid
                .filter((t) => new Date(t.at).getUTCMonth() === month)
                .reduce((sum, t) => sum + t.amountCents, 0)
            )
          ])
        ]
      });
    }
  }
  return forms;
}

export const taxFormPdf = (form: TaxForm): Uint8Array =>
  printPaper({
    title: `Form ${form.form}, ${form.title}`,
    from: { name: form.payer },
    date: new Date(form.issuedAt).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' }),
    ref: `Calendar year ${form.year}`,
    to: form.recipient,
    blocks: [
      { rows: form.boxes },
      {
        text: 'This is important tax information and is being furnished to the IRS. If you are required to file a return, a negligence penalty or other sanction may be imposed on you if this income is taxable and the IRS determines that it has not been reported.'
      }
    ]
  });

const fileName = (form: TaxForm): string => `${form.year} ${form.form} ${form.payer.split(/[ ,]/)[0]}.pdf`;

/** Puts it into the phone's downloads and returns where it is. */
export async function saveTaxForm(form: TaxForm): Promise<string> {
  const path = `/Download/${fileName(form)}`;
  await vfs.write('phone', path, taxFormPdf(form));
  return path;
}

const sent = createSlice('taxForms', () => ({ until: {} as Partial<Record<FormSender, number>> }));

/** Sends what came due since the last time. Safe to call as often as one likes. */
export function mailTaxForms(sender: FormSender, now: Ms = clock.now()): void {
  const year = yearOf(now) - (issueDay(yearOf(now) - 1) <= now ? 1 : 2);
  const before = sent.get().until[sender] ?? 0;
  if (before >= year) return;
  sent.set((s) => void (s.until[sender] = year));
  const { from, mail, where } = PAYER[sender];
  for (const form of taxForms(sender, now).filter((f) => f.year > before)) {
    const pdf = taxFormPdf(form);
    deliverEmail({
      from: { name: from, email: mail },
      brand: sender,
      subject: `Your ${form.year} Form ${form.form} is ready`,
      text: `${form.recipient}\n\nYour Form ${form.form} for ${form.year} is attached. ${where}\n\n${form.boxes[0][0].replace(/^\w+ +/, '')}: ${form.boxes[0][1]}\n\nWe report the same figures to the IRS. Keep the form for your tax return, which is due on April 15.`,
      category: 'updates',
      important: true,
      attachments: [
        {
          id: `${form.id}-pdf`,
          name: fileName(form),
          mime: 'application/pdf',
          sizeBytes: pdf.length,
          url: `data:application/pdf;base64,${btoa(Array.from(pdf, (byte) => String.fromCharCode(byte)).join(''))}`
        }
      ],
      at: form.issuedAt
    });
  }
}
