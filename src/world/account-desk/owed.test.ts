import { beforeEach, expect, it } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { pendingTasks } from '@/kernel/scheduler';
import { rememberActor } from '../actors';
import { persona } from '../personas';
import { fileOf, openFile } from './files';
import { owedChanges } from './owed';
import { issueInvoice } from './settle';
import type { Actor } from '@/contracts/actors';

let seller: Actor;
beforeEach(() => {
  seller = rememberActor({
    ...persona('acme'),
    id: 'org:acme.test',
    kind: 'org',
    name: 'Acme',
    website: 'https://acme.test',
    handles: { email: 'billing@acme.test' }
  });
  openFile(seller.id, 'Chairs');
});

const inDays = (n: number): string => new Date(clock.now() + n * DAY).toISOString().slice(0, 10);
const change = (id: string) => owedChanges(seller.id).find((one) => one.id === id)!;

it('offers nothing where nothing is owed', () => {
  expect(owedChanges(seller.id).filter(({ id }) => id === 'move_due_date')).toHaveLength(
    fileOf(seller.id)!.invoices.some(({ status }) => status === 'open') ? 1 : 0
  );
});

it('more time moves the invoice, the reminder and tells the app', () => {
  const invoice = issueInvoice(seller.id, {
    kind: 'invoice',
    text: '40 chairs',
    amountCents: 500_000,
    dueAt: clock.now() + 2 * DAY
  })!;
  const heard: string[] = [];
  const stop = bus.on('customer.postponed', (event) => void heard.push(event.invoice.id));
  const more = change('move_due_date');
  expect(more.allow?.({ text: 'as long as you like' })).not.toBe(true);
  expect(more.allow?.({ text: `${invoice.number} to ${inDays(400)}` })).not.toBe(true);
  expect(more.allow?.({ text: `${invoice.number} to ${inDays(-3)}` })).not.toBe(true);
  expect(more.allow?.({ text: `${invoice.number} to ${inDays(20)}` })).toBe(true);
  more.run({ text: `${invoice.number} to ${inDays(20)}` });
  stop();
  const { dueAt } = fileOf(seller.id)!.invoices.find(({ id }) => id === invoice.id)!;
  expect(dueAt).toBeGreaterThan(clock.now() + 19 * DAY);
  expect(pendingTasks('account.overdue').find(({ payload }) => payload.invoiceId === invoice.id)?.at).toBe(
    dueAt
  );
  expect(heard).toEqual([invoice.id]);
  change('take_off_invoice').run({ text: `${invoice.number}, two arrived broken`, amount: 1000 });
  expect(fileOf(seller.id)!.invoices.find(({ id }) => id === invoice.id)!.amountCents).toBe(400_000);
  change('take_off_invoice').run({ text: invoice.number, amount: 4000 });
  expect(fileOf(seller.id)!.invoices.find(({ id }) => id === invoice.id)!.status).toBe('cancelled');
});
