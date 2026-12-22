import { DAY } from '@/kernel/clock';
import { decisionAt } from './fees';
import { nameProblem, shortName } from './names';
import type { Company } from '@/contracts/company';
import type { Ms } from '@/contracts/common';
import type { Filing } from './state';

/** The state's side of a filing, without any effects: what a clerk decides and what the record looks like after. */

export interface Decision {
  approved: boolean;
  reason?: string;
}

/** `takenBy` is the entity that already has the name, if any. */
export function decide(filing: Pick<Filing, 'kind' | 'name' | 'type'>, takenBy?: string): Decision {
  if (filing.kind === 'dissolution') return { approved: true };
  const problem = nameProblem(filing.name, filing.type);
  if (problem) return { approved: false, reason: problem.text };
  if (takenBy && filing.type !== 'Sole Proprietorship')
    return {
      approved: false,
      reason: `The name is not distinguishable upon the records of the Secretary of State from ${takenBy}, which is already registered.`
    };
  return { approved: true };
}

/** The company as it stands once the filing was approved. */
export function applyFiling(company: Company, filing: Filing, at: Ms, fileNumber: string): Company {
  if (filing.kind === 'dissolution') return { ...company, status: 'dissolved' };
  if (filing.kind === 'amendment')
    return {
      ...company,
      legalName: filing.name,
      name: company.name === shortName(company.legalName) ? shortName(filing.name) : company.name
    };
  return {
    ...company,
    legalName: filing.name,
    name: shortName(filing.name),
    status: 'active',
    incorporatedAt: at,
    fileNumber: company.fileNumber ?? fileNumber
  };
}

/** A corrected filing goes back into the queue under the same submission. */
export const resubmit = (filing: Filing, name: string, at: Ms): Filing => ({
  ...filing,
  name,
  status: 'pending',
  reason: undefined,
  decidedAt: undefined,
  submittedAt: at,
  decidesAt: decisionAt(at, filing.speed, `${filing.id}:${at}`)
});

export const ELECTION_DAYS = 30;
export const electionDue = (issuedAt: Ms): Ms => issuedAt + ELECTION_DAYS * DAY;
