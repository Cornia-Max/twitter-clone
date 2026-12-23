import { brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, MINUTE, SECOND } from '@/kernel/clock';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { mail, notify } from '@/world/comms';
import { gather, piecesOf, questionsOf } from '@/world/papers';
import { attach, createDraft, getMail } from './compose';
import { accountAt } from './receive';
import { writtenFor } from './own-words';
import { messageOf, readMail, worthReading } from './requests';
import { gmail, googleAccounts, prefsOf } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Email } from '@/contracts/comms';
import type { SimAccount } from '@/contracts/identity';
import type { Task } from '@/kernel/scheduler';
import type { Asked } from '@/world/papers';

/*
 * When a mail asks for papers, the answer is there before the player has opened it: everything filled out, signed and
 * attached, as a draft. Sending it is theirs. What costs money or needs a word from them waits on the card in the mail.
 */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'gmail.fill': { mailId: Id };
  }
}

/** What is being worked on right now, by mail. */
export const filling = createSlice('gmail_filling', () => ({ step: {} as Record<Id, string> }), {
  persist: false
});
const working = (mailId: Id, step?: string): void =>
  filling.set((s) => {
    if (step === undefined) delete s.step[mailId];
    else s.step[mailId] = step;
  });

/** Older than that somebody has given up waiting. */
const RECENT = 14 * DAY;
/** After an update the mails that already wait are looked at once, the newest first. */
const CATCH_UP = 6;

const accountFor = (item: Email): SimAccount | undefined =>
  googleAccounts().find(({ id }) => id === item.accountId) ?? accountAt(item.to[0]?.email ?? '');

/** The reply to a mail that is already begun. */
export const draftFor = (mailId: Id): Email | undefined =>
  mail
    .get()
    .items.find((m) => m.folder === 'drafts' && m.draftOf?.mailId === mailId && m.draftOf.kind !== 'forward');

function wanted(item: Email | undefined): item is Email {
  if (item?.folder !== 'inbox' || clock.now() - item.at > RECENT || !worthReading(item)) return false;
  const account = accountFor(item);
  return !!account && prefsOf(account.id).autofill && !draftFor(item.id);
}

function tell(item: Email, account: SimAccount, title: string, body: string, path: string): void {
  if (prefsOf(account.id).notify === 'none') return;
  notify({ appId: 'gmail', title, body, path, group: `fill:${item.threadId}` });
}

const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

async function fill({ mailId }: { mailId: Id }, task: Task): Promise<void | { retryIn: Ms }> {
  const item = getMail(mailId);
  const account = item && accountFor(item);
  if (!account || !wanted(item)) return;
  const later = waitedFor(task) > DAY ? undefined : { retryIn: 20 * MINUTE };
  if (!brainAvailable('live')) return later;
  try {
    const asked = await readMail(item);
    if (!asked) return later;
    if (asked.none || asked.done || asked.warning) return;
    const pieces = piecesFor(asked);
    if (!pieces.some(({ state }) => state !== 'cannot')) return;
    const thread = `/thread/${item.threadId}`;
    const needs = `${asked.who} needs ${asked.needs.length === 1 ? 'something' : `${asked.needs.length} things`} from you`;
    const question = questionsOf(asked).find(({ guess }) => !guess);
    if (question)
      return tell(item, account, needs, `Everything else can be filled out. ${question.question}`, thread);
    if (pieces.some(({ costCents }) => costCents > 0))
      return tell(
        item,
        account,
        needs,
        'One paper costs a fee. Open it to pay and attach everything.',
        thread
      );
    working(mailId, '');
    const result = await gather(asked, await messageOf(item), {
      answers: guessesFor(asked),
      guessed: true,
      onStep: (step) => working(mailId, step)
    });
    if (!result.ok) return tell(item, account, needs, result.question ?? result.message, thread);
    const { attachments } = await attach(result.files.map(({ url, name, mime }) => ({ url, name, mime })));
    // Answered, begun or put away by the player in the meantime.
    if (!wanted(getMail(mailId))) return;
    const draft = createDraft(
      { answers: { mailId, kind: 'reply' }, text: result.text, attachments },
      account
    );
    if (!draft) return;
    writtenFor(draft.id, result.text, result.files, { companyId: asked.companyId, recipient: asked.who });
    tell(
      item,
      account,
      `Your reply to ${asked.who} is ready`,
      `${count(attachments.length, 'paper')} filled out and attached. Check it, then tap Send.`,
      `/compose?draft=${draft.id}`
    );
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    return later;
  } finally {
    working(mailId);
  }
}

/** What the player would most likely say to the open questions, by question. They read it before it is sent. */
export const guessesFor = (asked: Asked): Record<string, string> =>
  Object.fromEntries(questionsOf(asked).flatMap(({ key, guess }) => (guess ? [[key, guess]] : [])));

const piecesFor = (asked: Asked): ReturnType<typeof piecesOf> =>
  asked.needs.flatMap((need) => piecesOf(asked, need));

const plan = (item: Email, wait: Ms): void => {
  if (wanted(item)) schedule('gmail.fill', { mailId: item.id }, { in: wait, key: `fill:${item.threadId}` });
};

/** Mails that were already there when Gmail learned this. Once. */
function catchUp(): void {
  if (gmail.get().fillsSince) return;
  gmail.set((s) => void (s.fillsSince = clock.now()));
  mail
    .get()
    .items.filter(wanted)
    .toSorted((a, b) => b.at - a.at)
    .slice(0, CATCH_UP)
    .forEach((item, i) => plan(item, (10 + 15 * i) * SECOND));
}

export function startFilling(): Unsubscribe[] {
  const stops = [
    onTask('gmail.fill', fill),
    bus.on('mail.received', ({ id }) => {
      // As the rules left it.
      const item = getMail(id);
      if (item && !item.unasked) plan(item, 3 * SECOND);
    })
  ];
  catchUp();
  return stops;
}
