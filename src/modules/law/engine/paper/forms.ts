import { blocksOf, inline, layOut, text } from './layout';
import { printable, textWidth } from './metrics';
import { homeOf } from '../cast';
import { homeAddress } from '../address';
import { courtOf, law } from '../state';
import type { CaseEntry, CaseParty, LegalCase, Side } from '@/contracts/law';
import type { Ms } from '@/contracts/common';
import type { Court } from '../courts';
import type { Block, Mark, PaperLayout, Run, Sheet } from './layout';
import type { Font } from './metrics';

const longDay = (at: Ms, country: string): string =>
  new Date(at).toLocaleDateString(country === 'US' ? 'en-US' : 'en-GB', { dateStyle: 'long' });
export const shortDay = (at: Ms): string =>
  new Date(at).toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });

/** Honest to the last page: whoever prints it sees where it comes from. */
const imprint = (width: number, height: number): Mark => {
  const line = 'Simulated document. Mirrorworld, a fictional world. No legal effect.';
  const wide = textWidth(line, 's', 6.5);
  return {
    kind: 'text',
    x: (width - wide) / 2,
    y: height - 18,
    text: line,
    font: 's',
    size: 6.5,
    width: wide,
    colour: '#8a8a8a'
  };
};

const put = (value: string, x: number, y: number, font: Font = 'r', size = 12, colour?: string): Mark => {
  const shown = printable(value);
  return { kind: 'text', x, y, text: shown, font, size, width: textWidth(shown, font, size), colour };
};
const centred = (value: string, middle: number, y: number, font: Font = 'r', size = 12): Mark => {
  const shown = printable(value);
  return put(shown, middle - textWidth(shown, font, size) / 2, y, font, size);
};
const line = (x1: number, y: number, x2: number): Mark => ({
  kind: 'line',
  x1,
  y1: y,
  x2,
  y2: y,
  width: 0.7
});

/* ------------------------------------------------------ pieces ---------------------------------------------------- */

const sideName = (court: Court, side: Side, { kind }: Pick<LegalCase, 'kind'>): string =>
  court.country === 'US'
    ? side === 'plaintiff'
      ? 'Plaintiff'
      : 'Defendant'
    : side === 'plaintiff'
      ? kind === 'criminal'
        ? 'Prosecution'
        : 'Claimant'
      : kind === 'criminal'
        ? 'Accused'
        : 'Defendant';

const firmAddress = (party: CaseParty): string[] => {
  const firm = Object.values(law.get().firms).find(({ name }) => name === party.counsel?.firm);
  return firm ? [firm.address, firm.city] : [];
};

/** Name and address of whoever signs: the lawyer, or the party without one. */
function signer(file: LegalCase, side: Side, court: Court): string[] {
  const party = file[side];
  const { counsel } = party;
  const own = file.playerIs === side;
  if (counsel)
    return [
      counsel.lawyer,
      counsel.firm,
      ...firmAddress(party),
      `${court.country === 'US' ? 'Attorneys' : 'Attorneys-at-law'} for ${sideName(court, side, file)} ${party.name}`
    ];
  return [party.name, ...(own ? homeAddress() : []), court.country === 'US' ? 'Pro se' : 'In person'];
}

const captionOf = (file: LegalCase, court: Court, title: string): Block[] => {
  const number = file.docket.split(' ').pop() ?? file.docket;
  const side = (which: Side): Run[][] => [
    [text(file[which].name.toUpperCase(), 'r'), text(',')],
    [text(`                    ${sideName(court, which, file)}${which === 'plaintiff' ? ',' : '.'}`)]
  ];
  if (court.country === 'US')
    return [
      {
        kind: 'caption',
        brackets: false,
        left: [...side('plaintiff'), [], [text('          v.')], [], ...side('defendant')],
        right: [
          [
            text(`Case No. ${number}${file.judge && court.system === 'ecf' ? `-${file.judge.initials}` : ''}`)
          ],
          [],
          [text(title.toUpperCase(), 'b')],
          ...(file.judge ? [[], [text(`Judge: ${file.judge.name}`)]] : [])
        ]
      }
    ];
  const row = (label: string, name: string, role: string): Block[] => [
    { kind: 'text', runs: [text(label), text(`          ${name.toUpperCase()}`, 'b')], after: 0 },
    { kind: 'text', runs: [text(role.toUpperCase(), 'b')], align: 'right', after: 8 }
  ];
  return [
    {
      kind: 'text',
      runs: [
        text(`${file.kind === 'criminal' ? 'CASE' : 'CLAIM'} NO. ${file.docket || 'to be assigned'}`, 'b')
      ],
      align: 'right',
      after: 14
    },
    ...row('BETWEEN', file.plaintiff.name, sideName(court, 'plaintiff', file)),
    ...row('AND', file.defendant.name, sideName(court, 'defendant', file)),
    { kind: 'rule', before: 2, after: 10 },
    { kind: 'text', runs: [text(title.toUpperCase(), 'b')], align: 'center', after: 0 },
    { kind: 'rule', before: 6, after: 14 }
  ];
};

const courtHead = (court: Court): Block[] => {
  const names =
    court.system === 'ecf'
      ? ['United States District Court', court.division]
      : court.country === 'US'
        ? [court.name, court.division]
        : [`In the ${court.name.replace(/^the /i, '')}`, court.division];
  return names.map((name, i) => ({
    kind: 'text',
    runs: [text(name.toUpperCase(), 'b')],
    align: 'center',
    after: i === names.length - 1 ? 16 : 0
  }));
};

const california = (court: Court): boolean => /^us\.(ca|cand|cacd|casd)\b/.test(court.id);

const stampFor =
  (file: LegalCase, entry: CaseEntry, court: Court): Sheet['furniture'] =>
  (page, pages, width, height) => {
    const marks: Mark[] = [imprint(width, height)];
    if (court.system === 'ecf' && entry.number) {
      const number = `${file.docket.split(' ').pop()}${file.judge ? `-${file.judge.initials}` : ''}`;
      const filed = new Date(entry.at).toLocaleDateString('en-US', {
        month: '2-digit',
        day: '2-digit',
        year: '2-digit'
      });
      const stamp = `Case ${number}     Document ${entry.number}     Filed ${filed}     Page ${page} of ${pages}`;
      marks.push({ ...centred(stamp, width / 2, 20, 's', 10), ...{ colour: '#0000cc' } } as Mark);
    } else if (entry.number && page === 1 && court.country !== 'US')
      marks.push({
        ...put(
          `FILED ${longDay(entry.at, court.country)} - ${court.name.toUpperCase()}`,
          72,
          40,
          's',
          7.5,
          '#a01c1c'
        )
      });
    if (pages > 1 || page > 1) marks.push(centred(String(page), width / 2, height - 36, 'r', 11));
    return marks;
  };

/* ------------------------------------------------------ papers ---------------------------------------------------- */

function pleading(file: LegalCase, entry: CaseEntry, court: Court, signed: boolean): PaperLayout {
  const lined = california(court) && entry.by !== 'court';
  const side = entry.by === 'court' ? null : entry.by;
  const from = side ? signer(file, side, court) : [];
  const day = longDay(entry.at, court.country);
  const small = lined ? 24 : 14.4;
  const head: Block[] =
    side && court.country === 'US'
      ? [
          ...from.map((value, i): Block => ({
            kind: 'text',
            runs: [text(value)],
            leading: lined ? 12 : 14.4,
            after: i === from.length - 1 ? 20 : 0
          }))
        ]
      : [];
  const sign: Block[] = side
    ? [
        {
          kind: 'text',
          runs: [text(court.country === 'US' ? `DATED: ${day}` : `Dated ${day}`)],
          before: small,
          after: small,
          keep: true
        },
        { kind: 'text', runs: [text('Respectfully submitted,')], x: 220, after: 10, keep: true },
        {
          kind: 'text',
          runs: [text(!signed ? ' ' : `/s/ ${file[side].counsel?.lawyer ?? file[side].name}`, 'i')],
          x: 220,
          after: 2,
          keep: true
        },
        { kind: 'rule', x: 220, width: 200, before: 0, after: 4 },
        ...from.map((value): Block => ({ kind: 'text', runs: [text(value)], x: 220, after: 0, keep: true }))
      ]
    : [
        {
          kind: 'text',
          runs: [text(court.country === 'US' ? 'IT IS SO ORDERED.' : 'BY THE COURT', 'b')],
          before: 10,
          after: 14,
          keep: true
        },
        { kind: 'text', runs: [text(`Dated: ${day}`)], after: 20, keep: true },
        { kind: 'rule', x: 250, width: 210, before: 0, after: 3 },
        {
          kind: 'text',
          runs: [text(file.judge && entry.kind !== 'notice' ? file.judge.name : 'Clerk of Court')],
          x: 250,
          after: 0,
          keep: true
        },
        {
          kind: 'text',
          runs: [
            text(
              court.system === 'ecf' && entry.kind !== 'notice' ? 'United States District Judge' : court.name,
              'i'
            )
          ],
          x: 250
        }
      ];
  return layOut({
    title: `${entry.title} - ${file.title}`,
    a4: court.country !== 'US' && court.country !== 'CA',
    pleading: lined,
    margin: { top: 60, right: lined ? 50 : 72, bottom: lined ? 60 : 64, left: lined ? 104 : 72 },
    furniture: stampFor(file, entry, court),
    blocks: [
      ...head,
      ...courtHead(court),
      ...captionOf(file, court, entry.title),
      ...blocksOf(entry.text ?? '', {
        size: 12,
        leading: lined ? 2 : court.country === 'US' && side ? 1.7 : 1.25,
        firstLine: court.country === 'US' ? 36 : 0
      }),
      ...sign
    ]
  });
}

/** AO 440, the summons every federal court of the United States uses. */
function summons(file: LegalCase, entry: CaseEntry, court: Court): PaperLayout {
  const L = 36;
  const R = 576;
  const number = `${file.docket.split(' ').pop()}${file.judge ? `-${file.judge.initials}` : ''}`;
  const M = 306;
  const title = 'United States District Court';
  const caps = (): Mark[] => {
    // Small capitals: the first letter of a word large, the others smaller.
    const parts = [...title].map((c) => ({ c: c.toUpperCase(), size: /[A-Z]/.test(c) ? 20 : 16 }));
    let x = M - parts.reduce((sum, p) => sum + textWidth(p.c, 'r', p.size), 0) / 2;
    return parts.flatMap(({ c, size }) => {
      const mark = put(c, x, 77, 'r', size);
      x += textWidth(c, 'r', size);
      return c === ' ' ? [] : [mark];
    });
  };
  const wrap = (value: string, x: number, y: number, width: number, first = 0): Mark[] => {
    const words = printable(value).split(' ');
    const rows: string[] = [''];
    for (const word of words) {
      const row = rows[rows.length - 1];
      const room = rows.length === 1 ? width - first : width;
      if (row && textWidth(`${row} ${word}`, 'r', 11) > room) rows.push(word);
      else rows[rows.length - 1] = row ? `${row} ${word}` : word;
    }
    return rows.map((row, i) => put(row, x + (i ? 0 : first), y + i * 12.8, 'r', 11));
  };
  const top = (page: number): Mark[] => [
    put(`AO 440 (Rev. 06/12)  Summons in a Civil Action${page > 1 ? ' (Page 2)' : ''}`, 40, 50, 'r', 8),
    line(L, 56.5, R),
    line(L, 58.5, R)
  ];
  const to = [file.defendant.name, ...(file.playerIs === 'defendant' ? homeAddress() : [])];
  const attorney = signer(file, 'plaintiff', court);
  const day = shortDay(entry.at);
  const first: Mark[] = [
    ...top(1),
    ...caps(),
    centred('for the', M, 92, 'r', 10),
    centred(court.division, M, 108, 'r', 12),
    ...Array.from({ length: 12 }, (_, i) => put(')', 303, 140 + i * 12.75, 'r', 11)),
    ...wrap(file.plaintiff.name, L + 4, 150, 238),
    line(L, 185, 282),
    centred('Plaintiff(s)', 159, 195, 'i', 9),
    centred('v.', 159, 209, 'r', 11),
    ...wrap(file.defendant.name, L + 4, 234, 238),
    line(L, 269, 282),
    centred('Defendant(s)', 159, 279, 'i', 9),
    put(`Civil Action No.  ${number}`, 332, 209, 'r', 11),
    centred('SUMMONS IN A CIVIL ACTION', M, 306, 'b', 11),
    put('To:', 40, 331, 'r', 11),
    put('(Defendant’s name and address)', 58, 331, 'i', 9),
    ...to.slice(0, 5).map((value, i) => put(value, 76, 346 + i * 13, 'r', 11)),
    put('A lawsuit has been filed against you.', 75.5, 423, 'r', 11),
    ...wrap(
      'Within 21 days after service of this summons on you (not counting the day you received it) — or 60 days if you are the United States or a United States agency, or an officer or employee of the United States described in Fed. R. Civ. P. 12 (a)(2) or (3) — you must serve on the plaintiff an answer to the attached complaint or a motion under Rule 12 of the Federal Rules of Civil Procedure.  The answer or motion must be served on the plaintiff or plaintiff’s attorney, whose name and address are:',
      40,
      449,
      532,
      35.5
    ),
    ...attorney.slice(0, 5).map((value, i) => put(value, 76, 516 + i * 13, 'r', 11)),
    ...wrap(
      'If you fail to respond, judgment by default will be entered against you for the relief demanded in the complaint. You also must file your answer or motion with the court.',
      40,
      585,
      532,
      35.5
    ),
    put('CLERK OF COURT', 346, 641, 'i', 11),
    put('Date:', 40, 679, 'r', 11),
    put(day, 76, 679, 'r', 11),
    line(69, 682, 194),
    put('/s/ Deputy Clerk', 380, 678, 'i', 11),
    line(343, 682, R),
    centred('Signature of Clerk or Deputy Clerk', 459, 692, 'i', 9)
  ];
  const served = file.servedAt ? shortDay(file.servedAt) : '';
  const box = (y: number, ticked = false): Mark => ({ kind: 'box', x: 76, y: y - 7.5, size: 7, ticked });
  const second: Mark[] = [
    ...top(2),
    put(`Civil Action No. ${number}`, 40, 70, 'r', 11),
    centred('PROOF OF SERVICE', M, 98, 'b', 11),
    centred(
      '(This section should not be filed with the court unless required by Fed. R. Civ. P. 4 (l))',
      M,
      113,
      'i',
      11
    ),
    put('This summons for', 75.5, 142, 'r', 11),
    put('(name of individual and title, if any)', 158, 142, 'i', 9),
    put(served ? file.defendant.name : '', 302, 144, 'r', 11),
    line(297, 147.5, R),
    put('was received by me on', 40, 161, 'r', 11),
    put('(date)', 142, 161, 'i', 9),
    put(served, 182, 163, 'r', 11),
    line(175, 166, 297),
    put('.', 301, 161, 'r', 11),
    box(191, !!served),
    put('I personally served the summons on the individual at', 89, 191, 'r', 11),
    put('(place)', 324, 191, 'i', 9),
    put(served ? (homeAddress()[0] ?? '') : '', 368, 194, 'r', 11),
    line(364.5, 197, R),
    line(72, 215.5, 341.5),
    put('on', 345.5, 210, 'r', 11),
    put('(date)', 359, 210, 'i', 9),
    put(served, 392, 212, 'r', 11),
    line(387, 215.5, 490),
    put('; or', 494, 210, 'r', 11),
    box(236),
    put('I left the summons at the individual’s residence or usual place of abode with', 89, 236, 'r', 11),
    put('(name)', 427, 236, 'i', 9),
    line(463, 241, R),
    line(72, 260, 274),
    put(', a person of suitable age and discretion who resides there,', 278, 254, 'r', 11),
    put('on', 75.5, 273, 'r', 11),
    put('(date)', 89, 273, 'i', 9),
    line(118, 278, 211),
    put(', and mailed a copy to the individual’s last known address; or', 215, 273, 'r', 11),
    box(299),
    put('I served the summons on', 89, 299, 'r', 11),
    put('(name of individual)', 201.5, 299, 'i', 9),
    line(292.5, 304, 526),
    put(', who is', 530, 299, 'r', 11),
    put('designated by law to accept service of process on behalf of', 78.5, 317, 'r', 11),
    put('(name of organization)', 340, 317, 'i', 9),
    line(450, 322, R),
    line(72, 341, 341.5),
    put('on', 345.5, 335, 'r', 11),
    put('(date)', 359, 335, 'i', 9),
    line(387, 341, 490),
    put('; or', 494, 335, 'r', 11),
    box(361),
    put('I returned the summons unexecuted because', 89, 361, 'r', 11),
    line(297, 366.5, 544),
    put('; or', 547.5, 361, 'r', 11),
    box(386),
    put('Other', 89, 386, 'r', 11),
    put('(specify):', 117, 386, 'i', 9),
    put('My fees are $', 75.5, 442, 'r', 11),
    line(145, 448, 211.5),
    put('for travel and $', 215, 442, 'r', 11),
    line(292.5, 448, 360),
    put('for services, for a total of $', 363.5, 442, 'r', 11),
    put('0.00', 517, 444, 's', 10),
    line(490, 448, 566.5),
    put('.', 571, 442, 'r', 11),
    put('I declare under penalty of perjury that this information is true.', 75.5, 479, 'r', 11),
    put('Date:', 40, 522, 'r', 11),
    put(served, 78, 521, 'r', 11),
    line(72, 524.5, 166),
    line(274, 524.5, 562),
    centred('Server’s signature', 418, 534, 'i', 9),
    line(274, 563.5, 562),
    centred('Printed name and title', 418, 573, 'i', 9),
    line(274, 625.5, 562),
    centred('Server’s address', 418, 635, 'i', 9),
    put('Additional information regarding attempted service, etc:', 40, 661, 'r', 11)
  ];
  const page = (marks: Mark[], i: number): { marks: Mark[] } => ({
    marks: [...marks, ...(stampFor(file, entry, court)?.(i + 1, 1, 612, 792) ?? [])]
  });
  return {
    title: `Summons - ${file.title}`,
    width: 612,
    height: 792,
    pages: [first, second].map((marks, i) =>
      page(
        marks.filter((m) => m.kind !== 'text' || m.text),
        i
      )
    )
  };
}

/** A letter on the firm's paper. */
export function letterPaper(input: {
  title: string;
  from: string[];
  to: string[];
  at: Ms;
  body: string;
  country?: string;
}): PaperLayout {
  const country = input.country ?? homeOf().countryCode;
  const [firm = '', ...rest] = input.from;
  return layOut({
    title: input.title,
    a4: country !== 'US' && country !== 'CA',
    margin: { top: 60, right: 80, bottom: 72, left: 80 },
    furniture: (page, pages, width, height) => [
      imprint(width, height),
      ...(pages > 1 ? [centred(`Page ${page} of ${pages}`, width / 2, height - 36, 'r', 9)] : [])
    ],
    blocks: [
      { kind: 'text', runs: [text(firm.toUpperCase(), 'b')], size: 15, align: 'center', after: 2 },
      ...rest.map((value): Block => ({
        kind: 'text',
        runs: [text(value)],
        size: 9.5,
        align: 'center',
        after: 0
      })),
      { kind: 'rule', before: 8, after: 20 },
      { kind: 'text', runs: [text(longDay(input.at, country))], size: 11.5, after: 16 },
      ...input.to.map((value): Block => ({ kind: 'text', runs: [text(value)], size: 11.5, after: 0 })),
      { kind: 'space', height: 16 },
      { kind: 'text', runs: inline(`**Re: ${input.title.replace(/\*/g, '')}**`), size: 11.5, after: 14 },
      ...blocksOf(input.body, { size: 11.5, leading: 1.28 })
    ]
  });
}

/** Any paper of a case, set the way that court wants it. A draft waits for its signature. */
export function paperOf(file: LegalCase, entry: CaseEntry, { signed = true } = {}): PaperLayout {
  const court = courtOf(file);
  if (entry.kind === 'summons' && court.system === 'ecf') return summons(file, entry, court);
  const between =
    !entry.number && (entry.kind === 'letter' || entry.kind === 'offer' || entry.kind === 'documents');
  if (between || file.track === 'authority') {
    const side = entry.by === 'court' ? 'plaintiff' : entry.by;
    const party = file[side];
    const other = file[side === 'plaintiff' ? 'defendant' : 'plaintiff'];
    return letterPaper({
      title: entry.title,
      from: [party.counsel?.firm ?? party.name, ...firmAddress(party)],
      to: [other.counsel?.lawyer ?? other.name, ...(file.playerIs === side ? [] : homeAddress())],
      at: entry.at,
      body: entry.text ?? '',
      country: court.country
    });
  }
  return pleading(file, entry, court, signed);
}

export const fileNameOf = (file: LegalCase, entry: CaseEntry): string => {
  const number = file.docket.split(' ').pop()?.replace(/\W+/g, '-').replace(/^-|-$/g, '');
  const title = entry.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return entry.number && number ? `${number}_${entry.number}.pdf` : `${title}.pdf`;
};
