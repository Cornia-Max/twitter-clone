import { bus } from '@/kernel/bus';
import { clock, SECOND, HOUR, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { basename, vfs } from '@/kernel/vfs';
import { isOnline } from '@/os/api';
import { bytes } from '@/ui/format';
import { mimeOf } from '@/ui/mime';
import { parseVfsUrl, vfsUrl } from '@/ui/media-url';
import { freePath } from '@/ui/phone-files';
import { mail, mailArrives } from '@/world/comms';
import { senderName } from '@/world/inname';
import { isAddress, sameMailbox } from './addresses';
import {
  escapeHtml,
  forwardHtml,
  forwardSubject,
  forwardText,
  htmlToText,
  quoteHtml,
  quoteText,
  replySubject,
  sameConversation,
  textToHtml
} from './quote';
import { allowance, isFull } from './storage';
import { addressesOf, currentGoogle, googleAccounts, prefsOf, setPrefs, workspaceOf } from './state';
import type { Email, EmailAddress, EmailAttachment } from '@/contracts/comms';
import type { SimAccount } from '@/contracts/identity';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { ReplyKind } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'gmail.send': { mailId: Id };
  }
}

export const ATTACHMENT_LIMIT = 25_000_000;
/** Attachments are copies: changing the file later does not change what was sent. */
const VOLUME = 'mail';

export const getMail = (id: Id): Email | undefined => mail.get().items.find((item) => item.id === id);
const update = (id: Id, recipe: (item: Email) => void): void =>
  mail.set((s) => {
    const item = s.items.find((m) => m.id === id);
    if (item) recipe(item);
  });

/** Addresses this account can send from, the default first. */
export function sendersOf(account: SimAccount): EmailAddress[] {
  const { sendAs, defaultFrom } = prefsOf(account.id);
  // A Workspace and an own mail server both know other names of the mailbox.
  const aliases = [
    ...(workspaceOf(account)?.aliases ?? []),
    ...((account.data?.aliases as string[] | undefined) ?? [])
  ].map((email) => ({ name: senderName(account, email), email }));
  const all = [{ name: account.displayName, email: account.email ?? '' }, ...sendAs, ...aliases];
  return all.sort((a, b) => Number(b.email === defaultFrom) - Number(a.email === defaultFrom));
}

/** Who a reply goes to: Reply-To etiquette, never yourself unless you are the only one. */
export function replyTargets(
  original: Email,
  kind: ReplyKind,
  me: string[]
): { to: EmailAddress[]; cc: EmailAddress[] } {
  if (kind === 'forward') return { to: [], cc: [] };
  const mine = ({ email }: EmailAddress): boolean => me.some((address) => sameMailbox(address, email));
  const wrote = mine(original.from);
  const to = wrote ? original.to : [original.from];
  if (kind === 'reply') return { to, cc: [] };
  const seen = new Set(to.map(({ email }) => email.toLowerCase()));
  const cc = [...(wrote ? [] : original.to), ...(original.cc ?? [])].filter((address) => {
    const key = address.email.toLowerCase();
    if (mine(address) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { to, cc };
}

export interface NewDraft {
  to?: EmailAddress[];
  cc?: EmailAddress[];
  bcc?: EmailAddress[];
  subject?: string;
  html?: string;
  text?: string;
  attachments?: EmailAttachment[];
  answers?: { mailId: Id; kind: ReplyKind };
}

const signatureHtml = (account: SimAccount): string => {
  const { signature, signatureOn } = prefsOf(account.id);
  return signatureOn && signature.trim() ? `<div class="gmail_signature">${textToHtml(signature)}</div>` : '';
};

export function createDraft(input: NewDraft, account: SimAccount | null = currentGoogle()): Email | null {
  if (!account?.email) return null;
  const original = input.answers && getMail(input.answers.mailId);
  const me = addressesOf(account);
  const targets = original ? replyTargets(original, input.answers!.kind, me) : { to: [], cc: [] };
  const id = newId('mail');
  const signature = signatureHtml(account);
  const written = input.html ?? (input.text ? textToHtml(input.text) : '');
  const senders = sendersOf(account);
  // Answer from the address the mail was sent to.
  const from =
    (original &&
      senders.find(({ email }) =>
        [...original.to, ...(original.cc ?? [])].some((a) => sameMailbox(a.email, email))
      )) ??
    senders[0];
  const html = signature ? `${written || '<div><br></div>'}<div><br></div>${signature}` : written;
  const draft: Email = {
    id,
    threadId: original && input.answers!.kind !== 'forward' ? original.threadId : id,
    accountId: account.id,
    from,
    to: input.to ?? targets.to,
    cc: input.cc ?? targets.cc,
    bcc: input.bcc ?? [],
    subject:
      input.subject ??
      (original
        ? input.answers!.kind === 'forward'
          ? forwardSubject(original.subject)
          : replySubject(original.subject)
        : ''),
    html,
    text: htmlToText(html),
    at: clock.now(),
    folder: 'drafts',
    category: 'primary',
    read: true,
    starred: false,
    labels: [],
    attachments:
      input.attachments ?? (input.answers?.kind === 'forward' ? original?.attachments : undefined) ?? [],
    provenance: 'player',
    draftOf: original && input.answers
  };
  mail.set((s) => void s.items.unshift(draft));
  return draft;
}

export type DraftPatch = Partial<
  Pick<Email, 'from' | 'to' | 'cc' | 'bcc' | 'subject' | 'html' | 'attachments' | 'draftOf'>
>;
export const saveDraft = (id: Id, patch: DraftPatch): void =>
  update(id, (item) => {
    if (item.folder !== 'drafts') return;
    Object.assign(item, patch);
    if (patch.html !== undefined) item.text = htmlToText(patch.html);
    item.at = clock.now();
  });

/** Nothing worth keeping: closing it leaves no draft behind. */
export function isEmptyDraft(draft: Email): boolean {
  const account = googleAccounts().find(({ id }) => id === draft.accountId);
  const signature = account ? htmlToText(signatureHtml(account)) : '';
  const written = draft.text.trim();
  return (
    (!written || written === signature.trim()) &&
    !draft.attachments?.length &&
    (draft.draftOf
      ? draft.draftOf.kind !== 'forward' || !draft.to.length
      : !draft.to.length && !draft.cc?.length && !draft.bcc?.length && !draft.subject.trim())
  );
}
export const discardDraft = (id: Id): void =>
  mail.set((s) => void (s.items = s.items.filter((item) => item.id !== id || item.folder !== 'drafts')));

/** Drafts that were opened and left without a word, by whatever way somebody left them. */
export function clearEmptyDrafts(accountId: Id): void {
  const empty = mail
    .get()
    .items.filter((m) => m.folder === 'drafts' && m.accountId === accountId && isEmptyDraft(m));
  if (empty.length)
    mail.set((s) => void (s.items = s.items.filter(({ id }) => !empty.some((m) => m.id === id))));
}

/* ---------------------------------------------------- attachments ------------------------------------------------- */

/** A file that is too large for a mail goes to Drive, and the mail carries its address. */
export interface SharedFile {
  name: string;
  url: string;
  sizeBytes: number;
}

/** The line with which a shared file stands in the text of a mail. */
export const driveLink = ({ name, url, sizeBytes }: SharedFile): string =>
  `<div><a href="${escapeHtml(url)}">${escapeHtml(name)}</a> (${bytes(sizeBytes)})</div>`;

export async function shareFromDrive(
  volume: string,
  path: string,
  sizeBytes: number
): Promise<SharedFile | null> {
  const drive = tryService('googleDrive');
  if (!drive) return null;
  const { used, limit } = await allowance();
  if (volume !== 'drive' && used + sizeBytes > limit) return null;
  const target = volume === 'drive' ? path : await freePath('drive', `/${basename(path)}`);
  if (volume !== 'drive') await vfs.copy(volume, path, 'drive', target);
  return { name: basename(target), url: drive.share(target), sizeBytes };
}

/** Copies files into the mailbox; what does not fit into a mail becomes a link to Drive. */
export async function attach(
  files: { url: string; name?: string; mime?: string }[],
  alreadyBytes = 0
): Promise<{ attachments: EmailAttachment[]; shared: SharedFile[]; problem?: string }> {
  const attachments: EmailAttachment[] = [];
  const shared: SharedFile[] = [];
  let total = alreadyBytes;
  for (const file of files) {
    const id = newId('att');
    const place = parseVfsUrl(file.url);
    try {
      if (!place) {
        const response = await fetch(file.url);
        const data = new Uint8Array(await response.arrayBuffer());
        const name = file.name ?? (basename(new URL(file.url, 'https://x.invalid').pathname) || 'attachment');
        if (!response.ok) throw new Error(String(response.status));
        if ((total += data.length) > ATTACHMENT_LIMIT) return { attachments, shared, problem: TOO_BIG };
        await vfs.write(VOLUME, `/${id}/${name}`, data);
        attachments.push({
          id,
          name,
          mime: file.mime ?? mimeOf(name),
          sizeBytes: data.length,
          url: vfsUrl(VOLUME, `/${id}/${name}`)
        });
        continue;
      }
      const stat = await vfs.stat(place.volume, place.path);
      if (!stat || stat.type !== 'file')
        return {
          attachments,
          shared,
          problem: `Couldn't attach ${file.name ?? 'the file'}. It no longer exists.`
        };
      if (total + stat.size > ATTACHMENT_LIMIT) {
        const link = await shareFromDrive(place.volume, place.path, stat.size);
        if (!link) return { attachments, shared, problem: NO_ROOM };
        shared.push(link);
        continue;
      }
      total += stat.size;
      await vfs.copy(place.volume, place.path, VOLUME, `/${id}/${stat.name}`);
      attachments.push({
        id,
        name: stat.name,
        mime: file.mime ?? mimeOf(stat.name),
        sizeBytes: stat.size,
        url: vfsUrl(VOLUME, `/${id}/${stat.name}`)
      });
    } catch {
      return { attachments, shared, problem: `Couldn't attach ${file.name ?? 'the file'}.` };
    }
  }
  return { attachments, shared };
}
const TOO_BIG = 'The file you are trying to send exceeds the 25 MB attachment limit.';
export const NO_ROOM =
  'This file is larger than 25 MB and has to be sent from Google Drive, but your Google storage is full.';

/* ------------------------------------------------------- sending -------------------------------------------------- */

const SENDING_LIMIT = 500;
/** People written to in the last 24 hours. */
export const sentToday = (account: SimAccount, now: Ms = clock.now()): number =>
  mail
    .get()
    .items.filter(
      (m) =>
        m.accountId === account.id &&
        m.provenance === 'player' &&
        m.folder !== 'drafts' &&
        !m.sendAt &&
        now - m.at < DAY
    )
    .reduce((sum, m) => sum + m.to.length + (m.cc?.length ?? 0) + (m.bcc?.length ?? 0), 0);

/** Why the draft cannot go out as it is, in Gmail's words. */
export function sendProblem(draft: Email): string | null {
  const all = [...draft.to, ...(draft.cc ?? []), ...(draft.bcc ?? [])];
  if (!all.length) return 'Please specify at least one recipient.';
  for (const [field, list] of [
    ['To', draft.to],
    ['Cc', draft.cc],
    ['Bcc', draft.bcc]
  ] as const) {
    const wrong = list?.find(({ email }) => !isAddress(email));
    if (wrong)
      return `The address "${wrong.email}" in the "${field}" field was not recognized. Please make sure that all addresses are properly formed.`;
  }
  const account = googleAccounts().find(({ id }) => id === draft.accountId);
  if (!account) return 'You are signed out. Sign in to send this message.';
  const workspace = workspaceOf(account);
  if (workspace && !workspace.gmailActiveAt)
    return `Gmail is not activated for ${workspace.domain} yet. Finish the setup in the Admin console first.`;
  if (isFull(account))
    return 'Your Google storage is full. You can\u2019t send or receive emails until you free up space or get more storage.';
  const trouble = account.email && !mailArrives(account.email);
  if (trouble)
    return `Can't connect to the mail server of ${account.email}. Check the plan and the MX records on Namecheap.`;
  if (account.restriction || sentToday(account) + all.length > SENDING_LIMIT)
    return 'You have reached a limit for sending mail. Your message was not sent.';
  return null;
}

/**
 * Sends a draft: now (after the undo window) or at a chosen time. The quoted original is added here, so an unsent draft
 * stays short.
 */
export function send(
  id: Id,
  options: { at?: Ms } = {}
): { ok: true; undoUntil: Ms } | { ok: false; error: string } {
  const draft = getMail(id);
  if (!draft || draft.folder !== 'drafts') return { ok: false, error: 'This draft no longer exists.' };
  const problem = sendProblem(draft);
  if (problem) return { ok: false, error: problem };
  const now = clock.now();
  const at = options.at ?? now + prefsOf(draft.accountId).undoSeconds * SECOND;
  update(id, (item) => {
    item.folder = options.at ? 'scheduled' : 'sent';
    item.at = options.at ?? now;
    item.sendAt = at;
    item.read = true;
  });
  schedule('gmail.send', { mailId: id }, { at, key: `send:${id}` });
  return { ok: true, undoUntil: at };
}

/** Undo within the window, or cancelling a scheduled message: it becomes a draft again. */
export function cancelSend(id: Id): boolean {
  const item = getMail(id);
  if (!item?.sendAt) return false;
  cancelTask(`send:${id}`);
  update(id, (m) => {
    m.folder = 'drafts';
    m.at = clock.now();
    delete m.sendAt;
  });
  return true;
}

/** The finished message, with the conversation it answers quoted below. */
export function finish(item: Email): Pick<Email, 'html' | 'text' | 'threadId'> {
  const original = item.draftOf && getMail(item.draftOf.mailId);
  const html = item.html ?? textToHtml(item.text);
  if (!original) return { html, text: item.text, threadId: item.threadId };
  const forward = item.draftOf!.kind === 'forward';
  const keeps = !forward && sameConversation(item.subject, original.subject);
  return {
    html: `${html}<br>${forward ? forwardHtml(original) : quoteHtml(original)}`,
    text: `${item.text}\n\n${forward ? forwardText(original) : quoteText(original)}`.trim(),
    threadId: keeps ? original.threadId : item.id
  };
}

export const QUEUED_RETRY = 10 * SECOND;

export function startSending(): Unsubscribe[] {
  return [
    onTask('gmail.send', ({ mailId }, task) => {
      const item = getMail(mailId);
      if (!item?.sendAt) return;
      if (!isOnline()) return { retryIn: QUEUED_RETRY };
      update(mailId, (m) => {
        Object.assign(m, finish(m));
        m.folder = 'sent';
        // After an absence a scheduled message still carries the time it was meant to leave.
        m.at = clock.now() - task.at > HOUR ? task.at : clock.now();
        delete m.sendAt;
        delete m.draftOf;
      });
      const sent = getMail(mailId);
      if (sent) bus.emit('mail.sent', sent);
    })
  ];
}

/* --------------------------------------------------------- send as ------------------------------------------------- */

export const addSender = (accountId: Id, address: EmailAddress): void =>
  setPrefs(accountId, {
    sendAs: [...prefsOf(accountId).sendAs.filter(({ email }) => email !== address.email), address]
  });
export const removeSender = (accountId: Id, email: string): void =>
  setPrefs(accountId, {
    sendAs: prefsOf(accountId).sendAs.filter((a) => a.email !== email),
    ...(prefsOf(accountId).defaultFrom === email && { defaultFrom: undefined })
  });
