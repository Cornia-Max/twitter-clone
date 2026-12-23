import { bus } from '@/kernel/bus';
import { createSlice } from '@/kernel/slice';
import { helpIn } from '@/world/helper';
import { mail } from '@/world/comms';
import { roleInMail, roleLine } from '@/world/inname';
import { companyById, companyFor, impostor, kindOf, lineOf, makePaper } from '@/world/papers';
import { kindsFor } from '@/world/papers/kinds';
import { attach, createDraft, getMail, saveDraft, send } from './compose';
import { readAlong } from './files';
import { reportSpam } from './actions';
import { messageOf } from './requests';
import { isAutomatic } from './receive';
import { splitText } from './quote';
import { googleAccounts } from './state';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Company } from '@/contracts/company';
import type { Email } from '@/contracts/comms';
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
  const along = await readAlong(all);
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
      text: [splitText(m.text).body, along.get(m.id)?.said].filter(Boolean).join('\n'),
      at: m.at,
      files: along.get(m.id)?.files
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

/* ------------------------------------------------ papers that go along ------------------------------------------- */

const companyOf = (draft: Email): Company | undefined => {
  const role = roleInMail(draft);
  return role ? companyById(role.companyId) : companyFor(`${draft.subject}\n${draft.text}`);
};
const fileName = (title: string): string => `${title}.pdf`.replace(/[\\/:]/g, ' ');

/** Which papers of the company lie in a draft, by the id of the attachment. Files of the player are not among them. */
function papersOf(draft: Email | undefined): Map<Id, string> {
  const found = new Map<Id, string>();
  const company = draft?.attachments?.length ? companyOf(draft) : undefined;
  if (!company) return found;
  for (const kind of kindsFor(company)) {
    const names = [lineOf(company, kind).paper?.title, kind.title(company)].flatMap((t) =>
      t ? fileName(t) : []
    );
    for (const { id, name } of draft!.attachments!) if (names.includes(name)) found.set(id, kind.id);
  }
  return found;
}
export const attachedPapers = (draft: Email | undefined): string[] => [...papersOf(draft).values()];

/** What the text in a draft wants to have with it, as long as it is not there yet. */
export const papersDue = createSlice('gmail_papers', () => ({ byDraft: {} as Record<Id, string[]> }), {
  persist: false
});
const fetching = new Map<Id, Promise<string | undefined>>();

/**
 * Attaches exactly these papers of the company, really made. Those of an answer that is not wanted any more go with it:
 * nobody sends a tax form under a text that says nothing is sent yet.
 */
export function setPapers(draftId: Id, kinds: string[]): Promise<string | undefined> {
  papersDue.set((s) => void (s.byDraft[draftId] = kinds));
  const under = fetching.get(draftId);
  if (under) return under;
  const task = fetchPapers(draftId).finally(() => {
    fetching.delete(draftId);
    papersDue.set((s) => void delete s.byDraft[draftId]);
  });
  fetching.set(draftId, task);
  return task;
}

async function fetchPapers(draftId: Id): Promise<string | undefined> {
  for (let round = 0; round < 6; round++) {
    const kinds = papersDue.get().byDraft[draftId] ?? [];
    const problem = await onlyThese(draftId, kinds);
    // Another answer was chosen while the papers of the last one were being made.
    if (papersDue.get().byDraft[draftId] === kinds) return problem;
  }
  return undefined;
}

async function onlyThese(draftId: Id, kinds: string[]): Promise<string | undefined> {
  const draft = getMail(draftId);
  if (!draft) return undefined;
  const there = papersOf(draft);
  const kept = (draft.attachments ?? []).filter(({ id }) => !there.has(id) || kinds.includes(there.get(id)!));
  if (kept.length !== (draft.attachments ?? []).length) saveDraft(draftId, { attachments: kept });
  const company = kinds.length ? companyOf(draft) : undefined;
  if (!company) return undefined;
  const files: { url: string; name: string; mime: string }[] = [];
  let problem: string | undefined;
  for (const kind of kinds.filter((one) => ![...there.values()].includes(one)))
    try {
      const known = kindOf(kind, company);
      const line = known && lineOf(company, known);
      const paper = (line?.state === 'ready' && line.paper) || (await makePaper(company.id, { kind }));
      files.push({ url: paper.url, name: fileName(paper.title), mime: 'application/pdf' });
    } catch (error) {
      problem = error instanceof Error ? error.message : 'One paper could not be made.';
    }
  const got = await attach(
    files,
    kept.reduce((sum, { sizeBytes }) => sum + sizeBytes, 0)
  );
  // Files that were added by hand in the meantime stay.
  const now = getMail(draftId)?.attachments ?? [];
  if (got.attachments.length) saveDraft(draftId, { attachments: [...now, ...got.attachments] });
  return problem ?? got.problem;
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
        const problem = await setPapers(draft.id, papers);
        if (problem) return `${problem} The answer waits in your drafts.`;
      }
      const sent = send(draft.id);
      return sent.ok ? undefined : sent.error;
    },
    path: (ref) => (ref.startsWith('draft:') ? `/compose?draft=${ref.slice(6)}` : `/thread/${ref}`),
    hears: (ref) => !ref.startsWith('draft:'),
    listen: (arrived) =>
      bus.on('mail.received', (item) => {
        if (item.folder === 'inbox' && !isAutomatic(item)) arrived(item.threadId);
      })
  });
