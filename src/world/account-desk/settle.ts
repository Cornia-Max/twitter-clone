import { clock, DAY, SECOND } from '@/kernel/clock';
import { bus } from '@/kernel/bus';
import { newId } from '@/kernel/ids';
import { cancelTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { liftRestriction, restrictAccount } from '../accounts';
import { getActor } from '../actors';
import { inHomeTime } from '../brief';
import { deliverEmail, mail, notify } from '../comms';
import { record } from '../journal';
import { charge, refund, usd } from '../money';
import { currentCompany } from '../company';
import { playerName } from '../player';
import { planWith } from '../ringing';
import { changeFile, clip, complete, fileOf, homeOf, isDecided, matterTitle, openFile } from './files';
import { within } from './rules';
import { inDays, matterOf, requirementAt } from './work';
import type { CustomerFile, CustomerInvoice } from '@/contracts/account-desk';
import type { Actor } from '@/contracts/actors';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Decision } from './work';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** What was decided at the desk takes effect. */
    'account.apply': { actorId: Id; decision: Decision };
    /** The time a review was said to take is over. */
    'account.review': { actorId: Id };
    /** Something happened that whoever looks after the customer has to look at. `silent`: they do not write about it. */
    'account.event': { actorId: Id; happened: string; silent?: boolean; expected?: boolean };
    'account.promise': { actorId: Id; promiseId: Id };
    /** The same on its day, when quick replies could not bring it forward: it waits for something. */
    'account.promise.day': { actorId: Id; promiseId: Id };
    'account.overdue': { actorId: Id; invoiceId: Id; reminded: boolean };
  }
}

const day = (at: Ms): string => inHomeTime(at, { dateStyle: 'long' });

/** Where the two of them write to each other. */
function threadWith(actor: Actor): {
  threadId?: Id;
  subject?: string;
  from?: { name: string; email: string };
} {
  const { items } = mail.get();
  const theirs = items
    .filter((m) => m.actorId === actor.id && m.folder !== 'drafts' && m.brand !== 'docusign')
    .sort((a, b) => b.at - a.at);
  // The conversation is where both have written, not the last invoice.
  const last =
    theirs.find(({ threadId }) =>
      items.some((m) => m.threadId === threadId && m.provenance === 'player' && m.folder !== 'drafts')
    ) ?? theirs[0];
  return last ? { threadId: last.threadId, subject: last.subject, from: last.from } : {};
}

/** A mail of theirs that nobody asked for: into the conversation there is, or a new one. */
export function writeTo(
  actor: Actor,
  { subject, text, own, at }: { subject: string; text: string; own?: boolean; at: Ms }
): void {
  const thread = own ? {} : threadWith(actor);
  const sender = threadWith(actor).from;
  const domain = homeOf(actor) ?? 'example.com';
  deliverEmail({
    from: sender ?? {
      name: actor.name,
      email: actor.handles.email?.includes('@') ? actor.handles.email : `accounts@${domain}`
    },
    actorId: actor.id,
    subject: thread.subject ? `Re: ${thread.subject.replace(/^(re|fwd?):\s*/i, '')}` : subject,
    text,
    threadId: thread.threadId,
    category: 'primary',
    important: true,
    ...(own && { automatic: true as const }),
    provenance: actor.real ? 'simulated' : 'fictional',
    at
  });
}

/**
 * Opens a new event for whoever looks after the player there. Several within a moment are looked at together.
 * `expected`: the player did something and waits for a word about it.
 */
export function tellDesk(
  actorId: Id,
  happened: string,
  inMs: Ms = 20 * SECOND,
  silent = false,
  expected = false
): void {
  const key = `event:${actorId}`;
  const before = pendingTasks('account.event').find((task) => task.key === key)?.payload;
  schedule(
    'account.event',
    {
      actorId,
      happened: [before?.happened, happened].filter(Boolean).join('\n').slice(-12_000),
      silent: silent && (before?.silent ?? true),
      expected: expected || !!before?.expected
    },
    { in: inMs, key }
  );
}

export function issueInvoice(
  actorId: Id,
  input: Pick<CustomerInvoice, 'kind' | 'text' | 'amountCents'> & { dueAt: Ms; ref?: string; at?: Ms }
): CustomerInvoice | undefined {
  const { at = clock.now(), ...rest } = input;
  const file = fileOf(actorId);
  const actor = getActor(actorId);
  if (!file || !actor) return undefined;
  // The same bill is not written twice, whoever thinks of it first.
  const twin = file.invoices.find(
    (one) =>
      one.status === 'open' &&
      one.amountCents === rest.amountCents &&
      one.kind === rest.kind &&
      (!rest.ref || !one.ref || one.ref === rest.ref)
  );
  if (twin) {
    // Whoever at the desk wrote it first did not know which order of the app it belongs to.
    if (rest.ref && !twin.ref)
      changeFile(actorId, (f) => void (f.invoices.find(({ id }) => id === twin.id)!.ref = rest.ref));
    return fileOf(actorId)?.invoices.find(({ id }) => id === twin.id);
  }
  const invoice: CustomerInvoice = {
    ...rest,
    id: newId('inv'),
    number: `${file.number.replace('-', '')}-${String(file.invoices.length + 1).padStart(3, '0')}`,
    issuedAt: at,
    status: 'open'
  };
  changeFile(actorId, (f) => void f.invoices.push(invoice), 'changed', at);
  schedule(
    'account.overdue',
    { actorId, invoiceId: invoice.id, reminded: false },
    { at: invoice.dueAt, key: `overdue:${invoice.id}` }
  );
  const { place } = matterOf(actor);
  writeTo(actor, {
    own: true,
    at,
    subject: `${invoice.kind === 'deposit' ? 'Deposit invoice' : 'Invoice'} ${invoice.number} from ${actor.name}`,
    text: [
      `${invoice.kind === 'deposit' ? 'Deposit invoice' : 'Invoice'} ${invoice.number}`,
      `For: ${file.holder} (customer ${file.number})`,
      invoice.text,
      `Amount due: ${usd(invoice.amountCents)}\nDue by: ${day(invoice.dueAt)}`,
      place
        ? `Pay by card or bank transfer: ${place.url}`
        : `Pay by bank transfer with the invoice number as the reference.`,
      actor.name
    ].join('\n\n')
  });
  return invoice;
}

/** The player pays. Card, bank account or balance: whatever `charge` can take it from. */
export function payInvoice(
  actorId: Id,
  invoiceId: Id,
  source: PaySource
): { ok: true } | { ok: false; message: string } {
  const invoice = fileOf(actorId)?.invoices.find(({ id }) => id === invoiceId);
  const actor = getActor(actorId);
  if (!invoice || !actor || invoice.status !== 'open')
    return { ok: false, message: 'This invoice is settled.' };
  const paid = charge({
    source,
    amountCents: invoice.amountCents,
    merchant: actor.name,
    memo: `${invoice.number} ${invoice.text}`.slice(0, 120),
    category: 'other',
    ref: `invoice:${invoice.id}`
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  settleInvoice(actorId, invoiceId, paid.txn.id);
  return { ok: true };
}

/** The money is there, whichever way it came. */
export function settleInvoice(actorId: Id, invoiceId: Id, txnId?: Id, at: Ms = clock.now()): void {
  const before = fileOf(actorId)?.invoices.find(({ id }) => id === invoiceId);
  if (before?.status !== 'open') return;
  cancelTask(`overdue:${invoiceId}`);
  const file = changeFile(
    actorId,
    (f) => {
      const invoice = f.invoices.find(({ id }) => id === invoiceId)!;
      Object.assign(invoice, { status: 'paid', paidAt: at, txnId });
      for (const one of f.requirements)
        if (one.kind === 'money' && one.state !== 'accepted')
          Object.assign(one, { state: 'accepted', from: `${usd(invoice.amountCents)} paid`, at });
      f.log.push({ at, by: 'player', text: `Paid ${invoice.number}: ${usd(invoice.amountCents)}` });
    },
    'changed',
    at
  )!;
  const invoice = file.invoices.find(({ id }) => id === invoiceId)!;
  bus.emit('customer.paid', { file, invoice });
  // Where an app goes on by itself nobody has to think about it.
  if (!invoice.ref)
    tellDesk(
      actorId,
      `The customer paid ${invoice.number} (${invoice.kind}, ${usd(invoice.amountCents)}, ${invoice.text}).`
    );
}

/** Bank transfers that name the number of an invoice find it by themselves. */
export function matchPayment(memo: string, amountCents: Cents, files: CustomerFile[], txnId: Id): void {
  for (const file of files)
    for (const invoice of file.invoices)
      if (
        invoice.status === 'open' &&
        amountCents >= invoice.amountCents &&
        memo.toLowerCase().includes(invoice.number.toLowerCase())
      )
        return settleInvoice(file.actorId, invoice.id, txnId);
}

/** The day it is due, from where the player said. False when it is not switched on or the money is not there. */
export function paysItself(actorId: Id, invoiceId: Id): boolean {
  const file = fileOf(actorId);
  const invoice = file?.invoices.find(({ id }) => id === invoiceId);
  const actor = getActor(actorId);
  if (!file?.autopay || invoice?.status !== 'open' || invoice.kind !== 'invoice' || !actor) return false;
  const paid = payInvoice(actorId, invoiceId, file.autopay);
  const { place, product } = matterOf(actor);
  notify({
    appId: product?.place?.appId ?? 'chrome',
    path: product?.place?.path ?? place?.url,
    title: actor.name,
    body: paid.ok
      ? `${usd(invoice.amountCents)} paid by AutoPay`
      : `AutoPay could not pay ${usd(invoice.amountCents)}: ${paid.message}`,
    group: `customer:${actorId}`
  });
  return paid.ok;
}

const figures = (text: string): string[] => text.match(/\d[\d,.]*\d|\d/g) ?? [];
const wordsOf = (label: string): string[] => label.toLowerCase().match(/[\p{L}\d]+/gu) ?? [];
/** "Quoted rate: $3.40" and later "Rate: $3.40": the same line, said more shortly. "Rate limit" is another one. */
export function sameTerm(
  old: { label: string; value: string },
  fresh: { label: string; value: string }
): boolean {
  const [a, b] = [wordsOf(old.label), wordsOf(fresh.label)];
  if (a.join(' ') === b.join(' ')) return true;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  const numbers = figures(fresh.value);
  return (
    short.every((word) => long.includes(word)) &&
    figures(old.value).some((figure) => numbers.includes(figure))
  );
}

const USUAL_REVIEW_DAYS = 3;
/** "You hear from us within three days": kept by the decision itself. */
const ABOUT_DECISION = /decid|decision|review|check|verif|answer|reply/i;

/** Puts a decision into effect: in the record, in the app, in mails of the system. `mine` are abilities to run here. */
export async function settle(actorId: Id, raw: Decision, at: Ms, run = true): Promise<void> {
  const actor = getActor(actorId);
  if (!actor || (!raw.concerns && !raw.changes.length && !fileOf(actorId))) return;
  let before = openFile(actorId, raw.subject?.trim() || 'Your request', at);
  // What was settled stays on file; the new matter has a list, a review and an answer of its own.
  if (raw.newMatter && isDecided(before))
    before = changeFile(
      actorId,
      (f) => {
        const { subject, status, requirements } = f;
        f.earlier = [...(f.earlier ?? []), { subject, status, requirements, at: f.decidedAt ?? at }];
        if (status === 'approved') f.approvedAt ??= f.decidedAt ?? at;
        Object.assign(f, { requirements: [], status: 'open' });
        delete f.listedAt;
        delete f.review;
        delete f.reason;
      },
      'changed',
      at
    )!;
  const decision = within(raw, before);
  const matter = matterOf(actor);
  const told = decision.ask.length > 0 || before.requirements.length > 0;

  const file = changeFile(
    actorId,
    (f) => {
      // A bill belongs to the matter and is not what it is about.
      const ofBill = f.invoices.some(({ number }) => decision.subject?.includes(number));
      if (decision.subject?.trim() && !(f.subject && (ofBill || isMailLine(actorId, decision.subject))))
        f.subject = matterTitle(decision.subject);
      const company = currentCompany();
      if (decision.holder === 'company' && company) f.holder = company.legalName || company.name;
      else if (decision.holder === 'person') f.holder = playerName();
      if (decision.contact?.name.trim() && !f.contact)
        f.contact = {
          name: decision.contact.name.trim().split(/\s+/)[0].slice(0, 30),
          role: decision.contact.role.trim().slice(0, 60)
        };
      for (const { text, kind } of decision.ask)
        f.requirements.push({
          id: newId('req'),
          text: clip(text, 100),
          // A letter about money is a paper; only an amount that is to be paid counts as money.
          kind: kind === 'money' && /proof|letter|statement|reference/i.test(text) ? 'paper' : kind,
          state: 'missing'
        });
      if (told) f.listedAt ??= at;
      for (const { n, state, why } of decision.checks) {
        const one = requirementAt(f, n);
        // Money counts when it is there, not when somebody says so.
        if (!one || (one.kind === 'money' && one.state !== 'accepted')) continue;
        const known = one.state === state;
        Object.assign(one, { state, at: known ? one.at : at, why: (why && clip(why, 220)) || one.why });
        if (known) continue;
        one.from ??= one.kind === 'website' ? 'opened by them' : 'by mail';
        f.log.push({
          at,
          by: 'them',
          text: clip(`${one.text}: ${state}${why ? `, ${why}` : ''}`, 300)
        });
      }
      for (const { label, value, days } of decision.terms) {
        const term = {
          label: label.trim().slice(0, 60),
          value: clip(value, 140),
          at,
          // "Net 30" says when a bill is due, not that the term ends in 30 days. "Six months from January" is no
          // six months from today either: a line that is itself a stretch of time has its days in its words.
          ...(days &&
            days > 0 &&
            !/^(?:(?:contract |lease )?(?:term|length|duration|period)|start\w*(?: date)?|from|begins?)$/i.test(
              label.trim()
            ) &&
            !new RegExp(`\\bnet[ -]?${days}\\b`, 'i').test(value) && { until: inDays(days, at) })
        };
        f.terms = [...f.terms.filter((one) => !sameTerm(one, term)), term];
        f.log.push({ at, by: 'them', text: `${term.label}: ${term.value}` });
      }
      for (const { what, fromDays, forDays } of decision.bookings) {
        const from = inDays(Math.max(0, fromDays), at);
        // "Held pending review" and then the same for good: one thing is kept once.
        f.bookings = f.bookings.filter(
          (one) =>
            f.machines?.some(({ id }) => id === one.id) ||
            Math.abs(one.from - from) > 2 * DAY ||
            !figures(what).length ||
            figures(one.what)[0] !== figures(what)[0]
        );
        f.bookings.push({
          id: newId('book'),
          what: clip(what, 160),
          from,
          until: forDays ? inDays(Math.max(0, fromDays) + forDays, at) : undefined,
          status: 'confirmed'
        });
      }
      f.notices = decision.notice?.trim()
        ? [
            {
              id: newId('ntc'),
              at,
              text: clip(decision.notice, 240),
              tone: ['declined', 'frozen', 'closed'].includes(decision.status) ? 'warning' : 'info'
            }
          ]
        : [];
      const open = f.promises.filter(({ status }) => status === 'open');
      for (const n of decision.settled) if (open[n - 1]) open[n - 1].status = 'done';
      if (decision.status !== 'unchanged' && !(decision.status === 'open' && f.status === 'open')) {
        f.status = decision.status;
        f.reason = (decision.reason && clip(decision.reason, 300)) || undefined;
        if (decision.status === 'review')
          f.review = { startedAt: at, dueAt: inDays(decision.reviewDays ?? USUAL_REVIEW_DAYS, at) };
        if (['approved', 'declined', 'closed'].includes(decision.status)) {
          f.decidedAt = at;
          if (decision.status === 'approved') {
            f.approvedAt ??= at;
            // A yes without something means that it is not needed any more. Only money that is billed stays to be paid.
            const billed = decision.invoices.length > 0 || f.invoices.some((one) => one.status === 'open');
            f.requirements = f.requirements.filter(
              (one) => one.state !== 'missing' || (one.kind === 'money' && billed)
            );
            // An offer that was taken is no offer any more.
            f.terms = f.terms.filter(({ label, at: set }) => set === at || !/\bquot/i.test(label));
          }
          if (decision.status === 'closed') delete f.approvedAt;
          for (const one of f.promises)
            if (one.status === 'open' && ABOUT_DECISION.test(one.text)) one.status = 'done';
        }
        f.log.push({
          at,
          by: 'them',
          text: `${{ open: 'Reopened', review: 'In review', approved: 'Approved', declined: 'Declined', frozen: 'Frozen', closed: 'Closed' }[decision.status]}${f.reason ? `: ${f.reason}` : ''}`
        });
      }
    },
    ['approved', 'declined'].includes(decision.status) ? 'decided' : 'changed',
    at
  )!;

  for (const number of decision.refund) {
    const invoice = file.invoices.find((one) => one.number === number.trim() && one.status === 'paid');
    if (invoice?.txnId && refund(invoice.txnId))
      changeFile(actorId, (f) => {
        f.invoices.find(({ id }) => id === invoice.id)!.status = 'refunded';
      });
  }
  for (const { kind, text, usd: amount, dueDays } of decision.invoices)
    issueInvoice(actorId, {
      kind,
      text: clip(text, 200),
      amountCents: Math.round(amount * 100),
      dueAt: inDays(Math.min(90, Math.max(1, dueDays)), at),
      at
    });
  const calls = decision.changes.some(({ abilityId }) => abilityId === 'ring_player');
  const reviewed = file.status === 'review' || (file.status === 'open' && complete(file));
  for (const { text, days } of decision.promises) {
    // An agreed call has its own place: as a promise it would ring a second time.
    if (/\b(ring|call|phone)s?\b/i.test(text) && (calls || planWith(actorId))) continue;
    // A review ends in a decision by itself. Kept beside it, the same promise would decide a second time, and otherwise.
    if (reviewed && ABOUT_DECISION.test(text)) continue;
    const promise = {
      id: newId('prm'),
      text: clip(text, 240),
      dueAt: inDays(days, at),
      status: 'open' as const
    };
    changeFile(actorId, (f) => void f.promises.push(promise));
    schedule(
      'account.promise',
      { actorId, promiseId: promise.id },
      { at: promise.dueAt, key: `promise:${promise.id}` }
    );
  }

  if (run)
    for (const { abilityId, args } of decision.changes) {
      const ability = matterOf(actor).possible.find(({ id }) => id === abilityId);
      if (!ability || (ability.allow?.(args) ?? true) !== true) continue;
      const done = await ability.run(args);
      if (done)
        changeFile(actorId, (f) => {
          f.log.push({ at, by: 'them', text: clip(done, 300) });
          // The estimates from before say something else than the contract of the app.
          if (/contract/.test(abilityId) && matter.product?.instead?.includes('give_payment_details'))
            f.terms = [];
        });
    }

  const { account, product } = matter;
  if (product && account) {
    const contact = threadWith(actor).from?.email;
    if (decision.status === 'frozen' && !account.restriction)
      restrictAccount(account.id, {
        kind: 'suspended',
        reason: file.reason ?? 'Your account needs a review.',
        label: actor.name,
        contact,
        at
      });
    else if (['approved', 'open'].includes(decision.status) && account.restriction?.kind === 'suspended')
      liftRestriction(account.id);
  }
  watchReview(actorId, at);
  if (['approved', 'declined'].includes(decision.status)) {
    record({
      text: `${actor.name} ${decision.status} ${file.holder} as a customer (${file.subject})${file.reason ? `: ${file.reason}` : ''}`,
      who: [actorId],
      weight: 0.4,
      mine: true,
      at
    });
    if (product?.place)
      notify({
        appId: product.place.appId,
        title: actor.name,
        body: `${file.subject}: ${decision.status}`,
        path: product.place.path,
        group: `customer:${actorId}`,
        at
      });
  }
}

/** 'gpus', 'laptops': the line of a mail that the player wrote says less than the title there is. */
const isMailLine = (actorId: Id, title: string): boolean => {
  const plain = matterTitle(title).toLowerCase();
  return mail
    .get()
    .items.some(
      ({ subject, provenance, actorId: from }) =>
        (provenance === 'player' || from === actorId) &&
        !!subject &&
        matterTitle(subject).toLowerCase() === plain
    );
};

/** A complete list leads to a review, and the end of a review to a decision, whether anybody thinks of it or not. */
function watchReview(actorId: Id, at: Ms): void {
  const file = fileOf(actorId);
  if (!file) return;
  if (file.status === 'open' && complete(file)) {
    changeFile(actorId, (f) => {
      f.status = 'review';
      f.review = { startedAt: at, dueAt: at + USUAL_REVIEW_DAYS * DAY };
      f.log.push({ at, by: 'them', text: 'In review: everything has arrived' });
    });
    return watchReview(actorId, at);
  }
  const key = `review:${actorId}`;
  if (file.status === 'review' && file.review)
    schedule('account.review', { actorId }, { at: Math.max(file.review.dueAt, at + SECOND), key });
  else cancelTask(key);
}
