import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { handleSmsTo } from '@/world/comms';
import { contributeBrief } from '@/world/brief';
import { reportTransit, startPay } from '@/world/pay';
import { mailTaxForms } from '@/world/tax-forms';
import { numberCredit } from './accounts';
import { watchMoney } from './alerts';
import { watchMeetings } from './bankruptcy/course';
import './bankruptcy/petition';
import { court, shield } from './bankruptcy/state';
import { addPart, runClockwork } from './clockwork';
import { collectionsPart, watchBills, watchSuits } from './collections';
import { openBankCounters } from './counter';
import { creditPart, liftSuspensions } from './credit-card';
import { clearOverdrafts, depositsPart } from './deposits';
import { openDesks } from './desk';
import { onFraudReply } from './fraud';
import { watchHolds } from './hold';
import { watchSolvency } from './insolvency';
import { loansPart } from './loans';
import { CHASE_FRAUD_SMS } from './notice';
import { underway } from './payments';
import { grantBankPowers } from './powers';
import { scorePart } from './score';
import { postPending } from './settle';
import { bank } from './state';
import { remindOfTaxes, taxPart } from './taxes';
import type {} from '@/contracts/passes';
import type { ModuleDef } from '@/contracts/module';
import type { Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'bank.settle': Record<string, never>;
  }
}

for (const part of [depositsPart, creditPart, loansPart, collectionsPart, taxPart, scorePart]) addPart(part);

/** Brings everything the bank does by itself up to date. Safe to call at any time and any number of times. */
export function settleBank(now: Ms = clock.now()): void {
  postPending(now);
  clearOverdrafts();
  runClockwork(now);
  liftSuspensions();
  watchSolvency(now);
  mailTaxForms('chase', now);
  mailTaxForms('paypal', now);
}
onTask('bank.settle', () => settleBank());

export const bankTicks: ModuleDef['ticks'] = [
  { everyMs: 5 * MINUTE, run: settleBank },
  { everyMs: 6 * HOUR, run: remindOfTaxes }
];
/** Not at once: the other modules book their part of an absence first. */
export const catchUpBank = (): void => void schedule('bank.settle', {}, { in: 2_000, key: 'bank.settle' });

export function startBank(): Unsubscribe[] {
  provide('insolvency', { shield });
  provide('passes', {
    put: (pass) =>
      bank.set((s) => {
        const old = s.passes.find(({ id }) => id === pass.id);
        s.passes = [
          {
            ...pass,
            kind: 'ticket',
            format: 'barcode',
            addedAt: old?.addedAt ?? clock.now(),
            starred: true
          },
          ...s.passes.filter(({ id }) => id !== pass.id)
        ];
      }),
    archive: (id) =>
      bank.set((s) => {
        const pass = s.passes.find((one) => one.id === id);
        if (pass) pass.archived = true;
      })
  });
  numberCredit();
  // What a customer owes stays between them and the bank. A bankruptcy is public record.
  contributeBrief('bank', () => {
    const [last] = court.get().cases;
    if (!last || (last.closedAt && clock.now() - last.closedAt > 365 * DAY)) return null;
    return `${last.name} ${last.closedAt ? 'went through' : 'is in'} a chapter ${last.chapter} bankruptcy (case ${last.number}, ${last.stage}).`;
  });
  return [
    ...startPay(),
    reportTransit('bank', underway),
    ...watchMoney(),
    ...openDesks(),
    openBankCounters(),
    watchSuits(),
    watchBills(),
    grantBankPowers(),
    handleSmsTo(CHASE_FRAUD_SMS, onFraudReply),
    watchHolds(),
    watchMeetings()
  ];
}
