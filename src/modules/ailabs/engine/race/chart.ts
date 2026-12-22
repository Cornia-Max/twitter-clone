import { newId } from '@/kernel/ids';
import { getBrand } from '@/ui/brands';
import type { MediaItem } from '@/contracts/common';
import type { LabModel, TestResult } from '@/contracts/race';

const escape = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const COLOURS: Record<string, string> = {
  anthropic: '#d97757',
  openai: '#10a37f',
  google: '#4285f4',
  grok: '#1f1f1f',
  meta: '#0866ff',
  mistral: '#fa500f',
  deepseek: '#4d6bfe',
  nvidia: '#76b900'
};

/** The bar chart that goes with every launch: the new model next to the one it replaces. */
export function resultsChart(
  model: LabModel,
  brand: string,
  before: { name: string; results: TestResult[] } | null
): MediaItem {
  const results = (model.results ?? []).slice(0, 5);
  const colour = COLOURS[brand] ?? getBrand(brand)?.color ?? '#5b5bd6';
  const width = 1200;
  const height = 675;
  const slot = (width - 160) / Math.max(1, results.length);
  const top = 190;
  const floor = 560;
  const bar = (x: number, score: number, fill: string, ink: string): string => {
    const tall = Math.max(4, ((floor - top) * score) / 100);
    return `<rect x="${x}" y="${floor - tall}" width="${slot * 0.32}" height="${tall}" rx="6" fill="${fill}"/><text x="${x + slot * 0.16}" y="${floor - tall - 12}" text-anchor="middle" font-size="22" font-weight="600" fill="${ink}">${score}%</text>`;
  };
  const groups = results.map(({ test, score }, i) => {
    const x = 80 + i * slot;
    const old = before?.results.find((entry) => entry.test === test);
    const label = escape(test);
    return `${bar(x + slot * 0.14, score, colour, '#1a1a1a')}${old ? bar(x + slot * 0.52, old.score, '#d9d6cf', '#77736b') : ''}<text x="${x + slot / 2}" y="${floor + 34}" text-anchor="middle" font-size="19" fill="#4b4842">${label}</text>`;
  });
  const legend = `<circle cx="90" cy="138" r="8" fill="${colour}"/><text x="106" y="145" font-size="21" fill="#1a1a1a">${escape(model.name)}</text>${
    before
      ? `<circle cx="${130 + model.name.length * 12}" cy="138" r="8" fill="#d9d6cf"/><text x="${146 + model.name.length * 12}" y="145" font-size="21" fill="#77736b">${escape(before.name)}</text>`
      : ''
  }`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Inter, Helvetica, Arial, sans-serif"><rect width="${width}" height="${height}" fill="#faf9f5"/><text x="80" y="92" font-size="38" font-weight="600" fill="#1a1a1a">${escape(model.name)}</text>${legend}<line x1="80" x2="${width - 80}" y1="${floor}" y2="${floor}" stroke="#cfccc4" stroke-width="2"/>${groups.join('')}<text x="80" y="640" font-size="17" fill="#8a867d">Percent solved, measured by the maker. Simulated model, simulated results.</text></svg>`;
  return {
    id: newId('media'),
    kind: 'image',
    url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    width,
    height,
    alt: `Bar chart: ${results.map(({ test, score }) => `${test} ${score}%`).join(', ')} for ${model.name}${before ? `, next to ${before.name}: ${before.results.map(({ test, score }) => `${test} ${score}%`).join(', ')}` : ''}`,
    provenance: 'simulated'
  };
}
