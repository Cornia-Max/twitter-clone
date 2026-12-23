import { brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { cancelTask, onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { rng } from '@/kernel/rng';
import { getActor } from '../actors';
import { inHomeTime } from '../brief';
import { mail } from '../comms';
import { currentCompany } from '../company';
import { inDispute } from '../dispute';
import { usd } from '../money';
import { inTalks, talkWith, TOGETHER } from '../partners';
import { playerName } from '../player';
import { grantPowers } from '../powers';
import { isPress } from '../press-house';
import { hurried } from '../pace';
import { readFiles } from '../papers/read';
import { changeFile, customers, fileOf, isApproved } from './files';
import { watchMachines } from './handover';
import { workWith } from './hook';
import { playerSites } from './look';
import { findAccount, hasOwnPapers, productOf } from './registry';
import { keepPrices } from './plans';
import { ownForm } from './rules';
import { checkFiles } from '../papers/read';
import { matchPayment, paysItself, settle, tellDesk, writeTo } from './settle';
import { decide, describeFile, matterOf, toldFrom } from './work';
import type { Actor, Channel, ConverseRequest, TranscriptLine } from '@/contracts/actors';
import type { Email } from '@/contracts/comms';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Power } from '../powers';
import type { Decision, Matter } from './work';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Conversations from before there were records: whoever is written with looks up what was said. */
    'account.readin': { actorId: Id };
  }
}

/** Where somebody has the time and the screen to look at a record before they answer. */
const WRITTEN: Channel[] = ['email', 'support_chat', 'sms', 'x_dm', 'linkedin', 'discord_dm'];
/** Outside of mail and support most messages are no business. What sounds like it is worth a look. */
const BUSINESS =
  /\b(account|customer|order|quote|price|pricing|invoice|bill|billing|pay(ment|out)?|deposit|refund|credits?|limits?|quota|raise|increase|upgrade|approv\w*|verif\w*|review|appl(y|ied|ication)|business|company|enterprise|reserv\w*|book(ing)?|contract|lease|rent|capacity|cluster|gpus?|grant|badge|papers?|documents?|certificate|suspend\w*|froze\w*|unlock|close)\b/i;

const SUBSCRIBES = /\b(?:subscri\w+|invoices?|billing|refund|my account|advertis\w+|licen[sc]\w+)\b/i;

const isOffice = (actor: Actor | undefined): actor is Actor => actor?.kind === 'org' && actor.simulatable;

const applyKey = (actorId: Id): string => `apply:${actorId}`;

/** What was decided takes effect now, because the answer that says so arrives now. */
export async function applyDecided(actorId: Id | undefined, at: Ms = clock.now()): Promise<void> {
  const task = pendingTasks('account.apply').find(({ key }) => !!actorId && key === applyKey(actorId));
  if (!task) return;
  cancelTask(task.id);
  await settle(task.payload.actorId, task.payload.decision, at);
}

/**
 * Something new came in while an answer was still waiting to go out: nobody sends the old one after that. What it said
 * is thought about again together with the new.
 */
function takeBack(actorId: Id): string {
  const letter = pendingTasks('gmail.reply').find(({ payload }) => payload.actorId === actorId);
  const decided = pendingTasks('account.apply').find(({ key }) => key === applyKey(actorId));
  if (!letter || !decided) return '';
  cancelTask(letter.id);
  cancelTask(decided.id);
  return `\nYou were about to answer their last mail, but nothing was sent and nothing of it holds yet. The draft was: "${letter.payload.text.slice(0, 1200)}" Decide everything together now; the letter answers that mail too.`;
}

/* -------------------------------------------- before somebody there answers --------------------------------------- */

const touches = (decision: Decision, listed: boolean): boolean =>
  listed ||
  decision.ask.length +
    decision.checks.length +
    decision.terms.length +
    decision.invoices.length +
    decision.bookings.length +
    decision.changes.length +
    decision.promises.length >
    0 ||
  decision.status !== 'unchanged';

const MACHINES = /\b(gpus?|clusters?|reserv\w*|capacity|nodes?|[abh]\d{3}s?|gb\d{3})\b/i;
/**
 * Talks about working together end in one contract that holds everything both sides pay and do. A record with a list,
 * invoices and a review beside it would settle the same thing a second time, and differently.
 */
const endsInContract = (actor: Actor, last?: string): boolean =>
  (inTalks(actor.id) ||
    // Talks that had ended begin anew with this message.
    (!!last && TOGETHER.test(last) && (!!talkWith(actor.id) || !fileOf(actor.id)?.requirements.length))) &&
  !(hasOwnPapers(actor) && (last === undefined || MACHINES.test(last)));

async function work(actor: Actor, request: ConverseRequest, lane: Parameters<typeof decide>[2]) {
  if (!isOffice(actor) || !WRITTEN.includes(request.channel)) return undefined;
  const last = request.transcript.findLast(({ from }) => from === 'player')?.text ?? '';
  if (!fileOf(actor.id) && request.channel !== 'email' && !BUSINESS.test(last)) return undefined;
  // Who brings a newspaper something writes to its newsroom. Only its subscribers are customers.
  if (isPress(actor) && !fileOf(actor.id) && !SUBSCRIBES.test(last)) return undefined;
  if (endsInContract(actor, last)) return undefined;
  if (inDispute(actor.id, request.transcript.map(({ text }) => text).join('\n'))) return undefined;
  // A second message before the first was answered: whoever reads it knows what they had already decided.
  await applyDecided(actor.id);
  const said = request.transcript.map(({ text }) => text).join('\n');
  const matter = matterOf(actor, said, request.abilities?.length ? request.abilities : undefined);
  let decision: Decision | undefined;
  try {
    decision = await decide(matter, { transcript: request.transcript, situation: request.situation }, lane);
  } catch (error) {
    if (error instanceof BrainError && error.problem === 'refused') return undefined;
    throw error;
  }
  if (!decision) return undefined;
  const offered = new Set((request.abilities ?? []).map(({ id }) => id));
  const theirs = decision.changes.filter(({ abilityId }) => offered.has(abilityId));
  const own = { ...decision, changes: decision.changes.filter(({ abilityId }) => !offered.has(abilityId)) };
  const file = fileOf(actor.id);
  return {
    block: toldFrom(decision, matter, file),
    actions: theirs,
    engaged: touches(decision, !!file?.requirements.length),
    taken: (id: string) =>
      id === POWER || id === 'ring_player' || offered.has(id) || !!matter.product?.instead?.includes(id),
    settle: (delayMs: Ms) =>
      void schedule(
        'account.apply',
        { actorId: actor.id, decision: own },
        // A mail may wait for the office to open; whoever delivers it calls `applyDecided`.
        { in: request.channel === 'email' ? delayMs + 5 * DAY : delayMs, key: applyKey(actor.id) }
      )
  };
}

/* ------------------------------------------------- when nobody wrote ---------------------------------------------- */

/** The last lines between the player and them, by mail. */
async function mailsBetween(
  actorId: Id,
  most = 10
): Promise<{ transcript: TranscriptLine[]; checked: string }> {
  const theirs = mail.get().items.filter((m) => m.folder !== 'drafts' && !m.sendAt);
  const threads = new Set(theirs.filter((m) => m.actorId === actorId).map(({ threadId }) => threadId));
  const lines = theirs
    .filter((m) => threads.has(m.threadId))
    .sort((a, b) => a.at - b.at)
    .slice(-most);
  const transcript = await Promise.all(lines.map(lineOf));
  const papers = lines
    .filter(({ provenance }) => provenance === 'player')
    .flatMap(({ attachments }) => attachments ?? []);
  const checked = papers.length ? await checkFiles(papers.slice(-12)).catch(() => '') : '';
  return { transcript, checked };
}
const lineOf = async (m: Email): Promise<TranscriptLine> => {
  const mine = m.provenance === 'player';
  const files = m.attachments ?? [];
  const read = mine && files.length ? await readFiles(files, { each: 1300, all: 9000 }) : '';
  return {
    from: mine ? 'player' : 'actor',
    text: `Subject: ${m.subject}\n${m.text.split(/\n\s*(?:On .{5,120} wrote:|>)/)[0].slice(0, 2500)}${read ? `\n${read}` : ''}`,
    at: m.at
  };
};

interface Look {
  at: Ms;
  silent?: boolean;
  /** The player waits for a word about it. */
  expected?: boolean;
  only?: (matter: Matter) => Matter;
}
const looking = new Map<Id, Promise<unknown>>();
/** One after the other: two letters written side by side say two different things. */
async function lookAgain(actorId: Id, happened: string, how: Look): Promise<{ retryIn: Ms } | void> {
  const before = looking.get(actorId);
  // An answer that never comes keeps the next one waiting for two minutes, not for ever.
  const patience = new Promise((resolve) => setTimeout(resolve, 2 * MINUTE));
  const mine = (before ? Promise.race([before, patience]) : Promise.resolve())
    .catch(() => undefined)
    .then(() => lookNow(actorId, happened, how));
  looking.set(actorId, mine);
  try {
    return await mine;
  } finally {
    if (looking.get(actorId) === mine) looking.delete(actorId);
  }
}

/** What they have just written is not contradicted, and not said twice. */
function justWrote(actorId: Id): string {
  const last = mail
    .get()
    .items.filter((m) => m.actorId === actorId && m.provenance !== 'player' && m.folder !== 'drafts')
    .reduce<Email | undefined>((a, b) => (a && a.at > b.at ? a : b), undefined);
  return last && !last.brand && clock.now() - last.at < 3 * HOUR
    ? 'You wrote to them only a short while ago: the last mail above. Another letter only if there is something in it that this one does not say; otherwise letter is null. Never the opposite of it.'
    : '';
}

async function lookNow(
  actorId: Id,
  happened: string,
  { at, silent, expected, only }: Look
): Promise<{ retryIn: Ms } | void> {
  const actor = getActor(actorId);
  if (!isOffice(actor)) return;
  if (!brainAvailable('react')) return { retryIn: 2 * MINUTE };
  try {
    const { transcript, checked } = await mailsBetween(actorId);
    const matter = matterOf(actor, transcript.map(({ text }) => text).join('\n'));
    const decision = await decide(
      only?.(matter) ?? matter,
      {
        transcript,
        happened: [happened, checked, !silent && justWrote(actorId)].filter(Boolean).join('\n'),
        letter: !silent,
        expected: expected && !silent
      },
      'react'
    );
    if (!decision) return;
    const when = Math.max(at, clock.now() - HOUR);
    // What is promised for right now in the same breath as a letter is that letter: it must not come a second time.
    if (decision.letter?.text.trim())
      decision.promises = decision.promises.filter(({ days }) => days >= 0.25);
    await settle(actorId, decision, when);
    if (decision.letter?.text.trim())
      writeTo(actor, { subject: decision.letter.subject, text: decision.letter.text.trim(), at: when });
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    return error.problem === 'refused' ? undefined : { retryIn: 2 * MINUTE };
  }
}

/** A review that could not be decided for lack of an answer must not stay open for ever. */
async function review(actorId: Id, at: Ms): Promise<{ retryIn: Ms } | void> {
  const file = fileOf(actorId);
  if (file?.status !== 'review') return;
  const again = await lookAgain(
    actorId,
    'The time for the review is over and everything that arrived was looked at. Decide now: status approved or declined, with the reason, and everything that follows from it.',
    { at }
  );
  if (again) return again;
  if (fileOf(actorId)?.status === 'review') return { retryIn: DAY };
}

/** What was promised comes on its day; with quick replies as soon as it can be done. */
async function keep(actorId: Id, promiseId: Id, at: Ms): Promise<{ retryIn: Ms } | void> {
  const promise = fileOf(actorId)?.promises.find(({ id }) => id === promiseId);
  if (promise?.status !== 'open') return;
  const early = promise.dueAt - clock.now() > HOUR;
  const wrote = (): number => mail.get().items.filter((m) => m.actorId === actorId).length;
  const before = wrote();
  const again = await lookAgain(
    actorId,
    early
      ? `Your organisation promised the customer: "${promise.text}", by ${inHomeTime(promise.dueAt, { weekday: 'long', month: 'long', day: 'numeric' })}. You have time for it now. If it can be done with what is there, do it now and write to them. If it waits for something that has not come (papers, an answer, a payment, a day), nothing happens yet: change nothing, promise nothing, letter is null.`
      : `Your organisation promised the customer: "${promise.text}". It is due now. Do it, or tell them plainly that it will not happen and why. If it was to follow something that never came from them, there is nothing to say: letter is null. Do not promise it again. A price, a quote or a total is worked out now from what your organisation really charges, with the figures in the letter: "not finished yet" is no answer on the day you named yourself.`,
    { at }
  );
  if (again) return again;
  if (
    early &&
    wrote() === before &&
    fileOf(actorId)?.promises.find(({ id }) => id === promiseId)?.status === 'open'
  )
    return void schedule(
      'account.promise.day',
      { actorId, promiseId },
      { at: promise.dueAt, key: `promise:${promiseId}` }
    );
  changeFile(actorId, (file) => {
    for (const one of file.promises) if (one.id === promiseId && one.status === 'open') one.status = 'done';
  });
}

/* ----------------------------------------------- what they notice themselves -------------------------------------- */

const wantsSite = (): Id[] =>
  Object.values(customers.get().files)
    .filter(
      ({ status, requirements }) =>
        ['open', 'review'].includes(status) &&
        requirements.some(({ kind, state }) => kind === 'website' && state !== 'accepted')
    )
    .map(({ actorId }) => actorId);

function siteSeen(host: string, how: string): void {
  for (const actorId of wantsSite()) {
    const r = rng(`site:${actorId}:${host}:${Math.floor(clock.now() / DAY)}`);
    tellDesk(
      actorId,
      `${how}: https://${host}. You still wanted to see the website, so you opened it.`,
      hurried() ? 10 * SECOND : r.int(20, 240) * MINUTE
    );
  }
}

/* -------------------------------------------------- in every other talk ------------------------------------------- */

const POWER = 'customer_account';

/** By themselves they only turn to somebody who is with them: an account there, a mail from them, something agreed. */
function withThem(actor: Actor): boolean {
  const file = fileOf(actor.id);
  if (
    file &&
    (isApproved(file) ||
      file.terms.length + file.invoices.length + file.bookings.length > 0 ||
      file.log.some(({ by }) => by === 'player'))
  )
    return true;
  const product = productOf(actor);
  const company = currentCompany();
  const names = [company?.name, company?.domain, playerName()].filter((x): x is string => !!x);
  if (product && findAccount(product, names)) return true;
  const { items } = mail.get();
  const threads = new Set(
    items.filter(({ actorId }) => actorId === actor.id).map(({ threadId }) => threadId)
  );
  return items.some(({ provenance, threadId }) => provenance === 'player' && threads.has(threadId));
}

function deskPowers(actor: Actor): Power[] {
  if (!isOffice(actor) || endsInContract(actor)) return [];
  const file = fileOf(actor.id);
  const record = file
    ? ` The record now: ${describeFile(file).replace(/\s+/g, ' ').slice(0, 900)}`
    : ' There is no record yet.';
  const occasions = withThem(actor) ? (['talk', 'alone'] as const) : (['talk'] as const);
  return occasions.map((when) => ({
    id: when === 'talk' ? POWER : `${POWER}_alone`,
    when,
    what: `change what your organisation keeps about the player as a customer or applicant, and what holds for them in the product: approve or decline them, a limit, a price, credit, an invoice, a booking, a notice, what is still needed.${record} Only for what you really decided or settled${when === 'alone' ? ', and only with a real reason: they grew, launched, stopped paying or misuse it' : ''}. text: what is to be changed, with every number and the reason.`,
    weight: 0.3,
    allow: ({ text }) => ((text?.trim().length ?? 0) > 8 ? true : 'say what is to be changed'),
    run: ({ text = '' }) => {
      tellDesk(
        actor.id,
        `${when === 'talk' ? 'In a conversation with the customer this was settled' : 'Somebody responsible decided this'}: ${text}. Put it into effect.`,
        5 * SECOND,
        // Whoever just talked to them has said it already.
        when === 'talk'
      );
      return '';
    }
  }));
}

/* ------------------------------------------------------- old threads ----------------------------------------------- */

/** The player was already writing with companies before there were records. Four of them are read in, once. */
function readIn(): void {
  if (customers.get().readIn) return;
  customers.set((s) => void (s.readIn = true));
  const seen = new Set<Id>();
  for (const m of [...mail.get().items].sort((a, b) => b.at - a.at)) {
    if (seen.size >= 4 || clock.now() - m.at > 45 * DAY) break;
    if (!m.actorId || seen.has(m.actorId) || fileOf(m.actorId) || inTalks(m.actorId)) continue;
    if (!isOffice(getActor(m.actorId))) continue;
    const thread = mail.get().items.filter((one) => one.threadId === m.threadId);
    if (!thread.some(({ provenance }) => provenance === 'player')) continue;
    if (!BUSINESS.test(thread.map(({ text }) => text).join(' '))) continue;
    seen.add(m.actorId);
    schedule(
      'account.readin',
      { actorId: m.actorId },
      { in: (10 + 15 * seen.size) * SECOND, key: `readin:${m.actorId}` }
    );
  }
}

const READ_IN =
  'The record is only being opened now. Fill it from the conversation, exactly as far as things have really got there: what it is about, every single thing your side has asked for (in that order), what has arrived, what was agreed. Nothing new is decided, granted, asked for or billed; the customer notices nothing.';

/* ------------------------------------------------------------------------------------------------------------------- */

export function startAccountDesk(): Unsubscribe {
  const stops: Unsubscribe[] = [
    workWith(work),
    ...watchMachines(),
    keepPrices(),
    grantPowers('account-desk', deskPowers),
    onTask('account.apply', ({ actorId, decision }, { at }) =>
      settle(actorId, decision, Math.min(clock.now(), Math.max(at, clock.now() - HOUR)))
    ),
    onTask('account.review', ({ actorId }, { at }) => review(actorId, at)),
    onTask('account.event', async ({ actorId, happened, silent, expected }, { at }) => {
      const all = `${happened}${silent || !brainAvailable('react') ? '' : takeBack(actorId)}`;
      const again = await lookAgain(actorId, all, { at, silent, expected });
      if (again)
        schedule('account.event', { actorId, happened: all, silent, expected }, { in: again.retryIn });
    }),
    onTask('account.promise', async ({ actorId, promiseId }, { at }) => keep(actorId, promiseId, at)),
    onTask('account.promise.day', async ({ actorId, promiseId }, { at }) => keep(actorId, promiseId, at)),
    onTask('account.overdue', ({ actorId, invoiceId, reminded }, { at }) => {
      const invoice = fileOf(actorId)?.invoices.find(({ id }) => id === invoiceId);
      // What an app bills has its own reminders and consequences there.
      if (invoice?.status !== 'open' || paysItself(actorId, invoiceId) || invoice.ref) return;
      const what = `${invoice.number} (${usd(invoice.amountCents)}, ${invoice.text}) has not been paid`;
      if (!reminded)
        schedule(
          'account.overdue',
          { actorId, invoiceId, reminded: true },
          { at: at + 7 * DAY, key: `overdue:${invoiceId}` }
        );
      tellDesk(
        actorId,
        reminded
          ? `${what}, a week after the reminder. Decide what follows by your terms.`
          : `${what} and was due today. Remind them.`,
        5 * SECOND
      );
    }),
    onTask('account.readin', ({ actorId }, { at }) =>
      fileOf(actorId)
        ? undefined
        : lookAgain(actorId, READ_IN, {
            at,
            silent: true,
            only: (matter) => ({ ...matter, possible: [] })
          })
    ),
    bus.on('site.deployed', ({ project, deployment }) => {
      if (deployment.target === 'preview') return;
      const host = playerSites().find(
        (one) => one === project.defaultHost || project.domains.some(({ name }) => name === one)
      );
      if (host) siteSeen(host, 'The customer has just put their website online');
    }),
    bus.on('x.posted', ({ text }) => {
      const host = playerSites().find((one) => text.toLowerCase().includes(one));
      if (host) siteSeen(host, 'The customer posted a link to their website on X');
    }),
    bus.on('agreement.changed', ({ agreement, event }) => {
      const file =
        event === 'signed' && agreement.owner === 'deals' ? fileOf(agreement.counterpartyId) : undefined;
      const actor = file && getActor(file.actorId);
      if (!actor || isApproved(file) || endsInContract(actor)) return;
      changeFile(file.actorId, (f) => {
        for (const one of f.requirements)
          if (ownForm(one) && one.state !== 'accepted')
            Object.assign(one, { state: 'accepted', from: 'signed through DocuSign', at: clock.now() });
      });
      tellDesk(
        file.actorId,
        `"${agreement.title}" was signed by both sides through DocuSign. Go on from there: decide, and send the invoice if they pay first.`
      );
    }),
    bus.on('money.txn', ({ id, amountCents, memo, cardId, ref }) => {
      if (amountCents < 0 && memo && !cardId && !ref?.startsWith('invoice:'))
        matchPayment(memo, -amountCents, Object.values(customers.get().files), id);
    })
  ];
  const timer = setTimeout(readIn, 8 * SECOND);
  return () => {
    clearTimeout(timer);
    for (const stop of stops) stop();
  };
}
