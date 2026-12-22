import type { Company } from '@/contracts/company';

/** Rules for company names in Delaware, as far as a clerk checks them. */

const ENDINGS =
  /\b(INCORPORATED|INC|CORPORATION|CORP|COMPANY|CO|LIMITED LIABILITY COMPANY|LIMITED|LTD|L L C|LLC|PBC|PUBLIC BENEFIT CORPORATION)\b/g;

/** What is left of a name once everything that does not make it different is gone. */
export const nameKey = (name: string): string =>
  name
    .toUpperCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' AND ')
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(ENDINGS, ' ')
    .replace(/\b(THE|A|AN)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const sameName = (a: string, b: string): boolean => {
  const [x, y] = [nameKey(a), nameKey(b)];
  return !!x && (x === y || x.replace(/ /g, '') === y.replace(/ /g, ''));
};

const CORPORATE =
  /\b(association|company|co|corporation|corp|club|foundation|fund|incorporated|inc|institute|society|union|syndicate|limited|ltd|pbc|public benefit corporation)\b\.?$/i;
const LIMITED_LIABILITY = /\b(limited liability company|l\.?\s?l\.?\s?c\.?)$/i;

export const LEGAL_ENDINGS: Record<Company['type'], string[]> = {
  'C Corporation': ['Inc.', 'Corp.', 'Corporation', 'Incorporated', 'Co.'],
  'Public Benefit Corporation': ['PBC', 'Public Benefit Corporation', 'Inc.'],
  LLC: ['LLC', 'L.L.C.'],
  'Sole Proprietorship': []
};

export const hasEnding = (name: string, type: Company['type']): boolean =>
  type === 'Sole Proprietorship' || (type === 'LLC' ? LIMITED_LIABILITY : CORPORATE).test(name.trim());

/** Brand part of a legal name: 'Acme Labs, Inc.' to 'Acme Labs'. */
export const shortName = (legalName: string): string =>
  legalName
    .replace(
      /,?\s+(inc|incorporated|corp|corporation|co|company|ltd|limited|llc|l\.l\.c|pbc|public benefit corporation|limited liability company)\.?$/i,
      ''
    )
    .trim();

const RESTRICTED: { word: RegExp; reason: string }[] = [
  {
    word: /\b(bank|banks|banking|bancorp|banker|bankers|trust)\b/i,
    reason:
      "The name contains the word '$1'. Under Title 8, Section 102(a)(1), such a name requires the approval of the State Bank Commissioner."
  },
  {
    word: /\b(university|college)\b/i,
    reason:
      "The name contains the word '$1'. Such a name requires the prior approval of the Delaware Department of Education."
  },
  {
    word: /\b(insurance|insurer|reinsurance)\b/i,
    reason:
      "The name contains the word '$1'. The purpose clause must state that the company is not an insurer, or the filing needs the approval of the Insurance Commissioner."
  },
  {
    word: /\b(olympic|olympics|red cross|federal reserve|fbi|cia|treasury|united states)\b/i,
    reason:
      "The name contains '$1', which federal law protects or which suggests a connection to the government."
  }
];

export interface NameProblem {
  kind: 'empty' | 'characters' | 'ending' | 'restricted' | 'taken';
  text: string;
  /** Company that already has the name. */
  by?: string;
}

/** What is wrong with a name by itself. Registered names are checked separately. */
export function nameProblem(name: string, type: Company['type']): NameProblem | null {
  const trimmed = name.trim();
  if (!nameKey(trimmed)) return { kind: 'empty', text: 'Enter a company name.' };
  if (trimmed.length > 120) return { kind: 'characters', text: 'The name is too long.' };
  if (/[^\x20-\x7e’–—]/.test(trimmed))
    return {
      kind: 'characters',
      text: 'Delaware only accepts letters of the English alphabet, numbers and punctuation.'
    };
  for (const { word, reason } of RESTRICTED) {
    const match = word.exec(trimmed);
    if (match) return { kind: 'restricted', text: reason.replace('$1', match[1]) };
  }
  if (!hasEnding(trimmed, type))
    return {
      kind: 'ending',
      text:
        type === 'LLC'
          ? "The name of a limited liability company must contain 'Limited Liability Company', 'LLC' or 'L.L.C.'."
          : "The name of a corporation must contain a word such as 'Incorporated', 'Corporation', 'Company' or 'Limited', or an abbreviation."
    };
  return null;
}
