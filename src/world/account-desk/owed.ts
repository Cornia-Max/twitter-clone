import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { cancelTask, schedule } from '@/kernel/scheduler';
import { inHomeTime } from '../brief';
import { usd } from '../money';
import { atHome } from '../ringing';
import { changeFile, fileOf } from './files';
import type { CustomerInvoice } from '@/contracts/account-desk';
import type { Ability } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';

/*
 * Everybody who sends bills can wait for one or take something off it. Without these two a company could only say so,
 * and the reminder, the shut-off and the amount would go on as before.
 */

const MOST_DAYS = 90;
const date = (at: Ms): string => inHomeTime(at, { month: 'long', day: 'numeric', year: 'numeric' });

export function owedChanges(actorId: Id): Ability[] {
  const open = fileOf(actorId)?.invoices.filter(({ status }) => status === 'open') ?? [];
  if (!open.length) return [];
  const named = (list: CustomerInvoice[], text = ''): CustomerInvoice =>
    list.find(({ number }) => text.toLowerCase().includes(number.toLowerCase())) ?? list[0];
  const which = (text?: string): CustomerInvoice => named(open, text);
  // A deposit an app holds comes back in full one day: the amount is in the signed contract.
  const loose = open.filter(({ kind, ref }) => kind !== 'deposit' || !ref);
  /** The end of that day where the player lives: a bill due on the 29th can be paid on the 29th. */
  const until = (text = ''): Ms | undefined => {
    const day = /\d{4}-\d{2}-\d{2}/.exec(text)?.[0];
    const at = day ? atHome(day, 23, 0) : NaN;
    return Number.isFinite(at) ? at : undefined;
  };
  const inWords = (list: CustomerInvoice[]): string =>
    list
      .map(
        ({ number, text, amountCents, dueAt }) =>
          `${number}, ${text}, ${usd(amountCents)}, due ${date(dueAt)}`
      )
      .join('; ');
  const list: Ability[] = [
    {
      id: 'move_due_date',
      what: `give the customer more time for an open invoice (${inWords(open)}). The only way to do it: without this the reminders and the shut-off come on the old day, whatever was said. What they have keeps running until the new day; what was switched off for this invoice comes back on. text: number of the invoice and the new last day, like "${open[0].number} to 2027-02-15". At most ${MOST_DAYS} days from today.`,
      allow: ({ text }) => {
        const to = until(text);
        if (!to) return 'write the new day as YYYY-MM-DD';
        if (to <= Math.max(clock.now(), which(text).dueAt))
          return 'the new day has to be later than the old one';
        return to <= clock.now() + (MOST_DAYS + 1) * DAY ? true : `at most ${MOST_DAYS} days from today`;
      },
      run: ({ text }) => {
        const { id, number, ref } = which(text);
        const to = until(text)!;
        const file = changeFile(actorId, (f) => {
          for (const one of f.invoices) if (one.id === id) one.dueAt = to;
        });
        const invoice = file?.invoices.find((one) => one.id === id);
        if (!file || !invoice) return 'This invoice is not there any more.';
        // Whatever an app does about an unpaid bill of its own hangs on the invoice there.
        if (!ref)
          schedule(
            'account.overdue',
            { actorId, invoiceId: id, reminded: false },
            { at: to, key: `overdue:${id}` }
          );
        bus.emit('customer.postponed', { file, invoice });
        return `Invoice ${number} is now due on ${date(to)}.`;
      }
    }
  ];
  if (loose.length)
    list.push({
      id: 'take_off_invoice',
      what: `take something off an open invoice (${inWords(loose)}), for a mistake of yours, days that did not work, or a deal you both made. text: number of the invoice, then why. amount: US dollars off.`,
      allow: ({ amount = 0, text }) => {
        const { amountCents, ref } = named(loose, text);
        if (amount <= 0 || amount * 100 > amountCents)
          return 'more than nothing and not more than the invoice';
        return ref && amount * 100 > amountCents * 0.9 ? 'at most nine tenths of this one' : true;
      },
      run: ({ amount = 0, text }) => {
        const { id, number, amountCents } = named(loose, text);
        const left = amountCents - Math.round(amount * 100);
        if (!left) cancelTask(`overdue:${id}`);
        changeFile(actorId, (f) => {
          for (const one of f.invoices)
            if (one.id === id) Object.assign(one, left ? { amountCents: left } : { status: 'cancelled' });
        });
        return left
          ? `${usd(amountCents - left)} taken off invoice ${number}, ${usd(left)} is left to pay.`
          : `Invoice ${number} was cancelled, nothing is left to pay.`;
      }
    });
  return list;
}
