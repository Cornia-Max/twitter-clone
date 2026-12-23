import {
  bank,
  company,
  director,
  LOOKED,
  NO_STRIPE,
  office,
  pwc,
  STRIPE,
  taxes,
  usual,
  yearly
} from './common';
import type { Sheet } from '../types';

const CARDS = { stripe: 'yes' as const, text: 'Stripe works here.' };
/** Accounts online that take companies of the whole EU. */
const ONLINE = [
  bank('qonto', 'Qonto', 3, 'Online. Wants the extract from the register and a video of the managers.'),
  bank('revolut', 'Revolut Business', 4, 'Online. Asks a lot about what the company does.')
];

const uk: Sheet = {
  id: 'GB',
  flag: 'gb',
  name: 'United Kingdom',
  inside: 'the United Kingdom',
  currency: 'GBP',
  forms: [
    company({
      id: 'ltd',
      short: 'Ltd',
      long: 'Private company limited by shares',
      ending: 'Ltd',
      also: ['Limited', 'Ltd.'],
      fees: [['Registration online', 100]],
      steps: usual('Companies House', 1, 'Tax reference (UTR) from HMRC, by post', 14),
      text: 'One day, one person, one pound of shares.'
    })
  ],
  names: 'It has to end with Ltd or Limited, and may not be the same as another one on the register.',
  words: ['royal', 'king', 'queen', 'bank', 'university', 'government', 'british', 'police'],
  who: 'Anybody aged 16, from any country. Directors and owners prove who they are first.',
  needs: 'An address there',
  wants: [office('the United Kingdom', 60)],
  register: 'Companies House',
  taxOffice: 'HMRC',
  numbers: { register: 'Company number', tax: 'UTR', taxLong: 'Unique Taxpayer Reference' },
  papers: {
    certificate: 'Certificate of incorporation',
    articles: 'Articles of association',
    extract: 'Company snapshot',
    standing: 'Certificate of good standing',
    standingFee: 15
  },
  profit: { rate: 0.19, text: '19% up to £50,000 of profit, 25% above £250,000' },
  sales: { name: 'VAT', rate: 0.2, over: 90_000 },
  social: { rate: 0.15, text: 'Employers pay 15% National Insurance above £5,000 a year, and a pension.' },
  duties: [
    yearly({
      title: 'Confirmation statement',
      due: 'a+14d',
      fee: 50,
      late: { text: 'No fee, but it is an offence, and the register strikes the company off.' },
      ends: 8
    }),
    taxes({
      title: 'Accounts and Company Tax Return',
      due: 'y+9m',
      late: { flat: 150, perMonth: 125, most: 1_500, text: '£150 at once, £375 after a month, up to £1,500.' }
    })
  ],
  banks: [
    bank('tide', 'Tide', 2, 'In an app, for founders who live there.'),
    bank('wise', 'Wise Business', 3, 'Online, also for owners abroad.'),
    bank('barclays', 'Barclays', 10, 'Wants to see you when you live abroad.', { inPerson: true })
  ],
  cards: CARDS,
  sources: [
    ['Fees', 'https://www.gov.uk/government/publications/companies-house-fees'],
    pwc('united-kingdom'),
    STRIPE
  ],
  looked: LOOKED,
  open: ['National Insurance', 'the price of an address', 'late penalties for accounts']
};

const ireland: Sheet = {
  id: 'IE',
  flag: 'ie',
  name: 'Ireland',
  currency: 'EUR',
  forms: [
    company({
      id: 'ltd',
      short: 'Ltd',
      long: 'Private company limited by shares',
      ending: 'Limited',
      also: ['Ltd', 'Ltd.'],
      fees: [['Registration online', 50]],
      steps: usual('Companies Registration Office', 5, 'Tax number from Revenue', 14),
      text: 'One director is enough, with somebody else as secretary.'
    })
  ],
  names: 'It has to end with Limited.',
  words: ['bank', 'university', 'garda', 'insurance'],
  who: 'Anybody, but one director has to live in the EEA, or a bond of about €2,000 takes the place.',
  needs: 'A director in Europe, or a bond',
  wants: [
    director('One director has to live in Europe. How do you solve it?', 3_000, [
      { id: 'bond', text: 'A bond with an insurer instead, for two years', fee: 2_000 }
    ]),
    office('Ireland', 300)
  ],
  register: 'Companies Registration Office',
  taxOffice: 'Revenue Commissioners',
  numbers: { register: 'Company number', tax: 'Tax reference', taxLong: 'Tax reference number' },
  papers: {
    certificate: 'Certificate of incorporation',
    articles: 'Constitution',
    extract: 'Company printout',
    standing: 'Letter of status',
    standingFee: 40
  },
  profit: { rate: 0.125, text: '12.5% on what the business earns' },
  sales: { name: 'VAT', rate: 0.23, over: 42_500, text: '€85,000 for goods' },
  social: { rate: 0.1125, text: 'Employers pay up to 11.25% on top.' },
  duties: [
    yearly({
      title: 'Annual return (B1)',
      due: 'a+7m26d',
      first: 0,
      fee: 20,
      late: {
        flat: 100,
        perMonth: 90,
        most: 1_200,
        text: '€100 at once and €3 for every day, up to €1,200.'
      },
      ends: 12
    }),
    taxes({
      title: 'Corporation tax return (CT1)',
      due: 'y+8m23d',
      late: { flat: 100, text: '5% of the tax on top, 10% after two months.' }
    })
  ],
  banks: [
    bank('aib', 'AIB', 12, 'Wants the constitution and to see the directors.', { inPerson: true }),
    ...ONLINE
  ],
  cards: CARDS,
  sources: [['Fees and dates', 'https://cro.ie'], pwc('ireland'), STRIPE],
  looked: LOOKED,
  open: ['the bond and the price of a director', 'how long Revenue takes']
};

const germany: Sheet = {
  id: 'DE',
  flag: 'de',
  name: 'Germany',
  currency: 'EUR',
  forms: [
    company({
      id: 'ug',
      short: 'UG',
      long: 'Small limited company',
      ending: 'UG (haftungsbeschränkt)',
      also: ['UG'],
      fees: [
        ['Notary, with the model articles', 150],
        ['Commercial register', 225],
        ['Trade office', 30]
      ],
      capital: { least: 1, paidPart: 1 },
      steps: [
        { text: 'Appointment at the notary, by video', days: 5 },
        { text: 'Account, and the capital paid in', days: 6, gives: 'account' },
        { text: 'Entry in the commercial register', days: 10, gives: 'company' },
        { text: 'Trade office and tax number from the Finanzamt', days: 14, gives: 'tax' }
      ],
      text: 'The small GmbH: from €1. A quarter of each profit stays in it until there are €25,000.'
    }),
    company({
      id: 'gmbh',
      short: 'GmbH',
      long: 'Limited company',
      ending: 'GmbH',
      fees: [
        ['Notary, with the model articles', 271],
        ['Commercial register', 225],
        ['Trade office', 30]
      ],
      capital: { least: 25_000, paidPart: 0.5 },
      steps: [
        { text: 'Appointment at the notary, by video', days: 5 },
        { text: 'Account, and the capital paid in', days: 7, gives: 'account' },
        { text: 'Entry in the commercial register', days: 10, gives: 'company' },
        { text: 'Trade office and tax number from the Finanzamt', days: 14, gives: 'tax' }
      ],
      text: 'What banks and customers know. €12,500 have to lie in the bank before it is registered.'
    })
  ],
  names: 'It has to end with GmbH, or UG (haftungsbeschränkt), and must not mislead anybody.',
  words: ['bank', 'sparkasse', 'universität', 'bundes', 'institut'],
  who: 'Anybody, from any country, and one person is enough. A notary has to certify it.',
  needs: 'A notary and share capital',
  wants: [
    office('Germany', 420),
    {
      id: 'mail',
      when: 'abroad',
      ask: 'Banks and offices send letters in German to a manager. Who takes care of them there?',
      ways: [
        { id: 'advisor', text: 'A tax adviser, who also does the books', fee: 1_800, yearly: true },
        { id: 'self', text: 'I do it myself, with a translator' }
      ]
    }
  ],
  register: 'Commercial register (Handelsregister)',
  taxOffice: 'Finanzamt',
  numbers: { register: 'HRB number', tax: 'Steuernummer', taxLong: 'Tax number of the Finanzamt' },
  papers: {
    certificate: 'Notice of entry in the commercial register',
    articles: 'Articles of association (Gesellschaftsvertrag)',
    extract: 'Extract from the commercial register (Handelsregisterauszug)',
    standing: 'Certified extract of today',
    standingFee: 20
  },
  profit: { rate: 0.3, text: 'About 30%: 15.8% for the state, and the trade tax of the town' },
  sales: { name: 'Umsatzsteuer', rate: 0.19, over: 25_000 },
  social: { rate: 0.21, text: 'Employers pay about 21% on top.' },
  duties: [
    yearly({
      title: 'Annual accounts for the company register',
      due: 'y+12m',
      fee: 25,
      late: {
        flat: 2_500,
        text: 'First a warning with €103.50, then a fine of €2,500 and more, again and again.'
      },
      personal: {
        months: 6,
        units: 2_500,
        text: 'The fine for missing accounts can be set against the managing director as well.'
      }
    }),
    taxes({
      title: 'Tax returns of the company',
      due: '07-31',
      late: { perMonth: 25, most: 300, text: '0.25% of the tax for every month, at least €25.' }
    })
  ],
  banks: [
    bank('qonto', 'Qonto', 5, 'Online, also for a company that is still being founded.'),
    bank('commerzbank', 'Commerzbank', 12, 'Wants the notary deed and every manager in person.', {
      inPerson: true
    }),
    bank('sparkasse', 'Berliner Sparkasse', 14, 'In a branch, for people who live there.', { inPerson: true })
  ],
  cards: CARDS,
  sources: [
    ['Fees of the register', 'https://www.gesetze-im-internet.de/hreggebv/anlage.html'],
    ['Capital, §5 and §7 GmbHG', 'https://www.gesetze-im-internet.de/gmbhg/'],
    pwc('germany'),
    STRIPE
  ],
  looked: LOOKED,
  open: [
    'fine for missing accounts',
    'price of an address and of a tax adviser',
    'employers’ share',
    'how long offices take'
  ]
};

const austria: Sheet = {
  id: 'AT',
  flag: 'at',
  name: 'Austria',
  currency: 'EUR',
  forms: [
    company({
      id: 'gmbh',
      short: 'GmbH',
      long: 'Limited company',
      ending: 'GmbH',
      fees: [
        ['Notary or lawyer', 900],
        ['Company register', 303]
      ],
      capital: { least: 10_000, paidPart: 0.5 },
      steps: [
        { text: 'Notary, or online with ID Austria', days: 4 },
        { text: 'Account, and the capital paid in', days: 6, gives: 'account' },
        { text: 'Company register (Firmenbuch)', days: 7, gives: 'company' },
        { text: 'Tax number from the Finanzamt', days: 21, gives: 'tax' }
      ],
      text: '€5,000 have to lie in the bank first.'
    })
  ],
  names: 'It has to end with GmbH.',
  words: ['bank', 'universität', 'bundes', 'sparkasse'],
  who: 'Anybody, and one person is enough.',
  needs: '€10,000 capital, half paid in',
  wants: [office('Austria', 420)],
  register: 'Company register (Firmenbuch)',
  taxOffice: 'Finanzamt Österreich',
  numbers: { register: 'FN number', tax: 'Steuernummer', taxLong: 'Tax number' },
  papers: {
    certificate: 'Decision on the entry',
    articles: 'Articles of association',
    extract: 'Extract from the Firmenbuch',
    standing: 'Certified extract of today',
    standingFee: 15
  },
  profit: { rate: 0.23, text: '23% of the profit, and at least €500 a year' },
  sales: { name: 'USt', rate: 0.2, over: 55_000 },
  social: { rate: 0.29, text: 'Employers pay about 21% insurance and 8% levies on top.' },
  duties: [
    yearly({
      title: 'Annual accounts for the Firmenbuch',
      due: 'y+9m',
      fee: 40,
      late: {
        flat: 700,
        perMonth: 350,
        most: 4_200,
        text: '€700 every two months, for the company and for each director.'
      },
      personal: { months: 2, units: 700, text: 'The same fine goes to the managing director.' }
    }),
    taxes({
      title: 'Corporation tax return',
      due: '06-30',
      late: { flat: 100, text: 'Up to 10% of the tax.' }
    })
  ],
  banks: [
    bank('erste', 'Erste Bank', 8, 'Wants the deed and the director in person.', { inPerson: true }),
    ...ONLINE
  ],
  cards: CARDS,
  sources: [
    ['Founding a GmbH', 'https://www.wko.at/gruendung/gesellschaft-beschraenkter-haftung-gmbh'],
    pwc('austria'),
    STRIPE
  ],
  looked: LOOKED,
  open: ['price of the notary', 'fine for missing accounts', 'sales tax threshold']
};

const switzerland: Sheet = {
  id: 'CH',
  flag: 'ch',
  name: 'Switzerland',
  currency: 'CHF',
  forms: [
    company({
      id: 'gmbh',
      short: 'GmbH',
      long: 'Limited company',
      ending: 'GmbH',
      also: ['Sàrl', 'Sagl'],
      fees: [
        ['Notary', 900],
        ['Commercial register', 420],
        ['Entry of the signature', 20]
      ],
      capital: { least: 20_000, paidPart: 1 },
      steps: [
        { text: 'Capital on a blocked account', days: 7, gives: 'account' },
        { text: 'Notary', days: 3 },
        { text: 'Commercial register', days: 7, gives: 'company' },
        { text: 'Number (UID) and social insurance', days: 7, gives: 'tax' }
      ],
      text: 'All CHF 20,000 have to be paid in.'
    })
  ],
  names: 'It has to end with GmbH, Sàrl or Sagl.',
  words: ['bank', 'swiss', 'schweiz', 'suisse', 'universität'],
  who: 'Anybody, but one person who may sign has to live in Switzerland.',
  needs: 'CHF 20,000 and a signatory there',
  wants: [
    director('Somebody who may sign has to live in Switzerland. Who is it?', 4_500),
    office('Switzerland', 900)
  ],
  register: 'Commercial register (Zefix)',
  taxOffice: 'Cantonal tax office',
  numbers: { register: 'CHE number', tax: 'UID', taxLong: 'Unternehmens-Identifikationsnummer' },
  papers: {
    certificate: 'Confirmation of the entry',
    articles: 'Articles of association',
    extract: 'Extract from the commercial register',
    standing: 'Certified extract of today',
    standingFee: 50
  },
  profit: { rate: 0.15, text: '12% to 21%, by canton' },
  sales: { name: 'MWST', rate: 0.081, over: 100_000 },
  social: { rate: 0.12, text: 'Employers pay about 6.4% insurance and a pension on top.' },
  duties: [
    taxes({
      title: 'Tax return of canton and state',
      due: '09-30',
      late: { flat: 500, text: 'A fine after the reminder, and the office guesses the profit.' }
    })
  ],
  banks: [
    bank('postfinance', 'PostFinance', 7, 'Also opens the account for the capital.'),
    bank('ubs', 'UBS', 12, 'Careful with owners abroad.', { inPerson: true })
  ],
  cards: CARDS,
  sources: [
    [
      'Fees and capital',
      'https://www.kmu.admin.ch/kmu/en/home/concrete-know-how/setting-up-sme/starting-business/commercial-register%20/registration-costs.html'
    ],
    pwc('switzerland'),
    STRIPE
  ],
  looked: LOOKED,
  open: [
    'which of two published fee lists of the register holds',
    'the rule about the signatory',
    'price of the notary'
  ]
};

const france: Sheet = {
  id: 'FR',
  flag: 'fr',
  name: 'France',
  currency: 'EUR',
  forms: [
    company({
      id: 'sasu',
      short: 'SASU',
      long: 'Simplified stock company with one owner',
      ending: 'SASU',
      also: ['SAS'],
      fees: [
        ['Registration', 33.83],
        ['Declaration of the owners', 19.33],
        ['Legal notice in a newspaper', 170.4]
      ],
      capital: { least: 1, paidPart: 0.5 },
      steps: [
        { text: 'Capital paid in, and the notice printed', days: 4, gives: 'account' },
        { text: 'One-stop shop of the INPI, then the clerk', days: 7, gives: 'company' },
        { text: 'SIREN and VAT number', days: 7, gives: 'tax' }
      ],
      text: 'One owner, €1 of capital. What start-ups take.'
    })
  ],
  names: 'SASU or SAS stands with the name on every paper.',
  words: ['banque', 'bank', 'france', 'national', 'université'],
  who: 'Anybody. A president from outside of Europe who lives there needs a permit; one abroad does not.',
  needs: 'A notice in a newspaper',
  wants: [office('France', 300)],
  register: 'Trade and companies register (RCS)',
  taxOffice: 'Service des impôts des entreprises',
  numbers: { register: 'SIREN', tax: 'TVA number', taxLong: 'Numéro de TVA' },
  papers: {
    certificate: 'Confirmation of the registration',
    articles: 'Articles (statuts)',
    extract: 'Extract from the register (Kbis)',
    standing: 'Kbis, not older than three months',
    standingFee: 3.5
  },
  profit: { rate: 0.15, text: '15% up to €42,500 of profit, 25% above' },
  sales: { name: 'TVA', rate: 0.2, over: 37_500, text: '€85,000 for goods' },
  social: { rate: 0.45, text: 'Employers pay about 45% on top.' },
  duties: [
    yearly({
      title: 'Annual accounts at the registry',
      due: 'y+7m',
      fee: 45,
      late: { flat: 1_500, text: 'Up to €1,500, and the court can order it with a daily sum.' }
    }),
    taxes({
      title: 'Profit tax return',
      due: '05-20',
      late: { flat: 150, text: '10% of the tax on top, 40% after a reminder.' }
    })
  ],
  banks: [
    ...ONLINE,
    bank('bnp', 'BNP Paribas', 12, 'Wants the draft of the articles and an appointment.', { inPerson: true })
  ],
  cards: CARDS,
  sources: [
    ['What the papers cost', 'https://entreprendre.service-public.gouv.fr/vosdroits/F37688?lang=fr'],
    pwc('france'),
    STRIPE
  ],
  looked: LOOKED,
  open: ['fines', 'sales tax threshold', 'price of an address']
};

const spain: Sheet = {
  id: 'ES',
  flag: 'es',
  name: 'Spain',
  currency: 'EUR',
  forms: [
    company({
      id: 'sl',
      short: 'S.L.',
      long: 'Limited company',
      ending: 'S.L.',
      also: ['SL', 'S.L.U.'],
      type: 'LLC',
      fees: [
        ['Certificate of the name', 16],
        ['Notary', 150],
        ['Mercantile register', 100]
      ],
      capital: { least: 1, paidPart: 1 },
      steps: usual('Name, notary and mercantile register', 12, 'NIF from the tax agency', 7),
      text: 'From €1. Below €3,000 the owners answer for the difference.'
    })
  ],
  names: 'A certificate says that nobody has the name. It has to end with S.L.',
  words: ['banco', 'españa', 'nacional', 'real', 'universidad'],
  who: 'Anybody, and one person is enough. Everybody in it needs a Spanish number (NIE) first.',
  needs: 'A Spanish number (NIE) first',
  wants: [
    {
      id: 'nie',
      when: 'abroad',
      ask: 'You need a Spanish number for foreigners (NIE). How do you get it?',
      ways: [
        { id: 'lawyer', text: 'A lawyer gets it with a power of attorney', fee: 250, days: 14 },
        { id: 'consulate', text: 'I go to the consulate', fee: 10, days: 35 }
      ]
    },
    office('Spain', 360)
  ],
  register: 'Mercantile register (Registro Mercantil)',
  taxOffice: 'Agencia Tributaria',
  numbers: { register: 'Hoja number', tax: 'NIF', taxLong: 'Número de Identificación Fiscal' },
  papers: {
    certificate: 'Record of the entry',
    articles: 'Statutes (estatutos)',
    extract: 'Extract from the register (nota simple)',
    standing: 'Certificate of the register',
    standingFee: 24
  },
  profit: { rate: 0.25, text: '25%, and 15% for a new company in its first two years with a profit' },
  sales: { name: 'IVA', rate: 0.21, over: 0 },
  social: { rate: 0.31, text: 'Employers pay about 31% on top.' },
  duties: [
    yearly({
      title: 'Annual accounts at the register',
      due: 'y+7m',
      fee: 60,
      late: { flat: 1_200, text: 'The register closes the page of the company, and fines begin at €1,200.' }
    }),
    taxes({
      title: 'Corporation tax return (Modelo 200)',
      due: '07-25',
      late: { flat: 200, text: '1% of the tax on top, and 1% more each month.' }
    })
  ],
  banks: [bank('bbva', 'BBVA', 7, 'Wants NIF, deed and the managers.'), ...ONLINE],
  cards: CARDS,
  sources: [pwc('spain'), STRIPE],
  looked: LOOKED,
  open: ['fees of notary and register', 'fines', 'how long the NIE takes']
};

const italy: Sheet = {
  id: 'IT',
  flag: 'it',
  name: 'Italy',
  currency: 'EUR',
  forms: [
    company({
      id: 'srls',
      short: 'S.r.l.s.',
      long: 'Simplified limited company',
      ending: 'S.r.l.s.',
      type: 'LLC',
      fees: [
        ['Registration tax', 200],
        ['Chamber of commerce and stamps', 320, 'The notary takes no fee for the model statute']
      ],
      capital: { least: 1, paidPart: 1 },
      steps: usual('Notary and register of enterprises', 14, 'Partita IVA', 3),
      text: 'Up to €9,999 of capital, with a fixed statute, only for people.'
    }),
    company({
      id: 'srl',
      short: 'S.r.l.',
      long: 'Limited company',
      ending: 'S.r.l.',
      type: 'LLC',
      fees: [
        ['Notary', 2_000],
        ['Registration tax', 200],
        ['Chamber of commerce and stamps', 480]
      ],
      capital: { least: 10_000, paidPart: 0.25 },
      steps: usual('Notary and register of enterprises', 14, 'Partita IVA', 3),
      text: 'With statutes of your own.'
    })
  ],
  names: 'It has to end with S.r.l. or S.r.l.s.',
  words: ['banca', 'bank', 'italia', 'nazionale', 'università'],
  who: 'Anybody whose country lets Italians do the same. Everybody needs an Italian tax code.',
  needs: 'A notary and an Italian tax code',
  wants: [office('Italy', 400)],
  register: 'Register of enterprises (Registro delle Imprese)',
  taxOffice: 'Agenzia delle Entrate',
  numbers: { register: 'REA number', tax: 'Partita IVA', taxLong: 'VAT number' },
  papers: {
    certificate: 'Record of the entry',
    articles: 'Deed and statute (atto costitutivo)',
    extract: 'Visura camerale',
    standing: 'Certificate of the chamber',
    standingFee: 7
  },
  profit: { rate: 0.279, text: '24% IRES and 3.9% IRAP' },
  sales: { name: 'IVA', rate: 0.22, over: 0 },
  social: { rate: 0.3, text: 'Employers pay about 30% on top.' },
  duties: [
    yearly({
      title: 'Accounts and yearly fee of the chamber',
      due: 'y+5m',
      fee: 250,
      late: { flat: 550, text: 'A fine for each director.' }
    }),
    taxes({
      title: 'IRES and IRAP return',
      due: '10-31',
      late: { flat: 250, text: 'At least €250, or 120% of the tax when it never comes.' }
    })
  ],
  banks: [
    bank('intesa', 'Intesa Sanpaolo', 10, 'Wants the deed and the director in person.', { inPerson: true }),
    ...ONLINE
  ],
  cards: CARDS,
  sources: [pwc('italy'), STRIPE],
  looked: LOOKED,
  open: ['fees of the chamber', 'fines for late accounts']
};

const netherlands: Sheet = {
  id: 'NL',
  flag: 'nl',
  name: 'Netherlands',
  inside: 'the Netherlands',
  currency: 'EUR',
  forms: [
    company({
      id: 'bv',
      short: 'B.V.',
      long: 'Private limited company',
      ending: 'B.V.',
      also: ['BV'],
      fees: [
        ['Notary, online', 600],
        ['Trade register (KVK)', 85.15]
      ],
      capital: { least: 0.01, paidPart: 1 },
      steps: usual('Notary and trade register', 7, 'RSIN and VAT number', 10),
      text: 'One cent of capital, but a notary.'
    })
  ],
  names: 'It has to begin or end with B.V.',
  words: ['bank', 'koninklijk', 'universiteit', 'nederland'],
  who: 'Anybody, and one person is enough.',
  needs: 'A notary',
  wants: [office('the Netherlands', 600)],
  register: 'Trade register (KVK)',
  taxOffice: 'Belastingdienst',
  numbers: { register: 'KVK number', tax: 'RSIN', taxLong: 'Number of legal entities for the tax office' },
  papers: {
    certificate: 'Confirmation of the registration',
    articles: 'Deed of incorporation',
    extract: 'Extract from the KVK',
    standing: 'Certified extract of today',
    standingFee: 20
  },
  profit: { rate: 0.19, text: '19% up to €200,000 of profit, 25.8% above' },
  sales: { name: 'BTW', rate: 0.21, over: 0, text: 'Small ones can opt out below €20,000' },
  social: { rate: 0.2, text: 'Employers pay about 18% to 22% on top.' },
  duties: [
    yearly({
      title: 'Annual accounts at the KVK',
      due: 'y+12m',
      late: { flat: 1_000, text: 'A fine, and in a bankruptcy the director answers for the debts.' }
    }),
    taxes({
      title: 'Corporation tax return',
      due: 'y+5m',
      late: { flat: 2_990, text: 'A fine after reminder and warning.' }
    })
  ],
  banks: [
    bank('ing', 'ING', 8, 'For owners who live in the Netherlands.', { inPerson: true }),
    bank('bunq', 'bunq', 2, 'Online, in English.'),
    ...ONLINE
  ],
  cards: { stripe: 'yes', text: 'Stripe works here. Customers expect iDEAL.' },
  sources: [
    ['Fee of the register', 'https://www.kvk.nl/inschrijven/inschrijfvergoeding/'],
    pwc('netherlands'),
    STRIPE
  ],
  looked: LOOKED,
  open: ['fines', 'employers’ share']
};

const poland: Sheet = {
  id: 'PL',
  flag: 'pl',
  name: 'Poland',
  currency: 'PLN',
  forms: [
    company({
      id: 'zoo',
      short: 'sp. z o.o.',
      long: 'Limited company',
      ending: 'sp. z o.o.',
      also: ['Sp. z o.o.'],
      fees: [
        ['Court, online (S24)', 250],
        ['Notice in the court gazette', 100],
        ['Tax on the contract', 25]
      ],
      capital: { least: 5_000, paidPart: 1 },
      steps: usual('National court register (KRS)', 3, 'NIP and REGON', 7),
      text: 'Online without a notary. The capital follows within a week.'
    })
  ],
  names: 'It has to end with sp. z o.o.',
  words: ['bank', 'polska', 'narodowy', 'uniwersytet'],
  who: 'Anybody. Online one needs a PESEL number or an electronic signature of the EU.',
  needs: 'An electronic signature of the EU',
  wants: [office('Poland', 900)],
  register: 'National court register (KRS)',
  taxOffice: 'Urząd Skarbowy',
  numbers: { register: 'KRS number', tax: 'NIP', taxLong: 'Numer identyfikacji podatkowej' },
  papers: {
    certificate: 'Decision of the court on the entry',
    articles: 'Articles of association',
    extract: 'Extract from the KRS',
    standing: 'Current extract from the KRS',
    standingFee: 20
  },
  profit: { rate: 0.09, text: '9% for small companies, 19% for others' },
  sales: { name: 'VAT', rate: 0.23, over: 240_000 },
  social: { rate: 0.21, text: 'Employers pay 19% to 22% on top.' },
  duties: [
    yearly({
      title: 'Annual accounts at the KRS',
      due: 'y+6m15d',
      late: { flat: 1_000, text: 'The court calls on the board and fines it.' },
      ends: 24
    }),
    taxes({ title: 'CIT-8 return', due: '03-31', late: { flat: 500, text: 'A fine for the board.' } })
  ],
  banks: [
    bank('mbank', 'mBank', 5, 'Online, wants the KRS number.'),
    bank('pko', 'PKO BP', 8, 'In a branch.', { inPerson: true }),
    ...ONLINE
  ],
  cards: { stripe: 'yes', text: 'Stripe works here. Customers expect BLIK.' },
  sources: [pwc('poland'), STRIPE],
  looked: LOOKED,
  open: ['whether the court fee is 250 or 350 zloty', 'fines']
};

const sweden: Sheet = {
  id: 'SE',
  flag: 'se',
  name: 'Sweden',
  currency: 'SEK',
  forms: [
    company({
      id: 'ab',
      short: 'AB',
      long: 'Limited company',
      ending: 'AB',
      also: ['Aktiebolag'],
      fees: [
        ['Registration online', 2_400],
        ['Declaration of the owners', 250]
      ],
      capital: { least: 25_000, paidPart: 1 },
      steps: [
        { text: 'Account, and the capital paid in', days: 5, gives: 'account' },
        { text: 'Bolagsverket', days: 14, gives: 'company' },
        { text: 'F-tax and VAT at Skatteverket', days: 21, gives: 'tax' }
      ],
      text: '25,000 kronor stay in the company.'
    })
  ],
  names: 'It has to have AB or Aktiebolag in it.',
  words: ['bank', 'svensk', 'kunglig', 'universitet'],
  who: 'Anybody. One board member and one deputy are the least, and half of them live in Europe.',
  needs: 'A deputy, and half of the board in Europe',
  wants: [director('Half of the board has to live in Europe. Who is it?', 18_000), office('Sweden', 3_600)],
  register: 'Bolagsverket',
  taxOffice: 'Skatteverket',
  numbers: { register: 'Organisation number', tax: 'VAT number', taxLong: 'Momsregistreringsnummer' },
  papers: {
    certificate: 'Registration certificate',
    articles: 'Articles of association',
    extract: 'Extract from Bolagsverket',
    standing: 'Registration certificate of today',
    standingFee: 100
  },
  profit: { rate: 0.206, text: '20.6% of the profit' },
  sales: { name: 'moms', rate: 0.25, over: 120_000 },
  social: { rate: 0.3142, text: 'Employers pay 31.42% on top.' },
  duties: [
    yearly({
      title: 'Annual report at Bolagsverket',
      due: 'y+7m',
      late: { flat: 5_000, text: '5,000 kronor at once, again after two months, and 10,000 after four.' },
      ends: 11,
      personal: {
        months: 4,
        units: 10_000,
        text: 'After a year without a report the board answers for the debts.'
      }
    }),
    taxes({
      title: 'Income tax return 2',
      due: '07-01',
      late: { flat: 6_250, text: '6,250 kronor, again after three and five months.' }
    })
  ],
  banks: [
    bank('seb', 'SEB', 14, 'Long checks for owners abroad.', { inPerson: true }),
    bank('northmill', 'Northmill', 5, 'Online.'),
    ...ONLINE
  ],
  cards: { stripe: 'yes', text: 'Stripe works here. Customers expect Swish and Klarna.' },
  sources: [
    [
      'Founding',
      'https://www.business-sweden.com/4979f6/contentassets/7bf2973bc5484fd38151e8ee8902a49c/2026/starting-a-private-limited-liability-company-2026.pdf'
    ],
    pwc('sweden'),
    STRIPE
  ],
  looked: LOOKED,
  open: ['late fees', 'the rule about the board']
};

const estonia: Sheet = {
  id: 'EE',
  flag: 'ee',
  name: 'Estonia',
  currency: 'EUR',
  forms: [
    company({
      id: 'ou',
      short: 'OÜ',
      long: 'Private limited company',
      ending: 'OÜ',
      fees: [['State fee, online', 265]],
      capital: { least: 0.01, paidPart: 0 },
      steps: usual('Business register, online', 2, 'Tax and Customs Board', 2),
      text: 'Everything online, from anywhere, with e-Residency.'
    })
  ],
  names: 'It has to have OÜ in it.',
  words: ['pank', 'bank', 'eesti', 'riiklik', 'ülikool'],
  who: 'Anybody. Whoever lives abroad needs the e-Residency card first.',
  needs: 'The e-Residency card',
  wants: [
    {
      id: 'eresidency',
      when: 'abroad',
      ask: 'To sign online you need the e-Residency card. Do you have it?',
      ways: [
        { id: 'apply', text: 'No, apply for it now', fee: 150, days: 30 },
        { id: 'notary', text: 'Without it: a notary, with a power of attorney', fee: 900, days: 10 }
      ]
    },
    {
      id: 'contact',
      when: 'abroad',
      ask: 'A board abroad needs a contact person in Estonia. Who is it?',
      ways: [
        { id: 'firm', text: 'A service with an address', fee: 300, yearly: true },
        { id: 'person', text: 'A lawyer or notary I know there', asks: 'Name and address' }
      ]
    }
  ],
  register: 'Estonian business register',
  taxOffice: 'Tax and Customs Board',
  numbers: { register: 'Registry code', tax: 'KMKR number', taxLong: 'VAT number, once it is needed' },
  papers: {
    certificate: 'Registry card',
    articles: 'Articles of association',
    extract: 'Extract from the business register',
    standing: 'Registry card of today',
    standingFee: 3
  },
  profit: { rate: 0, text: 'Nothing while the profit stays in the company, 22/78 of what is paid out' },
  sales: { name: 'VAT', rate: 0.24, over: 40_000 },
  social: { rate: 0.338, text: 'Employers pay 33% social tax and 0.8% on top.' },
  duties: [
    yearly({
      title: 'Annual report',
      due: '06-30',
      late: { flat: 200, perMonth: 200, most: 3_200, text: 'A warning, then fines from €200.' },
      ends: 12
    })
  ],
  banks: [
    bank('lhv', 'LHV', 10, 'Wants a tie to Estonia. Often says no to e-residents.', { inPerson: true }),
    bank('wise', 'Wise Business', 3, 'What most e-residents use.'),
    ...ONLINE
  ],
  cards: CARDS,
  sources: [['What it costs', 'https://learn.e-resident.gov.ee'], pwc('estonia'), STRIPE],
  looked: LOOKED,
  open: ['fines', 'the price without the card']
};

const portugal: Sheet = {
  id: 'PT',
  flag: 'pt',
  name: 'Portugal',
  currency: 'EUR',
  forms: [
    company({
      id: 'unipessoal',
      short: 'Unipessoal Lda',
      long: 'Limited company with one owner',
      ending: 'Unipessoal Lda',
      also: ['Lda', 'Lda.'],
      type: 'LLC',
      fees: [['Empresa na Hora', 360, 'With register and notice']],
      capital: { least: 1, paidPart: 1 },
      steps: usual('Counter of Empresa na Hora', 1, 'Tax number and start of activity', 5),
      text: 'Founded in an hour at a counter.'
    })
  ],
  names: 'One picks from a list of free names, or has a name certified first.',
  words: ['banco', 'portugal', 'nacional', 'universidade'],
  who: 'Anybody with a Portuguese tax number (NIF).',
  needs: 'A Portuguese tax number (NIF)',
  wants: [
    {
      id: 'nif',
      when: 'abroad',
      ask: 'You need a Portuguese tax number (NIF). How do you get it?',
      ways: [
        { id: 'firm', text: 'A representative gets it online', fee: 120, days: 7 },
        { id: 'self', text: 'I go to a tax office there', days: 2 }
      ]
    },
    office('Portugal', 360)
  ],
  register: 'Commercial register',
  taxOffice: 'Autoridade Tributária',
  numbers: {
    register: 'Registration number',
    tax: 'NIPC',
    taxLong: 'Número de Identificação de Pessoa Coletiva'
  },
  papers: {
    certificate: 'Record of the entry',
    articles: 'Articles (pacto social)',
    extract: 'Permanent certificate',
    standing: 'Permanent certificate of today',
    standingFee: 25
  },
  profit: { rate: 0.19, text: '19% of the profit, less for small ones' },
  sales: { name: 'IVA', rate: 0.23, over: 15_000 },
  social: { rate: 0.2375, text: 'Employers pay 23.75% on top.' },
  duties: [
    yearly({
      title: 'IES, accounts and register in one',
      due: '07-15',
      fee: 80,
      late: { flat: 150, text: 'A fine from €150.' },
      ends: 24
    }),
    taxes({
      title: 'Profit tax return (Modelo 22)',
      due: '05-31',
      late: { flat: 150, text: 'A fine from €150.' }
    })
  ],
  banks: [
    bank('millennium', 'Millennium bcp', 7, 'Also opens accounts at the counter of Empresa na Hora.'),
    ...ONLINE
  ],
  cards: { stripe: 'yes', text: 'Stripe works here. Customers expect Multibanco and MB Way.' },
  sources: [
    ['Empresa na Hora', 'https://www2.gov.pt/pt/servicos/criar-uma-empresa-na-hora'],
    pwc('portugal'),
    STRIPE
  ],
  looked: LOOKED,
  open: ['the date and price of the IES', 'fines', 'sales tax threshold']
};

const turkey: Sheet = {
  id: 'TR',
  flag: 'tr',
  name: 'Turkey',
  currency: 'TRY',
  forms: [
    company({
      id: 'ltd',
      short: 'Ltd. Şti.',
      long: 'Limited company',
      ending: 'Ltd. Şti.',
      also: ['Limited Şirketi'],
      fees: [
        ['Chamber of commerce and gazette', 14_000],
        ['Notary and translations', 6_000],
        ['Accountant for the papers', 14_000]
      ],
      capital: { least: 50_000, paidPart: 0 },
      steps: usual('MERSIS and trade registry', 4, 'Tax number, after a visit to the office', 5),
      text: 'The capital may follow within two years.'
    })
  ],
  names: 'The name has to say what the company does, in Turkish, and end with Ltd. Şti.',
  words: ['türk', 'türkiye', 'banka', 'milli', 'cumhuriyet'],
  who: 'Anybody, and one person is enough. Foreigners get a Turkish tax number first.',
  needs: 'An accountant and an address there',
  wants: [office('Turkey', 24_000)],
  register: 'Trade registry (MERSIS)',
  taxOffice: 'Revenue Administration',
  numbers: { register: 'MERSIS number', tax: 'VKN', taxLong: 'Vergi Kimlik Numarası' },
  papers: {
    certificate: 'Record of registration',
    articles: 'Articles of association',
    extract: 'Trade registry gazette',
    standing: 'Certificate of activity (faaliyet belgesi)',
    standingFee: 700
  },
  profit: { rate: 0.25, text: '25% of the profit' },
  sales: { name: 'KDV', rate: 0.2, over: 0 },
  social: { rate: 0.2375, text: 'Employers pay 21.75% and 2% on top.' },
  duties: [
    taxes({
      title: 'Corporation tax return',
      due: '04-30',
      late: { flat: 10_000, text: 'A fine for irregularity, and interest.' }
    })
  ],
  banks: [
    bank('isbank', 'Türkiye İş Bankası', 6, 'Wants the gazette, the signature circular and the tax plate.', {
      inPerson: true
    }),
    bank('garanti', 'Garanti BBVA', 6, 'Similar.', { inPerson: true })
  ],
  cards: {
    stripe: 'no',
    text: `Stripe opens no accounts for companies in Turkey, and PayPal left the country. iyzico and PayTR take cards there. ${NO_STRIPE}`
  },
  sources: [
    ['What it costs in 2026', 'https://www.parasut.com/blog/limited-sirket-kurulus-maliyetleri'],
    pwc('turkey'),
    STRIPE
  ],
  looked: LOOKED,
  open: ['fees, which come from advisers and differ', 'fines']
};

export const EUROPE: Sheet[] = [
  uk,
  germany,
  ireland,
  austria,
  switzerland,
  france,
  spain,
  italy,
  netherlands,
  poland,
  sweden,
  estonia,
  portugal,
  turkey
];
