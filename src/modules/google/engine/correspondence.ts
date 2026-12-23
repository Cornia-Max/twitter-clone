import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { clamp, hash, rng } from '@/kernel/rng';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { checkFiles, readFiles } from '@/world/papers';
import { saidWithout } from '@/world/pictures';
import { applyDecided } from '@/world/account-desk/start';
import { restrictAccount } from '@/world/accounts';
import { actorCard, converse, getActor, noteAbout } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { agreementsWith } from '@/world/agreements';
import { mail, mailHandlerFor } from '@/world/comms';
import { roleInMail, roleLine } from '@/world/inname';
import { askDesk, carryOut, deskFor } from '@/world/desks';
import { buyerAt } from '@/world/fans';
import { tryService } from '@/kernel/services';
import { localTime, orgOf } from '@/world/orgs';
import { usd } from '@/world/money';
import { gaveBefore, noticeWallets, openPayRoom, pay } from '@/world/pay';
import { heldUp } from '@/world/levers';
import { getPlayer, playerName } from '@/world/player';
import { inventedSite } from '@/world/sites';
import { departmentOf, domainOf, nameOf, sameMailbox, showAddress } from './addresses';
import { change } from './actions';
import { bounceMail, DAEMON } from './bounce';
import { getMail } from './compose';
import { followLinks } from './links';
import { quoteText, replySubject, splitText } from './quote';
import { describeReader, meetReader, readerAt, senderOf, zoneOfActor } from './readers';
import { accountAt, isAutomatic, receive } from './receive';
import { reportedBy } from './reports';
import { addressesOf, APPEALS, gmail, googleAccounts, prefsOf } from './state';
import { organisationAt, whoIsAt } from './who';
import { whoIsThere } from '@/world/newcomer';
import type { DeskAction } from '@/world/desks';
import type { Agreement } from '@/contracts/agreements';
import type { Actor, TranscriptLine } from '@/contracts/actors';
import type { Email, EmailAddress } from '@/contracts/comms';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The mail servers' part: find out where each address leads. */
    'gmail.deliver': { mailId: Id; addresses: string[]; attempt: number };
    /** Somebody reads the player's mail and decides what to do about it. */
    'gmail.read': { mailId: Id; address: string; actorId?: Id; happened?: string };
    /** Many strangers at once are judged in one go. */
    'gmail.readMany': { mailId: Id; readers: { address: string; actorId: Id }[] };
    'gmail.reply': {
      threadId: Id;
      inReplyTo: Id;
      from: EmailAddress;
      text: string;
      actorId?: Id;
      brand?: string;
      actions: DeskAction[];
    };
  }
}

const isSent = (m: Email): boolean =>
  m.provenance === 'player' && !m.sendAt && m.folder !== 'drafts' && m.folder !== 'scheduled';

const GIVE_UP = 10 * DAY;
const replyKey = (threadId: Id, address: string): string => `reply:${threadId}:${address.toLowerCase()}`;

/* ------------------------------------------------------ delivery -------------------------------------------------- */

const recipientsOf = (item: Email): EmailAddress[] => {
  const seen = new Set<string>();
  return [...item.to, ...(item.cc ?? []), ...(item.bcc ?? [])].filter(({ email }) => {
    const key = email.toLowerCase();
    return !seen.has(key) && seen.add(key);
  });
};

function onSent(sent: Email): void {
  const accountId = sent.accountId ?? accountAt(sent.from.email)?.id;
  if (!sent.accountId)
    change(
      [sent.threadId],
      (m) => void (m.accountId = accountId),
      ({ id }) => id === sent.id
    );
  const item = { ...sent, accountId };
  noticeWallets(item.text, {
    where: `Email to ${recipientsOf(item).map(nameOf).slice(0, 3).join(', ')}`,
    public: false,
    actorIds: mail.get().items.flatMap((m) => (m.threadId === item.threadId && m.actorId ? [m.actorId] : [])),
    place: { app: 'email', ref: item.threadId }
  });
  const open: string[] = [];
  for (const { email } of recipientsOf(item)) {
    const claimed = mailHandlerFor(email);
    if (claimed) claimed(item);
    // Whoever writes that they want to buy the company writes to its owners, whichever mailbox it lands in.
    else if (!tryService('market')?.offerByMail?.(item, email)) open.push(email);
  }
  if (open.length)
    schedule('gmail.deliver', { mailId: item.id, addresses: open, attempt: 0 }, { in: 2 * SECOND });
  policeSending(item);
}

const bounce = (item: Email, address: string, reason: Parameters<typeof bounceMail>[1], at: Ms): void =>
  void receive({
    ...bounceMail(address, reason, item),
    from: DAEMON,
    to: item.from,
    threadId: item.threadId,
    category: 'primary',
    provenance: 'system',
    at
  });

/** Mail to yourself is one message that also shows up, unread, in the inbox. */
const toMyself = (item: Email): void =>
  void change(
    [item.threadId],
    (m) => {
      m.folder = 'inbox';
      m.read = false;
    },
    ({ id }) => id === item.id
  );

const RETRIES: Ms[] = [2 * MINUTE, 15 * MINUTE, HOUR, 4 * HOUR];

onTask('gmail.deliver', async ({ mailId, addresses, attempt }, task) => {
  const item = getMail(mailId);
  if (!item) return;
  const later: string[] = [];
  const readers: { address: string; actorId?: Id }[] = [];
  const writer = (address: string): Id | undefined =>
    mail
      .get()
      .items.find((m) => m.threadId === item.threadId && m.actorId && sameMailbox(m.from.email, address))
      ?.actorId;

  for (const address of addresses) {
    // Google holds back what this sender writes, see src/world/levers.
    const held = /@(gmail|googlemail)\.com$/i.test(address)
      ? heldUp('mail', domainOf(item.from.email), task.at)
      : undefined;
    if (held?.mode === 'bounce') {
      bounce(item, address, 'blocked', Math.max(task.at, item.at) + SECOND);
      continue;
    }
    const who = await whoIsAt(address, writer(address));
    if (who.kind === 'self') {
      const account = accountAt(address);
      if (account?.id === item.accountId) toMyself(item);
      else if (account)
        receive({
          from: item.from,
          to: { name: account.displayName, email: address },
          subject: item.subject,
          text: item.text,
          html: item.html,
          attachments: item.attachments,
          threadId: item.accountId === account.id ? item.threadId : undefined,
          provenance: 'system',
          at: task.at
        });
    } else if (who.kind === 'bounce') bounce(item, address, who.reason, Math.max(task.at, item.at) + SECOND);
    else if (who.kind === 'unknown') later.push(address);
    // An offer for a company nobody here had heard of: who that is comes first, then it goes to the owners too.
    else if (
      !held &&
      (who.kind === 'desk' || (who.kind === 'actor' && who.actor.kind === 'org')) &&
      tryService('market')?.readsAsOffer?.(item, address)
    ) {
      const domain = domainOf(address);
      const met = await tryService('agency')
        ?.meet(domain)
        .catch(() => null);
      if (!met) organisationAt(domain);
      if (!tryService('market')?.offerByMail?.(item, address))
        readers.push({ address, actorId: who.kind === 'actor' ? who.actor.id : undefined });
    } else if (who.kind === 'desk') readers.push({ address });
    // Without SPF and DKIM most servers put a mail among the spam, where nobody reads it.
    else if (
      who.kind === 'actor' &&
      ((!held && tryService('web')?.mailTrusted?.(item.from.email) !== false) ||
        hash(`${item.id}:${address}`) % 5 === 0)
    )
      readers.push({ address, actorId: who.actor.id });
  }

  // Only now it is known who sits behind each address: whoever got a wallet this way can pay into it.
  const people = readers.flatMap(({ actorId }) => actorId ?? []);
  if (people.length)
    noticeWallets(item.text, {
      where: `Email to ${recipientsOf(item).map(nameOf).slice(0, 3).join(', ')}`,
      public: false,
      actorIds: people,
      place: { app: 'email', ref: item.threadId }
    });

  // As with real mail servers, an unreachable network means trying again for a while before giving up.
  if (later.length) {
    if (attempt < RETRIES.length)
      schedule('gmail.deliver', { mailId, addresses: later, attempt: attempt + 1 }, { in: RETRIES[attempt] });
    else later.forEach((address) => bounce(item, address, 'no_mx', clock.now()));
  }

  const strangers = readers.filter(
    (r): r is { address: string; actorId: Id } =>
      !!r.actorId && (getActor(r.actorId)?.relation.familiarity ?? 0) < 8
  );
  const crowd = strangers.length > 3 ? strangers : [];
  for (const [i, reader] of readers.filter((r) => !crowd.includes(r as (typeof crowd)[number])).entries())
    schedule(
      'gmail.read',
      { mailId, ...reader },
      { in: (4 + 3 * i) * SECOND, key: `read:${item.threadId}:${reader.address.toLowerCase()}` }
    );
  for (let i = 0; i < crowd.length; i += 20)
    schedule('gmail.readMany', { mailId, readers: crowd.slice(i, i + 20) }, { in: 5 * SECOND });
});

/* ------------------------------------------------- reading and answering ------------------------------------------ */

/** What somebody sees who opens the attached files: the words of a paper, what a picture shows. */
export const describeAttachments = (item: Email, most?: number): Promise<string> =>
  readFiles(item.attachments ?? [], most ? { each: most, all: most * 5 } : undefined);

/** The conversation as this one participant knows it. */
async function transcriptFor(item: Email, address: string, actorId?: Id): Promise<TranscriptLine[]> {
  const account = googleAccounts().find(({ id }) => id === item.accountId) ?? accountAt(item.from.email);
  const me = addressesOf(account);
  const involved = (m: Email): boolean =>
    m.actorId === actorId ||
    [m.from, ...m.to, ...(m.cc ?? []), ...(m.bcc ?? [])].some(({ email }) => sameMailbox(email, address));
  const thread = mail
    .get()
    .items.filter(
      (m) =>
        m.threadId === item.threadId &&
        m.folder !== 'drafts' &&
        !m.sendAt &&
        m.from.email !== DAEMON.email &&
        involved(m)
    )
    .sort((a, b) => a.at - b.at)
    .slice(-10);
  return Promise.all(
    thread.map(async (m, i) => {
      const mine = m.provenance === 'player' || me.includes(m.from.email.toLowerCase());
      const theirs = sameMailbox(m.from.email, address) || (!!actorId && m.actorId === actorId);
      const text = splitText(m.text).body.slice(0, i === thread.length - 1 ? 6000 : 1500);
      // What was sent long ago is only remembered; the newest is read.
      const files = m.attachments?.length
        ? `\n${await describeAttachments(m, m.id === item.id ? undefined : 500)}`
        : '';
      return {
        from: mine ? ('player' as const) : theirs ? ('actor' as const) : ('other' as const),
        name: mine ? undefined : nameOf(m.from),
        text: `${i === 0 || m.id === item.id ? `Subject: ${m.subject || '(none)'}\n` : ''}${text}${files}`,
        at: m.at
      };
    })
  );
}

/** What is really there, whatever the mails say: nobody finds a sample that was never attached or a paper nobody sent. */
function onTheirDesk(threadId: Id, actorId: Id): string {
  const sent = mail.get().items.filter((m) => m.threadId === threadId && isSent(m));
  const files = sent.reduce((n, { attachments }) => n + (attachments?.length ?? 0), 0);
  const links = sent.filter(({ text }) => /https?:\/\/|www\./i.test(splitText(text).body)).length;
  const day = (at: Ms): string => new Date(at).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  const papers = agreementsWith(actorId)
    .filter(({ handshake }) => !handshake)
    .slice(-6)
    .map(
      ({ title, status, sentBy, offeredAt, signedAt }) =>
        `"${title}", sent by ${sentBy === 'player' ? 'the player' : 'them'} on ${day(offeredAt)}, ${status === 'offered' ? 'not signed yet' : signedAt ? `signed by the player on ${day(signedAt)}` : status}`
    );
  if (pendingTasks('deals.draft').some(({ payload }) => payload.actorId === actorId && !payload.previousId))
    papers.push('one that is being drawn up on their side and goes out by itself');
  return `What has really arrived from the player in this thread: ${files ? `${files} attached file${files === 1 ? '' : 's'}` : 'no file'}, ${links ? 'a link' : 'no link'}. On DocuSign between the two: ${papers.join('; ') || 'nothing, neither side has sent a paper to sign'}. Where a mail says more than that was sent or signed, they look for it and do not find it.`;
}

const ordinal = (n: number): string => (n === 3 ? 'third' : `${n}th`);

/** Famous enough that the news and an encyclopedia know them. */
const PUBLIC = 50_000;

async function situationFor(item: Email, address: string, sender: string, actor?: Actor): Promise<string> {
  const others = recipientsOf(item).filter(({ email }) => !sameMailbox(email, address));
  const org = actor?.kind === 'org' || actor?.kind === 'service';
  const copied = !item.to.some(({ email }) => sameMailbox(email, address));
  const zone = zoneOfActor(actor);
  const now = clock.now();
  const history = mail.get().items.filter((m) => now - m.at < 21 * DAY);
  const got = pay.get().got[actor?.id ?? '']?.cents ?? 0;
  const sent = history.filter(
    (m) => isSent(m) && recipientsOf(m).some(({ email }) => sameMailbox(email, address))
  ).length;
  const answered = history.some((m) => m.provenance !== 'player' && sameMailbox(m.from.email, address));
  const theirs = history.filter(
    (m) => m.threadId === item.threadId && m.provenance !== 'player' && sameMailbox(m.from.email, address)
  );
  const role = roleInMail(item);
  const bought = org ? undefined : buyerAt(address)?.story;
  // A mail with nothing in it but a GIF.
  const wordless =
    !splitText(item.text).body.trim() &&
    saidWithout(`[${/usually sent to say "[^"]+"/.exec(await describeAttachments(item))?.[0] ?? ''}]`);
  const [facts, links] = await Promise.all([
    actor?.real && org && (orgOf(actor) || actor.reach >= PUBLIC)
      ? tryService('agency')?.dossier(actor.id)
      : inventedSite(domainOf(address))?.facts.join('\n'),
    followLinks(splitText(item.text).body)
  ]);
  return [
    `The player wrote an email to ${address} from ${showAddress(item.from)}.`,
    role && roleLine(role),
    describeReader(address) && `Who opens it: ${describeReader(address)}`,
    `The From line of an answer reads "${sender}".`,
    // Now and then a model that has just read the player's mail writes the player's next one.
    // Whoever leads a company answers from support@ too: people write back to them and not to a department.
    `The answer goes to ${
      role && item.from.name && item.from.name !== playerName()
        ? `${playerName()}, who has written this personally from the shared address "${item.from.name}": one and the same person, also in what they wrote before`
        : item.from.name || 'the player'
    }. A greeting names them, never ${sender}. It is written and signed by ${sender}, who speaks for their own side only: what was asked of them is theirs to do or to refuse.`,
    bought && `What they have to do with the player's company, and know well: ${bought}`,
    zone && `It is ${localTime(zone, now).text} where they are.`,
    actor?.real &&
      org &&
      (departmentOf(address) || (readerAt(address) && !readerAt(address)!.staff)
        ? 'Staff sign with a first name, the team or nothing, never with the full name of a person.'
        : 'That looks like the address of one real person who works there. Nobody answers as a named real person: the office answers for the organisation when the mail is serious, otherwise nothing comes back.'),
    facts && `What they know about their own organisation today:\n${facts}`,
    copied && 'They are only in copy and need not answer.',
    others.length > 0 &&
      `It also went to: ${others.slice(0, 8).map(showAddress).join(', ')}${others.length > 8 ? ` and ${others.length - 8} more` : ''}.`,
    sent > 1 &&
      !answered &&
      `This is mail number ${sent} from the player in three weeks and none was answered.`,
    theirs.length > 0 &&
      `The whole thread is open in front of them: who sells and who pays, what was asked, and what the player has answered since. What was written under ${sender} is ${sender}'s own offer, price, paper and promise; what the player wrote is the player's. Nobody thanks the other side for what they sent themselves.`,
    theirs.length > 1 &&
      `They sit down to this matter for the ${ordinal(theirs.length + 1)} time since ${new Date(Math.min(...theirs.map(({ at }) => at))).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}, ${got ? `and the player has paid them ${usd(got)}` : 'so far for nothing'}. What they said they would do once they have what they asked for stands in their mails above, and the player holds them to it.`,
    actor && onTheirDesk(item.threadId, actor.id),
    links && `If they follow the links:\n${links}`,
    wordless,
    'messages holds one email or none: the plain text exactly as this person would type it at this moment of their day, on the phone or the machine they have in front of them, greeting and sign-off as they do it. No subject line, no quoted text, no placeholders.'
  ]
    .filter(Boolean)
    .join('\n');
}

const CHRISTMAS = /^(America|Atlantic|Australia|Europe(?!\/(Istanbul|Moscow))|Pacific|UTC|Etc)/;
/** New Year is a day off everywhere, Christmas in these parts of the world. */
function isDayOff(zone: string, at: Ms): boolean {
  const date = new Date(at).toLocaleDateString('en-US', { timeZone: zone, month: 'numeric', day: 'numeric' });
  return date === '1/1' || (date === '12/25' && CHRISTMAS.test(zone));
}

/** Institutions answer during the day, Monday to Friday, wherever they are; people when they are awake. */
export function officeHours(
  at: Ms,
  seed: string,
  zone = getPlayer()?.home.timezone ?? 'UTC',
  kind: 'office' | 'person' = 'office'
): Ms {
  const r = rng(`office:${seed}`);
  const [opens, closes] = kind === 'office' ? [8.5, 18] : [7, 23.5];
  let result = at;
  for (let i = 0; i < 6; i++) {
    const { hour, weekday } = localTime(zone, result);
    const closed = kind === 'office' && (weekday === 0 || weekday === 6 || isDayOff(zone, result));
    if (!closed && hour >= opens && hour < closes) return result;
    const next = opens + r.next() * 3;
    result += (hour < opens && !closed ? next - hour : 24 - hour + next) * HOUR;
  }
  return result;
}

/** When an answer goes out that somebody wants to give after `delayMs`: offices close, people sleep. */
function leavesAt(
  { id }: Email,
  address: string,
  actor: Actor | undefined,
  delayMs: Ms,
  office: boolean
): Ms {
  const wanted = clock.now() + delayMs;
  return delayMs > 45 * MINUTE
    ? officeHours(wanted, `${id}${address}`, zoneOfActor(actor), office ? 'office' : 'person')
    : wanted;
}

function planReply(input: {
  item: Email;
  address: string;
  actorId?: Id;
  name: string;
  messages: string[];
  delayMs: Ms;
  later: boolean;
  institution: boolean;
  actions?: DeskAction[];
}): void {
  const { item, address, actorId, messages, institution, actions = [] } = input;
  const text = messages
    .join('\n\n')
    .replace(/^subject:.*\n+/i, '')
    .trim();
  if (!text) return;
  const now = clock.now();
  const wait = Math.max(input.delayMs, input.later ? 3 * HOUR : institution ? 4 * MINUTE : 40 * SECOND);
  let at = leavesAt(item, address, getActor(actorId ?? ''), wait, institution);
  // Writing again before they answered does not push the answer further away.
  const pending = pendingTasks('gmail.reply').find(({ key }) => key === replyKey(item.threadId, address));
  if (pending) at = Math.min(at, Math.max(pending.at, now + 2 * MINUTE));
  // Nor does it cancel what they had decided to do. Only a new decision about the same thing replaces the old one.
  const decided = (pending?.payload.actions ?? []).filter(
    (old) => !actions.some(({ deskId, abilityId }) => deskId === old.deskId && abilityId === old.abilityId)
  );
  schedule(
    'gmail.reply',
    {
      threadId: item.threadId,
      inReplyTo: item.id,
      from: { name: input.name, email: address },
      text,
      actorId,
      actions: [...decided, ...actions]
    },
    { at, key: replyKey(item.threadId, address) }
  );
}

/** Mail to the same place that already went unanswered several times today is not even opened. */
const pestering = (item: Email, address: string): boolean => {
  const recent = mail.get().items.filter((m) => m.at > item.at - DAY && m.at <= item.at);
  const sent = recent.filter(
    (m) => isSent(m) && recipientsOf(m).some(({ email }) => sameMailbox(email, address))
  );
  return (
    sent.length > 8 && !recent.some((m) => m.provenance !== 'player' && sameMailbox(m.from.email, address))
  );
};

/** Something happened that was talked about by mail: they may write again, in the same conversation. */
function goOn({ actorId, ref, happened }: { actorId: Id; ref: Id; happened: string }): void {
  const thread = mail
    .get()
    // An answer the player has begun and not sent is known to nobody but them.
    .items.filter((m) => m.threadId === ref && m.folder !== 'drafts' && !m.sendAt)
    .sort((a, b) => b.at - a.at);
  const theirs = thread.find((m) => m.actorId === actorId && !isSent(m))?.from.email;
  const last = thread.find(isSent) ?? thread[0];
  const address = theirs ?? last?.to[0]?.email;
  if (!last || !address) return;
  const key = `read:${ref}:${address.toLowerCase()}`;
  // Two things can happen before they look at it once.
  const before = pendingTasks('gmail.read').find((task) => task.key === key)?.payload.happened;
  schedule(
    'gmail.read',
    { mailId: last.id, address, actorId, happened: [before, happened].filter(Boolean).join('\n') },
    { in: 5 * SECOND, key }
  );
}
openPayRoom('email', goOn);

/** A contract that was settled by mail comes back signed to whoever wrote there. */
function signedBack({ title, counterpartyId, obligations }: Agreement): void {
  const thread = mail
    .get()
    .items.filter((m) => m.actorId === counterpartyId && m.provenance !== 'system' && !isSent(m))
    .reduce<Email | undefined>((latest, m) => (latest && latest.at > m.at ? latest : m), undefined);
  if (!thread || clock.now() - thread.at > 21 * DAY) return;
  const due = obligations.find(
    ({ by, check, text }) => by === 'player' && (check?.kind === 'payment' || /\bpay/i.test(text))
  );
  goOn({
    actorId: counterpartyId,
    ref: thread.threadId,
    happened: [
      `The player has just signed "${title}" on DocuSign.`,
      due && `Under it they owe: ${due.text}.`,
      due && !gaveBefore(counterpartyId) && 'Nobody has told them yet where that money has to go.'
    ]
      .filter(Boolean)
      .join(' ')
  });
}

onTask('gmail.read', async ({ mailId, address, actorId, happened }) => {
  const item = getMail(mailId);
  if (!item || (!happened && (clock.now() - item.at > GIVE_UP || pestering(item, address)))) return;
  if (!brainAvailable('react')) return { retryIn: MINUTE };
  const desk = actorId ? undefined : deskFor(address);
  if (!desk && !getActor(actorId ?? '')) return;
  // Somebody nobody has met yet is who the mail is plainly meant for, so that is settled with the first answer.
  const transcript = await transcriptFor(item, address, actorId);
  const unmet = desk ? null : whoIsThere(getActor(actorId!), transcript);
  try {
    if (!desk && !unmet) {
      await meetReader(getActor(actorId!)!, address);
      if (readerAt(address)?.nobody) return bounce(item, address, 'no_mx', clock.now());
    }
    const actor = actorId ? getActor(actorId) : undefined;
    acknowledge(item, address, desk?.org ?? actor!.name, actor);
    const situation = [
      await situationFor(item, address, senderOf(actor, address, desk?.org), actor),
      item.attachments?.length && (await checkFiles(item.attachments)),
      happened
    ]
      .filter(Boolean)
      .join('\n');
    if (desk) {
      const answer = await askDesk(desk, { channel: 'email', transcript, situation });
      reportedBy(item, address, answer);
      planReply({
        item,
        address,
        actorId: answer.actorId,
        name: senderOf(getActor(answer.actorId), address, desk.org),
        messages: answer.messages,
        delayMs: answer.delayMs,
        later: answer.decision === 'later',
        institution: true,
        actions: answer.actions
      });
      return;
    }
    const person = actor!.kind === 'persona';
    const theirJob = !person && !!departmentOf(address);
    const answer = await converse({
      actorId: actor!.id,
      channel: 'email',
      transcript,
      situation: [situation, unmet?.situation].filter(Boolean).join('\n'),
      theirJob,
      weigh: true,
      abilities: unmet?.abilities,
      place: { app: 'email', ref: item.threadId },
      leaves: (delayMs) => leavesAt(item, address, actor, delayMs, !person) - clock.now()
    }).catch((error: unknown) => {
      unmet?.settle();
      throw error;
    });
    unmet?.settle(answer.actions);
    reportedBy(item, address, answer);
    planReply({
      item,
      address,
      actorId: actor!.id,
      name: senderOf(getActor(actor!.id), address),
      messages: answer.messages,
      delayMs: answer.delayMs,
      later: answer.decision === 'later',
      institution: !person
    });
  } catch (error) {
    if (error instanceof BrainError) return error.problem === 'refused' ? undefined : { retryIn: MINUTE };
    throw error;
  }
});

/* ---------------------------------------------------- many at once ------------------------------------------------ */

const CROWD = `The player sent the same email to several strangers or organisations at once. For each reader decide what really happens to it.
Mass mail is deleted, filtered or ignored nearly every time. Only list the readers who answer: typically none, sometimes one or two when it plainly concerns them, offers them something concrete, or annoys them enough to say so.
text is a complete email body in plain text in that reader's own voice, no subject line, no quoted text. delayMinutes is how long it takes them. sentimentDelta is how the mail changed their view of the player.`;

onTask('gmail.readMany', async ({ mailId, readers }) => {
  const item = getMail(mailId);
  if (!item || clock.now() - item.at > GIVE_UP) return;
  if (!brainAvailable('react')) return { retryIn: 2 * MINUTE };
  const known = readers.flatMap(({ address, actorId }) => {
    const actor = getActor(actorId);
    return actor?.simulatable ? [{ address, actor }] : [];
  });
  if (!known.length) return;
  const role = roleInMail(item);
  const ids = known.map((_, i) => `r${i + 1}`) as [string, ...string[]];
  const Answers = z.object({
    answers: z
      .array(
        z.object({
          reader: z.enum(ids),
          text: z.string(),
          delayMinutes: z.number().describe('5 to 4320'),
          sentimentDelta: z.number().describe('-10 to 5')
        })
      )
      .describe('0 to 3 answers, usually empty')
  });
  try {
    const { answers } = await brain.json({
      task: 'mail.crowd',
      lane: 'react',
      system: CROWD,
      prompt: `${worldBrief()}\n<mail from="${showAddress(item.from)}" recipients="${recipientsOf(item).length}">\nSubject: ${item.subject}\n${item.text.slice(0, 3000)}\n${await describeAttachments(item)}\n</mail>\n${role ? `${roleLine(role)}\n` : ''}${known
        .map(
          ({ address, actor }, i) =>
            `<reader id="${ids[i]}" address="${address}">\n${actorCard(actor)}\n${departmentOf(address)?.is ?? buyerAt(address)?.story ?? ''}\n</reader>`
        )
        .join('\n')}`,
      schema: Answers
    });
    for (const { reader, text, delayMinutes, sentimentDelta } of answers) {
      const target = known[ids.indexOf(reader)];
      if (!target) continue;
      noteAbout(
        target.actor.id,
        `The player sent them a mass email: "${item.subject}"`,
        clamp(sentimentDelta, -10, 5),
        1
      );
      planReply({
        item,
        address: target.address,
        actorId: target.actor.id,
        name: senderOf(target.actor, target.address),
        messages: [text],
        delayMs: clamp(delayMinutes, 5, 4320) * MINUTE,
        later: false,
        institution: target.actor.kind === 'org'
      });
    }
  } catch (error) {
    if (error instanceof BrainError) return error.problem === 'refused' ? undefined : { retryIn: 2 * MINUTE };
    throw error;
  }
});

/* ----------------------------------------------------- the answer ------------------------------------------------- */

onTask('gmail.reply', async ({ threadId, inReplyTo, from, text, actorId, actions }, task) => {
  if (actions.length) await carryOut(actions);
  // What they changed in the player's account for this answer is there when it arrives, not before and not after.
  await applyDecided(actorId, task.at);
  const original = getMail(inReplyTo);
  const actor = actorId ? getActor(actorId) : undefined;
  if (!original) return;
  // Something happened after a mail of theirs: they write to whoever got that one, not to themselves.
  const theirs = !isSent(original);
  receive({
    from,
    to: theirs ? original.to[0] : original.from,
    subject: replySubject(original.subject || '(no subject)'),
    text: theirs ? text : `${text}\n\n${quoteText(original)}`,
    threadId,
    actorId,
    provenance: actor?.real || (!actor && !!deskFor(from.email)) ? 'simulated' : 'fictional',
    important: true,
    at: Math.max(task.at, original.at + SECOND)
  });
});

/** Help desks confirm receipt with a ticket number before anyone reads anything. */
function acknowledge(item: Email, address: string, org: string, actor?: Actor): void {
  const department = departmentOf(address);
  const key = `${item.threadId}:${domainOf(address)}`;
  if (!department?.tickets || gmail.get().acknowledged[key]) return;
  // A tiny invented firm has no ticket system. How many follow a real one on X says nothing about that.
  if (actor && (actor.kind !== 'org' || (actor.reach < 1000 && !actor.real))) return;
  // Not every company runs a ticket system, but the same one always does.
  if (hash(`tickets:${domainOf(address)}`) % 10 >= 7) return;
  gmail.set((s) => void (s.acknowledged[key] = clock.now()));
  const ticket = 1_000_000 + (hash(key) % 8_999_999);
  const first = item.from.name.split(' ')[0];
  const lines = {
    support: `Thank you for contacting ${org} Support. This is an automatic confirmation that we received your request (#${ticket}). Our team will review it and get back to you as soon as possible.\n\nTo add further comments, reply to this email.`,
    jobs: `Thank you for your interest in ${org}. This is an automatic confirmation that your message has reached our recruiting team (reference ${ticket}). Due to the number of messages we receive, we will only contact you if there is a match.\n\nOpen positions are listed on our careers page.`,
    legal: `Your correspondence has been received and logged under reference ${ticket}. This is an automated message. Submissions are reviewed in the order in which they are received.`,
    security: `Thanks for your report. It has been logged as ${ticket}. This is an automated reply; a member of the ${org} security team will follow up if we need more information or once the issue has been assessed.`
  }[department.id];
  if (!lines) return;
  const body = `Hi ${first},\n\n${lines}\n\n${senderOf(actor, address, org)}`;
  schedule(
    'gmail.reply',
    {
      threadId: item.threadId,
      inReplyTo: item.id,
      from: { name: senderOf(actor, address, org), email: address },
      text: body,
      actorId: actor?.id,
      actions: []
    },
    { in: (20 + (ticket % 90)) * SECOND }
  );
}

/* -------------------------------------------------- vacation responder ------------------------------------------- */

function answerAutomatically(item: Email): void {
  const account =
    googleAccounts().find(({ id }) => id === item.accountId) ?? accountAt(item.to[0]?.email ?? '');
  const actor = item.actorId ? getActor(item.actorId) : undefined;
  if (!account || !actor || item.folder !== 'inbox' || isAutomatic(item)) return;
  const { vacation } = prefsOf(account.id);
  const now = clock.now();
  if (!vacation.on || now < vacation.from || (vacation.until && now > vacation.until)) return;
  if (vacation.contactsOnly && actor.relation.familiarity < 8) return;
  // At most once every four days per sender, like the real one.
  const key = `vacation:${account.id}:${item.from.email.toLowerCase()}`;
  if (now - (gmail.get().acknowledged[key] ?? 0) < 4 * DAY) return;
  gmail.set((s) => void (s.acknowledged[key] = now));
  noteAbout(
    actor.id,
    `Got the player's automatic out-of-office mail: "${`${vacation.subject} ${vacation.body}`.trim().slice(0, 240)}"`,
    0,
    0
  );
}

/* --------------------------------------------------------- abuse -------------------------------------------------- */

export const COLD_LIMIT = 100;
/** Hundreds of mails a day to people who never asked for them cost the account its right to send for a while. */
function policeSending(item: Email): void {
  const account = googleAccounts().find(({ id }) => id === item.accountId) ?? accountAt(item.from.email);
  if (!account || account.restriction) return;
  const now = clock.now();
  const items = mail.get().items;
  const heardFrom = new Set(
    items
      .filter((m) => m.provenance !== 'player' && m.from.email !== DAEMON.email)
      .map((m) => m.from.email.toLowerCase())
  );
  const cold = new Set(
    items
      .filter((m) => isSent(m) && now - m.at < DAY && sameMailbox(m.from.email, item.from.email))
      .flatMap((m) => recipientsOf(m).map(({ email }) => email.toLowerCase()))
      .filter((email) => !heardFrom.has(email))
  );
  if (cold.size < (gmail.get().bulkAllowed[account.id] ?? COLD_LIMIT)) return;
  const recent = gmail.get().sendingLimits.filter((at) => now - at < 30 * DAY);
  gmail.set((s) => void (s.sendingLimits = [...recent, now]));
  const again = recent.length >= 2;
  restrictAccount(account.id, {
    kind: again ? 'suspended' : 'limited',
    reason: again
      ? 'This account was repeatedly used to send unwanted bulk email, which violates the Gmail Program Policies.'
      : `We detected ${cold.size} messages within 24 hours to people who had no previous contact with this account. Sending is paused for 24 hours.`,
    until: again ? undefined : now + DAY,
    label: 'Google',
    contact: APPEALS
  });
}
export const startCorrespondence = (): Unsubscribe[] => [
  bus.on('mail.sent', onSent),
  bus.on('mail.received', answerAutomatically),
  bus.on('agreement.changed', ({ agreement, event }) => {
    // The talks about a purchase have their own desk, which reads the paper and writes the answer.
    if (event === 'signed' && !agreement.handshake && agreement.owner !== 'market') signedBack(agreement);
  })
];
