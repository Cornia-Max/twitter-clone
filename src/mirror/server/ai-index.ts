import { openDocument } from './dom';
import { page } from './page';
import type { AiIndex } from '@/contracts/mirror';

const URL_ = 'https://artificialanalysis.ai/leaderboards/models';

/** The table of the leaderboard as the page of this phone shows it: every model once, with its best setting. */
export function readIndex(html: string): AiIndex['models'] {
  const document = openDocument(html);
  const best = new Map<string, number>();
  for (const row of [...document.querySelectorAll('tr[data-model]')]) {
    const name = row.querySelector('[data-part="name"]')?.textContent?.trim();
    const index = Number(row.querySelector('[data-column="intelligence-index"]')?.textContent?.trim());
    if (name && index > 0 && index <= 100) best.set(name, Math.max(index, best.get(name) ?? 0));
  }
  return [...best].map(([name, index]) => ({ name, index })).sort((a, b) => b.index - a.index);
}

export async function aiIndex(): Promise<AiIndex> {
  const models = readIndex((await page(URL_)).html).slice(0, 200);
  if (models.length < 5) throw new Error('The leaderboard of Artificial Analysis cannot be read');
  return {
    models,
    credit: { text: 'Artificial Analysis Intelligence Index', url: URL_, licence: 'published on their site' }
  };
}
