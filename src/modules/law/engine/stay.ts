import { bus } from '@/kernel/bus';
import { DAY } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { change, enter, isAuthority } from './docket';
import { setHearing } from './hearing';
import { cancelHearing, closeCase } from './judgment';
import { postNotice } from './post';
import { allCases, caseOf } from './state';
import type { Ms, Unsubscribe } from '@/contracts/common';
import type { LegalCase } from '@/contracts/law';

/* Whoever files for bankruptcy cannot be sued for money until that case is over. The state is not held up by it. */

const debtorOf = ({ companyId }: LegalCase): 'company' | 'person' => (companyId ? 'company' : 'person');

const against = (file: LegalCase): boolean =>
  file.playerIs === 'defendant' && file.stage !== 'closed' && file.kind !== 'criminal' && !isAuthority(file);

/** What a bankruptcy of the player does to a debt that is as old as this case. */
export const shieldOf = (file: LegalCase): 'stayed' | 'discharged' | undefined =>
  against(file)
    ? tryService('insolvency')?.shield(debtorOf(file), file.judgment?.at ?? file.openedAt)
    : undefined;

/** The debt is gone, and with it the case. */
export function discharge(file: LegalCase, at: Ms): void {
  const entry = enter(file.id, {
    at,
    by: 'court',
    kind: 'notice',
    title: 'Discharge in bankruptcy',
    text: `The debt of ${file.defendant.name} was discharged. ${file.judgment ? 'The judgment can no longer be enforced.' : 'The claim can no longer be pursued, and the case is closed.'}`
  });
  if (file.filedAt) postNotice(caseOf(file.id) ?? file, entry, at);
  closeCase(file.id, file.outcome ?? { result: 'dismissed', amountCents: 0, orders: [] }, at);
}

function halt(file: LegalCase, number: string, court: string, at: Ms): void {
  const hearing = file.hearingAt && !file.judgment;
  if (hearing) {
    cancelHearing(file, 'The case is stayed by a bankruptcy');
    change(file.id, (draft) => void delete draft.hearingAt);
  }
  if (!file.filedAt) return;
  const entry = enter(file.id, {
    at,
    by: 'court',
    kind: 'notice',
    title: 'Notice of automatic stay',
    text: `${file.defendant.name} filed a petition in bankruptcy (${court}, ${number}). ${file.judgment ? 'Enforcement of the judgment' : 'This action'} is stayed.${hearing ? ' The date of the hearing is vacated.' : ''} The parties report when the stay ends.`
  });
  postNotice(caseOf(file.id) ?? file, entry, at);
}

function resume(file: LegalCase, number: string, at: Ms): void {
  if (!file.filedAt) return;
  const entry = enter(file.id, {
    at,
    by: 'court',
    kind: 'order',
    title: 'Order lifting stay',
    text: `The bankruptcy case ${number} of ${file.defendant.name} was dismissed. The stay has ended and this matter goes on where it stopped.`
  });
  postNotice(caseOf(file.id) ?? file, entry, at);
  if (['discovery', 'hearing'].includes(file.stage) && !file.hearingAt && !file.judgment)
    setHearing(file.id, at + 35 * DAY, at);
}

export const startStays = (): Unsubscribe =>
  bus.on('bank.bankruptcy', ({ case: petition, event }) => {
    const at = petition.docket.at(-1)?.at ?? petition.filedAt;
    for (const file of allCases()) {
      if (!against(file) || debtorOf(file) !== petition.debtor) continue;
      if (event === 'filed') halt(file, petition.number, petition.court, at);
      if (event === 'dismissed') resume(file, petition.number, at);
      if (event === 'discharged' && file.openedAt <= petition.filedAt) discharge(file, at);
    }
  });
