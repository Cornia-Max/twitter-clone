import { unzipSync, strFromU8 } from 'fflate';
import { brain, brainAvailable } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { actorCard, findActor, getActor, noteAbout, rememberActor } from '@/world/actors';
import {
  declineAgreement,
  defineTerms,
  getAgreement,
  offerAgreement,
  signAgreement
} from '@/world/agreements';
import { worldBrief } from '@/world/brief';
import { currentCompany } from '@/world/company';
import { deliverEmail, sendEmail } from '@/world/comms';
import { companyAddress } from '@/world/inname';
import { deskFor } from '@/world/desks';
import { recall } from '@/world/journal';
import { persona } from '@/world/personas';
import { z } from 'zod';
import { mailsWith } from './draft';
import { changeEnvelope, envelopeOf } from './envelopes';
import { DEALS, meansOf, playerFacts, stateOf } from './parties';
import { askLater } from './patience';
import { deals } from './state';
import { readTerms, Terms } from './terms';
import type { Actor } from '@/contracts/actors';
import type { Agreement } from '@/contracts/agreements';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Draft, SignatureStyle } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The other side opens a document the player sent and decides whether to sign it. */
    'deals.consider': { id: Id };
  }
}

/* -------------------------------------------------- documents of the player --------------------------------------- */

const entities = (text: string): string =>
  text.replace(
    /&(amp|lt|gt|quot|apos);/g,
    (_, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e]!
  );

/** The text of a Word file: its paragraphs, headings and list items as Markdown. */
export function readDocx(data: Uint8Array): string {
  const xml = unzipSync(data, { filter: ({ name }) => name === 'word/document.xml' })['word/document.xml'];
  if (!xml) throw new Error('This is not a Word document.');
  return [...strFromU8(xml).matchAll(/<w:p[ >].*?<\/w:p>/gs)]
    .map(([paragraph]) => {
      const text = entities(
        [...paragraph.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:(tab|br)\/>/g)]
          .map(([, run, mark]) => run ?? (mark === 'tab' ? '\t' : '\n'))
          .join('')
      ).trim();
      const level = /<w:pStyle w:val="(?:Heading|heading)\s?([1-4])"/.exec(paragraph)?.[1];
      if (!text) return '';
      if (level) return `${'#'.repeat(Number(level))} ${text}`;
      return /<w:pStyle w:val="Title"/.test(paragraph)
        ? `# ${text}`
        : /<w:numPr>/.test(paragraph)
          ? `- ${text}`
          : text;
    })
    .filter(Boolean)
    .join('\n\n');
}

/** What the player picked from the phone, as text to sign. */
export async function readDocument(file: { name: string; data: Uint8Array }): Promise<string> {
  const { name, data } = file;
  if (/\.docx$/i.test(name)) return readDocx(data);
  if (/\.(txt|md|markdown|html?)$/i.test(name)) {
    const text = new TextDecoder().decode(data);
    if (!/\.html?$/i.test(name)) return text.trim();
    const page = new DOMParser().parseFromString(text, 'text/html');
    page.querySelectorAll('script,style').forEach((node) => node.remove());
    return [...page.body.querySelectorAll('h1,h2,h3,p,li')]
      .map((node) => {
        const line = node.textContent?.trim() ?? '';
        return line && (/^H\d$/.test(node.tagName) ? `${'#'.repeat(Number(node.tagName[1]))} ${line}` : line);
      })
      .filter(Boolean)
      .join('\n\n');
  }
  throw new Error('Docusign can read .docx, .txt, .md and .html files here.');
}

export function saveDraft(patch: Partial<Draft>): Id {
  const id = patch.id ?? newId('draft');
  const blank: Draft = {
    id,
    createdAt: clock.now(),
    name: '',
    text: '',
    to: { name: '', email: '' },
    subject: '',
    message: ''
  };
  deals.set((s) => void (s.drafts[id] = { ...(s.drafts[id] ?? blank), ...patch, id }));
  return id;
}
export const discardDraft = (id: Id): void => deals.set((s) => void delete s.drafts[id]);

export function saveTemplate(name: string, text: string): void {
  const id = newId('template');
  deals.set((s) => void (s.templates[id] = { id, name, text, changedAt: clock.now() }));
}
export const deleteTemplate = (id: Id): void => deals.set((s) => void delete s.templates[id]);

/** Whoever reads mail at that address. */
async function whoReads(name: string, email: string): Promise<Actor | null> {
  const address = email.trim().toLowerCase();
  const domain = address.split('@')[1] ?? '';
  const known = findActor('email', address);
  if (known) return known;
  if (/^(gmail|outlook|hotmail|yahoo|icloud|proton|protonmail|live|aol|me)\./.test(domain))
    return rememberActor({
      ...persona(`mail:${address}`),
      ...(name.trim() && { name: name.trim() }),
      handles: { email: address },
      avatarUrl: undefined
    });
  const met = await tryService('agency')?.meet(domain);
  return met ?? null;
}

/** Signs for the player and sends it. They read it in their own time. */
export async function sendDraft(
  draftId: Id,
  style: SignatureStyle
): Promise<{ ok: true; id: Id } | { ok: false; message: string }> {
  const draft = deals.get().drafts[draftId];
  if (!draft?.text.trim()) return { ok: false, message: 'The envelope has no document.' };
  const { name, email } = draft.to;
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email.trim()))
    return { ok: false, message: 'Enter a valid email address.' };
  const actor = await whoReads(name, email);
  if (!actor) return { ok: false, message: `${email} could not be reached.` };
  const now = clock.now();
  const agreement = offerAgreement({
    kind: 'other',
    title: draft.subject.trim() || draft.name || 'Agreement',
    counterpartyId: actor.id,
    counterpartyName: actor.kind === 'persona' ? name.trim() || actor.name : actor.name,
    counterpartyEmail: email.trim(),
    sentBy: 'player',
    message: draft.message.trim() || undefined,
    companyId: currentCompany()?.id,
    text: draft.text,
    obligations: [],
    owner: DEALS,
    previousId: draft.previousId,
    expiresAt: now + 30 * DAY
  });
  deals.set((s) => {
    s.signature = style;
    delete s.drafts[draftId];
  });
  changeEnvelope(agreement.id, {
    viewedAt: now,
    consentedAt: now,
    signedAt: now,
    style,
    signatureId: newNumber()
  });
  schedule(
    'deals.consider',
    { id: agreement.id },
    { in: chaos.float(0.5, actor.kind === 'persona' ? 14 : 40) * HOUR, key: `consider:${agreement.id}` }
  );
  return { ok: true, id: agreement.id };
}
const newNumber = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
    .slice(0, 15);

/** 'Resend': a reminder makes them look sooner, but costs a little patience. */
export function remindThem(id: Id): void {
  const agreement = getAgreement(id);
  if (agreement?.status !== 'offered' || agreement.sentBy !== 'player' || !agreement.counterpartyEmail)
    return;
  sendEmail({
    to: [{ name: agreement.counterpartyName, email: agreement.counterpartyEmail }],
    subject: `Reminder: Complete with Docusign: ${agreement.title}`,
    text: `${agreement.title} is waiting for your signature.${agreement.message ? `\n\n${agreement.message}` : ''}`
  });
  schedule('deals.consider', { id }, { in: chaos.float(1, 8) * HOUR, key: `consider:${id}` });
}

/* ------------------------------------------------------ their side ------------------------------------------------ */

const RECIPIENT = `Somebody received a contract the player wrote and already signed. Decide, as them (and their lawyer), what to do: "sign", "negotiate", "decline" or "ignore". People do not sign contracts from strangers, contracts they never talked about, terms that are one-sided, sums they cannot pay, or anything with traps; they say so, ask for changes with numbers, or do not answer at all. They read the whole text and notice what is buried in it. When it is what was agreed, or simply good for them, they sign.
When you sign, fill in the fields with what the document really says: every duty of both sides, nothing added. What the document promises but fits no kind of duty is judged later by the one it is owed to; leave it out for their side. When you do not sign, obligations can be empty.
mail: what they write to the player, plain text with greeting and sign-off: the changes they want when negotiating, the reason when declining (or null when they give none), null when they ignore it or simply sign.`;

const Verdict = Terms.extend({
  does: z.enum(['sign', 'negotiate', 'decline', 'ignore']),
  reason: z.string().describe('the true reason, one sentence'),
  mail: z.string().nullable()
});

async function consider(agreement: Agreement, at: Ms): Promise<void> {
  const actor = getActor(agreement.counterpartyId);
  if (!actor?.simulatable) return;
  const means = meansOf(actor, agreement.companyId);
  const desk = agreement.counterpartyEmail ? deskFor(agreement.counterpartyEmail) : undefined;
  const verdict = await brain.json({
    task: 'deals.consider',
    lane: 'react',
    effort: 'medium',
    system: RECIPIENT,
    prompt: [
      worldBrief({ news: 0 }),
      `<who>\n${actorCard(actor)}\n${desk ? `Read by: ${desk.role}` : ''}\n</who>`,
      `<player>\n${playerFacts(agreement.companyId)}\n</player>`,
      `<remembered>\n${recall({ actorId: actor.id, about: agreement.title, limit: 8 }).join('\n')}\n</remembered>`,
      `<mails>\n${
        mailsWith(actor)
          .map(({ from, text }) => `${from === 'player' ? 'Player' : 'They'}: ${text}`)
          .join('\n---\n') || '(they never wrote to each other)'
      }\n</mails>`,
      agreement.previousId && `Replaces: ${stateOf(getAgreement(agreement.previousId) ?? agreement)}`,
      `What they could pay at most: $${Math.round(means.capCents / 100)}. GPU ids for hardware: ${means.skus.map(({ id }) => id).join(', ')}. Credits at: ${means.providers.join(', ')}.`,
      `<document title="${agreement.title}">\n${agreement.text.slice(0, 14_000)}\n</document>`,
      agreement.message && `Note of the player: ${agreement.message}`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: Verdict
  });
  const { does, reason, mail } = verdict;
  if (getAgreement(agreement.id)?.status !== 'offered') return;
  noteAbout(
    actor.id,
    `The player sent the contract "${agreement.title}". ${does === 'sign' ? 'Signed it' : does === 'ignore' ? 'Not answered' : does === 'decline' ? 'Declined' : 'Asked for changes'}: ${reason}`,
    does === 'decline' ? -2 : 0,
    2
  );
  if (mail?.trim() && does !== 'ignore')
    deliverEmail({
      to: (agreement.companyId && companyAddress(agreement.companyId)) || undefined,
      from: {
        name: agreement.counterpartyName,
        email: agreement.counterpartyEmail ?? 'notices@docusign.net'
      },
      actorId: actor.id,
      subject: `Re: ${agreement.title}`,
      text: mail.trim(),
      provenance: 'simulated',
      at
    });
  if (does === 'decline') declineAgreement(agreement.id, mail ? reason : undefined, at);
  if (does === 'sign') {
    const { terms } = readTerms(verdict, means);
    defineTerms(agreement.id, terms);
    signAgreement(agreement.id, envelopeOf(agreement.id)?.style?.fullName ?? '', at);
  }
}

export function startOutgoing(): Unsubscribe[] {
  return [
    onTask('deals.consider', async ({ id }, task) => {
      const agreement = getAgreement(id);
      if (agreement?.status !== 'offered') return;
      if (!brainAvailable('react')) return { retryIn: 20 * MINUTE };
      try {
        await consider(agreement, Math.max(task.at, clock.now() - DAY));
      } catch (error) {
        return askLater(error, task);
      }
    }),
    // A mail about an open envelope makes them look at it again.
    bus.on('mail.sent', ({ to }) => {
      const addresses = new Set(to.map(({ email }) => email.toLowerCase()));
      for (const { id, status, sentBy, counterpartyEmail, title } of waiting())
        if (
          status === 'offered' &&
          sentBy === 'player' &&
          addresses.has(counterpartyEmail?.toLowerCase() ?? '')
        )
          if (title)
            schedule(
              'deals.consider',
              { id },
              { in: clamp(chaos.float(1, 10), 1, 10) * HOUR, key: `consider:${id}` }
            );
    })
  ];
}

const waiting = (): Agreement[] => Object.keys(deals.get().envelopes).flatMap((id) => getAgreement(id) ?? []);
