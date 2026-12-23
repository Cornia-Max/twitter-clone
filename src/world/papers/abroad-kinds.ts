import { DAY } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import {
  centsOf,
  describeCompany,
  formOf,
  insideOf,
  isAmerican,
  recordOf,
  sheetFor
} from '@/world/companies';
import { officersOf, seatOf } from '@/world/companies/papers';
import { businessAddress, homeAddress, longDay, ownersOf, signerOf } from './facts';
import { homeCountry } from './state';
import type { Company } from '@/contracts/company';
import type { Sheet } from '@/world/companies';
import type { Kind } from './kinds';

/** The cabinet of a company that is not registered in Delaware: the papers its own country knows. */

const GAME = {
  text: 'Made inside a game: this paper is worth nothing outside of it.\nNot issued by any authority.'
};
/** The same as everywhere, whatever the country. */
const SAME = [
  'owners',
  'owner_id',
  'resolution',
  'power',
  'bank_letter',
  'books',
  'insurance',
  'privacy',
  'terms',
  'dpa',
  'aup',
  'profile',
  'invoice',
  'nda',
  'services',
  'order',
  'intent'
];

const sheetsOf = new Map<string, Kind[]>();
export function abroadKinds(company: Company, all: Kind[]): Kind[] {
  const sheet = sheetFor(company);
  if (!sheet) return all;
  const key = `${sheet.id}:${isAmerican(company) ? company.type : ''}`;
  let kinds = sheetsOf.get(key);
  if (!kinds) sheetsOf.set(key, (kinds = build(sheet, isAmerican(company), all)));
  return kinds;
}

function build(sheet: Sheet, american: boolean, all: Kind[]): Kind[] {
  const { papers, numbers, register, taxOffice } = sheet;
  const inside = insideOf(sheet);
  const own: Kind[] = [
    {
      id: 'formation',
      group: 'who',
      title: () => papers.certificate,
      why: 'Shows that the company exists.',
      by: 'register',
      file: /^certificate\.pdf$/
    },
    {
      id: 'agreement',
      group: 'who',
      title: () => papers.articles,
      why: 'Who owns it, who runs it and who may sign.',
      by: 'register',
      file: /^articles\.pdf$/
    },
    {
      id: 'extract',
      group: 'who',
      title: () => papers.extract,
      why: `What ${register} has on file: seat, offices, owners.`,
      by: 'register',
      file: /^register-extract\.pdf$/
    },
    {
      id: american ? 'ein' : 'tax_number',
      group: 'who',
      title: () => `${numbers.tax}, confirmation`,
      why: american
        ? 'The tax number of the company.'
        : `The tax number in ${inside}. The company has no American EIN; this is what stands in for it.`,
      by: 'register',
      file: /^tax-number\.pdf$/
    },
    {
      id: 'good_standing',
      group: 'who',
      title: () => papers.standing,
      why: 'Confirms that the company is active and nothing is late.',
      by: 'issuer',
      issuer: () => register,
      costCents: centsOf(papers.standingFee, sheet.currency),
      waits: 0,
      lasts: 90 * DAY,
      cannot: (c) =>
        c.status === 'active' ? undefined : { text: `${register} only gives this when nothing is late.` }
    },
    {
      id: 'address',
      group: 'who',
      title: () => 'Proof of address',
      why: 'Not older than 90 days, for banks and suppliers.',
      by: 'issuer',
      issuer: () => taxOffice,
      waits: 0,
      lasts: 90 * DAY,
      cannot: (c) =>
        recordOf(c.id)?.taxNumber || !c.incorporatedAt
          ? c.incorporatedAt
            ? undefined
            : { text: 'Comes as soon as the company is registered.' }
          : { text: `Comes with the ${numbers.tax}.` },
      issue: (c, { at }) => ({
        title: 'Confirmation of address',
        from: { name: sheet.name },
        game: `Companies of ${sheet.name}`,
        date: longDay(at),
        blocks: [
          { text: `This is the address on file for the taxes of ${c.legalName} as of ${longDay(at)}.` },
          {
            rows: [
              ['Company', c.legalName],
              [numbers.register, recordOf(c.id)?.registerNumber ?? ''],
              ['Registered seat', seatOf(c)],
              ['Business and billing address', businessAddress(c)]
            ]
          },
          GAME
        ]
      })
    },
    {
      id: 'beneficial',
      group: 'owners',
      title: () => 'Declaration of beneficial owners',
      why: 'Everybody with 25% or more, and the one person in control.',
      by: 'self',
      signs: true,
      asks: all.find(({ id }) => id === 'beneficial')?.asks,
      print: (c, at) => {
        const signer = signerOf(c);
        const large = ownersOf(c).filter(({ percent }) => percent >= 25);
        return {
          title: 'Declaration of beneficial owners',
          date: longDay(at),
          blocks: [
            {
              rows: [
                ['Company', c.legalName],
                ['Form', describeCompany(c)],
                [numbers.register, recordOf(c.id)?.registerNumber ?? 'pending'],
                [numbers.tax, recordOf(c.id)?.taxNumber ?? 'applied for'],
                ['Declared by', `${signer.name}, ${signer.title}`]
              ]
            },
            {
              heading: 'Everybody who owns 25% or more, directly or indirectly',
              table: {
                head: ['Name', 'Share', 'Date of birth', 'Address'],
                rows: large.map((o) => [o.name, `${o.percent}%`, o.born ?? '', o.address ?? ''])
              },
              text: large.length ? '' : 'Nobody owns 25% or more.'
            },
            {
              heading: 'In control',
              rows: [
                ['Name', signer.name],
                ['Office', signer.title],
                ['Address', homeAddress()]
              ]
            }
          ]
        };
      }
    },
    {
      id: 'incumbency',
      group: 'owners',
      title: () => 'Certificate of incumbency',
      why: 'Who may sign, with a specimen of the signature.',
      by: 'self',
      signs: true,
      print: (c, at) => ({
        title: 'Certificate of incumbency and signing authority',
        date: longDay(at),
        blocks: [
          {
            text: `This certifies who holds an office in ${c.legalName} (${numbers.register} ${recordOf(c.id)?.registerNumber ?? 'pending'}). ${signerOf(c).name} may sign contracts, orders, account applications and payment instructions in its name, alone.`
          },
          { table: { head: ['Name', 'Office'], rows: officersOf(c) } }
        ]
      })
    },
    american
      ? all.find(({ id }) => id === 'tax')!
      : {
          id: 'tax',
          group: 'money',
          title: () => 'Tax form W-8BEN-E',
          why: 'For whoever in America pays the company: it says that it is not American.',
          by: 'self',
          signs: true,
          print: (c, at) => ({
            title: 'Certificate of foreign status of an entity',
            ref: 'Substitute Form W-8BEN-E',
            date: longDay(at),
            blocks: [
              {
                rows: [
                  ['1  Name of the organisation', c.legalName],
                  ['2  Country of incorporation', sheet.name],
                  [
                    '4  Kind of entity',
                    formOf(sheet, c.form).type === 'LLC'
                      ? `${formOf(sheet, c.form).long}, taxed as a corporation at home`
                      : 'Corporation'
                  ],
                  ['6  Permanent residence address', seatOf(c)],
                  ['8  U.S. taxpayer number', 'None'],
                  [
                    '9b  Foreign taxpayer number',
                    `${numbers.tax} ${recordOf(c.id)?.taxNumber ?? 'applied for'}`
                  ]
                ]
              },
              {
                heading: 'Certification',
                text: `Under penalties of perjury I declare that ${c.legalName} is the beneficial owner of the income to which this form relates, and that it is not a U.S. person.`
              }
            ]
          })
        }
  ];
  const law = american ? `the State of ${sheet.name.replace(/, .*$/, '')}` : inside;
  const rest = all
    .filter(({ id }) => SAME.includes(id) || (id === 'licence' && homeCountry() === sheet.id.slice(0, 2)))
    .map((kind) => (kind.brief ? { ...kind, brief: kind.brief.replaceAll('Delaware', law) } : kind));
  return [...own, ...rest];
}

/** What an asker has to know about where it sits, besides the names and numbers. */
export function abroadFacts(company: Company): [string, string | false | undefined][] {
  const sheet = sheetFor(company);
  const record = recordOf(company.id);
  if (!sheet || !record) return [];
  const american = isAmerican(company);
  return [
    ['Type', describeCompany(company)],
    [sheet.numbers.register, record.registerNumber],
    [`${sheet.numbers.tax} (tax number${american ? '' : ` in ${insideOf(sheet)}`})`, record.taxNumber],
    [
      'EIN',
      !american &&
        `none: it is not an American company. Asked for an EIN it gives its ${sheet.numbers.tax}, and the W-8BEN-E instead of a W-9`
    ],
    ['Registered seat', tryService('register')?.registeredOffice?.(company.id)],
    [
      'Offices',
      officersOf(company)
        .map(([name, title]) => `${name} (${title})`)
        .join(', ')
    ]
  ];
}
export const abroadTaxLine = (company: Company): string | undefined => {
  const sheet = sheetFor(company);
  const number = recordOf(company.id)?.taxNumber;
  return sheet && number ? `${sheet.numbers.tax} ${number}` : undefined;
};
