import { playerName } from '@/world/player';
import { partyName } from './parties';
import { contractPdf } from './pdf';
import { deals } from './state';
import type { Agreement } from '@/contracts/agreements';
import type { PdfSigner } from './pdf';

export const usDate = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: 'numeric' });
export const usTime = (at: number): string =>
  new Date(at)
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' })
    .toLowerCase()
    .replace(/\u202f/g, ' ');

/** Everything that happened to an envelope, as "History" and the certificate list it. */
export function historyOf(agreement: Agreement): { at: number; who: string; text: string }[] {
  const envelope = deals.get().envelopes[agreement.id];
  const mine = agreement.sentBy === 'player';
  const [us, them] = [playerName(), agreement.counterpartyName];
  const entries = [
    { at: agreement.offeredAt, who: mine ? us : them, text: 'Sent' },
    envelope?.viewedAt && !mine && { at: envelope.viewedAt, who: us, text: 'Viewed' },
    envelope?.consentedAt &&
      !mine && {
        at: envelope.consentedAt,
        who: us,
        text: 'Accepted Electronic Record and Signature Disclosure'
      },
    envelope?.signedAt && { at: envelope.signedAt, who: us, text: 'Signed' },
    agreement.signedAt && {
      at: mine ? agreement.signedAt : agreement.offeredAt,
      who: them,
      text: 'Signed'
    },
    agreement.signedAt && { at: agreement.signedAt, who: 'Docusign', text: 'Completed' },
    ['declined', 'expired', 'withdrawn'].includes(agreement.status) &&
      agreement.log[1] && {
        at: agreement.log[1].at,
        who:
          agreement.status === 'expired'
            ? 'Docusign'
            : agreement.status === 'withdrawn'
              ? them
              : mine
                ? them
                : us,
        text: agreement.log[1].text
      }
  ];
  return entries.filter((entry) => !!entry).sort((a, b) => a.at - b.at);
}

export function pdfOf(agreement: Agreement): Uint8Array {
  const envelope = deals.get().envelopes[agreement.id];
  const signers: PdfSigner[] = [];
  const { style, signedAt, signatureId } = envelope ?? {};
  if (style && signedAt && signatureId)
    signers.push({
      label: partyName(agreement.companyId),
      name: style.fullName,
      date: usDate(signedAt),
      id: signatureId,
      mark: { text: style.fullName, ...(style.mark.kind === 'drawn' && { path: style.mark.path }) }
    });
  if (agreement.signedAt || agreement.sentBy !== 'player')
    signers.push({
      label: agreement.counterpartyName,
      name: agreement.counterpartyName,
      date: usDate(agreement.sentBy === 'player' ? (agreement.signedAt ?? 0) : agreement.offeredAt),
      id: counterSignature(agreement),
      mark: { text: agreement.counterpartyName }
    });
  return contractPdf({
    title: agreement.title,
    text: agreement.text,
    envelope: envelope?.number ?? agreement.id,
    signers,
    certificate: [
      `**Envelope Id:** ${envelope?.number ?? agreement.id}`,
      `**Subject:** Complete with Docusign: ${agreement.title}`,
      `**Status:** ${agreement.signedAt ? 'Completed' : agreement.status === 'offered' ? 'Sent' : agreement.status}`,
      `**Signers:** ${playerName()} for ${partyName(agreement.companyId)}; ${agreement.counterpartyName}${agreement.counterpartyEmail ? `, ${agreement.counterpartyEmail}` : ''}`,
      ...historyOf(agreement).map(({ at, who, text }) => `${usDate(at)} ${usTime(at)}   ${who}: ${text}`),
      'Signed in a simulated world. This is not a legal document.'
    ]
  });
}

/** The same 15 characters every time. */
export const counterSignature = ({ id }: Agreement): string => {
  let seed = [...id].reduce((sum, char) => (sum * 33 + char.charCodeAt(0)) >>> 0, 5381);
  return Array.from({ length: 15 }, () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return ((seed >>> 16) & 15).toString(16);
  })
    .join('')
    .toUpperCase();
};

export const fileNameOf = ({ title }: Agreement): string =>
  `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Agreement'}.pdf`;
