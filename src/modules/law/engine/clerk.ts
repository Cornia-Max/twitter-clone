import { BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { onTask, pendingTasks, schedule, waitedFor } from '@/kernel/scheduler';
import { clockWaits } from '@/kernel/time';
import { getActor } from '@/world/actors';
import { receivingAccount } from '@/world/agreements';
import { deliverEmail, handleMailTo, mail } from '@/world/comms';
import { debit, usd } from '@/world/money';
import { enter, isAuthority, meet, openDeadlines, opponentOf } from './docket';
import { nudge, objection, senderOf, submit, tellOpponent } from './filing';
import { readPaper } from './minds';
import { feeOf } from './money';
import { allCases, courtOf, law } from './state';
import type { Email } from '@/contracts/comms';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { LegalCase } from '@/contracts/law';
import type { FilingType } from './state';

/* The registry reads its mail. So a case can be run from the Gmail app alone, in every country. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'law.registry': { mailId: Id; courtId: string };
  }
}

/** The case a letter is about: by its thread, by its number, or because there is only one. */
export function caseIn(
  { threadId, subject, text }: Pick<Email, 'threadId' | 'subject' | 'text'>,
  courtId: string
): LegalCase | undefined {
  const here = allCases().filter((c) => c.courtId === courtId);
  const byThread = here.find((c) => threadId.startsWith(`law:${c.id}:`));
  if (byThread) return byThread;
  const words = `${subject} ${text}`.toLowerCase();
  const number = here.find(
    (c) => c.docket && words.includes((c.docket.split(' ').pop() ?? c.docket).toLowerCase())
  );
  const open = here.filter(({ stage }) => stage !== 'closed');
  return number ?? (open.length === 1 ? open[0] : undefined);
}

export const withoutQuote = (text: string): string =>
  text
    .split('\n')
    .filter((line) => !/^\s*>/.test(line))
    .join('\n')
    .replace(/\nOn .{8,120} wrote:\s*$/s, '')
    .trim();

async function read(mailId: Id, courtId: string, at: Ms): Promise<void> {
  const email = mail.get().items.find(({ id }) => id === mailId);
  const court = law.get().courts[courtId];
  if (!email || !court) return;
  const file = caseIn(email, courtId);
  const text = withoutQuote(email.text);
  const exhibits = email.attachments?.map(({ name }) => name);
  const respond = (body: string): void =>
    void deliverEmail({
      from: { name: `${court.name}, Registry`, email: court.registry },
      subject: `Re: ${email.subject.replace(/^re:\s*/i, '')}`,
      text: `${body}\n\n${court.name}\n${court.division ? `${court.division}\n` : ''}Registry`,
      threadId: email.threadId,
      category: 'primary',
      provenance: 'simulated',
      at
    });
  const due = file ? openDeadlines(file, file.playerIs) : [];
  if (file && isAuthority(file)) {
    const asked = due.filter(({ kind }) => kind === 'documents');
    const expected = asked.length ? 'documents' : file.judgment ? 'appeal' : null;
    // Who asks for more time or whether a lawyer is needed has neither answered the questions nor appealed.
    const sorted =
      expected &&
      (await readPaper(
        file,
        { subject: email.subject, text },
        asked.map((d) => ({ ref: d.id, what: `${d.kind}: ${d.what}` }))
      ));
    const type = expected && sorted && !['question', 'motion'].includes(sorted.type) ? expected : 'letter';
    const done = submit(file.id, file.playerIs, {
      type,
      title:
        type === 'documents'
          ? 'Reply to request for information'
          : type === 'appeal'
            ? 'Appeal'
            : 'Statement',
      text,
      exhibits,
      at
    });
    if (!done.ok) respond(done.message);
    else if (type === 'letter') nudge(file.id, at, 'The player has written to you.');
    else if (sorted) respond(sorted.reply);
    return;
  }
  const answer = await readPaper(
    file,
    { subject: email.subject, text },
    due.map((d) => ({ ref: d.id, what: `${d.kind}: ${d.what}` }))
  );
  if (!file || answer.type === 'question') return respond(answer.reply);
  const type = answer.type as FilingType;
  const problem = objection(file, file.playerIs, type);
  if (problem) return respond(problem);
  const fee = feeOf(file, type);
  if (fee && court.host)
    return respond(
      `${answer.reply}\n\nAn appeal is only registered with its fee. It can be filed and paid at ${court.host}.`
    );
  if (fee) {
    // A court without a website said in its decision what an appeal costs and that it takes the fee by itself.
    const account = receivingAccount({ companyId: file.companyId });
    if (!account || account.balanceCents < fee)
      return respond(
        `The appeal has arrived, but the fee of ${usd(fee)} could not be collected from your account. It is not registered without the fee. Write again when the money is there${
          due.some(({ kind }) => kind === 'appeal') ? '; the last day stays the same' : ''
        }.`
      );
    debit({
      accountId: account.id,
      amountCents: fee,
      merchant: court.name,
      memo: `Filing fee: ${answer.title}`,
      category: 'legal',
      ref: `case:${file.id}`,
      at
    });
  }
  const target = due.find(({ id }) => answer.ref?.includes(id))?.entryId;
  const taken = submit(file.id, file.playerIs, {
    type,
    title: answer.title,
    text,
    replyTo: target,
    exhibits,
    at
  });
  // The file may have moved on while the clerk was reading.
  if (!taken.ok) respond(taken.message);
  else if (courtOf(file).system !== 'ecf') respond(answer.reply);
}

/** Courts where a clerk is reading this moment. */
const reading: string[] = [];
/** Something the player sent lies at this registry and has not been read: it came in time, whenever it is entered. */
export const onDesk = (courtId: string): boolean =>
  reading.includes(courtId) ||
  pendingTasks('law.registry').some(({ payload }) => payload.courtId === courtId);

const toRegistry = (email: Email, courtId: string): void =>
  void schedule('law.registry', { mailId: email.id, courtId }, { in: rng(email.id).float(1.5, 9) * HOUR });

/**
 * Every court somebody has a case at reads what is sent to its registry. An office with an open file on the player takes
 * everything they write to it into that file: two desks would ask for different things until different days.
 */
const boxes = new Map<string, () => void>();
function listen(): void {
  const wanted = new Map<string, string>();
  for (const court of Object.values(law.get().courts))
    if (court.registry) wanted.set(court.registry.toLowerCase(), court.id);
  for (const file of allCases())
    if (isAuthority(file) && file.stage !== 'closed')
      wanted.set(courtOf(file).registry.toLowerCase().split('@')[1], file.courtId);
  for (const [address, stop] of boxes)
    if (!wanted.has(address)) {
      stop();
      boxes.delete(address);
    }
  for (const [address, courtId] of wanted)
    if (!boxes.has(address))
      boxes.set(
        address,
        handleMailTo(address, (email) => toRegistry(email, courtId))
      );
}

/** What the player writes to the other side belongs into the file: they will quote it. */
function correspondence(email: Email): void {
  const to = email.to.map((address) => address.email.toLowerCase());
  for (const file of allCases()) {
    if (file.stage === 'closed' || isAuthority(file)) continue;
    const sender = senderOf(file);
    const theirs = getActor(opponentOf(file).actorId ?? '')?.handles.email?.toLowerCase();
    const toCompany =
      !!theirs &&
      to.some((address) => address === theirs || address.endsWith(`@${theirs.split('@').at(-1)}`)) &&
      [file.docket, file.title].some((name) => !!name && `${email.subject}\n${email.text}`.includes(name));
    const direct = !!sender && to.includes(sender.from.email.toLowerCase());
    if (!direct && !toCompany) continue;
    enter(
      file.id,
      {
        at: email.at,
        by: file.playerIs,
        kind: 'letter',
        title: email.subject.replace(/^re:\s*/i, '') || 'Letter',
        text: withoutQuote(email.text),
        unfiled: true
      },
      null
    );
    tellOpponent(file, `"${withoutQuote(email.text)}"`, email.at, email.id);
    if (file.stage === 'demand') meet(file.id, { kind: 'demand', side: file.playerIs }, email.at);
    // Their answer comes in the conversation; whether they go on is decided when the date they set has come.
    if (file.stage === 'demand' && file.playerIs === 'defendant')
      nudge(file.id, email.at, 'The player has answered your letter. The deadline you set is over.', 9);
    // The desk of a company cannot settle anything; it gives the letter to whoever has the file.
    else if (toCompany && !direct && file.stage !== 'demand')
      nudge(
        file.id,
        email.at,
        'The player has written to your company about the case; the letter is in the file.',
        3
      );
    return;
  }
}

export function startClerk(): Unsubscribe[] {
  listen();
  return [
    law.subscribe(() => listen()),
    bus.on('mail.sent', correspondence),
    onTask('law.registry', async ({ mailId, courtId }, task) => {
      reading.push(courtId);
      try {
        await clockWaits(read(mailId, courtId, task.at));
      } catch (error) {
        if (!(error instanceof BrainError) || error.problem === 'refused' || waitedFor(task) > 20 * DAY)
          throw error;
        // Without a clerk who can think, a paper that is clearly due is taken for what it has to be.
        const file = caseIn(
          mail.get().items.find(({ id }) => id === mailId) ?? { threadId: '', subject: '', text: '' },
          courtId
        );
        const email = mail.get().items.find(({ id }) => id === mailId);
        const answer =
          file &&
          openDeadlines(file, file.playerIs).find(
            ({ kind }) => kind === 'answer' || (kind === 'documents' && isAuthority(file))
          );
        if (file && email && answer && answer.dueAt - clock.now() < 2 * DAY) {
          const documents = answer.kind === 'documents';
          submit(file.id, file.playerIs, {
            type: documents ? 'documents' : 'answer',
            title: documents ? 'Reply to request for information' : 'Answer',
            text: withoutQuote(email.text),
            at: task.at
          });
          return;
        }
        return { retryIn: 2 * HOUR };
      } finally {
        reading.splice(reading.indexOf(courtId), 1);
      }
    })
  ];
}
