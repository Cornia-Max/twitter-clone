import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { getActor } from '@/world/actors';
import { agreements, declineAgreement, getAgreement, signAgreement } from '@/world/agreements';
import { deliverEmail, dismissNotifications, notify, playerEmail } from '@/world/comms';
import { companyAddress } from '@/world/inname';
import { fileNameOf, pdfOf } from './document';
import { logoUrl } from './logo';
import { deals } from './state';
import type { Agreement, AgreementEvent } from '@/contracts/agreements';
import type { EmailAttachment } from '@/contracts/comms';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Envelope, SignatureStyle } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'deals.nudge': { id: Id; daysLeft: number };
  }
}

const hex = (length: number): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(length)), (b) => (b % 16).toString(16))
    .join('')
    .toUpperCase();
/** 'A1B2C3D4-E5F6-4789-A012-3456789ABCDE' */
const envelopeNumber = (): string => [8, 4, 4, 4, 12].map(hex).join('-');

export const envelopeOf = (id: Id): Envelope | undefined => deals.get().envelopes[id];
export const signingUrl = (id: Id): string => `https://app.docusign.com/sign/${id}`;

function ensure(id: Id): Envelope {
  const known = envelopeOf(id);
  if (known) return known;
  const envelope: Envelope = { number: envelopeNumber(), recipientEmail: playerEmail()?.email };
  deals.set((s) => void (s.envelopes[id] = envelope));
  return envelope;
}

export const changeEnvelope = (id: Id, patch: Partial<Envelope>): void => {
  ensure(id);
  deals.set((s) => void Object.assign(s.envelopes[id], patch));
};

/* ------------------------------------------------------- mails --------------------------------------------------- */

const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
const FONT = "font-family:'DS Indigo',DSIndigo,Helvetica,Arial,sans-serif";

/** The layout of DocuSign's own notification mails. */
function html(input: {
  heading: string;
  button?: { label: string; url: string };
  sender?: { name: string; email: string };
  body: string;
}): string {
  const { heading, button, sender, body } = input;
  return `<div style="background:#eaeaea;padding:24px 0;${FONT}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;margin:0 auto;background:#fff"><tr><td style="padding:24px 24px 16px"><img src="${logoUrl()}" width="128" height="35" alt="Docusign" style="display:block;margin-left:-6px"></td></tr><tr><td style="padding:0 24px 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#260559;border-radius:2px;color:#fff;text-align:center"><tr><td style="padding:32px 36px"><div style="font-size:16px;line-height:24px">${escape(heading)}</div>${button ? `<a href="${button.url}" style="display:inline-block;margin-top:26px;background:#4c00ff;color:#fff;text-decoration:none;font-size:15px;font-weight:bold;padding:12px 24px;border-radius:2px">${button.label}</a>` : ''}</td></tr></table></td></tr><tr><td style="padding:0 24px 24px;font-size:15px;line-height:22px;color:#333">${sender ? `<div style="font-weight:bold">${escape(sender.name)}</div><div style="margin-bottom:16px"><a href="mailto:${escape(sender.email)}" style="color:#4c00ff">${escape(sender.email)}</a></div>` : ''}${body
    .split('\n\n')
    .map((paragraph) => `<p style="margin:0 0 14px">${escape(paragraph).replace(/\n/g, '<br>')}</p>`)
    .join(
      ''
    )}</td></tr><tr><td style="background:#eaeaea;padding:24px;font-size:11px;line-height:16px;color:#666"><b>Do Not Share This Email</b><br>This email contains a secure link to Docusign. Please do not share this email, link, or access code with others.<br><br><b>Questions about the Document?</b><br>If you need to modify the document or have questions about the details in the document, please reach out to the sender by emailing them directly.</td></tr></table></div>`;
}

const DOCUSIGN = 'dse_NA3@docusign.net';

function attachment(agreement: Agreement): EmailAttachment {
  const data = pdfOf(agreement);
  return {
    id: newId('att'),
    name: fileNameOf(agreement),
    mime: 'application/pdf',
    sizeBytes: data.length,
    url: `data:application/pdf;base64,${btoa(Array.from(data, (byte) => String.fromCharCode(byte)).join(''))}`
  };
}

function send(
  agreement: Agreement,
  input: {
    subject: string;
    heading: string;
    body: string;
    button?: string;
    sender?: boolean;
    /** The paper itself, with the signatures and the certificate. */
    paper?: boolean;
    at: Ms;
  }
): void {
  const { counterpartyName: name, counterpartyEmail: email = 'notices@docusign.net', id } = agreement;
  const url = signingUrl(id);
  const heading = input.heading;
  deliverEmail({
    // What concerns a company one runs comes to the mailbox one has there.
    to: (agreement.companyId && companyAddress(agreement.companyId)) || undefined,
    from: { name: input.sender ? `${name} via Docusign` : 'Docusign NA3 System', email: DOCUSIGN },
    ...(input.sender && { actorId: agreement.counterpartyId }),
    subject: input.subject,
    text: [
      heading,
      input.sender ? `${name}\n${email}` : '',
      input.body,
      input.button ? `${input.button}: ${url}` : ''
    ]
      .filter(Boolean)
      .join('\n\n'),
    html: html({
      heading,
      body: input.body,
      ...(input.sender && { sender: { name, email } }),
      ...(input.button && { button: { label: input.button, url } })
    }),
    ...(input.paper && { attachments: [attachment(agreement)] }),
    category: 'updates',
    brand: 'docusign',
    important: true,
    at: input.at
  });
}

const push = (
  agreement: Agreement,
  title: string,
  body: string,
  at: Ms,
  path = `/sign/${agreement.id}`
): void => void notify({ appId: 'docusign', title, body, path, group: `envelope:${agreement.id}`, at });

const plannedNudges = (id: Id): string[] => [3, 1].map((days) => `nudge:${id}:${days}`);

function onChange({ agreement, event }: { agreement: Agreement; event: AgreementEvent }): void {
  if (agreement.handshake) return;
  const { id, title, counterpartyName: them, sentBy } = agreement;
  const at = agreement.log[agreement.log.length - 1]?.at ?? clock.now();
  const mine = sentBy === 'player';
  if (event === 'offered') {
    ensure(id);
    if (mine) return;
    send(agreement, {
      subject: `Complete with Docusign: ${title}`,
      heading: `${them} sent you a document to review and sign.`,
      button: 'REVIEW DOCUMENT',
      body: agreement.message ?? `Please review and sign: ${title}`,
      sender: true,
      at
    });
    push(agreement, `${them} sent you a document`, title, at);
    for (const daysLeft of [3, 1])
      if (agreement.expiresAt && agreement.expiresAt - daysLeft * DAY > at + DAY)
        schedule(
          'deals.nudge',
          { id, daysLeft },
          { at: agreement.expiresAt - daysLeft * DAY, key: `nudge:${id}:${daysLeft}` }
        );
    return;
  }
  if (['signed', 'declined', 'expired', 'withdrawn'].includes(event)) {
    plannedNudges(id).forEach(cancelTask);
    dismissNotifications(({ group }) => group === `envelope:${id}`);
  }
  if (event === 'signed') {
    send(agreement, {
      subject: `Completed: Complete with Docusign: ${title}`,
      heading: 'Your document has been completed',
      button: 'VIEW COMPLETED DOCUMENT',
      body: 'All parties have completed the envelope. You can view, download or print the completed document.',
      sender: true,
      paper: true,
      at
    });
    if (mine) push(agreement, 'Completed', `${them} signed ${title}`, at);
  } else if (event === 'declined' && mine) {
    const reason = agreement.log[agreement.log.length - 1]?.text.replace(/^Declined:? ?/, '');
    send(agreement, {
      subject: `Declined: ${title}`,
      heading: `${them} declined to sign the document.`,
      button: 'VIEW DOCUMENT',
      body: reason ? `Reason: ${reason}` : 'No reason was given.',
      sender: true,
      at
    });
    push(agreement, `${them} declined to sign`, title, at);
  } else if (event === 'withdrawn' && !mine) {
    const reason = agreement.log[agreement.log.length - 1]?.text.replace(/^Voided:? ?/, '');
    send(agreement, {
      subject: `Voided: ${title}`,
      heading: `${them} voided the document. It can no longer be signed.`,
      body: reason ? `Reason: ${reason}` : 'No reason was given.',
      sender: true,
      at
    });
  } else if (event === 'expired')
    send(agreement, {
      subject: `Expired: ${title}`,
      heading: 'The envelope has expired. It can no longer be signed.',
      body: `${title} was open for signature until ${new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' })}.`,
      at
    });
}

/* ------------------------------------------------------ signing -------------------------------------------------- */

export const markViewed = (id: Id): void => {
  if (!envelopeOf(id)?.viewedAt) changeEnvelope(id, { viewedAt: clock.now() });
};
export const consent = (id: Id): void => changeEnvelope(id, { consentedAt: clock.now() });

/** The last click of the signing ceremony. Null when it is no longer open. */
export function finishSigning(id: Id, style: SignatureStyle): Agreement | null {
  const now = clock.now();
  const before = ensure(id);
  // First, because the finished paper goes out with the news that it is signed.
  changeEnvelope(id, { signedAt: now, style, signatureId: before.number.replace(/-/g, '').slice(0, 15) });
  const signed = signAgreement(id, style.fullName, now);
  if (signed) deals.set((s) => void (s.signature = style));
  else deals.set((s) => void (s.envelopes[id] = before));
  return signed;
}

export function decline(id: Id, reason: string): void {
  if (getAgreement(id)?.sentBy !== 'player') declineAgreement(id, reason.trim() || undefined);
}

/** Waiting for the player's signature, newest first. */
export const toSign = (): Agreement[] =>
  Object.values(agreements.get().items)
    .filter(({ status, sentBy, handshake }) => status === 'offered' && sentBy !== 'player' && !handshake)
    .sort((a, b) => b.offeredAt - a.offeredAt);

export function startEnvelopes(): Unsubscribe[] {
  return [
    bus.on('agreement.changed', onChange),
    onTask('deals.nudge', ({ id, daysLeft }, task) => {
      const agreement = getAgreement(id);
      if (agreement?.status !== 'offered') return;
      const when = daysLeft === 1 ? 'tomorrow' : `in ${daysLeft} days`;
      send(agreement, {
        subject: `Reminder: Complete with Docusign: ${agreement.title}`,
        heading: `Your document from ${agreement.counterpartyName} expires ${when}.`,
        button: 'REVIEW DOCUMENT',
        body: getActor(agreement.counterpartyId) ? 'Please review and sign it before then.' : '',
        sender: true,
        at: task.at
      });
      push(agreement, `Expires ${when}`, agreement.title, task.at);
    })
  ];
}
