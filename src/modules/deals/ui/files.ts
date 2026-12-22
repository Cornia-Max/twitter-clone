import { clock } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import { getApp, openApp, toast } from '@/os/api';
import { freePath, PHONE } from '@/ui/phone-files';
import { partyName } from '../engine/parties';
import { contractPdf } from '../engine/pdf';
import { deals } from '../engine/state';
import { playerName } from '@/world/player';
import { usDate, usTime } from './parts';
import { handOf } from './signature';
import type { Agreement } from '@/contracts/agreements';
import type { PdfSigner } from '../engine/pdf';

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

function pdfOf(agreement: Agreement): Uint8Array {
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
      mark: { text: handOf(agreement.counterpartyName).fullName }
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

export async function downloadPdf(agreement: Agreement): Promise<void> {
  const name = agreement.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Agreement';
  const path = await freePath(PHONE, `/Download/${name}.pdf`);
  await vfs.write(PHONE, path, pdfOf(agreement));
  toast(
    `Saved ${path.slice(1)}`,
    getApp('files') && { label: 'Open', run: () => openApp('files', '/Download') }
  );
}

/** The browser's own print dialog, with the paper and nothing else. */
export function printPaper(paper: HTMLElement | null): void {
  if (!paper) return;
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:absolute;width:0;height:0;border:0';
  document.body.append(frame);
  const target = frame.contentWindow;
  if (!target) return frame.remove();
  target.document.body.style.cssText = 'font:11pt/1.5 Arial,sans-serif;margin:0';
  target.document.body.append(target.document.importNode(paper, true));
  target.addEventListener('afterprint', () => frame.remove());
  target.focus();
  target.print();
}

export const today = (): string => usDate(clock.now());
