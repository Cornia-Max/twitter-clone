import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { usd } from '@/world/money';
import { getPlayer } from '@/world/player';
import {
  bankName,
  booksOf,
  businessAddress,
  fundsOf,
  homeAddress,
  longDay,
  ownerQuestion,
  ownersOf,
  signerOf,
  sumOf
} from './facts';
import { abroadKinds } from './abroad-kinds';
import { isOrganisation } from './organisation';
import { ORGANISATION_KINDS } from './organisation-kinds';
import { homeCountry } from './state';
import type { Cents, Ms } from '@/contracts/common';
import type { Company } from '@/contracts/company';
import type { Block, PaperDoc } from './print';

/** What lies in the cabinet of a small company. Everything else is made to order, see ./write.ts. */

export type Group = 'who' | 'owners' | 'money' | 'cover' | 'customers' | 'deals';
export const GROUPS: { id: Group; title: string; hint: string }[] = [
  { id: 'who', title: 'Who you are', hint: 'Banks, suppliers and landlords start with these' },
  { id: 'owners', title: 'Owners and who may sign', hint: 'For every check of who is behind it' },
  { id: 'money', title: 'Tax and money', hint: 'For whoever pays you or gives you credit' },
  { id: 'cover', title: 'Insurance and licences', hint: 'From an insurer, the town and the state' },
  { id: 'customers', title: 'For your customers', hint: 'To put on your website' },
  { id: 'deals', title: 'For a deal', hint: 'Invoice, contract, order' }
];

export interface Issued {
  at: Ms;
  number: string;
}
export interface Kind {
  id: string;
  group: Group;
  title: (company: Company) => string;
  /** What it is for, in one short sentence. */
  why: string;
  /** register: on file since the founding. self: the company prints it. words: Claude writes it. issuer: only somebody else can. */
  by: 'register' | 'self' | 'words' | 'issuer';
  signs?: boolean;
  /** How long it is accepted. */
  lasts?: Ms;
  /** Name of the file the register keeps. */
  file?: RegExp;
  issuer?: (company: Company) => string;
  costCents?: Cents;
  waits?: Ms;
  /** Why it cannot be had right now, with the app that changes that. */
  cannot?: (company: Company) => { text: string; app?: string; path?: string } | undefined;
  /** What only the player can say. */
  asks?: (company: Company) => string[];
  /** Everything but the letterhead. */
  print?: (company: Company, at: Ms) => Omit<PaperDoc, 'from'>;
  issue?: (company: Company, issued: Issued) => PaperDoc;
  /** For Claude: what has to be in it. */
  brief?: string;
}

const certified = (company: Company): Block => ({
  text: `The undersigned certifies on behalf of ${company.legalName} that the information above is true, complete and current, and will tell the recipient without delay when it changes.`
});
const unknownOwners = (company: Company): string[] =>
  ownersOf(company)
    .filter(({ born, address }) => !born || !address)
    .filter(({ isPlayer }) => !isPlayer)
    .map(({ name }) => ownerQuestion(name));

const TOWN = (): string => {
  const home = getPlayer()?.home;
  return (home && tryService('locality')?.townHall(home).name) || `${home?.city ?? 'Town'} Town Hall`;
};
const townLines = (): string[] => {
  const home = getPlayer()?.home;
  return ['Business licensing', [home?.city, home?.country].filter(Boolean).join(', ')];
};
export const INSURER = 'Harbor Point Insurance Company';

/** A company that belongs to one person abroad is taxed as that person: suppliers get the other form. */
export const foreign = (company: Company): boolean =>
  company.type === 'LLC' && ownersOf(company).length === 1 && homeCountry() !== 'US';

const formation = (company: Company): string =>
  company.type === 'LLC' ? 'Certificate of formation' : 'Certificate of incorporation';

export const KINDS: Kind[] = [
  {
    id: 'formation',
    group: 'who',
    title: formation,
    why: 'Shows that the company exists.',
    by: 'register',
    file: /^certificate-of-(formation|incorporation)\.pdf$/
  },
  {
    id: 'ein',
    group: 'who',
    title: () => 'EIN letter (CP 575)',
    why: 'The tax number, from the IRS.',
    by: 'register',
    file: /ein\.pdf$/
  },
  {
    id: 'agreement',
    group: 'who',
    title: (c) => (c.type === 'LLC' ? 'Operating agreement' : 'Bylaws'),
    why: 'Who owns it, who runs it and who may sign.',
    by: 'register',
    file: /^(operating-agreement|bylaws)\.pdf$/
  },
  {
    id: 'good_standing',
    group: 'who',
    title: () => 'Certificate of good standing',
    why: 'The state confirms that nothing is owed and the company is active.',
    by: 'issuer',
    issuer: () => 'Delaware Division of Corporations',
    costCents: 5_000,
    waits: 0,
    lasts: 90 * DAY,
    cannot: (c) =>
      c.status === 'active'
        ? undefined
        : { text: 'The state only gives this to an active company that owes nothing.' }
  },
  {
    id: 'address',
    group: 'who',
    title: () => 'Proof of address',
    why: 'Not older than 90 days, for banks and suppliers.',
    by: 'issuer',
    issuer: (c) => tryService('register')?.registeredAgent(c.id) ?? 'Registered agent',
    waits: 0,
    lasts: 90 * DAY,
    issue: (c, { at, number }) => {
      const register = tryService('register');
      const office = register?.registeredOffice?.(c.id) ?? '';
      return {
        title: 'Confirmation of address',
        from: {
          name: register?.registeredAgent(c.id) ?? 'Registered agent',
          lines: ['Registered agent in Delaware', office],
          colour: '#5b2333'
        },
        date: longDay(at),
        ref: `Reference ${number}`,
        blocks: [
          {
            text: `We are the registered agent of ${c.legalName}, file number ${c.fileNumber ?? ''}, and confirm the following addresses from our records as of ${longDay(at)}.`
          },
          {
            rows: [
              ['Company', c.legalName],
              ['Registered office', office],
              ['Business and billing address', businessAddress(c)],
              ['Mail is received', 'Yes, at the registered office, and forwarded']
            ]
          }
        ],
        signatures: [{ name: 'Client Services', title: register?.registeredAgent(c.id), date: longDay(at) }]
      };
    }
  },
  {
    id: 'owners',
    group: 'owners',
    title: () => 'List of owners',
    why: 'Who holds how much, with date of birth and address.',
    by: 'self',
    signs: true,
    asks: unknownOwners,
    print: (c, at) => ({
      title: 'List of owners',
      date: `As of ${longDay(at)}`,
      blocks: [
        {
          text: `The following persons hold all ${c.type === 'LLC' ? 'membership interests in' : 'issued shares of'} ${c.legalName}.`
        },
        {
          table: {
            head: ['Name', 'Share', 'Date of birth', 'Address'],
            rows: ownersOf(c).map((o) => [o.name, `${o.percent}%`, o.born ?? '', o.address ?? ''])
          }
        },
        { rows: [['Total', `${Math.round(ownersOf(c).reduce((sum, o) => sum + o.percent, 0) * 10) / 10}%`]] },
        certified(c)
      ]
    })
  },
  {
    id: 'beneficial',
    group: 'owners',
    title: () => 'Beneficial owner certification',
    why: 'Everybody with 25% or more, and the one person in control.',
    by: 'self',
    signs: true,
    asks: unknownOwners,
    print: (c, at) => {
      const large = ownersOf(c).filter(({ percent }) => percent >= 25);
      const signer = signerOf(c);
      const control = ownersOf(c).find(({ name }) => name === signer.name);
      return {
        title: 'Certification of beneficial owners',
        date: longDay(at),
        blocks: [
          {
            rows: [
              ['Legal entity', c.legalName],
              ['Type and state', `${c.type}, ${c.state}`],
              ['EIN', c.ein ?? 'applied for'],
              ['Address', businessAddress(c)],
              ['Certified by', `${signer.name}, ${signer.title}`]
            ]
          },
          {
            heading: 'Section 1. Every person who owns 25% or more, directly or indirectly',
            table: {
              head: ['Name', 'Share', 'Date of birth', 'Address'],
              rows: large.map((o) => [o.name, `${o.percent}%`, o.born ?? '', o.address ?? ''])
            },
            text: large.length ? '' : 'Nobody owns 25% or more.'
          },
          {
            heading: 'Section 2. One person with significant control',
            rows: [
              ['Name', signer.name],
              ['Title', signer.title],
              ['Date of birth', control?.born ?? ''],
              ['Address', control?.address ?? homeAddress()]
            ]
          },
          certified(c)
        ]
      };
    }
  },
  {
    id: 'owner_id',
    group: 'owners',
    title: (c) => (ownersOf(c).length > 1 ? "Copy of the owners' ID" : "Copy of the owner's ID"),
    why: 'Name, date of birth, address and picture.',
    by: 'self',
    asks: unknownOwners,
    print: () => ({ title: 'Copy of identity card', blocks: [] })
  },
  {
    id: 'incumbency',
    group: 'owners',
    title: () => 'Certificate of incumbency',
    why: 'Who may sign, with a specimen of the signature.',
    by: 'self',
    signs: true,
    print: (c, at) => {
      const signer = signerOf(c);
      return {
        title: 'Certificate of incumbency and signing authority',
        date: longDay(at),
        blocks: [
          {
            text: `This certifies that the person named below holds the office stated, that ${c.legalName} (Delaware file number ${c.fileNumber ?? 'pending'}) is ${c.type === 'LLC' ? 'managed by its members' : 'managed by its board and officers'}, and that this person may sign contracts, orders, account applications and payment instructions in its name, alone and without a limit in amount.`
          },
          { table: { head: ['Name', 'Office', 'Signs'], rows: [[signer.name, signer.title, 'Alone']] } },
          {
            text: 'The signature below is the specimen signature of that person. This certificate stays valid until the company revokes it in writing.'
          }
        ]
      };
    }
  },
  {
    id: 'resolution',
    group: 'owners',
    title: () => 'Resolution for one contract',
    why: 'The owners agree to one deal and say who signs it.',
    by: 'words',
    signs: true,
    asks: () => ['Which contract is it for, with whom, and for how much?'],
    brief:
      'Written consent of the members (LLC) or the board (corporation) in lieu of a meeting: whereas, resolved to enter this one contract, limit in amount, who is authorised to sign, ratification, date.'
  },
  {
    id: 'power',
    group: 'owners',
    title: () => 'Power of attorney',
    why: 'Lets an employee sign for you.',
    by: 'words',
    signs: true,
    asks: () => ['Who may sign, and for what?'],
    brief:
      'Limited power of attorney from the company to one named person: what they may sign, up to which amount, until when, that it may be revoked, no substitution, governing law.'
  },
  {
    id: 'tax',
    group: 'money',
    title: (c) => (foreign(c) ? 'Tax form W-8' : 'Tax form W-9'),
    why: 'Whoever in America pays you asks for this.',
    by: 'self',
    signs: true,
    print: (c, at) => {
      const [owner] = ownersOf(c);
      const signer = signerOf(c);
      if (foreign(c))
        return {
          title: 'Certificate of foreign status of beneficial owner',
          ref: 'Substitute Form W-8BEN',
          date: longDay(at),
          blocks: [
            {
              text: `${c.legalName} has one owner and is disregarded for federal income tax. The form is therefore given by its owner.`
            },
            {
              heading: 'Part I. Identification of beneficial owner',
              rows: [
                ['1  Name', owner.name],
                ['2  Country of citizenship', getPlayer()?.home.country ?? ''],
                ['3  Permanent residence address', owner.address ?? homeAddress()],
                [
                  '5  U.S. taxpayer number (disregarded entity)',
                  `${c.legalName}, EIN ${c.ein ?? 'applied for'}`
                ],
                ['8  Date of birth', owner.born ?? '']
              ]
            },
            {
              heading: 'Part III. Certification',
              text: 'Under penalties of perjury, I declare that I have examined the information on this form and that it is true, correct and complete; that I am the beneficial owner of all the income to which this form relates; and that I am not a U.S. person.'
            }
          ]
        };
      return {
        title: 'Request for taxpayer identification number and certification',
        ref: 'Substitute Form W-9',
        date: longDay(at),
        blocks: [
          {
            rows: [
              ['1  Name', c.type === 'LLC' && ownersOf(c).length === 1 ? owner.name : c.legalName],
              [
                '2  Business name, if different',
                c.type === 'LLC' && ownersOf(c).length === 1 ? c.legalName : 'Same'
              ],
              [
                '3  Federal tax classification',
                c.type === 'LLC'
                  ? ownersOf(c).length === 1
                    ? 'Individual / single-member LLC'
                    : 'Limited liability company, taxed as a partnership'
                  : c.type === 'Sole Proprietorship'
                    ? 'Individual / sole proprietor'
                    : 'C corporation'
              ],
              ['5, 6  Address', businessAddress(c)],
              ['Part I  Employer identification number', c.ein ?? 'Applied for']
            ]
          },
          {
            heading: 'Part II. Certification',
            text: `Under penalties of perjury, I certify that the number shown on this form is the correct taxpayer identification number, that ${c.legalName} is not subject to backup withholding, that it is a U.S. person, and that the FATCA code entered on this form (none) is correct. Signed for the company by ${signer.name}.`
          }
        ]
      };
    }
  },
  {
    id: 'bank_letter',
    group: 'money',
    title: () => 'Bank letter and proof of funds',
    why: 'The bank confirms the account and what is on it.',
    by: 'issuer',
    issuer: (c) => {
      const funds = fundsOf(c);
      return funds ? bankName(funds.accounts[0]) : 'Your bank';
    },
    // Printed from the online banking of any bank.
    waits: 0,
    lasts: 30 * DAY,
    cannot: (c) =>
      fundsOf(c)
        ? undefined
        : { text: 'There is no money in a bank account yet.', app: 'bank', path: '/open/business-complete' },
    issue: (c, { at, number }) => {
      const { accounts, ofOwner } = fundsOf(c)!;
      const [bank] = accounts;
      const since = longDay(Math.min(...accounts.map(({ openedAt }) => openedAt)));
      return {
        title: 'Bank reference and proof of funds',
        from: {
          name: bankName(bank),
          lines: [
            ofOwner ? 'Personal Banking' : 'Business Banking',
            'Account verification',
            'Simulated bank document'
          ],
          colour: bank.institution === 'chase' ? '#005eb8' : '#30363f'
        },
        date: longDay(at),
        ref: `Letter ${number}`,
        to: 'To whom it may concern',
        blocks: [
          {
            text: `${bank.holder} has been a customer since ${since}. The accounts below are open, in good order and in the name of ${bank.holder}${ofOwner ? `, who has told us to be the owner of ${c.legalName}. ${c.legalName} itself has no account with us` : ''}. Balances are as of the date of this letter.`
          },
          {
            table: {
              head: ['Account', 'Ending in', 'Available balance'],
              rows: accounts.map((a) => [a.name, a.number.slice(-4), usd(a.balanceCents)])
            }
          },
          { rows: [['Total', usd(sumOf(accounts.map(({ balanceCents: cents }) => ({ cents }))))]] },
          {
            text: 'This letter is given at the request of the customer and without responsibility on our part for later changes.'
          }
        ],
        signatures: [{ name: 'Account Verification', title: bankName(bank), date: longDay(at) }]
      };
    }
  },
  {
    id: 'books',
    group: 'money',
    title: () => 'Profit and loss, balance sheet',
    why: 'From the real books, for lenders, investors and landlords.',
    by: 'self',
    signs: true,
    print: (c, at) => {
      const books = booksOf(c);
      const income = sumOf(books.income);
      const costs = sumOf(books.costs);
      const assets = sumOf(books.assets);
      const debts = sumOf(books.debts);
      const list = (lines: { label: string; cents: number }[]): string[][] =>
        lines.length ? lines.map(({ label, cents }) => [label, usd(cents)]) : [['None', usd(0)]];
      return {
        title: 'Financial statements',
        date: `${longDay(books.from)} to ${longDay(books.to)}`,
        ref: 'Unaudited, prepared by management from the bank records of the company',
        blocks: [
          { heading: 'Profit and loss', table: { head: ['Income', 'Amount'], rows: list(books.income) } },
          { table: { head: ['Costs', 'Amount'], rows: list(books.costs) } },
          { rows: [[income >= costs ? 'Profit' : 'Loss', usd(income - costs)]] },
          {
            heading: `Balance sheet, ${longDay(at)}`,
            table: { head: ['Assets', 'Amount'], rows: list(books.assets) }
          },
          { table: { head: ['Debts', 'Amount'], rows: list(books.debts) } },
          {
            rows: [
              ['Equity', usd(assets - debts)],
              ['Of which paid in by owners, investors and lenders', usd(books.paidIn)]
            ]
          }
        ]
      };
    }
  },
  {
    id: 'insurance',
    group: 'cover',
    title: () => 'Certificate of insurance',
    why: 'Liability, cyber and directors, one year. Landlords, data centers and big customers want it.',
    by: 'issuer',
    issuer: () => INSURER,
    costCents: 184_000,
    waits: 25 * MINUTE,
    lasts: 365 * DAY,
    cannot: (c) =>
      c.status === 'active' ? undefined : { text: 'No insurer takes on a company that is not active.' },
    issue: (c, { at, number }) => ({
      title: 'Certificate of liability insurance',
      from: {
        name: INSURER,
        lines: ['Small business policies', 'Certificates and claims'],
        colour: '#0f5257'
      },
      date: longDay(at),
      ref: `Policy ${number}`,
      blocks: [
        {
          rows: [
            ['Insured', c.legalName],
            ['Address', businessAddress(c)],
            ['Business', c.description || 'Technology company'],
            ['Policy period', `${longDay(at)} to ${longDay(at + 365 * DAY)}`]
          ]
        },
        {
          table: {
            head: ['Cover', 'Each claim', 'Per year'],
            rows: [
              ['Commercial general liability', '$1,000,000', '$2,000,000'],
              ['Technology errors and omissions, cyber', '$1,000,000', '$1,000,000'],
              ['Directors and officers', '$1,000,000', '$1,000,000']
            ]
          }
        },
        {
          text: 'This certificate is issued as a matter of information. It does not change or extend the cover of the policy. The insurer gives 30 days notice before it cancels.'
        }
      ],
      signatures: [{ name: 'Underwriting Department', title: INSURER, date: longDay(at) }]
    })
  },
  {
    id: 'licence',
    group: 'cover',
    title: () => 'Business licence',
    why: 'The town allows the business at this address.',
    by: 'issuer',
    issuer: TOWN,
    costCents: 7_500,
    waits: 2 * DAY,
    lasts: 365 * DAY,
    issue: (c, { at, number }) => ({
      title: 'Business licence',
      from: { name: TOWN(), lines: townLines(), colour: '#28503a' },
      date: longDay(at),
      ref: `Licence ${number}`,
      blocks: [
        {
          rows: [
            ['Licensee', c.legalName],
            ['Activity', c.description || 'General business'],
            ['Place of business', businessAddress(c)],
            ['Valid', `${longDay(at)} to ${longDay(at + 365 * DAY)}`]
          ]
        },
        {
          text: 'This licence is personal to the licensee and has to be shown on request. It does not replace permits for building, noise or power.'
        }
      ],
      signatures: [{ name: 'Licensing Officer', title: TOWN(), date: longDay(at) }]
    })
  },
  {
    id: 'trade_name',
    group: 'cover',
    title: () => 'Trade name registration',
    why: 'To do business under a name without LLC or Inc.',
    by: 'issuer',
    issuer: () => 'Delaware Superior Court, Trade Names',
    costCents: 2_500,
    waits: DAY,
    issue: (c, { at, number }) => ({
      title: 'Registration of trade name',
      from: {
        name: 'State of Delaware',
        lines: ['Registration of trade, business and fictitious names'],
        colour: '#1d3a6b'
      },
      date: longDay(at),
      ref: `Registration ${number}`,
      blocks: [
        {
          rows: [
            ['Trade name', c.name],
            ['Used by', c.legalName],
            ['File number', c.fileNumber ?? ''],
            ['Nature of business', c.description || 'General business']
          ]
        }
      ],
      signatures: [{ name: 'Registrar of Trade Names', date: longDay(at) }]
    })
  },
  {
    id: 'trademark',
    group: 'cover',
    title: () => 'Trade mark application',
    why: 'Protects the name. You get the filing receipt now; the examiner takes about a year.',
    by: 'issuer',
    issuer: () => 'United States Patent and Trademark Office',
    costCents: 35_000,
    waits: 5 * MINUTE,
    issue: (c, { at, number }) => ({
      title: 'Trademark application filing receipt',
      from: {
        name: 'United States Patent and Trademark Office',
        lines: ['Trademark Electronic Application System', 'Simulated document'],
        colour: '#1f3f77'
      },
      date: longDay(at),
      ref: `Serial number ${number}`,
      blocks: [
        {
          rows: [
            ['Mark', c.name.toUpperCase()],
            ['Form of the mark', 'Standard characters'],
            [
              'Applicant',
              `${c.legalName}, a Delaware ${c.type === 'LLC' ? 'limited liability company' : 'corporation'}`
            ],
            ['Class', '042, or as amended by the examining attorney'],
            ['Goods and services', c.description || 'Technology services'],
            ['Filing basis', 'Section 1(b), intent to use'],
            ['Fee paid', usd(35_000)]
          ]
        },
        {
          text: 'This receipt confirms the filing only. An examining attorney looks at the application in about six to eight months and may refuse it. Until then the mark is pending and must not be marked as registered.'
        }
      ]
    })
  },
  {
    id: 'privacy',
    group: 'customers',
    title: () => 'Privacy policy',
    why: 'What happens with the data of your customers.',
    by: 'words',
    brief:
      'Privacy policy for the website of this company: who is responsible and how to reach them, what is collected and why, legal bases, processors that this company really uses, how long it is kept, transfers, rights of people in the EU, UK and California, children, changes, effective date.'
  },
  {
    id: 'terms',
    group: 'customers',
    title: () => 'Terms of service',
    why: 'The rules between you and whoever uses your product.',
    by: 'words',
    brief:
      'Terms of service for exactly what this company offers: who may use it, accounts, payment, what is allowed, content and output, availability, ending it, no warranty, limit of liability, governing law of Delaware, contact, effective date.'
  },
  {
    id: 'dpa',
    group: 'customers',
    title: () => 'Data processing agreement',
    why: 'Business customers in Europe ask for it.',
    by: 'words',
    signs: true,
    brief:
      'Data processing agreement under Article 28 GDPR with this company as processor and "the Customer" as controller: subject, duration, kind of data, instructions, confidentiality, security measures that are really in place, subprocessors, help with requests, breach notice, deletion, audits, transfers.'
  },
  {
    id: 'aup',
    group: 'customers',
    title: () => 'Acceptable use policy',
    why: 'What nobody may do with your product.',
    by: 'words',
    brief:
      'Acceptable use policy that fits what this company really offers: what is forbidden in general terms, how to report abuse, what happens then.'
  },
  {
    id: 'profile',
    group: 'deals',
    title: () => 'Company profile',
    why: 'One page about who you are and what you do.',
    by: 'words',
    brief:
      'One page for suppliers and partners: what the company does and for whom, its product, what it will use computing capacity or services for as far as that is known, facts and figures, who runs it, how to reach it.'
  },
  {
    id: 'invoice',
    group: 'deals',
    title: () => 'Invoice',
    why: 'To get paid.',
    by: 'words',
    asks: () => ['Who is the invoice for, what for, and how much?'],
    brief:
      'Invoice with number, date, due date in 30 days unless said otherwise, the customer, a table of positions with quantity, price and amount, the total, and how to pay: the bank details of the company. No tax unless it is said.'
  },
  {
    id: 'nda',
    group: 'deals',
    title: () => 'Non-disclosure agreement',
    why: 'Before you show somebody a secret.',
    by: 'words',
    signs: true,
    asks: () => ['With whom, and what will you talk about?'],
    brief:
      'Mutual NDA: parties, purpose, what is confidential, exceptions, use, return, two years, remedies, law of Delaware, signature lines for both.'
  },
  {
    id: 'services',
    group: 'deals',
    title: () => 'Services agreement',
    why: 'When you work for a customer.',
    by: 'words',
    signs: true,
    asks: () => ['Who is the customer, what will you do, and what do they pay?'],
    brief:
      'Services agreement: parties, scope, fees and payment, acceptance, who owns the results, confidentiality, warranty, liability cap, term and ending, law of Delaware, signature lines for both.'
  },
  {
    id: 'order',
    group: 'deals',
    title: () => 'Purchase order',
    why: 'To order something as a company.',
    by: 'words',
    signs: true,
    asks: () => ['What are you ordering, from whom, and at what price?'],
    brief:
      'Purchase order with number, date, supplier, bill to, table of items with quantity, unit price and amount, total, delivery, payment terms, who authorised it.'
  },
  {
    id: 'intent',
    group: 'deals',
    title: () => 'Letter of intent',
    why: 'Says that you are serious, before the contract.',
    by: 'words',
    signs: true,
    asks: () => ['To whom, and what do you want to do together?'],
    brief:
      'Letter of intent: what is planned, main terms as far as they are known, what still has to happen, that it is not binding except for confidentiality, valid until.'
  }
];

/** Contracts and letters every company writes in the same way. */
const COMMON = ['resolution', 'power', 'dpa', 'invoice', 'nda', 'services', 'order', 'intent'];
let shelf: Kind[] | undefined;
/** What lies in the cabinet of this company. An organisation the player did not found has one of its own. */
export const kindsFor = (company: Company): Kind[] =>
  isOrganisation(company)
    ? (shelf ??= [...ORGANISATION_KINDS, ...KINDS.filter(({ id }) => COMMON.includes(id))])
    : abroadKinds(company, KINDS);
export const kindOf = (id: string, company?: Company): Kind | undefined =>
  (company ? kindsFor(company) : KINDS).find((kind) => kind.id === id);
/** Slow enough to be real, short enough to be waited for. */
export const waitText = (ms: Ms): string =>
  ms < MINUTE
    ? 'at once'
    : ms < HOUR
      ? `in about ${Math.round(ms / MINUTE)} minutes`
      : ms < DAY
        ? `in about ${Math.round(ms / HOUR)} hours`
        : ms < 60 * DAY
          ? `in about ${Math.round(ms / DAY)} ${Math.round(ms / DAY) === 1 ? 'day' : 'days'}`
          : `in about ${Math.round(ms / (30 * DAY))} months`;
