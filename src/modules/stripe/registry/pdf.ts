/** A small text PDF: enough for certificates, letters and forms with a typed signature. */

export interface PdfLine {
  text?: string;
  size?: number;
  bold?: boolean;
  align?: 'left' | 'center' | 'right';
  /** Empty space above, in points. */
  gap?: number;
  rule?: boolean;
}

const PAGE = { width: 612, height: 792, margin: 72 };

const clean = (text: string): string =>
  text
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    // A name has to read the same on every paper: what the font lacks loses its accent, not its letter.
    .replace(
      /[^\x20-\x7e\u00a1-\u00ff]/g,
      (char) => char.normalize('NFD').replace(/[^\x20-\x7e]/g, '') || '?'
    )
    .replace(/([\\()])/g, '\\$1')
    .replace(/[\u00a1-\u00ff]/g, (char) => `\\${char.charCodeAt(0).toString(8)}`);

/** Times glyphs average a little under half their size. */
const widthOf = (text: string, size: number, bold: boolean): number =>
  [...text].reduce(
    (sum, c) =>
      sum + (/[A-Z@%&]/.test(c) ? 0.69 : /[il.,;:'! |]/.test(c) ? 0.27 : /[mw]/.test(c) ? 0.74 : 0.46),
    0
  ) *
  size *
  (bold ? 1.05 : 1);

function wrap(text: string, size: number, bold: boolean): string[] {
  const max = PAGE.width - 2 * PAGE.margin;
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && widthOf(next, size, bold) > max) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  return [...lines, line];
}

export function makePdf(content: PdfLine[]): Uint8Array {
  const pages: string[] = [];
  let ops = '';
  let y = PAGE.height - PAGE.margin;
  const flush = (): void => {
    pages.push(ops);
    ops = '';
    y = PAGE.height - PAGE.margin;
  };
  for (const { text = '', size = 11.5, bold = false, align = 'left', gap = 0, rule } of content) {
    y -= gap;
    if (rule) {
      ops += `0.6 w ${PAGE.margin} ${y.toFixed(1)} m ${PAGE.width - PAGE.margin} ${y.toFixed(1)} l S\n`;
      y -= 10;
      continue;
    }
    for (const line of wrap(text, size, bold)) {
      if (y < PAGE.margin) flush();
      const room = PAGE.width - 2 * PAGE.margin - widthOf(line, size, bold);
      const x = PAGE.margin + (align === 'center' ? room / 2 : align === 'right' ? room : 0);
      y -= size;
      ops += `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${clean(line)}) Tj ET\n`;
      y -= size * 0.38;
    }
  }
  flush();

  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>'
  ];
  pages.forEach((page, i) => {
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`,
      `<< /Length ${page.length} >>\nstream\n${page}endstream`
    );
  });
  let file = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const at = file.length;
    file += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const xref = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(file);
}

export function pdfAttachment(
  name: string,
  content: PdfLine[]
): { id: string; name: string; mime: string; sizeBytes: number; url: string } {
  const bytes = makePdf(content);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return {
    id: `att_${name.replace(/\W+/g, '_').toLowerCase()}`,
    name,
    mime: 'application/pdf',
    sizeBytes: bytes.length,
    url: `data:application/pdf;base64,${btoa(binary)}`
  };
}
