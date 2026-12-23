import { clock, DAY } from '@/kernel/clock';
import { cancelTask } from '@/kernel/scheduler';
import { usd } from '@/world/money';
import { change, enter, openDeadlines } from './docket';
import { objection, submit } from './filing';
import { arrangeHearing } from './hearing';
import { dropVisit, settlePayment } from './judgment';
import { debtorOf, outstanding, payCourt } from './money';
import { lodge, open } from './open';
import { postNotice } from './post';
import { termsOf } from './courts';
import { caseOf, courtOf, law } from './state';
import { plan, stepKey } from './steps';
import type { Actor } from '@/contracts/actors';
import type { Cents, Id } from '@/contracts/common';
import type { CaseEntry, LegalCase } from '@/contracts/law';
import type { PaySource } from '@/contracts/money';
import type { FilingType } from './state';

/* What the player does with a case: at the court's website, by mail, or through a lawyer. */

export type Done = { ok: true; message?: string } | { ok: false; message: string };

function chargeCourt(file: LegalCase, cents: Cents, source: PaySource, memo: string): Done {
  const paid = payCourt(file, courtOf(file).name, cents, source, memo);
  return paid.ok ? { ok: true } : { ok: false, message: paid.message };
}

export const filePaper = (
  caseId: Id,
  input: { type: FilingType; title: string; text: string; replyTo?: Id; exhibits?: string[] },
  source?: PaySource
): Done => {
  const file = caseOf(caseId);
  if (!file) return { ok: false, message: 'No such case.' };
  const problem = objection(file, file.playerIs, input.type);
  if (problem) return { ok: false, message: problem };
  if (input.text.trim().length < 10) return { ok: false, message: 'The document is empty.' };
  const fee = feeOf(file, input.type);
  if (fee) {
    if (!source) return { ok: false, message: `The filing fee is ${usd(fee)}. Choose how to pay.` };
    const paid = chargeCourt(file, fee, source, `Filing fee: ${input.title}`);
    if (!paid.ok) return paid;
  }
  const result = submit(caseId, file.playerIs, { ...input, title: input.title.trim() || 'Filing' });
  return result.ok ? { ok: true } : result;
};

/** Courts charge for beginning something, not for answering. */
export function feeOf(file: LegalCase, type: FilingType): Cents {
  if (type !== 'appeal' || file.track === 'authority') return 0;
  const court = courtOf(file);
  return court.system === 'ecf' ? 60_500 : court.small ? 7500 : Math.max(court.feeCents, 15_000);
}

export interface NewClaim {
  defendant: Actor;
  kind: LegalCase['kind'];
  cause: string;
  facts: string;
  demandCents: Cents;
  relief?: string;
  companyId?: Id;
  urgent?: boolean;
  evidence?: string[];
  agreementId?: Id;
}

/** The player sues: the fee is paid, the clerk takes the claim, the other side gets the papers. */
export function startClaim(
  claim: NewClaim,
  source: PaySource
): { ok: true; file: LegalCase } | { ok: false; message: string } {
  if (claim.facts.trim().length < 30)
    return { ok: false, message: 'Describe what happened, with dates and names.' };
  if (!claim.demandCents && !claim.relief?.trim())
    return { ok: false, message: 'Say what you want the court to order.' };
  const file = open({
    kind: claim.kind,
    cause: claim.cause.trim() || 'damages',
    facts: claim.facts.trim(),
    demandCents: claim.demandCents,
    relief: claim.relief,
    playerIs: 'plaintiff',
    companyId: claim.companyId,
    actorId: claim.defendant.id,
    agreementId: claim.agreementId,
    urgent: claim.urgent
  });
  const fee = courtOf(file).feeCents;
  const paid = fee ? chargeCourt(file, fee, source, 'Filing fee') : { ok: true as const };
  if (!paid.ok) {
    discard(file.id);
    return paid;
  }
  lodge(file.id, { text: claim.facts.trim(), at: clock.now() });
  const paper = caseOf(file.id)?.entries.find(({ kind }) => kind === 'complaint')?.title ?? 'claim';
  if (claim.evidence?.length)
    submit(file.id, 'plaintiff', {
      type: 'evidence',
      title: `Exhibits to the ${paper.split(' and ')[0]}`,
      text: claim.evidence.map((line, i) => `${i + 1}. ${line}`).join('\n'),
      exhibits: claim.evidence.map((_, i) => `Exhibit ${i + 1}`)
    });
  return { ok: true, file: caseOf(file.id) ?? file };
}

/** The fee was not paid, so nothing was filed and nobody heard of it. */
const discard = (id: Id): void => law.set((s) => void delete s.cases[id]);

/** Writes to somebody before going to court. The date in the letter is theirs to keep. */
export function sendDemand(claim: Omit<NewClaim, 'urgent'>, letter: string): LegalCase {
  const file = open({ ...claim, cause: claim.cause, playerIs: 'plaintiff', actorId: claim.defendant.id });
  submit(file.id, 'plaintiff', { type: 'letter', title: 'Demand letter', text: letter });
  return caseOf(file.id) ?? file;
}

export function payJudgment(caseId: Id, source: PaySource, cents?: Cents): Done {
  const file = caseOf(caseId);
  if (!file?.judgment || debtorOf(file) !== file.playerIs)
    return { ok: false, message: 'You do not owe anything in this case.' };
  const amount = Math.min(cents ?? outstanding(file), outstanding(file));
  if (amount <= 0) return { ok: false, message: 'Nothing is outstanding.' };
  const paid = chargeCourt(file, amount, source, `Judgment ${file.docket}`);
  if (!paid.ok) return paid;
  settlePayment(caseId, amount, `${file[file.playerIs].name} paid.`);
  return { ok: true };
}

/** The other side did not pay: the player asks the court to take it from them. */
export function applyForEnforcement(caseId: Id, source: PaySource): Done {
  const file = caseOf(caseId);
  if (!file?.judgment || debtorOf(file) === file.playerIs || !outstanding(file))
    return { ok: false, message: 'There is nothing to enforce.' };
  if (openDeadlines(file).some(({ kind }) => kind === 'payment'))
    return { ok: false, message: 'The time to pay has not passed yet.' };
  const paid = chargeCourt(file, 4000, source, termsOf(courtOf(file).country).writ);
  if (!paid.ok) return paid;
  const entry = enter(caseId, {
    at: clock.now(),
    by: file.playerIs,
    kind: 'notice',
    title: `Application for ${termsOf(courtOf(file).country).writ.toLowerCase()}`,
    text: `${file[file.playerIs].name} asks for a ${termsOf(courtOf(file).country).writ.toLowerCase()}. ${usd(outstanding(file))} remains due under the judgment and the time to pay it has passed.`
  });
  postNotice(caseOf(caseId) ?? file, entry, clock.now());
  plan(caseId, 'collect', clock.now() + 12 * DAY);
  return { ok: true };
}

/** By video or on the papers, if there is still time to change it. */
export async function chooseHearing(caseId: Id, mode: 'person' | 'video' | 'papers'): Promise<Done> {
  const file = caseOf(caseId);
  if (!file?.hearingAt) return { ok: false, message: 'No hearing is set.' };
  if (file.hearingAt - clock.now() < 2 * DAY)
    return { ok: false, message: 'Requests have to be made at least two days before the hearing.' };
  dropVisit(file, 'The hearing takes another form');
  cancelTask(stepKey(caseId, 'decide'));
  const updated = change(
    caseId,
    (d) =>
      void (d.hearing = {
        mode,
        ...(d.hearing?.counselAttends !== undefined && { counselAttends: d.hearing.counselAttends })
      })
  );
  const entry: CaseEntry = enter(caseId, {
    at: clock.now(),
    by: file.playerIs,
    kind: 'notice',
    title:
      mode === 'papers'
        ? 'Request for decision without oral hearing'
        : mode === 'video'
          ? 'Notice of appearance by video'
          : 'Notice of appearance in person',
    text: `${file[file.playerIs].name} ${mode === 'papers' ? 'asks the court to decide on the written submissions' : mode === 'video' ? 'will attend the hearing by video' : 'will attend the hearing in person'}.`
  });
  postNotice(caseOf(caseId) ?? updated, entry, clock.now());
  await arrangeHearing(caseOf(caseId) ?? updated, clock.now());
  return { ok: true };
}
