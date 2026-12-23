import { beforeEach, describe, expect, it } from 'vitest';
import { DAY } from '@/kernel/clock';
import { companies } from '@/world/company';
import {
  abroad,
  bareName,
  checkedSheets,
  dutiesOf,
  formOf,
  heldWord,
  local,
  nameIn,
  sheetOf,
  stagesOf,
  wantsOf
} from './index';
import { numberFor, papersOf } from './papers';
import type { Company } from '@/contracts/company';

const founded = Date.UTC(2026, 11, 22, 12);
function put(place: string, form: string): Company {
  const company: Company = {
    id: `co_${place}`,
    name: 'Blue Mountain',
    legalName: 'Blue Mountain Limited',
    type: 'C Corporation',
    state: sheetOf(place)!.name,
    country: place,
    form,
    status: 'active',
    sector: '',
    description: 'Coffee',
    filedAt: founded,
    incorporatedAt: founded,
    sharesAuthorized: 100,
    holders: [{ name: 'Alex Rivera', shares: 100, class: 'common' }]
  };
  companies.set((s) => void (s.items[company.id] = company));
  abroad.set((s) => {
    s.records[company.id] = {
      companyId: company.id,
      source: { accountId: 'a' },
      paid: [],
      steps: [],
      answers: {},
      signature: 'Alex Rivera',
      registerNumber: numberFor('register', place, company.id),
      taxNumber: numberFor('tax', place, company.id),
      banks: [],
      filings: [],
      done: {},
      letters: {}
    };
  });
  return company;
}

describe('sheets', () => {
  it('are complete for every country written by hand', () => {
    const all = checkedSheets();
    expect(all.length).toBeGreaterThanOrEqual(46);
    expect(new Set(all.map(({ id }) => id)).size).toBe(all.length);
    for (const sheet of all) {
      expect(sheet.forms.length, sheet.id).toBeGreaterThan(0);
      expect(new Set(sheet.duties.map(({ id }) => id)).size, sheet.id).toBe(sheet.duties.length);
      expect(sheet.banks.length, sheet.id).toBeGreaterThan(0);
      expect(sheet.sources.length, sheet.id).toBeGreaterThan(0);
      for (const form of sheet.forms) {
        expect(form.steps.filter(({ gives }) => gives === 'company').length, sheet.id).toBe(1);
        expect(form.steps.filter(({ gives }) => gives === 'tax').length, sheet.id).toBe(1);
        if (form.capital) expect(form.capital.paidPart, sheet.id).toBeLessThanOrEqual(1);
      }
      for (const want of sheet.wants)
        expect(
          want.ways.some(({ asks }) => !asks),
          `${sheet.id} ${want.id}`
        ).toBe(true);
      expect(() => local(12, sheet.currency)).not.toThrow();
    }
  });
});

describe('names', () => {
  it('get the ending of the form and lose the one that was typed', () => {
    const jm = sheetOf('JM')!;
    const de = sheetOf('DE')!;
    expect(nameIn(jm, jm.forms[0], 'Blue Mountain Ltd')).toBe('Blue Mountain Limited');
    expect(nameIn(de, formOf(de, 'gmbh'), 'Nordlicht UG (haftungsbeschränkt)')).toBe('Nordlicht GmbH');
    const id = sheetOf('ID')!;
    expect(nameIn(id, id.forms[0], 'PT Kopi Biru')).toBe('PT Kopi Biru');
    expect(bareName(jm, 'Limited')).toBe('Limited');
    expect(heldWord(jm, 'Blue Mountain Bank Limited')).toBe('bank');
  });
});

describe('questions', () => {
  it('are only asked where the law asks them', () => {
    const de = sheetOf('DE')!;
    const ids = (lives: string): string[] => wantsOf(de, { lives, alone: true }).map(({ id }) => id);
    expect(ids('JM').length).toBeGreaterThan(ids('DE').length);
  });
});

describe('duties', () => {
  beforeEach(() => abroad.set((s) => void (s.records = {})));

  it('come a year after the founding and get dearer when they are late', () => {
    const company = put('JM', sheetOf('JM')!.forms[0].id);
    const [first] = dutiesOf(company, founded + DAY);
    expect(first.dueAt).toBeGreaterThan(founded + 60 * DAY);
    const register = dutiesOf(company, founded + DAY).find(({ sheet }) => sheet.id === 'register')!;
    expect(register.units.late).toBe(0);
    const later = dutiesOf(company, register.dueAt + 100 * DAY).find(({ id }) => id === register.id)!;
    expect(later.units.late).toBeGreaterThan(0);
    const stages = stagesOf(later).map(({ at }) => at);
    expect(stages).toEqual([...stages].sort((a, b) => a - b));
  });

  it('are none for a company of an old world', () => {
    const company = put('JM', 'limited');
    expect(dutiesOf({ ...company, country: undefined }, founded + 900 * DAY)).toEqual([]);
  });
});

describe('papers', () => {
  it('are the ones of that country, with numbers no office gives out', () => {
    const company = put('JM', 'limited');
    const papers = papersOf(company);
    expect(papers.map(({ name }) => name)).toEqual([
      'Certificate of incorporation.pdf',
      'Articles of incorporation.pdf',
      expect.stringContaining('.pdf'),
      'TRN, confirmation.pdf'
    ]);
    expect(papers.every(({ url }) => url.startsWith('data:application/pdf'))).toBe(true);
    expect(abroad.get().records[company.id].registerNumber).toMatch(/^JM-[A-Z]{4}-\d{4}$/);
  });
});
