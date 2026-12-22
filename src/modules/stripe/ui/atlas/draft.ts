import { usd } from '@/world/money';
import { getPlayer, player } from '@/world/player';
import { emptyDraft, registry } from '../../registry/state';
import { nameProblem } from '../../registry/names';
import { stateCode } from '../dashboard/states';
import type { AtlasDraft, FounderDraft } from '../../registry/state';

export const STEPS = [
  'Company',
  'Address',
  'Founders',
  'Equity',
  'Officers',
  'Review and sign',
  'Payment'
] as const;
export type Step = (typeof STEPS)[number];

/** What the player already told the world does not have to be typed again. */
export function newDraft(
  email: string,
  legalName = '',
  structure: AtlasDraft['structure'] = 'corporation'
): AtlasDraft {
  const me = getPlayer() ? player.get().me : null;
  const founder: FounderDraft = {
    id: 'me',
    name: me ? `${me.firstName} ${me.lastName}` : '',
    email,
    percent: 100,
    isPlayer: true,
    title: 'CEO',
    director: true
  };
  return {
    ...emptyDraft(),
    step: 'Company',
    legalName,
    structure,
    city: me?.home.city ?? '',
    state: stateCode(me?.home.region ?? ''),
    phone: me?.phone ?? '',
    birthday: me?.birthday ?? '',
    founders: [founder],
    officers: { president: 'me', secretary: 'me', treasurer: 'me' }
  };
}

export const changeDraft = (patch: Partial<AtlasDraft>): void =>
  registry.set((s) => {
    if (s.draft) Object.assign(s.draft, patch);
  });

export const typeOf = (draft: AtlasDraft): 'LLC' | 'C Corporation' =>
  draft.structure === 'llc' ? 'LLC' : 'C Corporation';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Why the step cannot be left yet. */
export function problemOf(step: Step, d: AtlasDraft): string | null {
  switch (step) {
    case 'Company':
      return (
        nameProblem(d.legalName, typeOf(d))?.text ??
        (d.description.trim().length < 10
          ? 'Describe in a sentence what the company does.'
          : !d.industry
            ? 'Choose an industry.'
            : null)
      );
    case 'Address':
      if (!d.line1.trim() || !d.city.trim() || !d.state || !/^\d{5}$/.test(d.zip))
        return 'Enter a complete US address with a 5-digit ZIP code.';
      return d.phone.replace(/\D/g, '').length >= 10 ? null : 'Enter a US phone number with area code.';
    case 'Founders': {
      if (d.founders.some((f) => f.name.trim().split(/\s+/).length < 2))
        return 'Enter the full legal name of every founder.';
      if (d.founders.some((f) => !EMAIL.test(f.email.trim())))
        return 'Enter a valid email address for every founder.';
      const emails = d.founders.map((f) => f.email.trim().toLowerCase());
      return new Set(emails).size < emails.length ? 'Every founder needs their own email address.' : null;
    }
    case 'Equity': {
      const sum = d.founders.reduce((total, f) => total + f.percent, 0);
      if (d.founders.some((f) => f.percent <= 0)) return 'Every founder needs a share of the company.';
      return Math.abs(sum - 100) > 0.01
        ? `Founder ownership must add up to 100%. It is ${Number(sum.toFixed(2))}% now.`
        : null;
    }
    case 'Officers':
      if (d.structure === 'corporation' && !d.founders.some((f) => f.director))
        return 'A corporation needs at least one director.';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d.birthday)) return 'Enter your date of birth.';
      return /^\d{4}$/.test(d.ssnLast4) ? null : 'Enter four digits.';
    case 'Review and sign': {
      const me = d.founders.find((f) => f.isPlayer)?.name ?? '';
      return d.signature.trim().toLowerCase() === me.trim().toLowerCase()
        ? null
        : `Type your full legal name, ${me}, to sign.`;
    }
    default:
      return null;
  }
}

export const AUTHORIZED = 10_000_000;
export const shareLine = (d: AtlasDraft, percent: number): string => {
  const pool = (AUTHORIZED * d.poolPercent) / 100;
  const shares = Math.round((Math.min(8_000_000, AUTHORIZED - pool) * percent) / 100);
  return `${shares.toLocaleString('en-US')} shares for ${usd(Math.max(1, Math.round(shares * 0.001)))}`;
};
