import {
  bank,
  company,
  director,
  LOOKED,
  NO_STRIPE,
  office,
  pwc,
  second,
  STRIPE,
  taxes,
  usual,
  yearly
} from './common';
import type { Sheet } from '../types';

const EXTENDED = (instead: string): Sheet['cards'] => ({
  stripe: 'preview',
  text: `Stripe reaches this country only through its partner Paystack. ${instead}`
});

const australia: Sheet = {
  id: 'AU',
  flag: 'au',
  name: 'Australia',
  currency: 'AUD',
  forms: [
    company({
      id: 'pty',
      short: 'Pty Ltd',
      long: 'Proprietary limited company',
      ending: 'Pty Ltd',
      also: ['Pty. Ltd.', 'Proprietary Limited'],
      fees: [['Registration at ASIC', 636]],
      steps: usual('ASIC', 1, 'ABN and tax file number', 14),
      text: 'One owner, one director, no least capital.'
    })
  ],
  names: 'It has to end with Pty Ltd.',
  words: ['bank', 'royal', 'anzac', 'commonwealth', 'university', 'trust'],
  who: 'Anybody. One director has to live in Australia, and every director needs an ID number.',
  needs: 'A director who lives there',
  wants: [director('One director has to live in Australia. Who is it?', 4_800), office('Australia', 420)],
  register: 'ASIC',
  taxOffice: 'Australian Taxation Office',
  numbers: { register: 'ACN', tax: 'ABN', taxLong: 'Australian Business Number' },
  papers: {
    certificate: 'Certificate of registration',
    articles: 'Constitution',
    extract: 'Company extract',
    standing: 'Current company extract',
    standingFee: 10
  },
  profit: { rate: 0.25, text: '25% for small and medium companies, 30% for others' },
  sales: { name: 'GST', rate: 0.1, over: 75_000 },
  social: { rate: 0.12, text: 'Employers pay 12% superannuation on top.' },
  duties: [
    yearly({
      title: 'Annual review of ASIC',
      due: 'a+60d',
      fee: 342,
      late: { flat: 102, perMonth: 163, most: 428, text: 'A$102 up to a month late, A$428 after it.' },
      ends: 12
    }),
    taxes({
      title: 'Company tax return',
      due: 'y+7m',
      late: { perMonth: 330, most: 1_650, text: 'One penalty unit for every 28 days.' }
    })
  ],
  banks: [
    bank('airwallex', 'Airwallex', 3, 'Online.'),
    bank('commbank', 'CommBank', 5, 'Wants ACN, ABN and the directors.', { inPerson: true })
  ],
  cards: { stripe: 'yes', text: 'Stripe works here.' },
  sources: [
    ['Fees of ASIC', 'https://www.asic.gov.au/for-business/payments-fees-and-invoices/asic-fees/'],
    pwc('australia'),
    STRIPE
  ],
  looked: LOOKED,
  open: ['price of a director', 'superannuation rate', 'GST threshold', 'penalty unit']
};

const newZealand: Sheet = {
  id: 'NZ',
  flag: 'nz',
  name: 'New Zealand',
  currency: 'NZD',
  forms: [
    company({
      id: 'limited',
      short: 'Limited',
      long: 'Limited company',
      ending: 'Limited',
      also: ['Ltd'],
      fees: [
        ['Name reservation', 11.5],
        ['Registration', 138]
      ],
      steps: usual('Companies Office', 1, 'IRD number', 2),
      text: 'Online, in a day.'
    })
  ],
  names: 'It has to end with Limited.',
  words: ['bank', 'royal', 'anzac', 'university', 'new zealand'],
  who: 'Anybody. One director has to live in New Zealand, or in Australia and be a director there.',
  needs: 'A director who lives there',
  wants: [director('One director has to live in New Zealand. Who is it?', 3_500), office('New Zealand', 360)],
  register: 'Companies Office',
  taxOffice: 'Inland Revenue',
  numbers: { register: 'Company number', tax: 'IRD number', taxLong: 'Inland Revenue number' },
  papers: {
    certificate: 'Certificate of incorporation',
    articles: 'Constitution',
    extract: 'Company extract',
    standing: 'Certificate of good standing',
    standingFee: 25
  },
  profit: { rate: 0.28, text: '28% of the profit' },
  sales: { name: 'GST', rate: 0.15, over: 60_000 },
  social: { rate: 0.035, text: 'Employers pay 3.5% KiwiSaver and an accident levy.' },
  duties: [
    yearly({
      title: 'Annual return',
      due: 'a+30d',
      fee: 52,
      late: { text: 'No fee, but the register takes the company off.' },
      ends: 6
    }),
    taxes({
      title: 'Income tax return (IR4)',
      due: '07-07',
      late: { flat: 50, text: 'From NZ$50, by size.' }
    })
  ],
  banks: [
    bank('anz', 'ANZ', 8, 'Wants to see the director.', { inPerson: true }),
    bank('wise', 'Wise Business', 3, 'Online.')
  ],
  cards: { stripe: 'yes', text: 'Stripe works here.' },
  sources: [pwc('new-zealand'), STRIPE],
  looked: LOOKED,
  open: ['fees of the Companies Office', 'KiwiSaver rate', 'price of a director']
};

const southAfrica: Sheet = {
  id: 'ZA',
  flag: 'za',
  name: 'South Africa',
  currency: 'ZAR',
  forms: [
    company({
      id: 'pty',
      short: '(Pty) Ltd',
      long: 'Private company',
      ending: '(Pty) Ltd',
      also: ['Pty Ltd', 'Proprietary Limited'],
      fees: [
        ['Name reservation', 50],
        ['Registration', 125]
      ],
      steps: usual('CIPC', 3, 'Income tax number from SARS', 2),
      text: 'Cheap, one person is enough.'
    })
  ],
  names: 'It has to end with (Pty) Ltd.',
  words: ['bank', 'south african', 'national', 'state', 'reserve'],
  who: 'Anybody, from any country, and one person is enough.',
  needs: 'An address there',
  wants: [office('South Africa', 3_600)],
  register: 'CIPC',
  taxOffice: 'SARS',
  numbers: {
    register: 'Registration number',
    tax: 'Income tax number',
    taxLong: 'Income tax reference number'
  },
  papers: {
    certificate: 'Registration certificate (COR 14.3)',
    articles: 'Memorandum of incorporation',
    extract: 'Disclosure certificate of the CIPC',
    standing: 'Certificate of confirmation',
    standingFee: 30
  },
  profit: { rate: 0.27, text: '27%, and less for small business corporations' },
  sales: { name: 'VAT', rate: 0.15, over: 2_300_000 },
  social: { rate: 0.02, text: 'Employers pay 1% unemployment insurance and 1% for training.' },
  duties: [
    yearly({
      title: 'Annual return and owners',
      due: 'a+30d',
      fee: 100,
      late: {
        flat: 50,
        text: 'R150 instead of R100, and the register takes the company off after two missed years.'
      },
      ends: 24
    }),
    taxes({
      title: 'Income tax return (ITR14)',
      due: 'y+12m',
      late: { perMonth: 250, most: 8_750, text: 'From R250 for every month.' }
    })
  ],
  banks: [
    bank('fnb', 'FNB', 4, 'Links to the CIPC and opens right after the registration.'),
    bank('capitec', 'Capitec Business', 5, 'Cheap.')
  ],
  cards: EXTENDED('Paystack, Yoco and PayFast take cards there.'),
  sources: [['Fees', 'https://www.cipc.co.za'], pwc('south-africa'), STRIPE],
  looked: LOOKED,
  open: ['price of an address', 'bank conditions']
};

const nigeria: Sheet = {
  id: 'NG',
  flag: 'ng',
  name: 'Nigeria',
  currency: 'NGN',
  forms: [
    company({
      id: 'ltd',
      short: 'Ltd',
      long: 'Private company limited by shares',
      ending: 'Ltd',
      also: ['Limited'],
      fees: [
        ['Name reservation', 500],
        ['Registration, up to ₦1 million of capital', 10_000],
        ['Stamp duty', 7_500]
      ],
      steps: usual('Corporate Affairs Commission', 5, 'Tax ID', 2),
      text: 'One owner. With an owner from abroad it needs ₦100 million of capital.'
    })
  ],
  names: 'It has to end with Ltd or Limited.',
  words: ['federal', 'national', 'state', 'bank', 'government', 'nigeria'],
  who: 'Anybody. With an owner from abroad it needs ₦100 million of capital and a business permit.',
  needs: 'Much capital for foreigners',
  wants: [
    {
      id: 'permit',
      when: 'abroad',
      ask: 'An owner from abroad needs a business permit and ₦100 million of capital on paper. How do you do it?',
      ways: [
        { id: 'firm', text: 'A lawyer files it all', fee: 1_500_000, days: 21 },
        { id: 'self', text: 'I file it myself', fee: 800_000, days: 40 }
      ]
    },
    office('Nigeria', 150_000)
  ],
  register: 'Corporate Affairs Commission',
  taxOffice: 'Nigeria Revenue Service',
  numbers: { register: 'RC number', tax: 'Tax ID', taxLong: 'Taxpayer Identification Number' },
  papers: {
    certificate: 'Certificate of incorporation',
    articles: 'Memorandum and articles of association',
    extract: 'Status report',
    standing: 'Letter of good standing',
    standingFee: 20_000
  },
  profit: { rate: 0, text: 'Nothing up to ₦100 million of sales, 30% above' },
  sales: { name: 'VAT', rate: 0.075, over: 100_000_000 },
  social: { rate: 0.11, text: 'Employers pay 10% pension and 1% accident cover on top.' },
  duties: [
    yearly({
      title: 'Annual return',
      due: 'a+42d',
      fee: 5_000,
      late: { flat: 1_000, perMonth: 3_000, most: 50_000, text: '₦1,000 and ₦100 for every day.' },
      ends: 120
    }),
    taxes({
      title: 'Income tax return',
      due: 'y+6m',
      late: {
        flat: 100_000,
        perMonth: 50_000,
        most: 650_000,
        text: '₦100,000 in the first month, ₦50,000 in each further one.'
      }
    })
  ],
  banks: [
    bank('moniepoint', 'Moniepoint', 2, 'In an app.'),
    bank('gtbank', 'GTBank', 7, 'Wants two references and the directors’ BVN.', {
      least: 50_000,
      inPerson: true
    })
  ],
  cards: EXTENDED('Paystack and Flutterwave take cards there.'),
  sources: [['Fees', 'https://www.cac.gov.ng'], pwc('nigeria'), STRIPE],
  looked: LOOKED,
  open: ['fees and late fees, on which pages differ', 'the permit for foreigners']
};

const kenya: Sheet = {
  id: 'KE',
  flag: 'ke',
  name: 'Kenya',
  currency: 'KES',
  forms: [
    company({
      id: 'ltd',
      short: 'Limited',
      long: 'Private limited company',
      ending: 'Limited',
      also: ['Ltd'],
      fees: [['Registration on eCitizen', 10_650]],
      steps: usual('Business Registration Service', 4, 'KRA PIN', 1),
      text: 'One owner, online.'
    })
  ],
  names: 'It has to end with Limited or Ltd.',
  words: ['bank', 'kenya', 'national', 'government', 'university'],
  who: 'Anybody, and one person is enough. Owners from abroad need a KRA PIN too.',
  needs: 'A tax PIN and an address there',
  wants: [office('Kenya', 24_000)],
  register: 'Business Registration Service',
  taxOffice: 'Kenya Revenue Authority',
  numbers: {
    register: 'Company number',
    tax: 'KRA PIN',
    taxLong: 'Personal Identification Number of the KRA'
  },
  papers: {
    certificate: 'Certificate of incorporation',
    articles: 'Articles of association',
    extract: 'Company profile (CR12)',
    standing: 'CR12 of today',
    standingFee: 650
  },
  profit: { rate: 0.3, text: '30% of the profit' },
  sales: { name: 'VAT', rate: 0.16, over: 5_000_000 },
  social: { rate: 0.075, text: 'Employers pay 6% NSSF up to a limit and 1.5% housing levy.' },
  duties: [
    yearly({
      title: 'Annual return',
      due: 'a+30d',
      fee: 1_000,
      late: { flat: 2_000, text: 'A late fee.' },
      ends: 60
    }),
    taxes({
      title: 'Income tax return',
      due: 'y+6m',
      late: { flat: 20_000, text: '20,000 shillings or 5% of the tax.' }
    })
  ],
  banks: [
    bank('equity', 'Equity Bank', 4, 'Wants certificate, CR12 and PIN.'),
    bank('kcb', 'KCB', 5, 'Similar.')
  ],
  cards: EXTENDED('Paystack, Pesapal and M-Pesa take payments there.'),
  sources: [['Fees', 'https://brs.go.ke'], pwc('kenya'), STRIPE],
  looked: LOOKED,
  open: ['fees of the yearly return', 'late fees']
};

const ghana: Sheet = {
  id: 'GH',
  flag: 'gh',
  name: 'Ghana',
  currency: 'GHS',
  forms: [
    company({
      id: 'ltd',
      short: 'LTD',
      long: 'Private company limited by shares',
      ending: 'LTD',
      also: ['Limited', 'Ltd'],
      fees: [
        ['Registration', 585],
        ['Tax of 1% on the capital', 50]
      ],
      steps: usual('Office of the Registrar of Companies', 5, 'TIN from the GRA', 2),
      text: 'Two directors, one of them in Ghana, and a secretary.'
    })
  ],
  names: 'It has to end with LTD.',
  words: ['bank', 'ghana', 'national', 'state', 'government'],
  who: 'Two directors and a secretary; one director lives in Ghana. Owners from abroad bring $500,000 when they own it alone.',
  needs: 'Two directors and a secretary',
  wants: [
    {
      id: 'second',
      when: 'always',
      ask: 'It needs a second director. Who is it?',
      ways: [
        { id: 'person', text: 'Somebody I know', asks: 'First and last name' },
        { id: 'nominee', text: 'A firm that does this for others', fee: 6_000, yearly: true }
      ]
    },
    {
      id: 'secretary',
      when: 'always',
      ask: 'Who is the secretary?',
      ways: [
        { id: 'firm', text: 'A firm that does this for others', fee: 3_000, yearly: true },
        { id: 'person', text: 'Somebody I know', asks: 'First and last name' }
      ]
    },
    office('Ghana', 4_800)
  ],
  register: 'Office of the Registrar of Companies',
  taxOffice: 'Ghana Revenue Authority',
  numbers: { register: 'Company number', tax: 'TIN', taxLong: 'Taxpayer Identification Number' },
  papers: {
    certificate: 'Certificate of incorporation',
    articles: 'Constitution',
    extract: 'Company profile',
    standing: 'Certificate of good standing',
    standingFee: 300
  },
  profit: { rate: 0.25, text: '25% of the profit' },
  sales: { name: 'VAT', rate: 0.15, over: 750_000 },
  social: { rate: 0.13, text: 'Employers pay 13% SSNIT on top.' },
  duties: [
    yearly({
      title: 'Annual return',
      due: 'a+42d',
      fee: 175,
      late: { flat: 500, text: 'A penalty for the company and its officers.' },
      ends: 24
    }),
    taxes({
      title: 'Income tax return',
      due: 'y+4m',
      late: { flat: 500, text: '500 cedis and 10 more for every day.' }
    })
  ],
  banks: [
    bank('ecobank', 'Ecobank', 6, 'Wants certificate, constitution, TIN and Ghana Cards.', {
      inPerson: true
    }),
    bank('gcb', 'GCB Bank', 7, 'Similar.', { inPerson: true })
  ],
  cards: EXTENDED('Paystack, Hubtel and mobile money take payments there.'),
  sources: [['Fees 2026', 'https://orc.gov.gh'], pwc('ghana'), STRIPE],
  looked: LOOKED,
  open: ['VAT threshold', 'late fees', 'price of director and secretary']
};

const egypt: Sheet = {
  id: 'EG',
  flag: 'eg',
  name: 'Egypt',
  currency: 'EGP',
  forms: [
    company({
      id: 'llc',
      short: 'LLC',
      long: 'Limited liability company',
      ending: 'LLC',
      type: 'LLC',
      also: ['L.L.C.'],
      fees: [
        ['Registration at GAFI', 4_500],
        ['Lawyer for the articles', 8_000]
      ],
      steps: usual('GAFI, the investment authority', 5, 'Tax card', 7),
      text: 'Two partners. For one owner alone there is the one person company.'
    })
  ],
  names: 'It has to say what the company does, and end with LLC.',
  words: ['egypt', 'misr', 'bank', 'national'],
  who: 'Two partners and a manager, from any country. Foreigners wait for a security check.',
  needs: 'A second partner',
  wants: [second('An LLC needs a second partner. Who is it?', 20_000), office('Egypt', 24_000)],
  register: 'GAFI',
  taxOffice: 'Egyptian Tax Authority',
  numbers: { register: 'Commercial register number', tax: 'TRN', taxLong: 'Tax Registration Number' },
  papers: {
    certificate: 'Certificate of incorporation',
    articles: 'Articles of association',
    extract: 'Extract from the commercial register',
    standing: 'Extract from the commercial register of today',
    standingFee: 200
  },
  profit: { rate: 0.225, text: '22.5% of the profit' },
  sales: { name: 'VAT', rate: 0.14, over: 500_000 },
  social: { rate: 0.1875, text: 'Employers pay 18.75% on top.' },
  duties: [
    taxes({
      title: 'Income tax return',
      due: '04-30',
      late: { flat: 3_000, text: 'A fine from 3,000 pounds.' }
    })
  ],
  banks: [
    bank('cib', 'CIB', 10, 'Wants the register, the tax card and the managers in person.', { inPerson: true })
  ],
  cards: {
    stripe: 'no',
    text: `Stripe opens no accounts for companies in Egypt. Paymob and Fawry take payments there. ${NO_STRIPE}`
  },
  sources: [pwc('egypt'), STRIPE],
  looked: LOOKED,
  open: ['fees of GAFI and a lawyer', 'fines']
};

export const AFRICA_PACIFIC: Sheet[] = [australia, newZealand, southAfrica, nigeria, kenya, ghana, egypt];
