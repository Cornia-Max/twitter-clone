import { brainAvailable, BrainError } from '@/brain';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { onTask } from '@/kernel/scheduler';
import { clockWaits } from '@/kernel/time';
import { getActor } from '@/world/actors';
import { record } from '@/world/journal';
import { usd } from '@/world/money';
import { counselFor } from './cast';
import { onDesk } from './clerk';
import { termsOf } from './courts';
import {
  change,
  enter,
  isAuthority,
  meet,
  miss,
  openDeadlines,
  opponentOf,
  other,
  postpone,
  theirSide
} from './docket';
import { notifyPlayer, nudge, stayUntil, submit, undoDefault, writeToPlayer } from './filing';
import { absent, arrangeHearing, defaultJudgment, setHearing } from './hearing';
import { appealConviction, isCriminal, writeVerdict } from './criminal';
import { arrangeDuty, dutyDue } from './duties';
import { closeCase, enterJudgment, maybeClose, settlePayment } from './judgment';
import { appealRuling, draft, judge, ruleOn, takeTurn } from './minds';
import { debtorOf, levy, outstanding, reachable, receive } from './money';
import { movesIn } from './moves';
import { carryOut, markDone, stillThere, touchables } from './orders';
import { report } from './news';
import { postNotice } from './post';
import { lodge, serve } from './open';
import { advise, openMarket, rescue } from './counsel';
import { caseOf, courtOf } from './state';
import { discharge, shieldOf } from './stay';
import { plan, planned, setDate } from './steps';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Deadline, LegalCase } from '@/contracts/law';
import type { Step } from './steps';

/* What happens next in every case, whether or not anybody looks. */

/** Without Claude nobody can make up their mind. Papers that only repeat the facts are written from a form instead. */
const PATIENCE = 3 * DAY;
const RETRY = 5 * HOUR;
/** How often somebody looks whether a bankruptcy still holds everything up. */
const STAY = 15 * DAY;
/** What nobody may do against a debtor meanwhile. */
const HELD = new Set<Step>([
  'letter',
  'file',
  'serve',
  'plan',
  'turn',
  'rule',
  'hearing',
  'decide',
  'collect'
]);

interface Job {
  caseId: Id;
  step: Step;
  entryId?: Id;
  why?: string;
  since?: Ms;
}

/** The law's own sentences around the facts, for when no lawyer can be reached. */
const formLetter = (file: LegalCase): string =>
  `Dear ${file.defendant.name},\n\nWe write on behalf of ${file.plaintiff.name}. The matter is ${file.cause}.\n\n${file.facts}\n\n${file.demandCents ? `Our client demands ${usd(file.demandCents)}.` : ''}${file.relief ? ` Our client also demands: ${file.relief}` : ''} If this is not resolved by the date below, a claim will be filed without further notice.\n\nThis letter is sent without prejudice to any rights.`;

async function written(
  file: LegalCase,
  since: Ms,
  ask: () => Promise<string>,
  form: () => string
): Promise<string> {
  try {
    const text = await ask();
    // Three words are no paper: the form at least says what the case is about.
    return text.length < 60 ? form() : text;
  } catch (error) {
    const hopeless =
      error instanceof BrainError && ['no_key', 'bad_key', 'no_credit', 'refused'].includes(error.problem);
    if (hopeless || clock.now() - since > DAY) return form();
    throw error;
  }
}

async function letter(file: LegalCase, at: Ms, since: Ms): Promise<void> {
  if (file.stage !== 'demand' || file.entries.length) return;
  const party = opponentOf(file);
  const due = at + (getActor(party.actorId ?? '')?.kind === 'org' ? 14 : 10) * DAY;
  const counsel = party.counsel ?? (await counselFor(party, courtOf(file), file.id));
  if (counsel) change(file.id, (d) => void (d[theirSide(file)].counsel = counsel));
  const now = caseOf(file.id) ?? file;
  const text = await written(
    now,
    since,
    () =>
      draft(now, {
        as: `${counsel?.lawyer ?? party.name}, ${counsel ? `lawyer at ${counsel.firm}, for ${party.name}` : 'without a lawyer'}`,
        what: `the first letter to ${file.defendant.name} in this matter: what happened, why it is a legal claim, what is demanded (${usd(file.demandCents)}${file.relief ? `; ${file.relief}` : ''}), the deadline ${new Date(due).toLocaleDateString('en-US', { dateStyle: 'long' })}, and to preserve all documents. With greeting and closing.`,
        words: 200
      }),
    () => `${formLetter(now)}\n\n${counsel?.lawyer ?? party.name}\n${counsel?.firm ?? ''}`.trim()
  );
  const entry = enter(file.id, {
    at,
    by: theirSide(file),
    kind: 'letter',
    title: file.demandCents ? 'Demand for payment and preservation of evidence' : 'Cease and desist',
    text
  });
  setDate(file.id, {
    kind: 'demand',
    side: file.playerIs,
    what: `Reply to ${counsel?.firm ?? party.name}`,
    dueAt: due,
    setAt: at,
    entryId: entry.id
  });
  notifyPlayer(caseOf(file.id) ?? file, entry, at);
}

async function fileTheirs(file: LegalCase, at: Ms, since: Ms): Promise<void> {
  if (file.filedAt || file.stage === 'closed') return;
  const party = file.plaintiff;
  const counsel =
    party.counsel ?? (file.track === 'small' ? undefined : await counselFor(party, courtOf(file), file.id));
  if (counsel) change(file.id, (d) => void (d.plaintiff.counsel = counsel));
  const now = caseOf(file.id) ?? file;
  const text = await written(
    now,
    since,
    () =>
      draft(now, {
        as: counsel ? `${counsel.lawyer}, counsel for ${party.name}` : `${party.name}, without a lawyer`,
        what: `the ${file.track === 'small' ? 'short claim for small claims court' : 'complaint'} against ${file.defendant.name}: the parties, then numbered allegations with dates and quotes, then the cause of action. The demand itself is added by the form.`,
        words: file.track === 'small' ? 110 : 280
      }),
    () =>
      [...file.facts.split(/\n+/), `This is a claim for ${file.cause}.`]
        .filter(Boolean)
        .map((fact, i) => `${i + 1}. ${fact}`)
        .join('\n')
  );
  lodge(file.id, { text, at });
}

/** The court sorts the case: what has to be exchanged until when, and the day it is heard. */
function schedulingOrder(file: LegalCase, at: Ms): void {
  if (file.stage === 'closed' || file.judgment || file.hearingAt) return;
  const r = rng(`plan:${file.id}`);
  const hearing = at + (file.track === 'arbitration' ? r.int(35, 50) : r.int(58, 84)) * DAY;
  const entry = enter(file.id, {
    at,
    by: 'court',
    kind: 'order',
    title: 'Scheduling order',
    text: `Having considered the pleadings, the court orders:\n\n1. The parties exchange requests for documents now and produce what is asked for within 30 days of a request.\n2. Motions are filed no later than 21 days before the hearing.\n3. The parties shall try in good faith to settle the matter before the hearing.\n4. The date of the hearing follows in a separate notice.`
  });
  change(file.id, (d) => void (d.stage = 'discovery'), 'moved');
  const now = caseOf(file.id);
  if (now) postNotice(now, entry, at);
  setHearing(file.id, hearing, at);
  nudge(
    file.id,
    at,
    'The court has set the timetable. Requests for documents and motions are possible now.',
    4
  );
}

/** The other side sits down with its lawyer and does something, or nothing. */
async function turn(file: LegalCase, why: string, at: Ms): Promise<void> {
  const actor = getActor(opponentOf(file).actorId ?? '');
  if (!actor?.simulatable || file.stage === 'closed') return;
  await hireCounsel(file);
  const current = caseOf(file.id) ?? file;
  const moves = movesIn(current);
  if (!moves.length) return;
  const { moves: chosen, letter: note } = await takeTurn(current, actor, moves, why, at);
  for (const { id, amount, text } of chosen) {
    // Every move changes what is possible, so the next one is looked up again.
    const move = movesIn(caseOf(file.id) ?? file).find((m) => m.id === id);
    const args = { amount, text };
    if (!move || (move.allow?.(args) ?? true) !== true) continue;
    const done = await move.run(args, { at });
    if (done) record({ text: done, who: [actor.id], weight: move.weight ?? 0.4, at });
  }
  const after = caseOf(file.id);
  // A request or an offer is a letter already; a second one beside it would only say the same.
  const wrote = after?.entries
    .slice(current.entries.length)
    .some(({ by, number, kind }) => by === theirSide(file) && !number && ['notice', 'offer'].includes(kind));
  if (after && note && !wrote) writeToPlayer(after, note, at + 10 * 60_000);
  // As long as it runs, they come back to it by themselves.
  if (after && after.stage !== 'closed' && !after.judgment && !planned(file.id, 'turn')) {
    const days = rng(`turn:${file.id}:${after.entries.length}`).float(9, 20);
    plan(file.id, 'turn', at + days * DAY, { why: 'Nothing new has happened. You look at the file again.' });
  }
}

async function hireCounsel(file: LegalCase): Promise<void> {
  const party = opponentOf(file);
  const actor = getActor(party.actorId ?? '');
  // In small claims court and before authorities people speak for themselves.
  if (party.counsel || isAuthority(file) || (file.track === 'small' && actor?.kind !== 'org')) return;
  const counsel = await counselFor(party, courtOf(file), file.id);
  if (counsel) change(file.id, (d) => void (d[theirSide(file)].counsel = counsel));
}

async function rule(file: LegalCase, entryId: Id | undefined, at: Ms): Promise<void> {
  const motion = file.entries.find(({ id }) => id === entryId);
  if (!motion || file.stage === 'closed' || motion.by === 'court') return;
  const things = touchables(file);
  const ruling = await ruleOn(file, motion, things);
  const by = motion.by;
  const entry = enter(file.id, {
    at,
    by: 'court',
    kind: 'order',
    title: `${ruling.granted ? 'Order granting' : 'Order denying'} ${motion.title.replace(/^(notice of )?(motion|application)/i, (m) => m.toLowerCase())}`,
    text: ruling.order
  });
  meet(file.id, { kind: 'response', entryId: motion.id }, at);
  const now = caseOf(file.id) ?? file;
  postNotice(now, entry, at);
  const span = ruling.days * DAY;
  switch (ruling.effect) {
    case 'dismiss_case':
      if (by === 'defendant' && !now.judgment) {
        closeCase(file.id, { result: 'dismissed', amountCents: 0, orders: [] }, at);
        report(
          now,
          `Court throws out ${file.plaintiff.name}'s case against ${file.defendant.name}`,
          ruling.order,
          at
        );
      }
      break;
    case 'extend_deadline':
      for (const d of openDeadlines(now, by))
        if (d.kind !== 'appeal') postpone(file.id, d.id, Math.max(d.dueAt, at) + span);
      break;
    case 'move_hearing':
      if (now.hearingAt) setHearing(file.id, now.hearingAt + span, at);
      break;
    case 'stay_enforcement':
      if (now.judgment) stayUntil(file.id, at + span);
      break;
    case 'set_aside_default':
      undoDefault(file.id, at);
      break;
    case 'compel':
      setDate(file.id, {
        kind: 'documents',
        side: other(by),
        what: `Comply with the order on "${motion.title}"`,
        dueAt: at + span,
        setAt: at,
        entryId: entry.id
      });
      break;
    case 'stop_something': {
      const order = {
        id: entry.id,
        text: ruling.order.replace(/[#*]/g, '').slice(0, 240),
        side: other(by),
        by: at + Math.min(span, 5 * DAY),
        touches: ruling.touches
      };
      change(file.id, (d) => void d.orders.push(order), 'moved');
      setDate(file.id, {
        kind: 'order',
        side: order.side,
        what: 'Comply with the injunction',
        dueAt: order.by,
        setAt: at,
        entryId: order.id
      });
      report(now, `Court orders ${file[order.side].name} to stop`, order.text, at);
      break;
    }
    case 'pay_costs': {
      const payer = ruling.granted ? other(by) : by;
      costs(now, payer, ruling.amountCents, at);
      break;
    }
    case 'none':
      break;
  }
  if (caseOf(file.id)?.stage !== 'closed')
    nudge(file.id, at, `The judge has ${ruling.granted ? 'granted' : 'denied'}: ${motion.title}.`);
}

/** Costs of a motion are due at once and small, so they are simply collected. */
function costs(file: LegalCase, payer: 'plaintiff' | 'defendant', cents: number, at: Ms): void {
  if (cents <= 0) return;
  if (payer === file.playerIs) levy(file, cents, at);
  else receive(file, cents, `Costs awarded in ${file.title}`, at);
}

async function decide(file: LegalCase, why: string | undefined, at: Ms): Promise<void> {
  if (isCriminal(file)) return writeVerdict(file, why, at);
  if (file.judgment || file.stage === 'closed') return;
  const minutes = file.entries
    .filter(({ kind }) => kind === 'minutes')
    .map(({ title, text }) => `${title}: ${text}`);
  const urgent = file.track === 'urgent';
  const authority = isAuthority(file);
  if (
    file.track === 'small' &&
    !file.entries.some(({ kind }) => kind === 'answer' || kind === 'minutes') &&
    file.playerIs === 'defendant'
  ) {
    absent(file.id, at);
    return;
  }
  const decision = await judge(file, {
    question: authority
      ? `You are no court here but the ${file.plaintiff.name}, and write to the party its file is about: nobody has claimed anything, ${usd(file.demandCents)} is only the most the law allows, and the decision does not speak of claimants, defendants or claims. claimant = a violation is established. amountUsd = the fine: proportionate to what was done, the size of the party, whether it cooperated; for a first minor matter often 0 with a warning. Never above ${usd(file.demandCents)}.`
      : urgent
        ? 'Decide whether the injunction is granted. claimant = granted: say in orders exactly what must stop or be taken down, and leave the amount at 0 unless damage is already proven.'
        : `Decide the case finally.${why && why !== 'on the papers' ? ` Note: ${why.slice(0, 500)}` : ''}`,
    hearing: minutes.join('\n').slice(0, 3000) || undefined,
    touchable: touchables(file),
    words: file.track === 'small' ? 110 : 230
  });
  enterJudgment(file.id, authority ? { ...decision, costsCents: 0 } : decision, { at });
}

async function appeal(file: LegalCase, entryId: Id | undefined, at: Ms): Promise<void> {
  const notice = file.entries.find(({ id }) => id === entryId);
  if (!notice || !file.judgment || file.stage !== 'appeal') return;
  if (isCriminal(file)) return appealConviction(file, notice, at);
  const { result, amountCents, reasons } = await appealRuling(file, notice);
  const court = courtOf(file);
  const winner = result === 'reversed' ? other(file.judgment.winner) : file.judgment.winner;
  const amount = result === 'affirmed' ? file.judgment.amountCents : winner === 'plaintiff' ? amountCents : 0;
  const entry = enter(file.id, {
    at,
    by: 'court',
    kind: 'judgment',
    title: `${court.appeal}: ${isAuthority(file) ? 'decision' : 'judgment'} ${result}`,
    text: reasons
  });
  const back =
    file.judgment.paidCents - (result === 'affirmed' ? Infinity : amount + file.judgment.costsCents);
  const updated = change(
    file.id,
    (d) => {
      if (!d.judgment || !d.outcome) return;
      d.stage = 'judgment';
      Object.assign(d.judgment, {
        winner,
        amountCents: amount,
        costsCents: result === 'reversed' ? 0 : d.judgment.costsCents,
        payBy: at + 14 * DAY,
        byDefault: result === 'affirmed' && d.judgment.byDefault
      });
      if (result === 'reversed') {
        d.orders = d.orders.filter(({ doneAt }) => doneAt);
        for (const x of d.deadlines) if (!x.metAt && !x.missedAt) x.metAt = at;
      }
      d.outcome.result = winner === d.playerIs ? 'won' : 'lost';
      d.outcome.amountCents = amount + d.judgment.costsCents;
    },
    'moved'
  );
  // Whoever had paid too much gets it back.
  if (back > 0) {
    if (file.judgment.winner === file.playerIs) levy(updated, back, at);
    else receive(updated, back, `Repayment after the appeal in ${file.title}`, at);
    change(file.id, (d) => void (d.judgment && (d.judgment.paidCents -= back)));
  }
  postNotice(updated, entry, at);
  report(
    updated,
    `${court.appeal} ${result === 'affirmed' ? 'upholds' : result === 'changed' ? 'changes' : 'overturns'} ruling in ${file.title}`,
    reasons.replace(/[#*]/g, ''),
    at
  );
  const debtor = debtorOf(updated);
  if (debtor && outstanding(updated) > 0 && !openDeadlines(updated).some(({ kind }) => kind === 'payment'))
    setDate(file.id, {
      kind: 'payment',
      side: debtor,
      what: `Pay ${usd(outstanding(updated))} under the judgment`,
      dueAt: at + 14 * DAY,
      setAt: at
    });
  maybeClose(file.id, at);
}

/** The bailiff goes to the bank. Takes what is there and comes back for the rest. */
function collect(file: LegalCase, at: Ms): void {
  const { judgment } = file;
  const debtor = debtorOf(file);
  const due = outstanding(file);
  if (!judgment || !debtor || due <= 0 || file.stage === 'closed') return;
  if (judgment.stayedUntil && judgment.stayedUntil > at)
    return plan(file.id, 'collect', judgment.stayedUntil);
  let taken: number;
  if (debtor === file.playerIs) {
    taken = levy(
      file,
      Math.min(
        due,
        reachable(file).reduce((sum, a) => sum + a.balanceCents, 0)
      ),
      at
    );
  } else {
    const actor = getActor(opponentOf(file).actorId ?? '');
    // Companies have accounts one can find. What a private person has is a matter of luck.
    const share =
      actor?.kind === 'org' ? 1 : rng(`assets:${file.id}:${judgment.levies}`).pick([0, 0.15, 0.4, 1]);
    const cents = Math.round(due * share);
    taken = cents > 0 && receive(file, cents, `Enforcement ${file.docket}`, at) ? cents : 0;
  }
  change(file.id, (d) => void (d.judgment && d.judgment.levies++));
  if (taken > 0)
    settlePayment(file.id, taken, `Collected by levy on the accounts of ${file[debtor].name}.`, at);
  else
    enter(file.id, {
      at,
      by: 'court',
      kind: 'notice',
      title: 'Writ returned unsatisfied',
      text: `No assets of ${file[debtor].name} could be found that would satisfy the judgment. ${usd(due)} remains due.`
    });
  const now = caseOf(file.id);
  if (!now) return;
  const last = now.entries.at(-1);
  if (last)
    postNotice(
      now,
      last,
      at,
      debtor === file.playerIs && outstanding(now) > 0
        ? 'The creditor can try again as soon as there is money in your accounts.'
        : undefined
    );
  if (outstanding(now) > 0 && now.judgment && now.judgment.levies < 12)
    plan(file.id, 'collect', at + 30 * DAY);
}

const RUN: Record<Step, (file: LegalCase, job: Job, at: Ms, since: Ms) => Promise<void> | void> = {
  letter: (file, _, at, since) => letter(file, at, since),
  file: (file, _, at, since) => fileTheirs(file, at, since),
  serve: async (file, _, at) => {
    await serve(file.id, at);
    // Whoever is sued looks for a lawyer next, and Google should know the ones in town.
    if (file.playerIs === 'defendant')
      await openMarket().catch((error: unknown) => console.warn('[law] lawyers', error));
  },
  plan: (file, _, at) => schedulingOrder(file, at),
  turn: (file, { why = 'Something has moved.' }, at) => turn(file, why, at),
  rule: (file, { entryId }, at) => rule(file, entryId, at),
  hearing: (file, _, at) => arrangeHearing(file, at),
  decide: (file, { why }, at) => decide(file, why, at),
  appeal: (file, { entryId }, at) => appeal(file, entryId, at),
  collect: (file, _, at) => collect(file, at),
  counsel: (file, { why }, at) => advise(file, why, at),
  duty: (file, _, at) => arrangeDuty(file, at)
};

/** What their lawyer would do in his sleep: no claim is lost because nobody could be asked. */
function withoutThinking(file: LegalCase, step: Step, at: Ms): boolean {
  if (step === 'turn') {
    const side = theirSide(file);
    if (openDeadlines(file, side).some(({ kind }) => kind === 'answer'))
      submit(file.id, side, {
        type: 'answer',
        title: termsOf(courtOf(file).country).answer,
        text: `${file[side].name} denies the allegations of the ${termsOf(courtOf(file).country).claim}, denies that anything is owed, and asks that the claim be dismissed with costs.`,
        at
      });
    return true;
  }
  return step === 'counsel';
}

async function runStep(job: Job, at: Ms): Promise<void> {
  const file = caseOf(job.caseId);
  if (!file) return;
  if (HELD.has(job.step)) {
    const shield = shieldOf(file);
    if (shield === 'discharged') return discharge(file, at);
    if (shield) return plan(job.caseId, job.step, at + STAY, { entryId: job.entryId, why: job.why });
  }
  const since = job.since ?? at;
  try {
    await RUN[job.step](file, job, at, since);
  } catch (error) {
    if (!(error instanceof BrainError) || error.problem === 'aborted') throw error;
    const waited = clock.now() - since;
    if ((waited > PATIENCE || error.problem === 'refused') && withoutThinking(file, job.step, at)) return;
    plan(job.caseId, job.step, clock.now() + RETRY, { entryId: job.entryId, why: job.why, since });
  }
}

/* --------------------------------------------------- dates that pass --------------------------------------------- */

async function passed(file: LegalCase, d: Deadline, at: Ms): Promise<void> {
  const mine = d.side === file.playerIs;
  if (mine && rescue(file, d, at)) return;
  miss(file.id, d.id, at);
  switch (d.kind) {
    case 'demand':
      if (mine) nudge(file.id, at, 'The deadline of your letter has passed without a solution.', 1);
      break;
    case 'answer':
      if (mine || brainAvailable()) {
        if (file.track === 'urgent') break; // The judge decides at the hearing, with one side of the story.
        defaultJudgment(
          file.id,
          `${file[d.side].name} was served and did not answer the ${termsOf(courtOf(file).country).claim} in time.`,
          at
        );
      } else {
        // Nobody could be asked whether they answer: that is not silence.
        withoutThinking(file, 'turn', at);
      }
      break;
    case 'documents':
      if (isAuthority(file)) nudge(file.id, at, 'The player did not answer in time.', 1);
      else if (mine)
        submit(file.id, theirSide(file), {
          type: 'motion',
          title: 'Motion to Compel Production of Documents',
          text: `${opponentOf(file).name} asked for documents on ${new Date(d.setAt).toLocaleDateString('en-US', { dateStyle: 'long' })}: ${d.what.replace(/^Produce documents: /, '')}. The time to produce them ended on ${new Date(d.dueAt).toLocaleDateString('en-US', { dateStyle: 'long' })}. Nothing was received, not even an objection.\n\n${opponentOf(file).name} asks the court to order production, to draw the inferences the silence invites, and to award the costs of this motion.`,
          at
        });
      break;
    case 'payment':
      if (mine) plan(file.id, 'collect', at + 4 * DAY);
      else {
        nudge(file.id, at, 'The time to pay the judgment has passed and you have not paid.', 1);
        const entry = file.entries.findLast(({ kind }) => kind === 'judgment');
        if (entry)
          postNotice(
            file,
            entry,
            at,
            `${file[d.side].name} has not paid. You can apply for enforcement in the record of the case.`
          );
      }
      break;
    case 'order':
      await enforceOrder(file, d, at);
      break;
    case 'appeal':
      maybeClose(file.id, at);
      break;
    case 'response':
      break; // The judge rules on what is there.
  }
}

async function enforceOrder(file: LegalCase, d: Deadline, at: Ms): Promise<void> {
  const order = file.orders.find(({ id }) => id === d.entryId);
  if (!order || order.doneAt) return maybeClose(file.id, at);
  const duty = dutyDue(file, at);
  if (duty === 'goes_on')
    return void setDate(file.id, {
      kind: 'order',
      side: d.side,
      what: order.text,
      dueAt: at + 30 * DAY,
      setAt: at,
      entryId: order.id
    });
  if (d.side !== file.playerIs) {
    markDone(file.id, order.id, `${file[d.side].name} reported compliance.`, at);
    return maybeClose(file.id, at);
  }
  const there = order.touches ? stillThere(order.touches) : null;
  if (there === false) {
    markDone(file.id, order.id, 'Done by the party.', at);
    return maybeClose(file.id, at);
  }
  const forced = there && order.touches ? await carryOut(file, order.touches, at) : null;
  if (forced) markDone(file.id, order.id, forced, at);
  if (there === null) {
    // Nobody can see it from outside. The other side will complain if it was not done.
    markDone(file.id, order.id, 'No objection was raised.', at);
    return maybeClose(file.id, at);
  }
  const fine = Math.min(500_000, Math.max(50_000, Math.round((file.judgment?.amountCents ?? 0) * 0.05)));
  const taken = levy(file, fine, at);
  const entry = enter(file.id, {
    at,
    by: 'court',
    kind: 'order',
    title: 'Order on contempt',
    text: `The court ordered: "${order.text}" The time for it has passed and it was not done. ${forced ?? 'The order stands and has to be obeyed.'}\n\n${file[d.side].name} is in contempt. A penalty of ${usd(fine)} is imposed; ${usd(taken)} was collected.`
  });
  const now = caseOf(file.id) ?? file;
  postNotice(now, entry, at);
  report(now, `${file[d.side].name} held in contempt`, `The court had ordered: ${order.text}`, at);
  if (!forced)
    setDate(file.id, {
      kind: 'order',
      side: d.side,
      what: order.text,
      dueAt: at + 10 * DAY,
      setAt: at,
      entryId: order.id
    });
  else maybeClose(file.id, at);
}

export function startCourse(): Unsubscribe[] {
  return [
    onTask('law.step', (job, task) => {
      const work = runStep(job, task.at);
      // Whether somebody stays in prison depends on it: the days wait for it, also when they pass in seconds.
      const file = caseOf(job.caseId);
      const matters = !!file && isCriminal(file) && ['appeal', 'decide'].includes(job.step);
      return matters ? clockWaits(work) : work;
    }),
    onTask('law.due', async ({ caseId, deadlineId }, task) => {
      const file = caseOf(caseId);
      const d = file?.deadlines.find(({ id }) => id === deadlineId);
      if (!file || !d || d.metAt || d.missedAt || file.stage === 'closed') return;
      if (d.side === file.playerIs && d.kind !== 'payment' && onDesk(file.courtId))
        return postpone(caseId, deadlineId, task.at + 6 * HOUR);
      if (shieldOf(file) === 'stayed') return postpone(caseId, deadlineId, task.at + STAY);
      await passed(file, d, task.at);
    })
  ];
}
