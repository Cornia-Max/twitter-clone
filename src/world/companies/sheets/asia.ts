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

const CARDS = { stripe: 'yes' as const, text: 'Stripe works here.' };
const none = (country: string, instead: string): Sheet['cards'] => ({
  stripe: 'no',
  text: `Stripe opens no accounts for companies in ${country}. ${instead} ${NO_STRIPE}`
});

const israel: Sheet = {
  id: 'IL',
  flag: 'il',
  name: 'Israel',
  currency: 'ILS',
  forms: [
    company({
      id: 'ltd',
      short: 'Ltd.',
      long: 'Private company limited by shares',
      ending: 'Ltd.',
      also: ['Ltd', 'Limited'],
      fees: [
        ['Registration online', 2_200],
        ['Lawyer, who certifies the signatures', 2_500]
      ],
      steps: usual('Registrar of Companies', 5, 'Tax and VAT file', 10),
      text: 'What every start-up there is.'
    })
  ],
  names: 'It has to end with Ltd., in Hebrew בע״מ.',
  words: ['bank', 'state', 'israel', 'university'],
  who: 'Anybody, and one person is enough. A lawyer certifies who signed.',
  needs: 'A lawyer who certifies it',
  wants: [
    director('The tax office wants a representative who lives in Israel. Who is it?', 6_000),
    office('Israel', 2_400)
  ],
  register: 'Registrar of Companies',
  taxOffice: 'Israel Tax Authority',
  numbers: {
    register: 'Company number',
    tax: 'Company number (tax file)',
    taxLong: 'The company number is the tax number too'
  },
  papers: {
    certificate: 'Certificate of incorporation',
    articles: 'Articles of association',
    extract: 'Extract from the register',
    standing: 'Certificate of good standing',
    standingFee: 90
  },
  profit: { rate: 0.23, text: '23% of the profit' },
  sales: { name: 'VAT', rate: 0.18, over: 0 },
  social: { rate: 0.0451, text: 'Employers pay 4.51% to 7.6% and a pension on top.' },
  duties: [
    yearly({
      title: 'Yearly fee and report',
      due: '12-31',
      fee: 1_300,
      late: { flat: 500, text: 'A higher fee, and the register calls it a company in breach.' },
      ends: 36
    }),
    taxes({
      title: 'Yearly tax return',
      due: 'y+5m',
      late: { perMonth: 550, most: 6_600, text: 'A fine for every two weeks.' }
    })
  ],
  banks: [
    bank('leumi', 'Bank Leumi', 12, 'Wants every owner in person and a lot of papers.', { inPerson: true }),
    bank('hapoalim', 'Bank Hapoalim', 12, 'Similar.', { inPerson: true })
  ],
  cards: none('Israel', 'Tranzila, PayPlus and PayPal take cards there.'),
  sources: [
    ['Yearly fee', 'https://www.gov.il/en/service/company_partnership_annual_payment'],
    pwc('israel'),
    STRIPE
  ],
  looked: LOOKED,
  open: ['all fees of the register', 'price of a lawyer', 'fines']
};

const emirates: Sheet = {
  id: 'AE',
  flag: 'ae',
  name: 'United Arab Emirates',
  inside: 'the Emirates',
  currency: 'AED',
  forms: [
    company({
      id: 'fz',
      short: 'FZCO',
      long: 'Free zone company in Dubai',
      ending: 'FZCO',
      also: ['FZ-LLC', 'FZE', 'L.L.C-FZ'],
      type: 'LLC',
      fees: [['Licence of the free zone, without a visa', 12_500, 'Paid again every year']],
      steps: [
        { text: 'Name and activity allowed', days: 2 },
        { text: 'Licence of the free zone', days: 5, gives: 'company' },
        { text: 'Number for corporate tax from the FTA', days: 10, gives: 'tax' }
      ],
      text: 'Owned by one person from abroad. For business outside of the mainland.'
    })
  ],
  names: 'No religion, no names of families or rulers, and what the licence allows.',
  words: ['dubai', 'emirates', 'allah', 'islamic', 'bank', 'sheikh'],
  who: 'Anybody, and one person is enough. The licence lists what the company may do.',
  needs: 'A licence, every year',
  wants: [
    {
      id: 'visa',
      when: 'abroad',
      ask: 'Do you want a visa to live there? Most banks open accounts only for somebody who has one.',
      ways: [
        { id: 'none', text: 'No visa' },
        { id: 'visa', text: 'An investor visa with it', fee: 9_930, days: 14 }
      ]
    }
  ],
  register: 'Free zone authority',
  taxOffice: 'Federal Tax Authority',
  numbers: { register: 'Licence number', tax: 'TRN', taxLong: 'Tax Registration Number' },
  papers: {
    certificate: 'Certificate of formation and trade licence',
    articles: 'Articles of association',
    extract: 'Share certificate and register',
    standing: 'Certificate of good standing',
    standingFee: 500
  },
  profit: { rate: 0.09, text: '9% above 375,000 dirhams of profit, nothing below' },
  sales: { name: 'VAT', rate: 0.05, over: 375_000 },
  social: { rate: 0.0833, text: 'Employers put 5.83% to 8.33% aside for the end of the job.' },
  duties: [
    yearly({
      title: 'Renewal of the licence',
      due: 'a+0d',
      fee: 12_500,
      late: { flat: 1_500, perMonth: 500, most: 7_500, text: 'A fine, and the bank freezes the account.' },
      ends: 6
    }),
    taxes({
      title: 'Corporate tax return',
      due: 'y+9m',
      late: {
        perMonth: 500,
        most: 12_000,
        text: '500 dirhams a month, 1,000 after a year. Whoever registers late pays 10,000.'
      }
    })
  ],
  banks: [
    bank('wio', 'Wio Business', 5, 'In an app, for people with an Emirates ID.', { inPerson: true }),
    bank('enbd', 'Emirates NBD', 25, 'Wants a visa, contracts with customers and a large balance.', {
      least: 50_000,
      inPerson: true
    })
  ],
  cards: CARDS,
  sources: [
    ['What free zones cost', 'https://www.meydanfz.ae/blog/minimum-investment-to-start-business-dubai'],
    pwc('united-arab-emirates'),
    STRIPE
  ],
  looked: LOOKED,
  open: ['fines', 'the price, which differs by free zone']
};

const saudi: Sheet = {
  id: 'SA',
  flag: 'sa',
  name: 'Saudi Arabia',
  currency: 'SAR',
  forms: [
    company({
      id: 'llc',
      short: 'LLC',
      long: 'Limited liability company',
      ending: 'LLC',
      also: ['Ltd.', 'Co. Ltd.'],
      type: 'LLC',
      fees: [
        ['Commercial registration', 1_200],
        ['Publication of the articles', 500]
      ],
      steps: usual('Ministry of Commerce', 7, 'ZATCA', 5),
      text: 'One owner is enough.'
    })
  ],
  names: 'An Arabic name, or one the ministry allows.',
  words: ['saudi', 'royal', 'bank', 'makkah', 'islamic'],
  who: 'Saudis directly. An owner from abroad needs a licence of the investment ministry first.',
  needs: 'A licence for foreign investors',
  wants: [
    {
      id: 'misa',
      when: 'abroad',
      ask: 'An owner from abroad needs a licence of the investment ministry (MISA). How do you do it?',
      ways: [
        { id: 'firm', text: 'An adviser files it', fee: 15_000, days: 21 },
        { id: 'self', text: 'I file it myself, with accounts of a company I have', fee: 2_000, days: 45 }
      ]
    },
    office('Saudi Arabia', 6_000)
  ],
  register: 'Ministry of Commerce',
  taxOffice: 'ZATCA',
  numbers: { register: 'CR number', tax: 'VAT number', taxLong: 'Number of the tax authority' },
  papers: {
    certificate: 'Commercial registration',
    articles: 'Articles of association',
    extract: 'Extract from the commercial register',
    standing: 'Certificate of good standing',
    standingFee: 100
  },
  profit: { rate: 0.2, text: '20% for owners from abroad, 2.5% zakat for Saudis' },
  sales: { name: 'VAT', rate: 0.15, over: 375_000 },
  social: { rate: 0.1175, text: 'Employers pay 11.75% for Saudis and 2% for others.' },
  duties: [
    yearly({
      title: 'Yearly confirmation of the register',
      due: 'a+0d',
      late: { flat: 1_000, text: 'The registration is suspended.' },
      ends: 12
    }),
    taxes({
      title: 'Tax or zakat return',
      due: 'y+4m',
      late: { flat: 1_000, text: '1% of the income, at most 20,000 riyals.' }
    })
  ],
  banks: [
    bank(
      'alrajhi',
      'Al Rajhi Bank',
      14,
      'Wants the registration, the articles and the manager with an Iqama.',
      { inPerson: true }
    )
  ],
  cards: none('Saudi Arabia', 'Moyasar and Tap take cards there, with mada.'),
  sources: [pwc('saudi-arabia'), STRIPE],
  looked: LOOKED,
  open: ['fees, on which advisers differ', 'the licence for foreign investors']
};

const india: Sheet = {
  id: 'IN',
  flag: 'in',
  name: 'India',
  currency: 'INR',
  forms: [
    company({
      id: 'pvt',
      short: 'Pvt. Ltd.',
      long: 'Private limited company',
      ending: 'Private Limited',
      also: ['Pvt. Ltd.', 'Pvt Ltd'],
      fees: [
        ['Name and SPICe+ form', 1_000, 'No filing fee up to 15 lakh of capital'],
        ['Digital signatures', 3_000],
        ['Stamp duty of the state', 2_460],
        ['Company secretary for the papers', 6_000]
      ],
      steps: [
        { text: 'Digital signatures and name', days: 4 },
        { text: 'SPICe+ at the Ministry of Corporate Affairs', days: 7, gives: 'company' },
        { text: 'PAN and TAN', days: 2, gives: 'tax' }
      ],
      text: 'What investors expect. Two owners and two directors.'
    }),
    company({
      id: 'opc',
      short: 'OPC',
      long: 'One person company',
      ending: '(OPC) Private Limited',
      fees: [
        ['Name and SPICe+ form', 1_000],
        ['Digital signature', 1_500],
        ['Stamp duty of the state', 2_460],
        ['Company secretary for the papers', 5_000]
      ],
      steps: usual('SPICe+ at the Ministry of Corporate Affairs', 9, 'PAN and TAN', 2),
      text: 'For one owner alone, who has to be Indian.'
    })
  ],
  names: 'It has to end with Private Limited, and the ministry allows the name first.',
  words: ['india', 'bank', 'national', 'government', 'reserve', 'gandhi'],
  who: 'Two owners and two directors. One director has to live in India for 182 days a year.',
  needs: 'Two people, one who lives there',
  wants: [
    second('A private limited company needs a second director and owner. Who is it?', 40_000),
    director('One director has to live in India. Who is it?', 120_000),
    office('India', 12_000)
  ],
  register: 'Registrar of Companies (MCA)',
  taxOffice: 'Income Tax Department',
  numbers: { register: 'CIN', tax: 'PAN', taxLong: 'Permanent Account Number' },
  papers: {
    certificate: 'Certificate of incorporation',
    articles: 'Memorandum and articles of association',
    extract: 'Master data of the company',
    standing: 'Certificate of good standing',
    standingFee: 500
  },
  profit: { rate: 0.25, text: 'About 25%: 22%, with surcharge and cess' },
  sales: { name: 'GST', rate: 0.18, over: 2_000_000 },
  social: { rate: 0.13, text: 'Employers pay 12% provident fund and 1% costs on top.' },
  duties: [
    yearly({
      title: 'Accounts and annual return (AOC-4, MGT-7A)',
      due: '10-30',
      fee: 600,
      late: {
        perMonth: 6_000,
        most: 200_000,
        text: '₹100 for every day and each of the two forms, without an end.'
      },
      ends: 24
    }),
    taxes({
      title: 'Income tax return (ITR-6)',
      due: '10-31',
      late: { flat: 5_000, text: '₹5,000 and interest.' }
    })
  ],
  banks: [
    bank('hdfc', 'HDFC Bank', 6, 'Wants the certificate, PAN and a board resolution.', { least: 10_000 }),
    bank('icici', 'ICICI Bank', 5, 'Opens accounts right after the certificate.', { least: 10_000 })
  ],
  cards: {
    stripe: 'preview',
    text: 'Stripe takes new companies in India only by invitation. Razorpay, Cashfree and UPI are what founders use there.'
  },
  sources: [
    [
      'Costs of a private limited company',
      'https://www.indiafilings.com/learn/how-much-does-it-cost-to-register-a-company/'
    ],
    pwc('india'),
    STRIPE
  ],
  looked: LOOKED,
  open: ['dates and late fees of the yearly forms', 'price of a director', 'provident fund']
};

const pakistan: Sheet = {
  id: 'PK',
  flag: 'pk',
  name: 'Pakistan',
  currency: 'PKR',
  forms: [
    company({
      id: 'smc',
      short: 'SMC-Pvt Ltd',
      long: 'Company with a single member',
      ending: '(SMC-Private) Limited',
      also: ['(Pvt.) Ltd.', 'Private Limited'],
      fees: [
        ['Name reservation', 200],
        ['Registration online', 2_500]
      ],
      steps: usual('Securities and Exchange Commission (SECP)', 3, 'NTN from the FBR', 3),
      text: 'One owner. Online with the SECP.'
    })
  ],
  names: 'It has to end with (SMC-Private) Limited or (Private) Limited.',
  words: ['pakistan', 'bank', 'national', 'government', 'quaid', 'islamic'],
  who: 'Anybody. Owners from abroad wait for a clearance of the interior ministry.',
  needs: 'A clearance for foreigners',
  wants: [office('Pakistan', 60_000)],
  register: 'SECP',
  taxOffice: 'Federal Board of Revenue',
  numbers: { register: 'CUIN', tax: 'NTN', taxLong: 'National Tax Number' },
  papers: {
    certificate: 'Certificate of incorporation',
    articles: 'Memorandum and articles of association',
    extract: 'Certified copy of Form A',
    standing: 'Certificate of good standing',
    standingFee: 1_000
  },
  profit: { rate: 0.2, text: '20% for a small company, 29% for others' },
  sales: { name: 'Sales tax', rate: 0.18, over: 0, text: 'Services by province, 13% to 16%' },
  social: { rate: 0.11, text: 'Employers pay social security and old-age benefits, on a low base.' },
  duties: [
    yearly({
      title: 'Annual return (Form A)',
      due: 'a+30d',
      fee: 1_000,
      late: { flat: 5_000, text: 'Extra fees, and a penalty.' },
      ends: 36
    }),
    taxes({
      title: 'Income tax return',
      due: '12-31',
      late: { flat: 50_000, text: 'A penalty, and the company leaves the list of active taxpayers.' }
    })
  ],
  banks: [
    bank('meezan', 'Meezan Bank', 10, 'Wants the SECP papers, NTN and a board resolution.', {
      inPerson: true
    }),
    bank('hbl', 'HBL', 10, 'Similar.', { inPerson: true })
  ],
  cards: none('Pakistan', 'PayFast, Safepay and JazzCash take payments there; PayPal does not work.'),
  sources: [pwc('pakistan'), STRIPE],
  looked: LOOKED,
  open: ['fees of the SECP', 'penalties', 'social security']
};

const bangladesh: Sheet = {
  id: 'BD',
  flag: 'bd',
  name: 'Bangladesh',
  currency: 'BDT',
  forms: [
    company({
      id: 'pvt',
      short: 'Pvt. Ltd.',
      long: 'Private limited company',
      ending: 'Limited',
      also: ['Ltd.', 'Private Limited'],
      fees: [
        ['Name clearance', 230],
        ['Registration and stamps', 12_000],
        ['Trade licence', 10_000]
      ],
      steps: usual('RJSC', 10, 'TIN and VAT number', 5),
      text: 'Needs two owners and two directors.'
    })
  ],
  names: 'It has to end with Limited or Ltd., with a clearance of the name.',
  words: ['bangladesh', 'bank', 'national', 'government', 'bangabandhu'],
  who: 'Two owners and two directors, from any country. Money from abroad has to arrive by bank first.',
  needs: 'Two people, money by bank',
  wants: [second('It needs a second director and owner. Who is it?', 60_000), office('Bangladesh', 60_000)],
  register: 'RJSC',
  taxOffice: 'National Board of Revenue',
  numbers: { register: 'Registration number', tax: 'TIN', taxLong: 'Taxpayer Identification Number' },
  papers: {
    certificate: 'Certificate of incorporation',
    articles: 'Memorandum and articles of association',
    extract: 'Form XII, list of directors',
    standing: 'Certificate of good standing',
    standingFee: 1_000
  },
  profit: { rate: 0.275, text: '27.5%, less when all money goes through banks' },
  sales: { name: 'VAT', rate: 0.15, over: 30_000_000, text: '4% turnover tax below it' },
  social: { rate: null, text: 'No duty to insure staff.' },
  duties: [
    yearly({
      title: 'Annual return (Schedule X)',
      due: 'a+21d',
      fee: 1_500,
      late: { flat: 2_000, text: 'A late fee for each form.' },
      ends: 36
    }),
    taxes({
      title: 'Income tax return',
      due: '09-15',
      late: { flat: 10_000, text: '10% of the last tax, and a sum for each day.' }
    })
  ],
  banks: [bank('brac', 'BRAC Bank', 10, 'Wants RJSC papers, trade licence and TIN.', { inPerson: true })],
  cards: none('Bangladesh', 'SSLCommerz and bKash take payments there; PayPal does not work.'),
  sources: [pwc('bangladesh'), STRIPE],
  looked: LOOKED,
  open: ['fees of the RJSC', 'the standard tax rate of a private company', 'VAT threshold', 'late fees']
};

const singapore: Sheet = {
  id: 'SG',
  flag: 'sg',
  name: 'Singapore',
  currency: 'SGD',
  forms: [
    company({
      id: 'pte',
      short: 'Pte. Ltd.',
      long: 'Private company limited by shares',
      ending: 'Pte. Ltd.',
      also: ['Private Limited', 'Pte Ltd'],
      fees: [
        ['Name', 15],
        ['Registration', 300]
      ],
      steps: usual('ACRA', 1, 'UEN is the tax number too', 0.1),
      text: 'One day, one owner, one dollar.'
    })
  ],
  names: 'It has to end with Pte. Ltd.',
  words: ['bank', 'singapore', 'temasek', 'university', 'finance'],
  who: 'Anybody. One director has to live in Singapore, and a secretary has to be there within six months.',
  needs: 'A director who lives there',
  wants: [
    director('One director has to live in Singapore. Who is it?', 2_400),
    {
      id: 'secretary',
      when: 'always',
      ask: 'Who is the company secretary? It may not be the only director.',
      ways: [
        { id: 'firm', text: 'A firm that does this for others', fee: 600, yearly: true },
        { id: 'person', text: 'Somebody I know there', asks: 'First and last name' }
      ]
    },
    office('Singapore', 300)
  ],
  register: 'ACRA',
  taxOffice: 'IRAS',
  numbers: { register: 'UEN', tax: 'UEN', taxLong: 'Unique Entity Number' },
  papers: {
    certificate: 'Certificate confirming incorporation',
    articles: 'Constitution',
    extract: 'Business profile (Bizfile)',
    standing: 'Certificate of good standing',
    standingFee: 15.5
  },
  profit: { rate: 0.17, text: '17%, and a new company pays far less on its first S$200,000' },
  sales: { name: 'GST', rate: 0.09, over: 1_000_000 },
  social: { rate: 0.17, text: 'Employers pay 17% CPF for citizens and residents.' },
  duties: [
    yearly({
      title: 'Annual return',
      due: 'y+7m',
      fee: 60,
      late: { flat: 300, perMonth: 100, most: 600, text: 'S$300, and S$600 after three months.' },
      ends: 24
    }),
    taxes({
      title: 'Income tax return (Form C-S)',
      due: '11-30',
      late: { flat: 200, text: 'A fine, and IRAS guesses the income.' }
    })
  ],
  banks: [
    bank('aspire', 'Aspire', 3, 'Online, also for owners abroad.'),
    bank('dbs', 'DBS', 10, 'Wants the directors on video or in person.', { least: 1_000 })
  ],
  cards: { stripe: 'yes', text: 'Stripe works here. Customers expect PayNow.' },
  sources: [['Fees and dates', 'https://www.acra.gov.sg'], pwc('singapore'), STRIPE],
  looked: LOOKED,
  open: ['price of a director and of a secretary']
};

const hongKong: Sheet = {
  id: 'HK',
  flag: 'hk',
  name: 'Hong Kong',
  currency: 'HKD',
  forms: [
    company({
      id: 'limited',
      short: 'Limited',
      long: 'Private company limited by shares',
      ending: 'Limited',
      also: ['Ltd', 'Ltd.'],
      fees: [
        ['Registration online', 1_545],
        ['Business registration, one year', 2_350]
      ],
      steps: usual('Companies Registry', 1, 'Business registration certificate', 0.5),
      text: 'One day. One owner from anywhere.'
    })
  ],
  names: 'It has to end with Limited.',
  words: ['bank', 'government', 'trust', 'hong kong'],
  who: 'Anybody, and one person is enough. The secretary has to live or sit in Hong Kong.',
  needs: 'A secretary and an address there',
  wants: [
    {
      id: 'secretary',
      when: 'always',
      ask: 'The secretary has to sit in Hong Kong. Who is it?',
      ways: [
        { id: 'firm', text: 'A licensed firm, with an address', fee: 2_800, yearly: true },
        { id: 'person', text: 'Somebody I know there', asks: 'First and last name' }
      ]
    }
  ],
  register: 'Companies Registry',
  taxOffice: 'Inland Revenue Department',
  numbers: { register: 'Company number', tax: 'BR number', taxLong: 'Business Registration Number' },
  papers: {
    certificate: 'Certificate of incorporation',
    articles: 'Articles of association',
    extract: 'Extract from the register',
    standing: 'Certificate of continuing registration',
    standingFee: 160
  },
  profit: { rate: 0.0825, text: '8.25% on the first HK$2 million of profit, 16.5% above' },
  social: { rate: 0.05, text: 'Employers pay 5% into the MPF.' },
  duties: [
    yearly({
      title: 'Annual return (NAR1) and business registration',
      due: 'a+42d',
      fee: 2_455,
      late: { flat: 765, perMonth: 230, most: 3_375, text: 'HK$870 instead of HK$105, up to HK$3,480.' },
      ends: 36
    }),
    taxes({
      title: 'Profits tax return',
      due: 'y+4m',
      late: { flat: 1_200, text: 'A fine, and later a summons.' }
    })
  ],
  banks: [
    bank('airwallex', 'Airwallex', 4, 'Online, also for owners abroad.'),
    bank('hsbc', 'HSBC', 21, 'Wants contracts, a plan and a meeting.', { least: 10_000, inPerson: true })
  ],
  cards: CARDS,
  sources: [['Fees', 'https://www.cr.gov.hk/en/services/fees.htm'], pwc('hong-kong-sar'), STRIPE],
  looked: LOOKED,
  open: ['price of a secretary', 'fine for a late tax return']
};

const china: Sheet = {
  id: 'CN',
  flag: 'cn',
  name: 'China',
  currency: 'CNY',
  forms: [
    company({
      id: 'llc',
      short: 'Co., Ltd.',
      long: 'Limited liability company',
      ending: 'Co., Ltd.',
      also: ['Ltd.', 'Limited'],
      type: 'LLC',
      fees: [
        ['Registration', 0, 'The state takes nothing'],
        ['Agent for papers and seals', 6_000]
      ],
      capital: { least: 1, paidPart: 0 },
      steps: [
        { text: 'Name approved', days: 3 },
        { text: 'Business licence from the market regulator', days: 12, gives: 'company' },
        { text: 'Seals, tax office and bank', days: 12, gives: 'tax' }
      ],
      text: 'With an owner from abroad it is a WFOE. The capital follows within five years.'
    })
  ],
  names: 'A Chinese name with town, brand, trade and form.',
  words: ['china', 'chinese', 'national', 'bank', 'party', 'state'],
  who: 'Anybody, outside of the trades on the negative list. Internet services for the public often need a licence too.',
  needs: 'Papers with apostille, seals',
  wants: [
    {
      id: 'apostille',
      when: 'abroad',
      ask: 'Your papers need an apostille and a translation. Who does that?',
      ways: [
        { id: 'firm', text: 'An agent does it', fee: 4_000, days: 14 },
        { id: 'self', text: 'I do it myself', fee: 900, days: 28 }
      ]
    },
    office('China', 12_000)
  ],
  register: 'Administration for Market Regulation',
  taxOffice: 'State Taxation Administration',
  numbers: {
    register: 'Unified social credit code',
    tax: 'Unified social credit code',
    taxLong: 'One code for register and tax'
  },
  papers: {
    certificate: 'Business licence',
    articles: 'Articles of association',
    extract: 'Extract from the credit information system',
    standing: 'Certificate of good standing',
    standingFee: 0
  },
  profit: { rate: 0.25, text: '25%, and about 5% for small companies with a low profit' },
  sales: { name: 'VAT', rate: 0.06, over: 5_000_000, text: '1% for small ones' },
  social: { rate: 0.3, text: 'Employers pay about 25% to 35% on top, by city.' },
  duties: [
    yearly({
      title: 'Annual report to the market regulator',
      due: '06-30',
      late: { flat: 0, text: 'The company is put on the public list of abnormal operations.' },
      ends: 36
    }),
    taxes({
      title: 'Yearly settlement of the income tax',
      due: '05-31',
      late: { flat: 2_000, text: 'A fine up to 10,000 yuan, and 0.05% a day on the tax.' }
    })
  ],
  banks: [
    bank('icbc', 'ICBC', 15, 'Wants the legal representative in person, with all seals.', { inPerson: true }),
    bank('cmb', 'China Merchants Bank', 15, 'Similar.', { inPerson: true })
  ],
  cards: none(
    'mainland China',
    'WeChat Pay and Alipay take payments there, for companies with a Chinese licence and account.'
  ),
  sources: [pwc('peoples-republic-of-china'), STRIPE],
  looked: LOOKED,
  open: ['prices of agents', 'how long offices take', 'social insurance', 'fines']
};

const japan: Sheet = {
  id: 'JP',
  flag: 'jp',
  name: 'Japan',
  currency: 'JPY',
  forms: [
    company({
      id: 'gk',
      short: 'GK',
      long: 'Limited company (godo kaisha)',
      ending: 'GK',
      also: ['G.K.', 'Godo Kaisha'],
      type: 'LLC',
      fees: [['Registration tax', 60_000]],
      steps: usual('Legal Affairs Bureau', 10, 'Corporate number and tax office', 7),
      text: 'Cheap and quick, without a notary.'
    }),
    company({
      id: 'kk',
      short: 'KK',
      long: 'Stock company (kabushiki kaisha)',
      ending: 'KK',
      also: ['K.K.', 'Kabushiki Kaisha', 'Co., Ltd.'],
      fees: [
        ['Registration tax', 150_000],
        ['Notary for the articles', 32_000]
      ],
      steps: usual('Notary and Legal Affairs Bureau', 14, 'Corporate number and tax office', 7),
      text: 'What customers and investors trust.'
    })
  ],
  names: 'GK or KK stands in the name.',
  words: ['bank', 'nippon bank', 'insurance', 'university'],
  who: 'Anybody. The capital has to arrive on the account of somebody with a bank account in Japan.',
  needs: 'A bank account there for the capital',
  wants: [
    director('The capital has to arrive on a bank account in Japan. Whose?', 150_000),
    office('Japan', 60_000)
  ],
  register: 'Legal Affairs Bureau',
  taxOffice: 'National Tax Agency',
  numbers: { register: 'Registration number', tax: 'Corporate number', taxLong: 'Hojin bango' },
  papers: {
    certificate: 'Certificate of registered matters',
    articles: 'Articles of incorporation (teikan)',
    extract: 'Extract from the register (tokibo)',
    standing: 'Extract, not older than three months',
    standingFee: 600
  },
  profit: { rate: 0.25, text: '15% to 23.2% for the state, about 25% to 34% with town and prefecture' },
  sales: { name: 'Consumption tax', rate: 0.1, over: 10_000_000 },
  social: { rate: 0.155, text: 'Employers pay about 15% on top.' },
  duties: [
    taxes({
      title: 'Tax returns of the company',
      due: 'y+2m',
      late: { flat: 5_000, text: '15% to 20% of the tax. After two years in a row the blue return is gone.' }
    })
  ],
  banks: [
    bank('gmo', 'GMO Aozora Net Bank', 7, 'Online. Kinder to new companies.'),
    bank('smbc', 'SMBC', 20, 'Says no to many new companies with owners abroad.', { inPerson: true })
  ],
  cards: { stripe: 'yes', text: 'Stripe works here. Customers also pay at the convenience store.' },
  sources: [pwc('japan'), STRIPE],
  looked: LOOKED,
  open: ['registration tax and notary', 'employers’ share', 'sales tax threshold']
};

const korea: Sheet = {
  id: 'KR',
  flag: 'kr',
  name: 'South Korea',
  currency: 'KRW',
  forms: [
    company({
      id: 'co',
      short: 'Co., Ltd.',
      long: 'Stock company (jusik hoesa)',
      ending: 'Co., Ltd.',
      also: ['Inc.', 'Ltd.'],
      fees: [
        ['Registration tax in Seoul', 405_000],
        ['Scrivener and seal', 600_000]
      ],
      steps: usual('Court registry', 7, 'Business registration at the tax office', 4),
      text: 'One owner is enough.'
    })
  ],
  names: 'The Korean name has 주식회사 in it.',
  words: ['bank', 'korea bank', 'insurance', 'securities'],
  who: 'Anybody. Money from abroad is registered at a bank first, from 100 million won it counts as an investment.',
  needs: 'Money registered at a bank',
  wants: [office('South Korea', 600_000)],
  register: 'Court registry',
  taxOffice: 'National Tax Service',
  numbers: { register: 'Corporation number', tax: 'BRN', taxLong: 'Business Registration Number' },
  papers: {
    certificate: 'Certificate of business registration',
    articles: 'Articles of incorporation',
    extract: 'Extract from the court registry',
    standing: 'Extract from the court registry of today',
    standingFee: 1_000
  },
  profit: { rate: 0.11, text: 'About 11% up to 200 million won of profit, 22% above, with the local part' },
  sales: { name: 'VAT', rate: 0.1, over: 0 },
  social: { rate: 0.105, text: 'Employers pay about 10% on top, and severance pay.' },
  duties: [
    taxes({
      title: 'Corporation tax return',
      due: '03-31',
      late: { flat: 100_000, text: '20% of the tax on top.' }
    })
  ],
  banks: [
    bank('kb', 'KB Kookmin Bank', 10, 'New companies get a small limit at first.', { inPerson: true }),
    bank('hana', 'Hana Bank', 8, 'Knows foreign owners best.', { inPerson: true })
  ],
  cards: none('South Korea', 'Toss Payments and PortOne take cards there.'),
  sources: [pwc('republic-of-korea'), STRIPE],
  looked: LOOKED,
  open: ['registration tax', 'employers’ share']
};

const indonesia: Sheet = {
  id: 'ID',
  flag: 'id',
  name: 'Indonesia',
  currency: 'IDR',
  forms: [
    company({
      id: 'pt',
      short: 'PT',
      long: 'Limited company (perseroan terbatas)',
      ending: 'PT',
      fees: [
        ['Name, deed and approval through a notary', 8_000_000],
        ['Business number (NIB)', 0]
      ],
      steps: usual('Notary and Ministry of Law', 7, 'NPWP and NIB', 3),
      text: 'Two shareholders. With an owner from abroad it becomes a PT PMA with far more capital.'
    })
  ],
  names: 'PT stands before the name, which has three words.',
  words: ['bank', 'indonesia', 'negara', 'nasional'],
  who: 'Two shareholders. A company with owners from abroad (PT PMA) has to invest 10 billion rupiah.',
  needs: 'Two people; much capital for foreigners',
  wants: [
    second('A PT needs a second shareholder. Who is it?', 15_000_000),
    {
      id: 'pma',
      when: 'abroad',
      ask: 'An owner from abroad needs a PT PMA and a plan for 10 billion rupiah. How do you do it?',
      ways: [
        { id: 'plan', text: 'An adviser writes the plan and files it', fee: 25_000_000, days: 21 },
        { id: 'self', text: 'I file it myself', days: 45 }
      ]
    }
  ],
  register: 'Ministry of Law',
  taxOffice: 'Directorate General of Taxes',
  numbers: { register: 'AHU number', tax: 'NPWP', taxLong: 'Nomor Pokok Wajib Pajak' },
  papers: {
    certificate: 'Approval of the Ministry of Law',
    articles: 'Deed of establishment',
    extract: 'Company profile (AHU)',
    standing: 'Company profile of today',
    standingFee: 500_000
  },
  profit: { rate: 0.11, text: '22%, and half of it for small companies' },
  sales: { name: 'PPN', rate: 0.11, over: 4_800_000_000 },
  social: { rate: 0.1024, text: 'Employers pay about 10% to 12% on top.' },
  duties: [
    taxes({
      title: 'Annual tax return (SPT)',
      due: '04-30',
      late: { flat: 1_000_000, text: '1,000,000 rupiah and interest.' }
    })
  ],
  banks: [bank('bca', 'BCA', 7, 'Wants deed, NPWP, NIB and the director in person.', { inPerson: true })],
  cards: {
    stripe: 'preview',
    text: 'Stripe takes companies in Indonesia only by invitation. Xendit and Midtrans take cards and QRIS there.'
  },
  sources: [pwc('indonesia'), STRIPE],
  looked: LOOKED,
  open: ['price of the notary', 'employers’ share', 'the sum for foreign owners']
};

const philippines: Sheet = {
  id: 'PH',
  flag: 'ph',
  name: 'Philippines',
  inside: 'the Philippines',
  currency: 'PHP',
  forms: [
    company({
      id: 'opc',
      short: 'OPC',
      long: 'One person corporation',
      ending: 'OPC',
      also: ['Inc.', 'Corp.'],
      fees: [
        ['Registration at the SEC', 3_000],
        ['Mayor’s permit and barangay', 6_000]
      ],
      steps: usual('Securities and Exchange Commission', 7, 'TIN and books at the BIR', 10),
      text: 'One owner. A nominee is named for the case of death.'
    })
  ],
  names: 'It has to end with OPC, Inc. or Corp.',
  words: ['bank', 'philippine', 'national', 'pag-ibig', 'university'],
  who: 'Anybody. An owner from abroad with customers there needs $200,000 of capital; for exports it needs little.',
  needs: 'Much capital, unless you export',
  wants: [
    second('A one person corporation names somebody who takes over if you die. Who is it?', 12_000),
    office('the Philippines', 24_000)
  ],
  register: 'Securities and Exchange Commission',
  taxOffice: 'Bureau of Internal Revenue',
  numbers: { register: 'SEC number', tax: 'TIN', taxLong: 'Taxpayer Identification Number' },
  papers: {
    certificate: 'Certificate of incorporation',
    articles: 'Articles of incorporation',
    extract: 'General information sheet',
    standing: 'Certificate of good standing',
    standingFee: 1_000
  },
  profit: { rate: 0.2, text: '20% for small companies, 25% for others' },
  sales: { name: 'VAT', rate: 0.12, over: 3_000_000 },
  social: { rate: 0.13, text: 'Employers pay SSS, PhilHealth and Pag-IBIG, about 13% on top.' },
  duties: [
    yearly({
      title: 'General information sheet and accounts',
      due: 'a+30d',
      late: { flat: 5_000, text: 'From 5,000 pesos for each missing filing.' },
      ends: 36
    }),
    taxes({
      title: 'Annual income tax return',
      due: '04-15',
      late: { flat: 1_000, text: '25% of the tax on top, and interest.' }
    })
  ],
  banks: [
    bank('bdo', 'BDO', 9, 'Wants the SEC papers and a secretary’s certificate.', {
      least: 25_000,
      inPerson: true
    }),
    bank('unionbank', 'UnionBank', 5, 'Online.', { least: 10_000 })
  ],
  cards: none('the Philippines', 'PayMongo and Xendit take cards and GCash there.'),
  sources: [pwc('philippines'), STRIPE],
  looked: LOOKED,
  open: ['fees and fines of the SEC', 'employers’ share', 'capital for foreign owners']
};

const vietnam: Sheet = {
  id: 'VN',
  flag: 'vn',
  name: 'Vietnam',
  currency: 'VND',
  forms: [
    company({
      id: 'llc',
      short: 'Co., Ltd',
      long: 'Limited company with one member',
      ending: 'Co., Ltd',
      also: ['Company Limited'],
      type: 'LLC',
      fees: [
        ['Registration and notice', 150_000],
        ['Seal and signature', 1_800_000],
        ['Adviser for the papers', 3_000_000]
      ],
      steps: usual('Business registration office', 4, 'The enterprise code is the tax number too', 0.5),
      text: 'One owner is enough.'
    })
  ],
  names: 'The Vietnamese name has the form in it.',
  words: ['vietnam', 'bank', 'national', 'state', 'ho chi minh'],
  who: 'Anybody. An owner from abroad needs an investment certificate first.',
  needs: 'An investment certificate for foreigners',
  wants: [
    {
      id: 'irc',
      when: 'abroad',
      ask: 'An owner from abroad needs an investment certificate (IRC). How do you get it?',
      ways: [
        { id: 'firm', text: 'A law firm files it', fee: 38_000_000, days: 21 },
        { id: 'self', text: 'I file it myself', days: 45 }
      ]
    },
    office('Vietnam', 9_000_000)
  ],
  register: 'Business registration office',
  taxOffice: 'Tax Department',
  numbers: { register: 'Enterprise code', tax: 'Enterprise code', taxLong: 'One code for register and tax' },
  papers: {
    certificate: 'Enterprise registration certificate',
    articles: 'Charter',
    extract: 'Extract from the national register',
    standing: 'Extract from the register of today',
    standingFee: 100_000
  },
  profit: { rate: 0.2, text: '20%, and 15% to 17% for small ones' },
  sales: { name: 'VAT', rate: 0.1, over: 0 },
  social: { rate: 0.215, text: 'Employers pay about 21.5% on top.' },
  duties: [
    taxes({
      title: 'Yearly return and accounts',
      due: '03-31',
      late: { flat: 5_000_000, text: 'A fine between 5 and 25 million dong.' }
    })
  ],
  banks: [
    bank('techcombank', 'Techcombank', 7, 'Wants the certificate, the seal and the director in person.', {
      inPerson: true
    })
  ],
  cards: none('Vietnam', 'VNPAY, MoMo and OnePay take payments there.'),
  sources: [pwc('vietnam'), STRIPE],
  looked: LOOKED,
  open: ['fees and advisers', 'lower rates for small companies', 'employers’ share']
};

export const ASIA: Sheet[] = [
  israel,
  emirates,
  saudi,
  india,
  pakistan,
  bangladesh,
  singapore,
  hongKong,
  china,
  japan,
  korea,
  indonesia,
  philippines,
  vietnam
];
