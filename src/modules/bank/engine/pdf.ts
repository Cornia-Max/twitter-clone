/** A small writer for the only PDFs a bank makes: pages of text, lines and tables. Standard fonts, no dependencies. */

export const PAGE = { width: 612, height: 792, margin: 54 };
type Font = 'regular' | 'bold';

/** Advance widths of Helvetica for the characters 32 to 126, in thousandths. */
const WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556,
  556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278,
  500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469,
  556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500,
  278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584
];
export function textWidth(text: string, size: number, font: Font = 'regular'): number {
  let units = 0;
  for (const char of text) units += WIDTHS[char.charCodeAt(0) - 32] ?? 556;
  return (units * size * (font === 'bold' ? 1.055 : 1)) / 1000;
}

const WIN_ANSI: Record<string, number> = {
  '•': 149,
  '–': 150,
  '—': 151,
  '‘': 145,
  '’': 146,
  '“': 147,
  '”': 148,
  '€': 128,
  '…': 133
};
const encode = (text: string): string =>
  [...text]
    .map((char) => {
      const code = WIN_ANSI[char] ?? char.codePointAt(0)!;
      if (char === '\\' || char === '(' || char === ')') return `\\${char}`;
      return code < 127 ? char : code < 256 ? `\\${code.toString(8).padStart(3, '0')}` : '?';
    })
    .join('');
const hex = (colour: string): string =>
  [1, 3, 5].map((i) => (parseInt(colour.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');

export interface Pen {
  text(
    value: string,
    x: number,
    y: number,
    options?: { size?: number; font?: Font; colour?: string; align?: 'left' | 'right' | 'center' }
  ): void;
  line(x1: number, y1: number, x2: number, y2: number, options?: { width?: number; colour?: string }): void;
  rect(x: number, y: number, width: number, height: number, colour: string): void;
}

export class Pdf {
  private pages: string[][] = [];
  /** Where the next line goes, from the top of the page. */
  y = PAGE.margin;
  constructor(private readonly decorate?: (pen: Pen, page: number) => void) {
    this.addPage();
  }

  get pen(): Pen {
    const out = this.pages.at(-1)!;
    return {
      text(value, x, y, { size = 9, font = 'regular', colour = '#101820', align = 'left' } = {}) {
        const width = align === 'left' ? 0 : textWidth(value, size, font);
        const left = align === 'right' ? x - width : align === 'center' ? x - width / 2 : x;
        out.push(
          `BT /${font === 'bold' ? 'F2' : 'F1'} ${size} Tf ${hex(colour)} rg ${left.toFixed(2)} ${(PAGE.height - y).toFixed(2)} Td (${encode(value)}) Tj ET`
        );
      },
      line(x1, y1, x2, y2, { width = 0.6, colour = '#8c8e90' } = {}) {
        out.push(`${hex(colour)} RG ${width} w ${x1} ${PAGE.height - y1} m ${x2} ${PAGE.height - y2} l S`);
      },
      rect(x, y, width, height, colour) {
        out.push(`${hex(colour)} rg ${x} ${PAGE.height - y - height} ${width} ${height} re f`);
      }
    };
  }

  addPage(): void {
    this.pages.push([]);
    this.y = PAGE.margin;
    this.decorate?.(this.pen, this.pages.length);
  }
  /** Makes sure that much room is left, on the next page if need be. */
  room(height: number): void {
    if (this.y + height > PAGE.height - PAGE.margin - 18) this.addPage();
  }

  paragraph(
    text: string,
    {
      size = 9,
      font = 'regular' as Font,
      leading = 1.4,
      colour = '#101820',
      width = PAGE.width - 2 * PAGE.margin,
      x = PAGE.margin
    } = {}
  ): void {
    for (const block of text.split('\n')) {
      let row = '';
      const flush = (): void => {
        this.room(size * leading);
        this.y += size * leading;
        if (row) this.pen.text(row, x, this.y, { size, font, colour });
        row = '';
      };
      for (const word of block.split(' ')) {
        if (row && textWidth(`${row} ${word}`, size, font) > width) flush();
        row = row ? `${row} ${word}` : word;
      }
      flush();
    }
  }

  row(
    cells: { text: string; x: number; align?: 'left' | 'right'; font?: Font; colour?: string }[],
    size = 8.5,
    height = 14
  ): void {
    this.room(height);
    this.y += height;
    for (const { text, ...rest } of cells) this.pen.text(text, rest.x, this.y - 4, { size, ...rest });
  }

  build(title: string): Blob {
    const objects: string[] = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      `<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] >>`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
    ];
    this.pages.forEach((commands, i) => {
      const stream = commands.join('\n');
      objects.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`,
        `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
      );
    });
    objects.push(`<< /Title (${encode(title)}) /Producer (Chase) >>`);
    let body = '%PDF-1.4\n';
    const offsets = objects.map((object, i) => {
      const at = body.length;
      body += `${i + 1} 0 obj\n${object}\nendobj\n`;
      return at;
    });
    const xref = body.length;
    body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return new Blob([body], { type: 'application/pdf' });
  }
}
