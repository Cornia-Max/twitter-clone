import { AFRICA_PACIFIC } from './sheets/africa-pacific';
import { AMERICAS } from './sheets/americas';
import { ASIA } from './sheets/asia';
import { EUROPE } from './sheets/europe';
import { abroad } from './state';
import type { Company } from '@/contracts/company';
import type { Form, Sheet, Want } from './types';

export * from './duties';
export * from './money';
export { abroad, recordOf } from './state';
export type { AbroadRecord, BankAsk, Ongoing } from './state';
export type * from './types';

/** Where a company sits, what that means there, and what follows from it. */

export const DELAWARE = 'US-DE';
const SHEETS: Record<string, Sheet> = Object.fromEntries(
  [...AMERICAS, ...EUROPE, ...ASIA, ...AFRICA_PACIFIC].map((sheet) => [sheet.id, sheet])
);
/** By hand first: what was worked out for a country never stands before what was looked up for it. */
export const sheetOf = (place: string | undefined): Sheet | undefined =>
  place ? (SHEETS[place] ?? abroad.get().learned[place]) : undefined;
export const checkedSheets = (): Sheet[] => Object.values(SHEETS);

/** Everybody else is registered in Delaware, also every company from the time before there was a choice. */
export const isAbroad = (company: Pick<Company, 'country'>): boolean =>
  !!company.country && company.country !== DELAWARE;
/** The sheet of a company that is not in Delaware. */
export const sheetFor = (company: Pick<Company, 'country'>): Sheet | undefined =>
  isAbroad(company) ? sheetOf(company.country) : undefined;
/** In America, whatever the state: it has an EIN and pays American taxes. */
export const isAmerican = (company: Pick<Company, 'country'>): boolean =>
  !company.country || company.country.startsWith('US-');

export const formOf = (sheet: Sheet, id: string | null | undefined): Form =>
  sheet.forms.find((form) => form.id === id) ?? sheet.forms[0];
export const insideOf = (sheet: Sheet): string => sheet.inside ?? sheet.name;

/** 'private company limited by shares (Limited), registered in Jamaica'. For every text that says what a company is. */
export function describeCompany(company: Pick<Company, 'country' | 'form' | 'type' | 'state'>): string {
  const sheet = sheetFor(company);
  if (!sheet) return `${company.type}, ${company.state}`;
  const form = formOf(sheet, company.form);
  return `${form.long} (${form.short}), registered in ${insideOf(sheet)}`;
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const endings = (form: Form): string[] =>
  [form.ending, ...(form.also ?? [])].sort((a, b) => b.length - a.length);
/** Behind the name, except where the form stands in front of it. */
const inFront = (form: Form): boolean => form.ending === 'PT';

/** Without any ending of any form of that country. */
export function bareName(sheet: Sheet, typed: string): string {
  let name = typed.replace(/\s+/g, ' ').trim();
  const all = sheet.forms.flatMap(endings).sort((a, b) => b.length - a.length);
  for (const ending of all) {
    const cut = name.replace(new RegExp(`(^PT |[,\\s]+${escaped(ending)}\\.?$)`, 'i'), '').trim();
    if (cut && cut !== name) return cut;
    name = cut || name;
  }
  return name;
}
export const nameIn = (sheet: Sheet, form: Form, typed: string): string => {
  const name = bareName(sheet, typed);
  return name && (inFront(form) ? `${form.ending} ${name}` : `${name} ${form.ending}`);
};
/** The word in a name that needs a permission. */
export const heldWord = (sheet: Sheet, name: string): string | undefined =>
  sheet.words.find((word) =>
    new RegExp(`(^|[^\\p{L}])${escaped(word)}($|[^\\p{L}])`, 'iu').test(bareName(sheet, name))
  );

/** What is still to be answered before the papers can go off. */
export const wantsOf = (sheet: Sheet, at: { lives: string; alone: boolean }): Want[] =>
  sheet.wants.filter(
    ({ when }) =>
      when === 'always' ||
      (when === 'abroad' && at.lives !== sheet.id.slice(0, 2)) ||
      (when === 'alone' && at.alone)
  );

export const daysText = (days: number): string =>
  days < 1
    ? 'the same day'
    : days < 14
      ? `${Math.round(days)} ${Math.round(days) === 1 ? 'day' : 'days'}`
      : `${Math.round(days / 7)} weeks`;
/** Until it exists, without the tax number that comes later. */
export const daysTo = (form: Form): number => {
  const at = form.steps.findIndex(({ gives }) => gives === 'company');
  return form.steps.slice(0, at < 0 ? undefined : at + 1).reduce((sum, { days }) => sum + days, 0);
};
