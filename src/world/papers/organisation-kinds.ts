import { DAY } from '@/kernel/clock';
import { roleIn } from '@/world/inname';
import { playerName } from '@/world/player';
import { knownFacts } from '@/world/public-facts';
import { longDay } from './dates';
import {
  abroadIn,
  boardOf,
  cashText,
  figuresOf,
  gameNumber,
  gameTaxNumber,
  limitText,
  officersOf
} from './organisation';
import type { Company } from '@/contracts/company';
import type { Kind } from './kinds';
import type { Block } from './print';

/**
 * What the legal department of an organisation keeps ready. The numbers cannot exist, see ./organisation.ts. That it is a
 * game stands in lines of its own, which readers inside of this world do not see (`inWorld`).
 */

const GAME: Block = {
  text: 'Made inside a game: this paper is worth nothing outside of it.\nNot a document of the real organisation.'
};
const signed = (company: Company): string => {
  const role = roleIn(company.id);
  return `${playerName()}, ${role?.title ?? 'Owner'}`;
};
/** A line without an answer is what a careful reader sends back: it is left out. */
const headOffice = (company: Company): [string, string][] =>
  company.address ? [['Head office', company.address]] : [];
const seated = (company: Company): boolean => !!roleIn(company.id)?.seated;
const officers = (company: Company): Block => ({
  table: {
    head: ['Name', 'Office', 'Signs'],
    rows: officersOf(company.id).map(({ name, title, signs }) => [name, title, signs])
  }
});

export const ORGANISATION_KINDS: Kind[] = [
  {
    id: 'formation',
    group: 'who',
    title: () => 'Formation papers',
    why: 'Show that the company exists.',
    by: 'self',
    print: (c, at) => ({
      title: 'Record of formation',
      date: longDay(at),
      ref: `File ${c.fileNumber}`,
      blocks: [
        {
          rows: [
            ['Company', c.name],
            ['File number', c.fileNumber ?? ''],
            ['Founded', knownFacts(c.id)?.facts.founded ?? ''],
            ...headOffice(c),
            ['What it does', c.description],
            ['Status', 'Active']
          ]
        },
        {
          text: `${c.name} is on file in the register under the number above. It may own property, make contracts and go to court in its own name.`
        },
        GAME
      ]
    })
  },
  {
    id: 'agreement',
    group: 'who',
    title: () => 'Extract of the bylaws',
    why: 'How it is run and who decides what.',
    by: 'self',
    print: (c, at) => {
      const role = roleIn(c.id);
      return {
        title: 'Extract of the bylaws',
        date: `As in force on ${longDay(at)}`,
        ref: `File ${c.fileNumber}`,
        blocks: [
          {
            heading: '1. Management',
            text: seated(c)
              ? `The business of ${c.name} is run by its officers under the direction of its board. The ${role?.title} is appointed and removed by the board.`
              : `The business of ${c.name} is run by its owner, ${playerName()}, and the officers its owner appoints.`
          },
          {
            heading: '2. Authority',
            text: `${signed(c)}, binds the company ${role ? limitText(role) : 'alone'}. Every other officer signs together with a second one.`
          },
          {
            heading: '3. Board',
            text: seated(c)
              ? 'The board meets when its chair or two of its members ask for it. It decides by the majority of the members present, and may decide in writing.'
              : 'The company has no separate board.'
          },
          {
            heading: '4. Records',
            text: 'Resolutions, contracts and accounts are kept at the head office. Extracts signed by an officer are as good as the original.'
          },
          GAME
        ]
      };
    }
  },
  {
    id: 'good_standing',
    group: 'who',
    title: () => 'Certificate of good standing',
    why: 'Confirms that it is active and owes no fees.',
    by: 'self',
    lasts: 90 * DAY,
    print: (c, at) => ({
      title: 'Certificate of good standing',
      date: longDay(at),
      ref: `Certificate ${gameNumber('standing', c.id)}`,
      blocks: [
        {
          text: `${c.name}, file number ${c.fileNumber}, is active on the date of this paper. All fees are paid and all reports are filed.`
        },
        GAME
      ]
    })
  },
  {
    id: 'ein',
    group: 'who',
    title: () => 'Tax number',
    why: 'The number under which the company pays its taxes.',
    by: 'self',
    print: (c, at) => ({
      title: 'Confirmation of the tax number',
      date: longDay(at),
      blocks: [
        {
          rows: [['Company', c.name], ['Tax number', gameTaxNumber(c.id)], ...headOffice(c)]
        },
        GAME
      ]
    })
  },
  {
    id: 'address',
    group: 'who',
    title: () => 'Offices',
    why: 'Where the company sits.',
    by: 'self',
    lasts: 90 * DAY,
    print: (c, at) => {
      const file = knownFacts(c.id);
      return {
        title: 'Offices',
        date: longDay(at),
        blocks: [
          {
            rows: [
              ...headOffice(c),
              ...(file?.facts.offices ?? [])
                .slice(0, 12)
                .map((o, i): [string, string] => [`Office ${i + 1}`, o])
            ]
          },
          {
            text: file?.sources[0]
              ? `The towns are public. Source: ${file.sources[0].title}, ${file.sources[0].url}. No street is given.`
              : 'Only towns are given, no street.'
          },
          GAME
        ]
      };
    }
  },
  {
    id: 'incumbency',
    group: 'owners',
    title: () => 'Who may sign',
    why: 'The officers and up to how much each of them signs.',
    by: 'self',
    signs: true,
    print: (c, at) => ({
      title: 'Officers and authority to sign',
      date: longDay(at),
      ref: `File ${c.fileNumber}`,
      blocks: [
        { text: `The persons below hold these offices at ${c.name} and may sign for it as stated.` },
        officers(c),
        { text: `The signature below is the specimen of ${playerName()}.` },
        GAME
      ]
    })
  },
  {
    id: 'appointment',
    group: 'owners',
    title: (c) => (seated(c) ? `Appointment of the ${roleIn(c.id)?.title}` : 'Proof of ownership'),
    why: 'Shows that you are the one who runs it.',
    by: 'self',
    print: (c, at) => {
      const role = roleIn(c.id);
      const board = boardOf(c.id);
      const since = role ? longDay(role.since) : '';
      return {
        title: seated(c) ? 'Resolution of the board' : 'Record of ownership',
        date: longDay(at),
        ref: `Minutes ${gameNumber('minutes', c.id)}`,
        blocks: seated(c)
          ? [
              {
                text: `The board of ${c.name} has resolved:`
              },
              {
                text: `- ${playerName()} is appointed ${role?.title} from ${since}.\n- ${playerName()} may bind the company ${role ? limitText(role) : ''}.\n- The appointment stands until the board ends it or ${playerName()} steps down.`
              },
              { table: { head: ['Member of the board', 'Seat'], rows: board.map((m) => [m.name, m.role]) } },
              GAME
            ]
          : [
              { text: `${playerName()} has owned ${c.name} since ${since} and runs it as ${role?.title}.` },
              GAME
            ],
        signatures: board[0]
          ? [{ name: board[0].name, title: `${board[0].role}, ${c.name}`, date: since }]
          : []
      };
    }
  },
  {
    id: 'owners',
    group: 'owners',
    title: () => 'Structure and owners',
    why: 'How it is organised, and what is public about who owns it.',
    by: 'self',
    print: (c, at) => {
      const file = knownFacts(c.id);
      const investors = file?.facts.investors ?? [];
      return {
        title: 'Structure and ownership',
        date: longDay(at),
        blocks: [
          {
            heading: 'Departments',
            table: {
              head: ['Department', 'People'],
              rows: (file?.facts.departments ?? []).map(({ name, count }) => [
                name,
                count.toLocaleString('en-US')
              ])
            }
          },
          {
            heading: 'Investors known to the public',
            text: seated(c)
              ? investors.length
                ? investors.map((name) => `- ${name}`).join('\n')
                : 'None are publicly known.'
              : `The company belongs to ${playerName()}.`
          },
          ...(seated(c) && investors.length && file?.sources[0]
            ? [
                {
                  text: `Shares are not public and not given. Source: ${file.sources
                    .slice(0, 3)
                    .map(({ title, url }) => `${title}, ${url}`)
                    .join('; ')}. The head counts are estimates.`
                }
              ]
            : []),
          GAME
        ]
      };
    }
  },
  {
    id: 'tax',
    group: 'money',
    title: (c) => (abroadIn(c.id) ? 'Tax form W-8BEN-E' : 'Tax form W-9'),
    why: 'Whoever in America pays the company asks for this.',
    by: 'self',
    signs: true,
    print: (c, at) => ({
      title: abroadIn(c.id)
        ? 'Certificate of foreign status, substitute for form W-8BEN-E'
        : 'Taxpayer details, substitute for form W-9',
      date: longDay(at),
      blocks: [
        {
          rows: [
            ['Name', c.name],
            ['Classification', 'Corporation'],
            ...(abroadIn(c.id) ? [['Country', abroadIn(c.id)!] as [string, string]] : []),
            ...(c.address ? [['Address', c.address] as [string, string]] : []),
            [abroadIn(c.id) ? 'Foreign tax number' : 'Tax number', gameTaxNumber(c.id)],
            abroadIn(c.id) ? ['U.S. taxpayer number', 'None'] : ['Subject to backup withholding', 'No']
          ]
        },
        {
          // Whoever opens it would otherwise ask for the printed form, which nobody can send in this world.
          text: `${c.name} certifies that the details above are correct. A signed substitute with these details stands in for the printed form.`
        },
        GAME
      ]
    })
  },
  {
    id: 'books',
    group: 'money',
    title: () => 'Figures from the books',
    why: 'For lenders, suppliers and buyers.',
    by: 'self',
    signs: true,
    print: (c, at) => {
      const cash = cashText(c.id);
      return {
        title: 'Figures of the company as a whole',
        date: longDay(at),
        ref: 'Not audited',
        blocks: [
          ...(cash
            ? [{ rows: [['Money the company has, from its books', cash]] as [string, string][] }]
            : []),
          {
            table: {
              head: ['Figure', 'Value', 'Where it comes from'],
              rows: figuresOf(c.id).map(({ label, value, from }) => [label, value, from])
            }
          },
          GAME
        ]
      };
    }
  },
  {
    id: 'bank_letter',
    group: 'money',
    title: () => 'Proof of funds',
    why: 'Confirms that the company can pay.',
    by: 'self',
    signs: true,
    lasts: 30 * DAY,
    print: (c, at) => ({
      title: 'Proof of funds',
      date: longDay(at),
      ref: `Letter ${gameNumber('funds', c.id)}`,
      blocks: [
        {
          rows: [
            ['Company', c.name],
            ['Money at hand, from its books', cashText(c.id) ?? 'on request'],
            [
              'Confirmed by',
              officersOf(c.id).find(({ title }) => /financ|cfo/i.test(title))?.name ?? playerName()
            ]
          ]
        },
        { text: 'Account numbers are given to a supplier only when a payment is due.' },
        GAME
      ]
    })
  },
  {
    id: 'insurance',
    group: 'cover',
    title: () => 'Certificate of insurance',
    why: 'Liability, cyber and directors. Data centers, landlords and big customers want it.',
    by: 'self',
    lasts: 365 * DAY,
    print: (c, at) => ({
      title: 'Certificate of insurance',
      date: longDay(at),
      ref: `Policy ${gameNumber('policy', c.id)}`,
      blocks: [
        {
          rows: [
            ['Insured', c.name],
            ['Insurer', 'Harbor Point'],
            ['Policy', gameNumber('policy', c.id)],
            ['Lasts', `one year from ${longDay(at)}`]
          ]
        },
        {
          table: {
            head: ['Cover', 'Each claim', 'Per year'],
            rows: [
              ['General liability', '$10,000,000', '$20,000,000'],
              ['Errors and omissions, cyber', '$50,000,000', '$50,000,000'],
              ['Directors and officers', '$25,000,000', '$25,000,000'],
              ['Property and equipment', '$100,000,000', '$100,000,000']
            ]
          }
        },
        { text: 'The insurer tells the holder of this paper 30 days before it ends the cover.' },
        GAME
      ]
    })
  },
  {
    id: 'security',
    group: 'customers',
    title: () => 'Security overview',
    why: 'How the company looks after data. Customers and suppliers ask for it.',
    by: 'words',
    brief:
      'Overview of information security of this organisation inside a game: responsibilities, access, encryption, staff, suppliers, incidents and how they are reported, business continuity. General and honest. Claim no certificate, audit or named product, and say that details are given on request.'
  }
];
