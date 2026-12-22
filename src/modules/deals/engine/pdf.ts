/**
 * Writes a contract as a real PDF: Letter pages, Helvetica, wrapped by the font's own widths. No library, because text,
 * bold headings and a few lines are all a contract needs.
 */
const NORMAL =
  '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584'
    .split(' ')
    .map(Number);
const BOLD =
  '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584'
    .split(' ')
    .map(Number);

const PAGE = { width: 612, height: 792, margin: 72 };
/** Characters of Windows-1252 above Latin-1 that contracts really use. */
const EXTRA: Record<string, number> = {
  '\u20ac': 128,
  '\u2026': 133,
  '\u2018': 145,
  '\u2019': 146,
  '\u201c': 147,
  '\u201d': 148,
  '\u2022': 149,
  '\u2013': 150,
  '\u2014': 151,
  '\u2122': 153
};
const codeOf = (char: string): number => {
  const code = char.charCodeAt(0);
  return code < 256 ? code : (EXTRA[char] ?? 63);
};
const widthOf = (text: string, size: number, bold: boolean): number =>
  [...text].reduce((sum, char) => sum + ((bold ? BOLD : NORMAL)[codeOf(char) - 32] ?? 556), 0) *
  (size / 1000);
const escaped = (text: string): string =>
  [...text]
    .map((char) => {
      const code = codeOf(char);
      if (char === '(' || char === ')' || char === '\\') return `\\${char}`;
      return code < 127 ? String.fromCharCode(code) : `\\${code.toString(8).padStart(3, '0')}`;
    })
    .join('');

interface Run {
  text: string;
  bold: boolean;
}
export interface PdfMark {
  /** Stroked path in a 460 x 140 box, y down. */
  path?: string;
  text: string;
}
export interface PdfSigner {
  label: string;
  name: string;
  date: string;
  id: string;
  mark: PdfMark;
}
export interface PdfInput {
  title: string;
  text: string;
  envelope: string;
  signers: PdfSigner[];
  /** Lines of the certificate of completion. */
  certificate: string[];
}

const runsOf = (line: string, bold = false): Run[] =>
  line
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .split(/(\*\*[^*]+\*\*)/)
    .filter(Boolean)
    .map((part) => ({
      text: part.replace(/^\*\*|\*\*$/g, '').replace(/[*_`]{1,2}(\S[^*_`]*)[*_`]{1,2}/g, '$1'),
      bold: bold || part.startsWith('**')
    }));

/** SVG path with M, L, C, Q in absolute numbers, as the signature pad writes it, moved onto the page. */
function strokes(path: string, x: number, y: number, scale: number): string {
  const at = (n: string[], i: number): string =>
    `${(x + Number(n[i]) * scale).toFixed(2)} ${(y - Number(n[i + 1]) * scale).toFixed(2)}`;
  return [...path.matchAll(/([ML])\s*([-\d.,\s]+)/g)]
    .map(([, op, list]) => {
      const numbers = list.trim().split(/[\s,]+/);
      return `${at(numbers, 0)} ${op === 'M' ? 'm' : 'l'}`;
    })
    .join(' ');
}

export function contractPdf({ title, text, envelope, signers, certificate }: PdfInput): Uint8Array {
  const pages: string[][] = [];
  let y = 0;
  const newPage = (): void => {
    pages.push([
      `BT /F1 7 Tf 0.35 g 24 ${PAGE.height - 18} Td (${escaped(`Docusign Envelope ID: ${envelope}`)}) Tj ET 0 g`
    ]);
    y = PAGE.height - PAGE.margin;
  };
  const room = (needed: number): void => {
    if (!pages.length || y - needed < PAGE.margin) newPage();
  };
  const put = (operators: string): void => void pages[pages.length - 1].push(operators);

  const paragraph = (
    runs: Run[],
    options: { size?: number; indent?: number; center?: boolean } = {}
  ): void => {
    const { size = 10.5, indent = 0, center } = options;
    const width = PAGE.width - 2 * PAGE.margin - indent;
    const words = runs.flatMap(({ text: run, bold }) =>
      run.split(/(?<=\s)/).map((word) => ({ word, bold, w: widthOf(word, size, bold) }))
    );
    let line: typeof words = [];
    const flush = (): void => {
      if (!line.length) return;
      room(size * 1.4);
      const used = line.reduce((sum, { w }) => sum + w, 0);
      const x = PAGE.margin + indent + (center ? (width - used) / 2 : 0);
      put(
        `BT ${x.toFixed(2)} ${(y - size).toFixed(2)} Td ${line.map(({ word, bold }) => `/${bold ? 'F2' : 'F1'} ${size} Tf (${escaped(word)}) Tj`).join(' ')} ET`
      );
      y -= size * 1.4;
      line = [];
    };
    for (const word of words) {
      if (line.reduce((sum, { w }) => sum + w, 0) + widthOf(word.word.trimEnd(), size, word.bold) > width)
        flush();
      line.push(word);
    }
    flush();
    y -= size * 0.6;
  };

  for (const block of text.split(/\n{2,}|\n(?=\s*(?:[-*]|\d+\.)\s)/)) {
    const line = block.replace(/\s*\n\s*/g, ' ').trim();
    if (!line) continue;
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      const top = heading[1].length === 1;
      room(60);
      y -= top ? 0 : 5;
      paragraph(runsOf(heading[2], true), top ? { size: 14, center: true } : { size: 11 });
    } else if (/^[-*]\s/.test(line)) paragraph(runsOf(`\u2022  ${line.slice(2)}`), { indent: 16 });
    else paragraph(runsOf(line), { indent: /^\d+\.\s/.test(line) ? 16 : 0 });
  }

  room(130);
  y -= 16;
  const top = y;
  signers.forEach(({ label, name, date, id, mark }, i) => {
    const x = PAGE.margin + i * 240;
    const small = (line: string, down: number, size = 9, font = 'F1'): void =>
      put(`BT /${font} ${size} Tf ${x} ${(top - down).toFixed(2)} Td (${escaped(line)}) Tj ET`);
    small(label, 0, 10, 'F2');
    small('Signed by:', 18, 6);
    if (mark.path) put(`q 1.2 w 1 J 1 j ${strokes(mark.path, x + 4, top - 18, 0.28)} S Q`);
    else small(mark.text, 44, 22, 'F3');
    small(`${id}...`, 62, 6);
    put(`0.6 G ${x} ${top - 68} m ${x + 200} ${top - 68} l S 0 G`);
    small(`Name: ${name}`, 82);
    small(`Date: ${date}`, 96);
  });

  newPage();
  paragraph(runsOf('Certificate Of Completion', true), { size: 14 });
  certificate.forEach((line) => paragraph(runsOf(line), { size: 9 }));

  const objects: string[] = [];
  const add = (body: string): number => objects.push(body);
  const total = pages.length;
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(`<< /Type /Pages /Count ${total} /Kids [${pages.map((_, i) => `${7 + i * 2} 0 R`).join(' ')}] >>`);
  for (const font of ['Helvetica', 'Helvetica-Bold', 'Times-Italic'])
    add(`<< /Type /Font /Subtype /Type1 /BaseFont /${font} /Encoding /WinAnsiEncoding >>`);
  add(`<< /Title (${escaped(title)}) /Producer (Docusign simulation) >>`);
  pages.forEach((operators, i) => {
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${8 + i * 2} 0 R >>`
    );
    const stream = operators.join('\n');
    add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  let file = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const offset = file.length;
    file += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(file, (char) => char.charCodeAt(0));
}
