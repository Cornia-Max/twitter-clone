import { clock, DAY } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { companies } from '@/world/company';
import { deliverEmail } from '@/world/comms';
import { charge, usd } from '@/world/money';
import { goodStanding } from './documents';
import { GOOD_STANDING } from './fees';
import { nameKey } from './names';
import { registry } from './state';
import { takenBy } from './register';
import type { Cents, Id } from '@/contracts/common';
import type { EmailAttachment } from '@/contracts/comms';
import type { PaySource } from '@/contracts/money';

/** Small things the Division sells over the counter. */

export const RESERVATION_FEE: Cents = 7_500;
const STATE = { name: 'Delaware Division of Corporations', email: 'dosdoc_web@delaware.gov' };
type Outcome = { ok: true; number: string } | { ok: false; message: string };

/** A certificate that banks and investors ask for. Only companies without debts to the state get one. */
export function orderGoodStanding(
  companyId: Id,
  source: PaySource
): { ok: true; number: string; paper: EmailAttachment } | { ok: false; message: string } {
  const company = companies.get().items[companyId];
  if (!company?.fileNumber || company.type === 'Sole Proprietorship')
    return { ok: false, message: 'Only registered entities can order this certificate.' };
  if (company.status !== 'active')
    return {
      ok: false,
      message: 'This entity is not in good standing. File overdue reports and pay the taxes due first.'
    };
  const paid = charge({
    source,
    amountCents: GOOD_STANDING,
    merchant: 'DE DIVISION OF CORPORATIONS',
    memo: `Good standing: ${company.legalName}`,
    category: 'legal'
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  const at = clock.now();
  const number = String(rng(`auth:${companyId}:${at}`).int(200_000_000, 299_999_999));
  registry.set((s) => void (s.certificates[number] = { companyId, at }));
  const paper = goodStanding(company, number, at);
  deliverEmail({
    from: STATE,
    subject: `Certificate of Good Standing: ${company.legalName}`,
    text: `Your certificate is attached. Amount charged: ${usd(GOOD_STANDING)}.\n\nAuthentication number: ${number}\nAnyone can validate it at https://icis.corp.delaware.gov/ecorp2/services/validate.\n\nDivision of Corporations`,
    category: 'updates',
    attachments: [paper]
  });
  return { ok: true, number, paper };
}

export async function reserveName(name: string, source: PaySource): Promise<Outcome> {
  const taken = await takenBy(name);
  if (taken) return { ok: false, message: `${taken.name} is already registered. Choose another name.` };
  const paid = charge({
    source,
    amountCents: RESERVATION_FEE,
    merchant: 'DE DIVISION OF CORPORATIONS',
    memo: `Name reservation: ${name}`,
    category: 'legal'
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  const until = clock.now() + 120 * DAY;
  registry.set((s) => void (s.reserved[nameKey(name)] = { name: name.trim(), until }));
  const number = String(rng(`name:${name}:${until}`).int(8_000_000, 9_999_999));
  deliverEmail({
    from: STATE,
    subject: `Name reserved: ${name.trim()}`,
    text: `The name ${name.trim()} is reserved for you until ${new Date(until).toLocaleDateString('en-US', { dateStyle: 'long' })}. Reservation number ${number}. Amount charged: ${usd(RESERVATION_FEE)}.\n\nDivision of Corporations`,
    category: 'updates'
  });
  return { ok: true, number };
}
