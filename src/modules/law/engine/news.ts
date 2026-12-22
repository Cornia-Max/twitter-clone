import { clamp } from '@/kernel/rng';
import { getActor } from '@/world/actors';
import { publishHeadline } from '@/world/headlines';
import { usd } from '@/world/money';
import { isPublic, opponentOf } from './docket';
import { courtTitle } from './courts';
import { courtOf } from './state';
import { recordLink } from './steps';
import type { Ms } from '@/contracts/common';
import type { LegalCase } from '@/contracts/law';

/** Court reporters read the new filings every morning. Most cases interest nobody. */
export function newsworthy(file: LegalCase): number {
  const reach = Math.max(getActor(opponentOf(file).actorId ?? '')?.reach ?? 0, 100);
  const size = Math.log10(Math.max(file.demandCents / 100, 100)) - 4;
  return clamp(0.02 + Math.log10(reach / 1000) * 0.07 + size * 0.06, 0.01, 0.75);
}

export function report(file: LegalCase, title: string, facts: string, at: Ms, factor = 1): void {
  if (!isPublic(file) || file.track === 'small') return;
  publishHeadline({
    title,
    facts: `${facts} (${file.title}, ${file.docket}, ${courtTitle(courtOf(file))})`,
    kind: 'legal',
    about: 'player',
    actorId: opponentOf(file).actorId,
    importance: clamp(newsworthy(file) * factor, 0.01, 0.85),
    tags: ['court', file.kind.replace('_', ' ')],
    url: recordLink(file),
    at
  });
}

export const reportFiling = (file: LegalCase, at: Ms): void =>
  report(
    file,
    `${file.plaintiff.name} sues ${file.defendant.name} over ${file.cause}`,
    `${file.plaintiff.name} filed a complaint against ${file.defendant.name} for ${file.cause}${file.demandCents ? ` and demands ${usd(file.demandCents)}` : ''}${file.relief ? `; it also wants: ${file.relief}` : ''}. The complaint says: ${file.facts.slice(0, 400)}`,
    at
  );

export function reportJudgment(file: LegalCase, at: Ms): void {
  const { judgment } = file;
  if (!judgment) return;
  if (judgment.sentence)
    return report(
      file,
      `${file.defendant.name}: ${judgment.sentence.toLowerCase()} in the ${file.cause} case`,
      judgment.reasons.replace(/[#*]/g, '').slice(0, 500),
      at,
      3
    );
  const winner = file[judgment.winner].name;
  const loser = file[judgment.winner === 'plaintiff' ? 'defendant' : 'plaintiff'].name;
  const won = judgment.winner === 'plaintiff';
  report(
    file,
    won
      ? `Court orders ${loser} ${judgment.amountCents ? `to pay ${usd(judgment.amountCents)} to ${winner}` : `to comply with ${winner}`}`
      : `Court rejects ${loser}'s claim against ${winner}`,
    `${judgment.byDefault ? `${loser} did not respond, so the court decided by default. ` : ''}${judgment.reasons.replace(/[#*]/g, '').slice(0, 500)}`,
    at,
    1.3
  );
}
