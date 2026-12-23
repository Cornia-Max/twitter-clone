import { expect, it } from 'vitest';
import { asPdf, pageWith } from './sheet-pdf';

const bill = {
  id: 'a',
  name: 'JPS-Dec-2026.svg',
  mime: 'image/svg+xml',
  sizeBytes: 10,
  url: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"><foreignObject></foreignObject></svg>')}`
};

it('calls a drawn sheet a PDF, and leaves a picture that somebody sent alone', () => {
  expect(asPdf(bill).name).toBe('JPS-Dec-2026.pdf');
  expect(asPdf({ ...bill, name: 'logo.svg', url: 'data:image/svg+xml,%3Csvg%3E' }).name).toBe('logo.svg');
});

it('writes a file whose table points at its objects', () => {
  const file = new TextDecoder('latin1').decode(pageWith(new Uint8Array([255, 216, 255, 217]), 1224, 1584));
  expect(file).toMatch(/^%PDF-1\.4\n/);
  expect(file).toContain('/MediaBox [0 0 612 792]');
  const places = [...file.matchAll(/^(\d{10}) 00000 n/gm)].map(([, at]) => Number(at));
  expect(places).toHaveLength(5);
  places.forEach((at, i) => expect(file.slice(at)).toMatch(new RegExp(`^${i + 1} 0 obj`)));
  expect(file.slice(Number(/startxref\n(\d+)/.exec(file)![1]))).toMatch(/^xref/);
});
