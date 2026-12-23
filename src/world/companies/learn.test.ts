import { expect, it } from 'vitest';
import { isPoor, sheetFrom } from './learn';

/** What came back for Iceland, as it was given. */
const answer: Parameters<typeof sheetFrom>[2] = {
  currency: 'ISK (Icelandic krona)',
  form: {
    short: 'ehf.',
    long: 'einkahlutafélag',
    ending: 'ehf. (private limited company) after the name',
    owned_like: 'LLC'
  },
  fees: [{ label: 'Registration', units: 90_000 }],
  capital_least: 500_000,
  capital_paid: 100,
  register: 'Skatturinn (company register)',
  tax_office: 'Skatturinn',
  register_days: 5,
  tax_days: 5,
  words: ['banki'],
  who: 'One founder is enough.',
  needs: 'Passport, address',
  local_person: true,
  local_person_fee: 180_000,
  address_fee: 0,
  register_number: 'Kennitala',
  tax_number: 'Kennitala',
  tax_number_long: 'number of the company',
  papers: { certificate: 'Certificate', articles: 'Articles', extract: 'Extract', standing: 'Standing' },
  profit_rate: 20,
  profit_text: '20% on profit.',
  sales_name: 'VSK',
  sales_rate: 0.24,
  sales_over: 2_000_000,
  social_text: 'About 6.85% on top.',
  yearly_title: 'Annual accounts',
  yearly_due: '06-30',
  yearly_fee: 3500,
  yearly_late: 50_000,
  yearly_late_text: 'A fine.',
  months_until_struck_off: 12,
  tax_due: 'by 09-01',
  tax_late: 10_000,
  tax_late_text: 'A surcharge.',
  banks: [{ name: 'Landsbankinn', days: 10, text: 'Wants the papers.', in_person: true }],
  stripe: false,
  cards_text: 'Local banks take cards.',
  open: ['fees not confirmed']
};

it('makes a sheet of a country out of what was looked up, and sees when somebody only had doubts', () => {
  const sheet = sheetFrom('IS', 'Iceland', answer, Date.UTC(2027, 0, 2));
  expect(sheet.currency).toBe('ISK');
  expect(sheet.forms[0]).toMatchObject({ ending: 'ehf.', capital: { least: 500_000, paidPart: 1 } });
  expect(sheet.profit.rate).toBe(0.2);
  expect(sheet.duties.map(({ due }) => due)).toEqual(['06-30', '09-01']);
  expect(sheet.wants.find(({ id }) => id === 'address')!.ways[0].fee).toBeGreaterThan(0);
  expect(isPoor(answer)).toBe(false);
  expect(isPoor({ ...answer, register: 'Ministry of Justice (not verified)' })).toBe(true);
});
