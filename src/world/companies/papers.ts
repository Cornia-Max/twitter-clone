import { hash } from '@/kernel/rng';
import { longDay } from '@/world/papers/dates';
import { printPaper } from '@/world/papers/print';
import { formOf, insideOf, isAmerican, sheetFor } from './index';
import { local } from './money';
import { recordOf } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { EmailAttachment } from '@/contracts/comms';
import type { Company } from '@/contracts/company';
import type { Block, PaperDoc } from '@/world/papers/print';

/**
 * What the register and the tax office of a country hand out, in the plain look of this game: no office's form, no seal, no
 * arms, "simulated" across every page, and numbers with letters where every office has digits.
 */

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const letters = (seed: string, count: number): string => {
  let n = hash(seed);
  return Array.from({ length: count }, () => {
    const letter = LETTERS[n % LETTERS.length];
    n = Math.floor(n / LETTERS.length) || hash(`${seed}${letter}`);
    return letter;
  }).join('');
};
/** 'JM-KQTR-7142': no register in the world counts like this. */
export const numberFor = (what: string, place: string, companyId: Id): string =>
  `${place.replace('US-', '')}-${letters(`${what}:${companyId}`, 4)}-${1000 + (hash(`${companyId}:${what}`) % 9000)}`;

const GAME: Block = {
  text: 'Made inside a game: this paper is worth nothing outside of it.\nNot issued by any authority.'
};
const doc = (country: string, paper: Omit<PaperDoc, 'from'>): Uint8Array =>
  printPaper({ ...paper, blocks: [...paper.blocks, GAME], game: `Companies of ${country}` });

export type Paper = EmailAttachment & { title: string; at: Ms };
const kept = new Map<string, Paper>();
/** The same paper is asked for with every look at a page. */
function paper(
  companyId: Id,
  name: string,
  title: string,
  at: Ms,
  country: string,
  content: Omit<PaperDoc, 'from'>
): Paper {
  const key = JSON.stringify([companyId, name, content]);
  const known = kept.get(key);
  if (known) return known;
  const bytes = doc(country, content);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const made: Paper = {
    id: `${companyId}:${name}`,
    // By its title: Gmail tells by it that this is the same paper as the one in the cabinet.
    name: `${title.replace(/[\\/:*?"<>|]+/g, ' ')}.pdf`,
    mime: 'application/pdf',
    sizeBytes: bytes.length,
    url: `data:application/pdf;base64,${btoa(binary)}`,
    title,
    at
  };
  if (kept.size > 60) kept.clear();
  kept.set(key, made);
  return made;
}

const percent = (company: Company, shares: number): string =>
  `${Math.round((shares / (company.holders.reduce((sum, h) => sum + h.shares, 0) || 1)) * 1000) / 10}%`;
const ownerRows = (company: Company): Block => ({
  table: { head: ['Owner', 'Part'], rows: company.holders.map((h) => [h.name, percent(company, h.shares)]) }
});

/** Everybody with an office in it, as they were named in the questions of the law. */
export function officersOf(company: Company): [string, string][] {
  const record = recordOf(company.id);
  const sheet = sheetFor(company);
  if (!record || !sheet) return [];
  const form = formOf(sheet, company.form);
  const lead = form.type === 'LLC' ? 'Manager' : 'Director';
  const named: Record<string, string> = {
    director: `${lead}, resident`,
    second: sheet.id === 'JM' || sheet.id === 'TT' ? 'Secretary' : sheet.id === 'PH' ? 'Nominee' : lead,
    secretary: 'Secretary',
    agent: 'Agent for official mail',
    contact: 'Contact person'
  };
  const firm = (id: string): string =>
    `Nominee of a corporate services firm in ${id === 'agent' ? insideOf(sheet) : sheet.name}`;
  return [
    [record.signature, lead],
    ...Object.entries(record.answers).flatMap(([id, { way, text }]): [string, string][] =>
      named[id] && way !== 'bond' ? [[text || firm(id), named[id]]] : []
    )
  ];
}
/** Where the offices that take the mail in sit: the town most companies of the country are registered in. */
const TOWNS: Record<string, string> = {
  GB: 'London',
  IE: 'Dublin',
  DE: 'Berlin',
  AT: 'Vienna',
  CH: 'Zug',
  FR: 'Paris',
  ES: 'Madrid',
  IT: 'Milan',
  NL: 'Amsterdam',
  PL: 'Warsaw',
  SE: 'Stockholm',
  EE: 'Tallinn',
  PT: 'Lisbon',
  TR: 'Istanbul',
  AU: 'Sydney',
  NZ: 'Auckland',
  ZA: 'Johannesburg',
  NG: 'Lagos',
  KE: 'Nairobi',
  GH: 'Accra',
  EG: 'Cairo',
  IL: 'Tel Aviv',
  AE: 'Dubai',
  SA: 'Riyadh',
  IN: 'Bengaluru',
  PK: 'Karachi',
  BD: 'Dhaka',
  CN: 'Shanghai',
  JP: 'Tokyo',
  KR: 'Seoul',
  ID: 'Jakarta',
  PH: 'Makati',
  VN: 'Ho Chi Minh City',
  JM: 'Kingston',
  CA: 'Toronto',
  TT: 'Port of Spain',
  BB: 'Bridgetown',
  BS: 'Nassau',
  DO: 'Santo Domingo',
  KY: 'George Town',
  BR: 'Sao Paulo',
  MX: 'Mexico City',
  AR: 'Buenos Aires',
  CO: 'Bogota'
};
export const seatOf = (company: Company): string => {
  const record = recordOf(company.id);
  const sheet = sheetFor(company);
  const own = record?.answers.address?.text;
  return (
    own ||
    (record?.answers.address?.way === 'virtual'
      ? [TOWNS[sheet?.id ?? ''], sheet?.name].filter(Boolean).join(', ')
      : (company.address ?? ''))
  );
};

export function certificateOf(company: Company, at: Ms): Paper {
  const sheet = sheetFor(company)!;
  const record = recordOf(company.id)!;
  return paper(company.id, 'certificate', sheet.papers.certificate, at, sheet.name, {
    title: sheet.papers.certificate,
    date: longDay(at),
    ref: `${sheet.numbers.register} ${record.registerNumber}`,
    blocks: [
      {
        text: `${company.legalName} was entered in the register on ${longDay(company.incorporatedAt ?? at)} and exists from this day on.`
      },
      {
        rows: [
          ['Name', company.legalName],
          ['Form', formOf(sheet, company.form).long],
          [sheet.numbers.register, record.registerNumber ?? ''],
          ['Registered in', insideOf(sheet)],
          ['Seat', seatOf(company)]
        ]
      }
    ]
  });
}

/** What the register, the notary and the tax office have handed out so far. */
export function papersOf(company: Company): Paper[] {
  const sheet = sheetFor(company);
  const record = recordOf(company.id);
  if (!sheet || !record?.registerNumber || !company.incorporatedAt) return [];
  const at = company.incorporatedAt;
  const form = formOf(sheet, company.form);
  const capital: [string, string][] = record.capital
    ? [['Share capital', local(record.capital, sheet.currency)]]
    : [];
  const taxed = record.steps.find(({ gives }) => gives === 'tax')?.doneAt ?? at;
  const make = (
    name: string,
    title: string,
    day: Ms,
    content: Omit<PaperDoc, 'from' | 'title' | 'date'>
  ): Paper => paper(company.id, name, title, day, sheet.name, { title, date: longDay(day), ...content });
  return [
    certificateOf(company, at),
    make('articles', sheet.papers.articles, record.filings.at(-1)?.submittedAt ?? at, {
      blocks: [
        {
          heading: '1. Name and seat',
          text: `The name is ${company.legalName}. It is a ${form.long.charAt(0).toLowerCase()}${form.long.slice(1)} under the law of ${insideOf(sheet)}, with its seat at ${seatOf(company)}.`
        },
        { heading: '2. Business', text: company.description || 'Any lawful business.' },
        {
          heading: '3. Owners',
          ...ownerRows(company),
          text: record.capital ? `The share capital is ${local(record.capital, sheet.currency)}.` : ''
        },
        {
          heading: '4. Who runs it',
          rows: officersOf(company),
          text: `${record.signature} may sign for the company alone.`
        },
        {
          heading: '5. Profit and end',
          text: 'The owners decide by their parts what happens with the profit. The company ends when owners with three quarters of the parts say so.'
        }
      ],
      signatures: [
        { name: record.signature, title: 'Founder', date: longDay(record.filings.at(-1)?.submittedAt ?? at) }
      ]
    }),
    make('register-extract', sheet.papers.extract, at, {
      ref: `${sheet.numbers.register} ${record.registerNumber}`,
      blocks: [
        {
          rows: [
            ['Name', company.legalName],
            ['Form', `${form.long} (${form.short})`],
            [sheet.numbers.register, record.registerNumber],
            ['Entered on', longDay(at)],
            ['Seat', seatOf(company)],
            ...capital,
            ['Status', 'Active']
          ]
        },
        { heading: 'Offices', rows: officersOf(company) },
        { heading: 'Owners', ...ownerRows(company) }
      ]
    }),
    ...(record.taxNumber
      ? [
          make(
            'tax-number',
            `${sheet.numbers.tax}, ${isAmerican(company) ? 'letter of confirmation' : 'confirmation'}`,
            taxed,
            {
              blocks: [
                {
                  text: `This company is on file for its taxes in ${insideOf(sheet)} under the number below. It has to stand on returns and on letters to the tax office.`
                },
                {
                  rows: [
                    ['Company', company.legalName],
                    [`${sheet.numbers.tax} (${sheet.numbers.taxLong})`, record.taxNumber],
                    [sheet.numbers.register, record.registerNumber],
                    ['Address', seatOf(company)]
                  ]
                }
              ]
            }
          )
        ]
      : [])
  ];
}
