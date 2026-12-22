import { clock, DAY } from '@/kernel/clock';
import { agreements } from '@/world/agreements';
import { deals } from '../engine/state';
import type { Agreement } from '@/contracts/agreements';
import type { Id, Ms } from '@/contracts/common';
import type { Draft, Envelope } from '../engine/state';

export type RowStatus = 'draft' | 'sign' | 'waiting' | 'completed' | 'declined' | 'expired' | 'voided';

/** One line in the lists: an envelope or a document that was not sent yet. */
export interface Row {
  id: Id;
  title: string;
  people: string;
  mine: boolean;
  status: RowStatus;
  soon: boolean;
  changedAt: Ms;
  deleted: boolean;
  agreement?: Agreement;
  draft?: Draft;
}

export function statusOf({ status, sentBy }: Agreement): RowStatus {
  if (status === 'offered') return sentBy === 'player' ? 'waiting' : 'sign';
  if (status === 'declined' || status === 'expired') return status;
  return status === 'withdrawn' ? 'voided' : 'completed';
}

export const STATUS: Record<RowStatus, string> = {
  draft: 'Draft',
  sign: 'Need to sign',
  waiting: 'Waiting for 1 other',
  completed: 'Completed',
  declined: 'Declined',
  expired: 'Expired',
  voided: 'Voided'
};

export const expiresSoon = ({ status, expiresAt }: Agreement, now = clock.now()): boolean =>
  status === 'offered' && !!expiresAt && expiresAt - now < 3 * DAY;

/** When the envelope itself last changed; what happens under the contract later is on its own page. */
const envelopeChange = (a: Agreement): Ms =>
  a.signedAt ?? (a.status === 'offered' ? a.offeredAt : (a.log[1]?.at ?? a.offeredAt));

function toRow(agreement: Agreement, envelope?: Envelope): Row {
  const mine = agreement.sentBy === 'player';
  return {
    id: agreement.id,
    title: `Complete with Docusign: ${agreement.title}`,
    people: `${mine ? 'To' : 'From'}: ${agreement.counterpartyName}`,
    mine,
    status: statusOf(agreement),
    soon: expiresSoon(agreement),
    changedAt: envelopeChange(agreement),
    deleted: !!envelope?.deleted,
    agreement
  };
}

export function useRows(): Row[] {
  const { items } = agreements.use((s) => ({ items: s.items }));
  const { envelopes, drafts } = deals.use((s) => ({ envelopes: s.envelopes, drafts: s.drafts }));
  return [
    ...Object.values(items)
      .filter(({ handshake }) => !handshake)
      .map((agreement) => toRow(agreement, envelopes[agreement.id])),
    ...Object.values(drafts).map((draft) => ({
      id: draft.id,
      title: draft.subject || draft.name || '(No Subject)',
      people: draft.to.name || draft.to.email ? `To: ${draft.to.name || draft.to.email}` : 'No recipients',
      mine: true,
      status: 'draft' as const,
      soon: false,
      changedAt: draft.createdAt,
      deleted: false,
      draft
    }))
  ].sort((a, b) => b.changedAt - a.changedAt);
}
