import { describe, expect, it } from 'vitest';
import { contractPdf } from './pdf';

const read = (data: Uint8Array): string => String.fromCharCode(...data);

describe('contract as PDF', () => {
  const signer = {
    label: 'Northlight',
    name: 'Alex Rivera',
    date: '1/2/2027',
    id: 'A1B2C3',
    mark: { text: 'Alex Rivera', path: 'M10 20 L30 40' }
  };
  const make = (text: string): string =>
    read(
      contractPdf({
        title: 'Pilot',
        text,
        envelope: 'E-1',
        signers: [signer],
        certificate: ['**Status:** Completed']
      })
    );

  it('points at every object and ends properly', () => {
    const file = make('# Pilot\n\nBoth sides agree.');
    const start = Number(/startxref\n(\d+)/.exec(file)?.[1]);
    expect(file.slice(start, start + 4)).toBe('xref');
    const offsets = [...file.slice(start).matchAll(/^(\d{10}) 00000 n/gm)].map(([, offset]) =>
      Number(offset)
    );
    offsets.forEach((offset, i) => expect(file.slice(offset)).toMatch(new RegExp(`^${i + 1} 0 obj`)));
    expect(file.endsWith('%%EOF\n')).toBe(true);
  });

  it('adds pages for a long contract and one for the certificate', () => {
    const pages = (text: string): number => Number(/\/Count (\d+)/.exec(make(text))?.[1]);
    expect(pages('Short.')).toBe(2);
    expect(
      pages('A paragraph that fills a line or two of the page with words.\n\n'.repeat(90))
    ).toBeGreaterThan(3);
  });

  it('keeps brackets, accents and typographic signs readable', () => {
    const file = make('Caf\u00e9 (the \u201cShop\u201d) \u2013 100\u20ac');
    expect(file).toContain('Caf\\351');
    expect(file).toContain('\\(the');
    expect(file).toContain('\\223Shop\\224\\)');
    expect(file).toContain('100\\200');
  });

  it('draws a signature by hand as lines', () => {
    expect(make('Text')).toMatch(/72?\S* \S+ m \S+ \S+ l S Q/);
  });
});
