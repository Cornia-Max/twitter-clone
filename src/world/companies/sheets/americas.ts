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
import type { DutySheet, Sheet, Want } from '../types';

const agent = (state: string): Want => ({
  id: 'agent',
  when: 'always',
  ask: `Who takes official mail for it in ${state}?`,
  ways: [
    { id: 'firm', text: 'A registered agent', fee: 125, yearly: true },
    { id: 'person', text: 'Somebody I know there', asks: 'Name and street address there' }
  ]
});
const FOREIGN_FORM =
  'One owner from abroad: once a year Form 5472 has to go to the tax office, even without income. Without it the fine is $25,000.';

/** The states of America that are not Delaware. That one is filed by the register itself. */
const state = (
  id: string,
  name: string,
  fee: number,
  days: number,
  annual: Omit<DutySheet, 'id'>,
  text: string,
  source: [string, string],
  open: string[],
  extra: [string, number, string?][] = []
): Sheet => ({
  id: `US-${id}`,
  flag: 'us',
  name: `${name}, United States`,
  inside: name,
  currency: 'USD',
  forms: [
    company({
      id: 'llc',
      short: 'LLC',
      long: 'Limited liability company',
      type: 'LLC',
      ending: 'LLC',
      also: ['L.L.C.', 'Limited Liability Company'],
      fees: [[`${name} filing fee`, fee], ...extra],
      steps: usual(`Papers at the Secretary of State of ${name}`, days, 'Tax number (EIN) from the IRS', 3),
      text: `You own it directly. ${text}`
    }),
    company({
      id: 'inc',
      short: 'Inc.',
      long: 'Corporation',
      ending: 'Inc.',
      also: ['Corp.', 'Corporation', 'Incorporated'],
      fees: [[`${name} filing fee`, id === 'TX' ? 300 : id === 'FL' ? 70 : id === 'NY' ? 135 : 100]],
      steps: usual(`Papers at the Secretary of State of ${name}`, days, 'Tax number (EIN) from the IRS', 3),
      text: 'Has shares. What investors expect.'
    })
  ],
  names: 'It has to end with LLC or Inc., and be different from every other name in the state.',
  words: ['bank', 'trust', 'insurance', 'university'],
  who: 'Anybody, from any country. One person is enough.',
  needs: 'A registered agent there',
  wants: [agent(name)],
  register: `Secretary of State of ${name}`,
  taxOffice: 'IRS',
  numbers: { register: 'File number', tax: 'EIN', taxLong: 'Employer Identification Number' },
  papers: {
    certificate: 'Certificate of formation',
    articles: 'Operating agreement',
    extract: 'Extract from the register',
    standing: 'Certificate of good standing',
    standingFee: 25
  },
  profit: {
    rate: 0.21,
    text: 'Federal profit tax is 21% for a corporation. An LLC pays none itself: the profit is taxed at its owner.'
  },
  social: { rate: 0.0765, text: 'Employers pay 7.65% on top, and a little for unemployment.' },
  duties: [
    yearly(annual),
    taxes({
      title: 'Federal tax return',
      due: '04-15',
      late: { perMonth: 245, most: 2_940, text: `At least $245 for every month it is late. ${FOREIGN_FORM}` }
    })
  ],
  banks: [
    bank(
      'mercury',
      'Mercury',
      3,
      'Online, no fees. Takes founders from many countries, and says no to some.'
    ),
    bank('relay', 'Relay', 4, 'Online, no fees. Wants to know who the customers are.'),
    bank('chase', 'Chase', 1, 'In a branch, or in the Chase app with the EIN letter.', { inPerson: true })
  ],
  cards: { stripe: 'yes', text: 'Stripe works here.' },
  sources: [source, pwc('united-states'), STRIPE],
  looked: LOOKED,
  open: ['price of a registered agent', 'how long the filing takes', ...open]
});

const jamaica: Sheet = {
  id: 'JM',
  flag: 'jm',
  name: 'Jamaica',
  currency: 'JMD',
  forms: [
    company({
      id: 'limited',
      short: 'Limited',
      long: 'Private company limited by shares',
      ending: 'Limited',
      also: ['Ltd', 'Ltd.'],
      fees: [
        ['Name search and reservation', 3_500, 'Keeps the name for 90 days'],
        ['Registration, Form 1A and the Super Form', 27_000, 'With tax number, NIS, NHT and GCT in one form'],
        ['Stamp duty on the articles', 500]
      ],
      steps: [
        { text: 'Name reserved at the Companies Office', days: 1 },
        { text: 'Articles and Super Form registered', days: 4, gives: 'company' },
        { text: 'Tax number (TRN) from Tax Administration Jamaica', days: 1, gives: 'tax' }
      ],
      text: 'What nearly everybody takes. You owe no more than your shares.'
    })
  ],
  names:
    'It has to end with Limited. Words such as Royal, Pharmacy, Medical or Engineering need a reason and a permission.',
  words: ['royal', 'crown', 'bank', 'pharmacy', 'medical', 'engineering', 'university', 'insurance'],
  who: 'Anybody. One person is enough as owner and director, but somebody else has to be the secretary.',
  needs: 'A second person as secretary',
  wants: [
    second('A company in Jamaica needs a secretary who is not its only director. Who is it?', 60_000),
    office('Jamaica', 90_000)
  ],
  register: 'Companies Office of Jamaica',
  taxOffice: 'Tax Administration Jamaica',
  numbers: { register: 'Company number', tax: 'TRN', taxLong: 'Taxpayer Registration Number' },
  papers: {
    certificate: 'Certificate of incorporation',
    articles: 'Articles of incorporation',
    extract: 'Company profile from the register',
    standing: 'Letter of good standing',
    standingFee: 3_000
  },
  profit: { rate: 0.25, text: '25% of the profit' },
  sales: { name: 'GCT', rate: 0.15, over: 15_000_000 },
  social: {
    rate: 0.125,
    text: 'Employers pay 12.5% on top: NIS 3%, NHT 3%, Education Tax 3.5%, HEART 3%.'
  },
  duties: [
    yearly({
      title: 'Annual return (Form 19A)',
      due: 'a+28d',
      fee: 5_000,
      late: { flat: 2_000, text: 'J$2,000 on top when it is late.' },
      ends: 24
    }),
    taxes({
      title: 'Income tax return (IT02)',
      due: '04-15',
      late: { flat: 5_000, perMonth: 1_500, most: 23_000, text: 'A penalty, and interest on what is owed.' }
    })
  ],
  banks: [
    bank(
      'ncb',
      'NCB',
      8,
      'Wants certificate, articles, TRN, a board resolution, ID and proof of address of every director, and to know where the money comes from.',
      { least: 10_000 }
    ),
    bank(
      'scotiabank',
      'Scotiabank Jamaica',
      10,
      'Asks for a reference on the company and on each director too.',
      {
        least: 25_000,
        inPerson: true
      }
    ),
    bank('jmmb', 'JMMB Bank', 6, 'Easier with small and new companies.', { least: 5_000 })
  ],
  cards: {
    stripe: 'no',
    text: `Stripe opens no accounts for companies in Jamaica. WiPay, Fygaro or the merchant account of NCB take cards there, and PayPal pays out through NCB. ${NO_STRIPE}`
  },
  sources: [
    ['Forms, fees and names, by the Ministry of Industry', 'https://www.miic.gov.jm/?p=7164'],
    ['Annual return', 'https://jis.gov.jm'],
    pwc('jamaica'),
    STRIPE
  ],
  looked: LOOKED,
  open: [
    'price of a company secretary and of an office',
    'what a late tax return costs',
    'when the register strikes off'
  ]
};

const canada: Sheet = {
  id: 'CA',
  flag: 'ca',
  name: 'Canada',
  currency: 'CAD',
  forms: [
    company({
      id: 'inc',
      short: 'Inc.',
      long: 'Federal business corporation',
      ending: 'Inc.',
      also: ['Ltd.', 'Corp.', 'Limited', 'Corporation'],
      fees: [
        ['Federal incorporation, online', 200],
        ['Name search report', 13.8]
      ],
      steps: usual('Corporations Canada', 1, 'Business number from the CRA', 5),
      text: 'Good in every province.'
    })
  ],
  names: 'It needs Inc., Ltd. or Corp., and a report that nobody has a similar name.',
  words: ['bank', 'royal', 'rcmp', 'university', 'parliament'],
  who: 'Anybody aged 18. A quarter of the directors has to live in Canada.',
  needs: 'A director who lives there',
  wants: [
    director('A quarter of the directors has to live in Canada. Who is it?', 2_400),
    office('Canada', 300)
  ],
  register: 'Corporations Canada',
  taxOffice: 'Canada Revenue Agency',
  numbers: { register: 'Corporation number', tax: 'BN', taxLong: 'Business Number' },
  papers: {
    certificate: 'Certificate of incorporation',
    articles: 'Articles of incorporation',
    extract: 'Corporate profile',
    standing: 'Certificate of compliance',
    standingFee: 10
  },
  profit: { rate: 0.122, text: '9% federal for a small company, and about 3% more for the province' },
  sales: { name: 'GST/HST', rate: 0.05, over: 30_000, text: 'Up to 15% with the part of the province' },
  social: {
    rate: 0.082,
    text: 'Employers pay into the pension plan and employment insurance, about 8% on top.'
  },
  duties: [
    yearly({
      title: 'Annual return',
      due: 'a+60d',
      fee: 12,
      late: { text: 'No fee, but after two years without one the register dissolves the company.' },
      ends: 24
    }),
    taxes({
      title: 'Corporation tax return (T2)',
      due: 'y+6m',
      late: { perMonth: 100, most: 1_200, text: '5% of the tax, and 1% more for each month.' }
    })
  ],
  banks: [
    bank('rbc', 'RBC', 5, 'Wants articles, business number and two IDs.', { inPerson: true }),
    bank('td', 'TD', 5, 'Books an appointment for a new company.', { inPerson: true }),
    bank('wise', 'Wise Business', 3, 'Online, also for owners abroad.')
  ],
  cards: { stripe: 'yes', text: 'Stripe works here.' },
  sources: [
    ['Fees', 'https://ised-isde.canada.ca/site/corporations-canada/en/services-fees-and-turnaround-times'],
    pwc('canada'),
    STRIPE
  ],
  looked: LOOKED,
  open: ['the rule about resident directors', 'the part of the province', 'price of a resident director']
};

const trinidad: Sheet = {
  id: 'TT',
  flag: 'tt',
  name: 'Trinidad and Tobago',
  currency: 'TTD',
  forms: [
    company({
      id: 'limited',
      short: 'Limited',
      long: 'Company limited by shares',
      ending: 'Limited',
      also: ['Ltd', 'Ltd.'],
      fees: [
        ['Name search', 25],
        ['Incorporation', 400]
      ],
      steps: usual('Companies Registry', 5, 'BIR number from the Inland Revenue', 5),
      text: 'You owe no more than your shares.'
    })
  ],
  names: 'It has to end with Limited or Ltd.',
  words: ['royal', 'bank', 'credit union', 'university', 'insurance'],
  who: 'Anybody. One owner and one director are enough, and it needs a secretary.',
  needs: 'A secretary and an address there',
  wants: [second('Who is the secretary of the company?', 3_000), office('Trinidad', 3_600)],
  register: 'Companies Registry of Trinidad and Tobago',
  taxOffice: 'Board of Inland Revenue',
  numbers: { register: 'Company number', tax: 'BIR number', taxLong: 'Board of Inland Revenue file number' },
  papers: {
    certificate: 'Certificate of incorporation',
    articles: 'Articles of incorporation',
    extract: 'Extract from the register',
    standing: 'Certificate of good standing',
    standingFee: 100
  },
  profit: { rate: 0.3, text: '30% of the profit' },
  sales: { name: 'VAT', rate: 0.125, over: 600_000 },
  social: { rate: 0.1, text: 'Employers pay two thirds of the National Insurance, up to TT$339 a week.' },
  duties: [
    yearly({
      title: 'Annual return',
      due: 'a+30d',
      fee: 40,
      late: { perMonth: 300, most: 3_600, text: 'A penalty for every month.' },
      ends: 24
    }),
    taxes({
      title: 'Corporation tax return',
      due: '04-30',
      late: { flat: 1_000, text: 'TT$1,000 for every six months, after a grace of six months.' }
    })
  ],
  banks: [
    bank('republic', 'Republic Bank', 12, 'Slow with new companies. Wants a business plan and references.', {
      least: 1_000,
      inPerson: true
    }),
    bank('fcb', 'First Citizens', 9, 'Wants the certificate, articles, BIR number and two IDs.', {
      least: 500
    })
  ],
  cards: {
    stripe: 'no',
    text: `Stripe opens no accounts for companies in Trinidad and Tobago. WiPay takes cards there. ${NO_STRIPE}`
  },
  sources: [pwc('trinidad-and-tobago'), STRIPE],
  looked: LOOKED,
  open: ['the fees of the register, which come from second-hand pages', 'late fees', 'price of a secretary']
};

const barbados: Sheet = {
  id: 'BB',
  flag: 'bb',
  name: 'Barbados',
  currency: 'BBD',
  forms: [
    company({
      id: 'inc',
      short: 'Inc.',
      long: 'Company limited by shares',
      ending: 'Inc.',
      also: ['Ltd.', 'Limited', 'Incorporated', 'Corp.'],
      fees: [
        ['Name search and reservation', 30],
        ['Incorporation', 750]
      ],
      steps: usual(
        'Corporate Affairs and Intellectual Property Office',
        4,
        'TAMIS number from the Revenue Authority',
        5
      ),
      text: 'One form for local and foreign business.'
    })
  ],
  names: 'It has to end with Inc., Ltd. or Corp.',
  words: ['royal', 'bank', 'insurance', 'trust'],
  who: 'Anybody. One owner and one director are enough.',
  needs: 'An address there',
  wants: [office('Barbados', 1_200)],
  register: 'Corporate Affairs and Intellectual Property Office',
  taxOffice: 'Barbados Revenue Authority',
  numbers: { register: 'Company number', tax: 'TIN', taxLong: 'Taxpayer Identification Number' },
  papers: {
    certificate: 'Certificate of incorporation',
    articles: 'Articles of incorporation',
    extract: 'Extract from the register',
    standing: 'Certificate of good standing',
    standingFee: 100
  },
  profit: { rate: 0.09, text: '9% of the profit' },
  sales: { name: 'VAT', rate: 0.175, over: 350_000 },
  social: { rate: 0.128, text: 'Employers pay about 13% National Insurance on top.' },
  duties: [
    yearly({
      title: 'Annual return',
      due: 'a+30d',
      fee: 100,
      late: { perMonth: 50, most: 600, text: 'A penalty for every month.' },
      ends: 24
    }),
    taxes({
      title: 'Corporation tax return',
      due: '06-15',
      late: { flat: 500, text: 'BDS$500 and 5% of the tax.' }
    })
  ],
  banks: [
    bank(
      'republic',
      'Republic Bank Barbados',
      14,
      'Wants references from another bank and a business plan.',
      {
        least: 500,
        inPerson: true
      }
    ),
    bank('cibc', 'CIBC Caribbean', 15, 'Careful with owners abroad.', { least: 1_000, inPerson: true })
  ],
  cards: { stripe: 'no', text: `Stripe opens no accounts for companies in Barbados. ${NO_STRIPE}` },
  sources: [pwc('barbados'), ['Fees', 'https://caipo.gov.bb/fees/'], STRIPE],
  looked: LOOKED,
  open: ['the fees of the register', 'late fees', 'National Insurance']
};

const bahamas: Sheet = {
  id: 'BS',
  flag: 'bs',
  name: 'Bahamas',
  inside: 'the Bahamas',
  currency: 'BSD',
  forms: [
    company({
      id: 'ibc',
      short: 'Ltd. (IBC)',
      long: 'International business company',
      ending: 'Ltd.',
      also: ['Limited', 'Inc.', 'Corp.'],
      fees: [
        ['Registration, capital up to $50,000', 400],
        ['Registered agent, first year', 900, 'The law wants one']
      ],
      steps: usual('Registrar General', 5, 'Tax number from Inland Revenue', 5),
      text: 'Made for business with other countries.'
    })
  ],
  names: 'It has to end with Ltd., Inc. or Corp.',
  words: ['royal', 'bank', 'trust', 'insurance'],
  who: 'Anybody, but only with a registered agent. Since January 2026 no nominee may stand in as director.',
  needs: 'A registered agent, no nominees',
  wants: [],
  register: 'Registrar General of the Bahamas',
  taxOffice: 'Department of Inland Revenue',
  numbers: { register: 'Company number', tax: 'TIN', taxLong: 'Tax Identification Number' },
  papers: {
    certificate: 'Certificate of incorporation',
    articles: 'Memorandum and articles of association',
    extract: 'Extract from the register',
    standing: 'Certificate of good standing',
    standingFee: 50
  },
  profit: { rate: 0, text: 'No tax on the profit of a small company' },
  sales: { name: 'VAT', rate: 0.1, over: 100_000 },
  social: { rate: 0.0665, text: 'Employers pay about 6.65% National Insurance on top.' },
  duties: [
    yearly({
      title: 'Yearly fee and declaration',
      due: '01-31',
      fee: 350,
      late: { perMonth: 35, most: 350, text: '10% more each month, up to double.' },
      ends: 12
    })
  ],
  banks: [
    bank(
      'rbcbs',
      'RBC Bahamas',
      20,
      'Weeks of checks for owners abroad, and an account often costs more than it brings.',
      {
        least: 1_000,
        inPerson: true
      }
    ),
    bank('cibc', 'CIBC Caribbean', 18, 'Wants references and a plan of the business.', {
      least: 1_000,
      inPerson: true
    })
  ],
  cards: { stripe: 'no', text: `Stripe opens no accounts for companies in the Bahamas. ${NO_STRIPE}` },
  sources: [STRIPE],
  looked: LOOKED,
  open: [
    'the registration fees, which come from second-hand pages',
    'price of the agent',
    'VAT and National Insurance'
  ]
};

const dominican: Sheet = {
  id: 'DO',
  flag: 'do',
  name: 'Dominican Republic',
  inside: 'the Dominican Republic',
  currency: 'DOP',
  forms: [
    company({
      id: 'eirl',
      short: 'E.I.R.L.',
      long: 'One-person limited enterprise',
      ending: 'E.I.R.L.',
      also: ['EIRL'],
      type: 'LLC',
      fees: [
        ['Trade name at ONAPI', 5_000],
        ['Commercial register', 8_000],
        ['Notary', 10_000]
      ],
      steps: usual('Name, papers and commercial register', 10, 'RNC from the DGII', 7),
      text: 'For one owner alone.'
    }),
    company({
      id: 'srl',
      short: 'S.R.L.',
      long: 'Limited liability company',
      ending: 'S.R.L.',
      also: ['SRL'],
      type: 'LLC',
      fees: [
        ['Trade name at ONAPI', 5_000],
        ['Commercial register', 10_000],
        ['Tax of 1% on the capital', 1_000]
      ],
      capital: { least: 100_000, paidPart: 1 },
      steps: usual('Name, papers and commercial register', 10, 'RNC from the DGII', 7),
      text: 'What banks know best. Needs two partners.'
    })
  ],
  names: 'It has to end with E.I.R.L. or S.R.L., and the trade name has to be free at ONAPI.',
  words: ['banco', 'bank', 'nacional', 'dominicana'],
  who: 'Anybody. An S.R.L. needs two partners, an E.I.R.L. has one.',
  needs: 'A trade name first',
  wants: [office('the Dominican Republic', 30_000)],
  register: 'Mercantile Registry',
  taxOffice: 'DGII',
  numbers: { register: 'Registro mercantil', tax: 'RNC', taxLong: 'Registro Nacional del Contribuyente' },
  papers: {
    certificate: 'Certificate of the mercantile registry',
    articles: 'Statutes (estatutos)',
    extract: 'Extract from the register',
    standing: 'Certificate of good standing',
    standingFee: 1_500
  },
  profit: { rate: 0.27, text: '27% of the profit' },
  sales: { name: 'ITBIS', rate: 0.18, over: 0 },
  social: { rate: 0.17, text: 'Employers pay about 17% on top.' },
  duties: [
    yearly({
      title: 'Renewal of the mercantile registry',
      due: 'a+0d',
      every: 2,
      fee: 4_000,
      late: { flat: 1_000, text: 'A surcharge when it is late.' }
    }),
    taxes({
      title: 'Annual return (IR-2)',
      due: 'y+4m',
      late: {
        perMonth: 3_000,
        most: 36_000,
        text: '10% of the tax in the first month, 4% in each further one.'
      }
    })
  ],
  banks: [
    bank('popular', 'Banco Popular', 8, 'Wants RNC, registry and statutes.', {
      least: 10_000,
      inPerson: true
    }),
    bank('bhd', 'Banco BHD', 8, 'Similar, and quicker with small companies.', { least: 5_000 })
  ],
  cards: {
    stripe: 'no',
    text: `Stripe opens no accounts for companies in the Dominican Republic. Azul and CardNet take cards there. ${NO_STRIPE}`
  },
  sources: [pwc('dominican-republic'), STRIPE],
  looked: LOOKED,
  open: ['fees of ONAPI, notary and register', 'capital of an S.R.L.', 'social insurance']
};

const cayman: Sheet = {
  id: 'KY',
  flag: 'ky',
  name: 'Cayman Islands',
  inside: 'the Cayman Islands',
  currency: 'KYD',
  forms: [
    company({
      id: 'exempted',
      short: 'Ltd. (exempted)',
      long: 'Exempted company',
      ending: 'Ltd.',
      also: ['Limited', 'Inc.', 'Corp.'],
      fees: [
        ['Registration', 600],
        ['Registered office, first year', 1_500, 'The law wants one there']
      ],
      steps: usual('Registrar of Companies', 4, 'Number from the Tax Information Authority', 5),
      text: 'For business outside of the islands. Popular with funds.'
    })
  ],
  names: 'It has to be different from every other name there.',
  words: ['royal', 'bank', 'trust', 'insurance', 'mutual fund'],
  who: 'Anybody, but only through a registered office there.',
  needs: 'A registered office there',
  wants: [],
  register: 'Cayman Islands General Registry',
  taxOffice: 'Department for International Tax Cooperation',
  numbers: { register: 'Company number', tax: 'Entity ID', taxLong: 'Number for international tax reports' },
  papers: {
    certificate: 'Certificate of incorporation',
    articles: 'Memorandum and articles of association',
    extract: 'Extract from the register',
    standing: 'Certificate of good standing',
    standingFee: 100
  },
  profit: { rate: 0, text: 'No tax on profits' },
  social: { rate: 0.05, text: 'Employers pay 5% into a pension, and health insurance.' },
  duties: [
    yearly({
      title: 'Yearly return and fee',
      due: '01-31',
      fee: 1_025,
      late: {
        flat: 342,
        perMonth: 85,
        most: 1_025,
        text: 'A third more from April, two thirds from July, double from October.'
      },
      ends: 12
    })
  ],
  banks: [
    bank('cnb', 'Cayman National', 30, 'Takes few companies without business on the islands.', {
      least: 5_000,
      inPerson: true
    }),
    bank('butterfield', 'Butterfield', 30, 'For larger sums.', { least: 25_000, inPerson: true })
  ],
  cards: { stripe: 'no', text: `Stripe opens no accounts for companies in the Cayman Islands. ${NO_STRIPE}` },
  sources: [['Yearly fees', 'https://www.ciregistry.ky'], pwc('cayman-islands'), STRIPE],
  looked: LOOKED,
  open: ['the registration fee', 'price of the registered office']
};

const brazil: Sheet = {
  id: 'BR',
  flag: 'br',
  name: 'Brazil',
  currency: 'BRL',
  forms: [
    company({
      id: 'slu',
      short: 'Ltda. (one owner)',
      long: 'Limited company with one owner (SLU)',
      ending: 'Ltda.',
      also: ['LTDA', 'Limitada'],
      type: 'LLC',
      fees: [
        ['Board of trade (Junta Comercial)', 250],
        ['Digital certificate', 200],
        ['Accountant for the papers', 900]
      ],
      steps: usual('Board of trade', 5, 'CNPJ and town registration', 5),
      text: 'One owner, no least capital.'
    })
  ],
  names: 'It has to end with Ltda., and may not be like another one in the state.',
  words: ['banco', 'brasil', 'nacional', 'federal'],
  who: 'Anybody. An owner who lives abroad needs a representative in Brazil and a CPF.',
  needs: 'A CPF, and a representative there',
  wants: [
    director('An owner abroad needs somebody in Brazil who may be served with papers. Who is it?', 6_000),
    office('Brazil', 1_200)
  ],
  register: 'Junta Comercial',
  taxOffice: 'Receita Federal',
  numbers: { register: 'NIRE', tax: 'CNPJ', taxLong: 'Cadastro Nacional da Pessoa Jurídica' },
  papers: {
    certificate: 'Registration at the board of trade',
    articles: 'Articles (contrato social)',
    extract: 'Simplified certificate of the board of trade',
    standing: 'Certificate of good standing',
    standingFee: 60
  },
  profit: {
    rate: 0.24,
    text: '15% and 9% social contribution, 10% more above R$240,000. Small firms pay less in the Simples'
  },
  sales: { name: 'ISS/ICMS', rate: 0.05, over: 0, text: 'By town and state' },
  social: { rate: 0.28, text: 'Employers pay about 20% INSS and 8% FGTS on top.' },
  duties: [
    taxes({
      title: 'Yearly tax return (ECF)',
      due: '07-31',
      late: { flat: 500, perMonth: 500, most: 6_000, text: 'A fine for every month.' }
    })
  ],
  banks: [
    bank('nubank', 'Nubank', 3, 'In the app, with the CNPJ.'),
    bank('itau', 'Itaú', 8, 'Wants the articles and every partner.', { inPerson: true })
  ],
  cards: { stripe: 'yes', text: 'Stripe works here. Customers also expect Pix.' },
  sources: [pwc('brazil'), STRIPE],
  looked: LOOKED,
  open: ['fees of the board of trade and of an accountant', 'what is late']
};

const mexico: Sheet = {
  id: 'MX',
  flag: 'mx',
  name: 'Mexico',
  currency: 'MXN',
  forms: [
    company({
      id: 'sas',
      short: 'S.A.S.',
      long: 'Simplified stock company',
      ending: 'S.A.S. de C.V.',
      also: ['SAS', 'S.A.S.'],
      fees: [['Registration online', 0, 'Free, without a notary']],
      steps: usual('Portal of the economy ministry', 2, 'RFC from the SAT', 7),
      text: 'Online and free, for owners with a Mexican e.firma.'
    }),
    company({
      id: 'srl',
      short: 'S. de R.L.',
      long: 'Limited liability company',
      ending: 'S. de R.L. de C.V.',
      also: ['S. de R.L.'],
      type: 'LLC',
      fees: [
        ['Permission for the name', 0],
        ['Notary and register', 25_000]
      ],
      steps: usual('Notary and public register', 15, 'RFC from the SAT', 14),
      text: 'With a notary. What foreigners use. Needs two partners.'
    })
  ],
  names: 'The name is allowed by the economy ministry first.',
  words: ['banco', 'nacional', 'mexico', 'seguros'],
  who: 'Anybody. The free S.A.S. needs a Mexican tax number and e.firma; others go to a notary.',
  needs: 'An e.firma, or a notary',
  wants: [
    director('The tax office wants a representative with a Mexican tax number. Who is it?', 18_000),
    office('Mexico', 12_000)
  ],
  register: 'Public Registry of Commerce',
  taxOffice: 'SAT',
  numbers: { register: 'Folio mercantil', tax: 'RFC', taxLong: 'Registro Federal de Contribuyentes' },
  papers: {
    certificate: 'Record of incorporation',
    articles: 'Articles (acta constitutiva)',
    extract: 'Extract from the public registry',
    standing: 'Certificate of good standing',
    standingFee: 700
  },
  profit: { rate: 0.3, text: '30% of the profit' },
  sales: { name: 'IVA', rate: 0.16, over: 0 },
  social: { rate: 0.27, text: 'Employers pay about 27% on top, and 10% of the profit goes to the staff.' },
  duties: [
    taxes({
      title: 'Annual return',
      due: '03-31',
      late: { flat: 1_800, text: 'A fine for each filing that is missing.' }
    })
  ],
  banks: [
    bank('bbvamx', 'BBVA México', 10, 'Wants the acta, the RFC and the representative in person.', {
      inPerson: true
    }),
    bank('banorte', 'Banorte', 10, 'Similar.', { inPerson: true })
  ],
  cards: { stripe: 'yes', text: 'Stripe works here. Many customers pay with OXXO or a transfer.' },
  sources: [pwc('mexico'), STRIPE],
  looked: LOOKED,
  open: ['price of a notary', 'social insurance', 'fines']
};

const argentina: Sheet = {
  id: 'AR',
  flag: 'ar',
  name: 'Argentina',
  currency: 'ARS',
  forms: [
    company({
      id: 'sas',
      short: 'S.A.S.',
      long: 'Simplified stock company',
      ending: 'S.A.S.',
      also: ['SAS'],
      fees: [
        ['Registration at the IGJ', 150_000],
        ['Notary or accountant', 400_000]
      ],
      capital: { least: 640_000, paidPart: 0.25 },
      steps: usual('Inspección General de Justicia', 10, 'CUIT from ARCA', 5),
      text: 'Online, one owner is enough.'
    })
  ],
  names: 'It has to end with S.A.S.',
  words: ['banco', 'argentina', 'nacional', 'oficial'],
  who: 'Anybody. One of the managers has to live in Argentina.',
  needs: 'A manager who lives there',
  wants: [
    director('One of the managers has to live in Argentina. Who is it?', 1_200_000),
    office('Argentina', 480_000)
  ],
  register: 'Inspección General de Justicia',
  taxOffice: 'ARCA',
  numbers: { register: 'IGJ number', tax: 'CUIT', taxLong: 'Clave Única de Identificación Tributaria' },
  papers: {
    certificate: 'Record of registration',
    articles: 'Articles (instrumento constitutivo)',
    extract: 'Extract from the register',
    standing: 'Certificate of good standing',
    standingFee: 25_000
  },
  profit: { rate: 0.25, text: '25% of the profit, up to 35% for large ones' },
  sales: { name: 'IVA', rate: 0.21, over: 0 },
  social: { rate: 0.25, text: 'Employers pay 24% to 26.4% on top.' },
  duties: [
    taxes({
      title: 'Profit tax return',
      due: 'y+5m',
      late: { flat: 200_000, text: 'A fine, and interest every month.' }
    })
  ],
  banks: [
    bank('galicia', 'Banco Galicia', 10, 'Wants CUIT, articles and the managers.', { inPerson: true }),
    bank('santanderar', 'Santander Argentina', 10, 'Similar, and quicker online for an S.A.S.')
  ],
  cards: {
    stripe: 'no',
    text: `Stripe opens no accounts for companies in Argentina. Mercado Pago takes cards there. ${NO_STRIPE}`
  },
  sources: [pwc('argentina'), STRIPE],
  looked: LOOKED,
  open: ['fees and capital, which change with inflation', 'fines', 'the date of the tax return']
};

const colombia: Sheet = {
  id: 'CO',
  flag: 'co',
  name: 'Colombia',
  currency: 'COP',
  forms: [
    company({
      id: 'sas',
      short: 'S.A.S.',
      long: 'Simplified stock company',
      ending: 'S.A.S.',
      also: ['SAS'],
      fees: [
        ['Chamber of commerce', 180_000],
        ['Registration tax, 0.7% of the capital', 70_000]
      ],
      steps: usual('Chamber of commerce', 3, 'NIT from the DIAN', 2),
      text: 'One owner, no notary, no least capital.'
    })
  ],
  names: 'It has to end with S.A.S., and nobody in the national register may have the same one.',
  words: ['banco', 'nacional', 'colombia'],
  who: 'Anybody, and one person is enough. An owner abroad needs a representative there.',
  needs: 'A representative there',
  wants: [
    director('The company needs a legal representative in Colombia. Who is it?', 7_000_000),
    office('Colombia', 1_800_000)
  ],
  register: 'Chamber of Commerce',
  taxOffice: 'DIAN',
  numbers: { register: 'Matrícula mercantil', tax: 'NIT', taxLong: 'Número de Identificación Tributaria' },
  papers: {
    certificate: 'Certificate of existence and representation',
    articles: 'Statutes (estatutos)',
    extract: 'Extract from the mercantile register',
    standing: 'Certificate of good standing',
    standingFee: 12_000
  },
  profit: { rate: 0.35, text: '35% of the profit' },
  sales: { name: 'IVA', rate: 0.19, over: 0 },
  social: { rate: 0.22, text: 'Employers pay about 20% to 30% on top.' },
  duties: [
    yearly({
      title: 'Renewal of the matrícula mercantil',
      due: '03-31',
      fee: 200_000,
      late: { flat: 500_000, text: 'A fine from the Superintendence.' },
      ends: 60
    }),
    taxes({
      title: 'Income tax return',
      due: 'y+5m',
      late: { flat: 500_000, text: '5% of the tax for every month.' }
    })
  ],
  banks: [
    bank('bancolombia', 'Bancolombia', 6, 'Wants the certificate, not older than 30 days, and the RUT.'),
    bank('davivienda', 'Davivienda', 7, 'Similar.')
  ],
  cards: {
    stripe: 'no',
    text: `Stripe opens no accounts for companies in Colombia. Wompi, Bold and Mercado Pago take cards there. ${NO_STRIPE}`
  },
  sources: [pwc('colombia'), STRIPE],
  looked: LOOKED,
  open: ['fees of the chamber', 'social insurance', 'fines']
};

export const AMERICAS: Sheet[] = [
  jamaica,
  state(
    'WY',
    'Wyoming',
    100,
    1,
    {
      title: 'Annual report',
      fee: 60,
      due: 'a+0d',
      late: { text: 'No fee, but after 60 days the state closes the company.' },
      ends: 2
    },
    'Cheap, no state tax on profits.',
    ['Fees', 'https://sos.wyo.gov/Business/docs/BusinessFees.pdf'],
    []
  ),
  state(
    'FL',
    'Florida',
    125,
    4,
    {
      title: 'Annual report',
      fee: 138.75,
      due: '05-01',
      late: { flat: 400, text: '$400 on top after May 1.' },
      ends: 5
    },
    'For business in Florida.',
    ['Fees', 'https://dos.fl.gov/sunbiz/forms/fees/llc-fees/'],
    []
  ),
  state(
    'TX',
    'Texas',
    300,
    5,
    {
      title: 'Public information report',
      fee: 0,
      due: '05-15',
      late: { flat: 50, text: '$50 for each late report, and later the right to do business.' },
      ends: 12
    },
    'No yearly fee for small ones.',
    ['Fees', 'https://www.sos.state.tx.us/corp/forms/806_boc.pdf'],
    ['the date of the report']
  ),
  state(
    'NY',
    'New York',
    200,
    5,
    {
      title: 'Biennial statement',
      fee: 9,
      due: 'a+0d',
      every: 2,
      late: { text: 'No fee, but the state calls the company past due.' }
    },
    'Has to be printed in two newspapers.',
    ['Fees', 'https://dos.ny.gov/fee-schedules'],
    ['the filing fee', 'what the newspapers cost'],
    [['Notice in two newspapers and certificate', 650, 'New York wants every LLC to print one']]
  ),
  state(
    'CA',
    'California',
    70,
    5,
    {
      title: 'Yearly tax and statement of information',
      fee: 820,
      due: '04-15',
      late: {
        flat: 250,
        perMonth: 18,
        most: 466,
        text: '$250 for a missing statement, and interest on the tax.'
      },
      ends: 24
    },
    '$800 a year, also without profit.',
    ['Fees', 'https://www.sos.ca.gov/business-programs/business-entities/forms'],
    ['the filing fee and the yearly tax']
  ),
  canada,
  trinidad,
  barbados,
  bahamas,
  dominican,
  cayman,
  brazil,
  mexico,
  argentina,
  colombia
];
