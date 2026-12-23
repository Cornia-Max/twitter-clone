/**
 * Sets a paper as a real PDF: Letter pages, Helvetica, letterhead, tables, signatures and pictures. The words lie in the
 * file as plain text, so that whoever gets it can read it (see ./text.ts).
 */

export interface Picture {
  /** Baseline JPEG: PDF takes it as it is. */
  jpeg: Uint8Array;
  width: number;
  height: number;
}

export interface Block {
  heading?: string;
  /** Paragraphs, and lists with "- " in front of each line. */
  text?: string;
  /** Label and value. */
  rows?: [string, string][];
  table?: { head: string[]; rows: string[][] };
}

export interface Signature {
  name: string;
  title?: string;
  date?: string;
  /** Path in a box of 300 by 60. Without it the name stands there in italics. */
  strokes?: string;
  /** Not signed yet: an empty line. */
  open?: boolean;
}

export interface PaperDoc {
  title: string;
  /** Whose paper it is: printed on top. A page without it is a bare scan. */
  from?: { name: string; lines?: string[]; logo?: Picture; colour?: string };
  date?: string;
  ref?: string;
  to?: string;
  blocks: Block[];
  signatures?: Signature[];
  /** Across the page, above the text, with what stands in it for whoever cannot see it. */
  picture?: Picture & { words: string };
  /**
   * The paper speaks for an organisation that was not founded in this game. Then it has the plain look of the game, no
   * logo, and says on every page, across the whole page, that it is simulated.
   */
  game?: string;
}

const PAGE = { width: 612, height: 792, margin: 62 };
const LEFT = PAGE.margin;
const RIGHT = PAGE.width - PAGE.margin;
const FULL = RIGHT - LEFT;

/** Advance widths of Helvetica for the characters 32 to 126, in thousandths. */
const WIDTHS =
  '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584'
    .split(' ')
    .map(Number);
/** Characters of Windows-1252 that are not where Unicode has them. */
const EXTRA: Record<string, number> = {
  '€': 128,
  '…': 133,
  '‘': 145,
  '’': 146,
  '“': 147,
  '”': 148,
  '•': 149,
  '–': 150,
  '—': 151,
  '™': 153,
  Š: 138,
  š: 154,
  Ž: 142,
  ž: 158,
  Ÿ: 159
};
export const FROM_WINDOWS = new Map(Object.entries(EXTRA).map(([char, code]) => [code, char]));

/** What the font has: a letter it does not know loses its accent, not its place. */
const plain = (text: string): string =>
  [...text.replace(/[\u00a0\u202f\u2009]/g, ' ').replace(/[\u2010-\u2012\u2212]/g, '-')]
    .map((char) => {
      if (char.codePointAt(0)! < 256 || EXTRA[char]) return char;
      const base = char.normalize('NFD')[0];
      return base.charCodeAt(0) < 256 ? base : ({ ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ı: 'i' }[char] ?? '');
    })
    .join('');
const escaped = (text: string): string =>
  [...text]
    .map((char) => {
      if (char === '(' || char === ')' || char === '\\') return `\\${char}`;
      const code = EXTRA[char] ?? char.charCodeAt(0);
      return code < 127 ? char : `\\${code.toString(8).padStart(3, '0')}`;
    })
    .join('');
const widthOf = (text: string, size: number, bold = false): number =>
  ([...text].reduce((sum, char) => sum + (WIDTHS[char.charCodeAt(0) - 32] ?? 556), 0) *
    size *
    (bold ? 1.055 : 1)) /
  1000;
const rgb = (hex: string): string =>
  [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');

function wrap(text: string, size: number, width: number, bold = false): string[] {
  const lines: string[] = [];
  let line = '';
  for (let word of plain(text).split(/\s+/).filter(Boolean)) {
    // An address without a space would run out of the page.
    while (widthOf(word, size, bold) > width) {
      let cut = word.length - 1;
      while (cut > 1 && widthOf(word.slice(0, cut), size, bold) > width) cut--;
      if (line) lines.push(line);
      lines.push(word.slice(0, cut));
      line = '';
      word = word.slice(cut);
    }
    if (line && widthOf(`${line} ${word}`, size, bold) > width) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  return line ? [...lines, line] : lines;
}

/** What is printed under every page. Readers inside of this world do not see it, see `inWorld`. */
export const FOOTER = 'Made in Mirrorworld, a simulation. No legal effect, not issued by any real authority.';

/** Stands across every page of a paper of an organisation that was not founded in this game. */
export const MARK = 'SIMULATED';
/** At its head and at its foot. */
export const GAME = 'Mirrorworld, a game';
/** Three times from the lower left to the upper right, so that no part of a page is without it. */
const ACROSS: { size: number; aside: number }[] = [
  { size: 118, aside: 0 },
  { size: 78, aside: 215 },
  { size: 78, aside: -215 }
];
function across(): string[] {
  const angle = Math.atan2(PAGE.height, PAGE.width);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return ACROSS.map(({ size, aside }) => {
    const long = widthOf(MARK, size, true);
    const x = PAGE.width / 2 - (long / 2) * cos - (aside - size * 0.36) * sin;
    const y = PAGE.height / 2 - (long / 2) * sin + (aside - size * 0.36) * cos;
    const place = [cos, sin, -sin, cos].map((n) => n.toFixed(4)).join(' ');
    return `q /G1 gs BT /F2 ${size} Tf ${rgb('#c2261b')} rg ${place} ${x.toFixed(1)} ${y.toFixed(1)} Tm (${MARK}) Tj ET Q`;
  });
}

export function printPaper(given: PaperDoc): Uint8Array {
  const doc: PaperDoc = given.game
    ? {
        ...given,
        from: {
          name: given.game,
          lines: ['Simulated paper', 'Not a document of the real organisation'],
          colour: '#4a5060'
        }
      }
    : given;
  const pages: string[][] = [];
  let y = 0;
  const put = (operators: string): void => void pages.at(-1)!.push(operators);
  const newPage = (): void => {
    pages.push([]);
    y = PAGE.height - PAGE.margin;
  };
  const room = (height: number): void => {
    if (y - height < PAGE.margin + 4) newPage();
  };
  const write = (
    text: string,
    x: number,
    at: number,
    {
      size = 10,
      font = 'F1',
      colour = '#1b1f24',
      hidden = false
    }: { size?: number; font?: 'F1' | 'F2' | 'F3'; colour?: string; hidden?: boolean } = {}
  ): void =>
    put(
      `BT ${hidden ? '3 Tr ' : ''}/${font} ${size} Tf ${rgb(colour)} rg ${x.toFixed(1)} ${at.toFixed(1)} Td (${escaped(plain(text))}) Tj ET`
    );
  const rule = (at: number, colour = '#c9ced6', width = 0.6): void =>
    put(`${rgb(colour)} RG ${width} w ${LEFT} ${at.toFixed(1)} m ${RIGHT} ${at.toFixed(1)} l S`);
  const paragraph = (
    text: string,
    { size = 10, bold = false, indent = 0, colour = '#1b1f24', after = 5 } = {}
  ): void => {
    for (const line of wrap(text, size, FULL - indent, bold)) {
      room(size * 1.45);
      y -= size;
      write(line, LEFT + indent, y, { size, font: bold ? 'F2' : 'F1', colour });
      y -= size * 0.45;
    }
    y -= after;
  };

  /* Letterhead */
  newPage();
  const pictures: { name: string; picture: Picture }[] = [];
  const show = (picture: Picture, x: number, at: number, width: number, height: number): void => {
    const name = `I${pictures.length + 1}`;
    pictures.push({ name, picture });
    put(`q ${width.toFixed(1)} 0 0 ${height.toFixed(1)} ${x.toFixed(1)} ${at.toFixed(1)} cm /${name} Do Q`);
  };
  if (doc.from) {
    const { from } = doc;
    const accent = from.colour ?? '#30363f';
    const top = PAGE.height - 48;
    if (from.logo) show(from.logo, LEFT, top - 34, 34, 34);
    const nameX = LEFT + (from.logo ? 44 : 0);
    const headLines = (from.lines ?? []).filter(Boolean).slice(0, 4);
    const nameRoom = FULL - (nameX - LEFT) - (headLines.length ? 190 : 0);
    const nameSize = [15, 13, 11, 9.5].find((size) => widthOf(plain(from.name), size, true) <= nameRoom) ?? 9;
    write(from.name, nameX, top - 21, { size: nameSize, font: 'F2', colour: accent });
    headLines.forEach((line, i) => {
      const text = wrap(line, 8, 186)[0] ?? '';
      write(text, RIGHT - widthOf(text, 8), top - 8 - i * 11, { size: 8, colour: '#5b636e' });
    });
    y = top - Math.max(44, headLines.length * 11 + 10);
    rule(y, accent, 1.2);
    y -= 22;

    paragraph(doc.title, { size: 17, bold: true, after: 4 });
    const under = [doc.date, doc.ref].filter(Boolean).join(', ');
    if (under) paragraph(under, { size: 9, colour: '#5b636e', after: 8 });
    if (doc.to) for (const line of doc.to.split('\n')) paragraph(line, { after: 1 });
    y -= 8;
  }

  if (doc.picture) {
    const width = Math.min(FULL, 440);
    const height = (width * doc.picture.height) / doc.picture.width;
    room(height + 12);
    show(doc.picture, LEFT, y - height, width, height);
    // The words of the picture lie under it, invisible, for search and for whoever reads the file as text.
    doc.picture.words
      .split('\n')
      .forEach((line, i) => write(line, LEFT, y - 12 - i * 10, { size: 8, hidden: true }));
    y -= height + 18;
  }

  for (const { heading, text, rows, table } of doc.blocks) {
    if (heading) {
      room(44);
      y -= 5;
      paragraph(heading, { size: 11, bold: true, after: 2 });
    }
    for (const line of (text ?? '').split('\n')) {
      const clean = line.replace(/\*\*|__/g, '').trim();
      if (!clean) continue;
      const point = /^[-*•]\s+(.*)$/.exec(clean);
      const title = /^#{1,4}\s+(.*)$/.exec(clean);
      if (title) paragraph(title[1], { size: 11, bold: true, after: 2 });
      else if (point) paragraph(`•  ${point[1]}`, { indent: 12, after: 2 });
      else paragraph(clean);
    }
    for (const [label, value] of rows ?? []) {
      const lines = wrap(value, 10, FULL - 178, true);
      const names = wrap(label, 9, 166);
      const height = Math.max(lines.length * 14, names.length * 12) + 7;
      room(height);
      names.forEach((line, i) => write(line, LEFT, y - 11 - i * 12, { size: 9, colour: '#5b636e' }));
      lines.forEach((line, i) => write(line, LEFT + 178, y - 11 - i * 14, { font: 'F2' }));
      y -= height;
      rule(y + 1, '#e3e6eb', 0.5);
    }
    if (rows?.length) y -= 8;
    if (table?.head.length) {
      const columns = table.head.length;
      const natural = table.head.map((head, i) =>
        Math.min(
          260,
          Math.max(
            widthOf(plain(head), 8.5, true),
            ...table.rows.map((row) => widthOf(plain(row[i] ?? ''), 9))
          ) + 12
        )
      );
      const sum = natural.reduce((all, w) => all + w, 0);
      const widths = natural.map((w) => (w * FULL) / sum);
      const startOf = widths.map((_, i) => LEFT + widths.slice(0, i).reduce((all, w) => all + w, 0));
      const numeric = table.head.map(
        (_, i) =>
          i > 0 && table.rows.length > 0 && table.rows.every((row) => /^[-+($€£\d]|^$/.test(row[i] ?? ''))
      );
      const row = (cells: string[], bold: boolean): void => {
        const size = bold ? 8.5 : 9;
        const wrapped = Array.from({ length: columns }, (_, i) =>
          wrap(cells[i] ?? '', size, widths[i] - 10, bold)
        );
        const height = Math.max(1, ...wrapped.map(({ length }) => length)) * 12 + 6;
        room(height);
        if (bold) put(`0.945 0.953 0.965 rg ${LEFT} ${(y - height).toFixed(1)} ${FULL} ${height} re f`);
        // Line by line, so that the file reads the way the eye does.
        for (let line = 0; line < Math.max(...wrapped.map(({ length }) => length)); line++)
          wrapped.forEach((lines, i) => {
            const words = lines[line];
            if (!words) return;
            const x = numeric[i] ? startOf[i] + widths[i] - 5 - widthOf(words, size, bold) : startOf[i] + 5;
            write(words, x, y - 12 - line * 12, { size, font: bold ? 'F2' : 'F1' });
          });
        y -= height;
        rule(y, '#e3e6eb', 0.5);
      };
      y -= 2;
      row(table.head, true);
      for (const cells of table.rows) row(cells, false);
      y -= 12;
    }
  }

  const signing = doc.signatures ?? [];
  for (let i = 0; i < signing.length; i += 2) {
    room(104);
    y -= 14;
    signing.slice(i, i + 2).forEach((one, column) => {
      const x = LEFT + column * 252;
      const base = y - 40;
      if (!one.open && one.strokes)
        put(`q 1.4 w 1 J 1 j 0.07 0.14 0.42 RG ${drawn(one.strokes, x + 2, y)} S Q`);
      else if (!one.open) write(one.name, x + 4, base + 8, { size: 19, font: 'F3', colour: '#122469' });
      put(`${rgb('#1b1f24')} RG 0.7 w ${x} ${base} m ${x + 220} ${base} l S`);
      const lines = [
        one.open ? `${one.name} (not signed yet)` : `Signed by ${one.name}`,
        one.title ?? '',
        one.open ? '' : (one.date ?? '')
      ].filter(Boolean);
      lines.forEach((line, n) =>
        write(line, x, base - 13 - n * 12, { size: 9, colour: n ? '#5b636e' : '#1b1f24' })
      );
    });
    y -= 88;
  }

  pages.forEach((page, i) => {
    page.push(
      `BT /F1 7 Tf 0.45 0.48 0.53 rg ${LEFT} 34 Td (${escaped(doc.game ? `${GAME}. ${FOOTER}` : FOOTER)}) Tj ET`,
      `BT /F1 7 Tf 0.45 0.48 0.53 rg ${RIGHT - 40} 34 Td (${i + 1} / ${pages.length}) Tj ET`
    );
  });
  // On top of everything, in the drawing of the page itself: nothing can be taken away without it.
  if (doc.game)
    for (const page of pages)
      page.push(
        `BT /F2 9 Tf ${rgb('#c2261b')} rg ${LEFT} ${PAGE.height - 26} Td (${escaped(`${GAME}. ${MARK}.`)}) Tj ET`,
        ...across()
      );
  return assemble(pages, pictures, doc.game ? `${MARK}: ${doc.title}` : doc.title);
}

/** The path of the signature pad, moved onto the page. */
function drawn(path: string, x: number, y: number): string {
  const scale = 0.68;
  return [...path.matchAll(/([MLQC])\s*([-\d.,\s]+)/gi)]
    .map(([, op, list]) => {
      const n = list
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      const points: string[] = [];
      for (let i = 0; i + 1 < n.length; i += 2)
        points.push(`${(x + n[i] * scale).toFixed(1)} ${(y - n[i + 1] * scale).toFixed(1)}`);
      const kind = op.toUpperCase();
      if (kind === 'M') return points.map((p, i) => `${p} ${i ? 'l' : 'm'}`).join(' ');
      // Curves end in their last point; at this size nobody sees the difference.
      return kind === 'L' ? points.map((p) => `${p} l`).join(' ') : `${points.at(-1)} l`;
    })
    .join(' ');
}

const bytesOf = (text: string): Uint8Array => Uint8Array.from(text, (char) => char.charCodeAt(0) & 255);

function assemble(
  pages: string[][],
  pictures: { name: string; picture: Picture }[],
  title: string
): Uint8Array {
  const parts: Uint8Array[] = [];
  let length = 0;
  const offsets: number[] = [];
  const push = (data: string | Uint8Array): void => {
    const chunk = typeof data === 'string' ? bytesOf(data) : data;
    parts.push(chunk);
    length += chunk.length;
  };
  const object = (body: string | Uint8Array[], head = ''): number => {
    offsets.push(length);
    push(`${offsets.length} 0 obj\n${head}`);
    if (typeof body === 'string') push(body);
    else body.forEach(push);
    push('\nendobj\n');
    return offsets.length;
  };
  const firstPicture = 6;
  const firstPage = firstPicture + pictures.length;
  push('%PDF-1.4\n');
  object('<< /Type /Catalog /Pages 2 0 R >>');
  object(
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${firstPage + i * 2} 0 R`).join(' ')}] >>`
  );
  for (const font of ['Helvetica', 'Helvetica-Bold', 'Times-Italic'])
    object(`<< /Type /Font /Subtype /Type1 /BaseFont /${font} /Encoding /WinAnsiEncoding >>`);
  for (const { picture } of pictures)
    object(
      [picture.jpeg, bytesOf('\nendstream')],
      `<< /Type /XObject /Subtype /Image /Width ${picture.width} /Height ${picture.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${picture.jpeg.length} >>\nstream\n`
    );
  const images = pictures.length
    ? ` /XObject << ${pictures.map(({ name }, i) => `/${name} ${firstPicture + i} 0 R`).join(' ')} >>`
    : '';
  pages.forEach((page, i) => {
    object(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> /ExtGState << /G1 << /ca 0.17 >> >>${images} >> /Contents ${firstPage + i * 2 + 1} 0 R >>`
    );
    const stream = page.join('\n');
    object(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  const info = object(`<< /Title (${escaped(plain(title))}) >>`);
  const xref = length;
  push(
    `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  );
  const file = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    file.set(part, at);
    at += part.length;
  }
  return file;
}
