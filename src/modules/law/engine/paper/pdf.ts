import { printable } from './metrics';
import type { Mark, PaperLayout } from './layout';

/* A PDF writer for one purpose: typeset pages with the built-in fonts. Small enough to read, valid enough to print. */

const FONTS = { r: 'Times-Roman', b: 'Times-Bold', i: 'Times-Italic', s: 'Helvetica' } as const;

/** Characters of Windows-1252 that are not at their Unicode place. */
const HIGH: Record<string, number> = {
  '€': 0x80,
  '…': 0x85,
  Š: 0x8a,
  Œ: 0x8c,
  Ž: 0x8e,
  '‘': 0x91,
  '’': 0x92,
  '“': 0x93,
  '”': 0x94,
  '•': 0x95,
  '–': 0x96,
  '—': 0x97,
  š: 0x9a,
  œ: 0x9c,
  ž: 0x9e,
  Ÿ: 0x9f
};

const string = (text: string): string =>
  `(${[...text]
    .map((c) => {
      const code = HIGH[c] ?? c.charCodeAt(0);
      if (c === '(' || c === ')' || c === '\\') return `\\${c}`;
      return code < 127 ? c : `\\${Math.min(code, 255).toString(8).padStart(3, '0')}`;
    })
    .join('')})`;

const n = (value: number): string => Number(value.toFixed(2)).toString();

const ink = (hex = '#000000'): string =>
  [1, 3, 5].map((i) => n(Number.parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');

function draw(mark: Mark, height: number): string {
  switch (mark.kind) {
    case 'text':
      return `${ink(mark.colour)} rg BT /${mark.font.toUpperCase()} ${n(mark.size)} Tf ${n(mark.x)} ${n(height - mark.y)} Td ${string(mark.text)} Tj ET`;
    case 'line':
      return `${ink(mark.colour)} RG ${n(mark.width)} w ${n(mark.x1)} ${n(height - mark.y1)} m ${n(mark.x2)} ${n(height - mark.y2)} l S`;
    case 'box': {
      const [x, y, s] = [mark.x, height - mark.y - mark.size, mark.size];
      const cross = mark.ticked
        ? ` ${n(x)} ${n(y)} m ${n(x + s)} ${n(y + s)} l S ${n(x + s)} ${n(y)} m ${n(x)} ${n(y + s)} l S`
        : '';
      return `0 0 0 RG 0.7 w ${n(x)} ${n(y)} ${n(s)} ${n(s)} re S${cross}`;
    }
  }
}

/** The file, byte for byte. Everything in it is ASCII. */
export function pdfOf(layout: PaperLayout): string {
  const objects: string[] = [];
  const add = (body: string): number => objects.push(body);
  const fonts = (Object.keys(FONTS) as (keyof typeof FONTS)[])
    .map((key) => {
      const id = add(`<< /Type /Font /Subtype /Type1 /BaseFont /${FONTS[key]} /Encoding /WinAnsiEncoding >>`);
      return `/${key.toUpperCase()} ${id} 0 R`;
    })
    .join(' ');
  /** Fonts, then the tree, then a page and its content each. */
  const tree = objects.length + 1;
  add('');
  const kids = layout.pages.map(({ marks }) => {
    const stream = marks.map((mark) => draw(mark, layout.height)).join('\n');
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    return add(
      `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${layout.width} ${layout.height}] /Resources << /Font << ${fonts} >> >> /Contents ${content} 0 R >>`
    );
  });
  objects[tree - 1] =
    `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((id) => `${id} 0 R`).join(' ')}] >>`;
  const info = add(
    `<< /Title ${string(printable(layout.title))} /Producer (Mirrorworld, simulated document) >>`
  );
  const root = add(`<< /Type /Catalog /Pages ${tree} 0 R >>`);

  let file = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = file.length;
    file += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const start = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
    .map((at) => `${String(at).padStart(10, '0')} 00000 n \n`)
    .join('')}`;
  return `${file}trailer\n<< /Size ${objects.length + 1} /Root ${root} 0 R /Info ${info} 0 R >>\nstartxref\n${start}\n%%EOF\n`;
}

export const pdfUrl = (layout: PaperLayout): string => `data:application/pdf;base64,${btoa(pdfOf(layout))}`;
