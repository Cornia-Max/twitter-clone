import { bus } from '@/kernel/bus';
import { helpIn } from '@/world/helper';
import { mail } from '@/world/comms';
import { roleInMail, roleLine } from '@/world/inname';
import { companyById, companyFor, impostor, kindOf, lineOf, makePaper } from '@/world/papers';
import { attach, createDraft, getMail, saveDraft, send } from './compose';
import { reportSpam } from './actions';
import { messageOf } from './requests';
import { isAutomatic } from './receive';
import { splitText } from './quote';
import { googleAccounts } from './state';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Email, EmailAttachment } from '@/contracts/comms';
import type { Talk } from '@/world/helper';

/* Mail for the player's assistant. `ref` is a thread, or 'draft:<id>' for a mail that answers nothing. */

const inThread = (threadId: Id): Email[] =>
  mail
    .get()
    .items.filter((m) => m.threadId === threadId && m.folder !== 'drafts' && m.folder !== 'trash')
    .sort((a, b) => a.at - b.at);

const isMine = ({ provenance }: Email): boolean => provenance === 'player';
const nameOf = ({ from }: Email): string => from.name || from.email;

async function read(ref: string): Promise<Talk | undefined> {
  if (ref.startsWith('draft:')) {
    const draft = getMail(ref.slice(6));
    const to = draft?.to[0];
    const role = draft && roleInMail(draft);
    return (
      draft && {
        app: 'gmail',
        companyId: role?.companyId,
        ref,
        with: to?.name || to?.email || 'somebody',
        address: to?.email,
        actorId: draft.actorId,
        subject: draft.subject || undefined,
        lines: [],
        stamp: 'new',
        place: [
          role && roleLine(role, true),
          'The first mail about this to them: a greeting, what it is about, what is wanted, a name at the end.'
        ]
          .filter(Boolean)
          .join(' '),
        papers: true
      }
    );
  }
  const all = inThread(ref);
  const newest = all.findLast((m) => !isMine(m));
  if (!newest) return undefined;
  const message = await messageOf(newest);
  const role = roleInMail(newest);
  return {
    companyId: role?.companyId,
    app: 'gmail',
    ref,
    with: nameOf(newest),
    address: newest.from.email,
    actorId: newest.actorId,
    subject: newest.subject,
    lines: all.map((m) => ({
      mine: isMine(m),
      name: nameOf(m),
      text: splitText(m.text).body,
      at: m.at,
      files: m.attachments?.map(({ name }) => name)
    })),
    stamp: all.at(-1)!.id,
    place: [
      role && roleLine(role, true),
      'An email. Short paragraphs, a greeting and the name at the end only when that is how they write mail. No subject line.'
    ]
      .filter(Boolean)
      .join(' '),
    papers: true,
    warning:
      impostor(message) ??
      (newest.folder === 'spam'
        ? 'Gmail put this into spam. Be careful with links and payments.'
        : undefined),
    closed: isAutomatic(newest),
    steps: [
      {
        id: 'spam',
        label: 'Report spam',
        what: 'moves this conversation to spam and blocks nothing else. For fraud and junk only',
        run: () => {
          reportSpam([ref]);
          return 'Moved to spam.';
        }
      }
    ]
  };
}

/** The papers the assistant names, really made and attached. */
export async function attachPapers(
  draftId: Id,
  kinds: string[]
): Promise<{ added: EmailAttachment[]; problem?: string }> {
  const draft = getMail(draftId);
  const role = draft && roleInMail(draft);
  const company = role ? companyById(role.companyId) : companyFor(`${draft?.subject}\n${draft?.text}`);
  if (!draft || !company || !kinds.length) return { added: [] };
  const before = draft.attachments ?? [];
  const files: { url: string; name: string; mime: string }[] = [];
  let problem: string | undefined;
  for (const kind of kinds) {
    try {
      const known = kindOf(kind, company);
      const line = known && lineOf(company, known);
      const paper = (line?.state === 'ready' && line.paper) || (await makePaper(company.id, { kind }));
      const name = `${paper.title}.pdf`.replace(/[\\/:]/g, ' ');
      if (!before.some((a) => a.name === name)) files.push({ url: paper.url, name, mime: 'application/pdf' });
    } catch (error) {
      problem = error instanceof Error ? error.message : 'One paper could not be made.';
    }
  }
  const got = await attach(
    files,
    before.reduce((sum, { sizeBytes }) => sum + sizeBytes, 0)
  );
  const now = getMail(draftId)?.attachments ?? [];
  if (got.attachments.length) saveDraft(draftId, { attachments: [...now, ...got.attachments] });
  return { added: got.attachments, problem: problem ?? got.problem };
}

export const startHelping = (): Unsubscribe =>
  helpIn('gmail', {
    read,
    send: async (ref, text, papers) => {
      const newest = inThread(ref).findLast((m) => !isMine(m));
      if (!newest) return 'This conversation is gone.';
      // From the mailbox it came to, whichever one is open at the moment.
      const account = googleAccounts().find(({ id }) => id === newest.accountId);
      const draft = createDraft({ answers: { mailId: newest.id, kind: 'reply' }, text }, account);
      if (!draft) return 'Sign in to Gmail first.';
      if (papers.length) {
        const { problem } = await attachPapers(draft.id, papers);
        if (problem) return `${problem} The answer waits in your drafts.`;
      }
      const sent = send(draft.id);
      return sent.ok ? undefined : sent.error;
    },
    path: (ref) => (ref.startsWith('draft:') ? `/compose?draft=${ref.slice(6)}` : `/thread/${ref}`),
    listen: (arrived) =>
      bus.on('mail.received', (item) => {
        if (item.folder === 'inbox' && !isAutomatic(item)) arrived(item.threadId);
      })
  });
