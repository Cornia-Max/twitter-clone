import { fillArticles } from './artificial-analysis/articles';
import { fillCards } from './artificial-analysis/cards';
import { fillChangelog, joinEntries } from './artificial-analysis/changelog';
import { fillHeader } from './artificial-analysis/header';
import { LAYERS } from './artificial-analysis/layers';
import { fillLeaderboard } from './artificial-analysis/leaderboard';
import { modelPage } from './artificial-analysis/model';
import { fillPlaces } from './artificial-analysis/places';
import { scriptOf } from './artificial-analysis/script';
import { STYLE } from './artificial-analysis/style';
import { fillTips } from './artificial-analysis/tips';
import { readFlight } from './flight';

/**
 * artificialanalysis.ai: benchmarks of AI models. Its pages arrive with every heading, table and number, but the charts
 * are drawn by scripts. They are drawn here instead, from the numbers the page itself brings along.
 */
export function artificialAnalysis(document: Document, { origin, pathname }: URL): string {
  const flight = readFlight(document);
  if (!flight) return '';
  const header = fillHeader(document, flight, pathname);
  const places = fillPlaces(document, flight, pathname);
  const model = modelPage(document, flight);
  fillTips(document, flight);
  const articles = fillArticles(document, flight);
  const changelog = fillChangelog(document, flight);
  joinEntries(document);
  const lists = fillCards(document, flight);
  const leaderboard = fillLeaderboard(document, flight);
  const isSortable = !!document.querySelector('th .lucide-arrow-up-down');
  const style = document.createElement('style');
  style.textContent = STYLE + LAYERS;
  document.head.append(style);
  return scriptOf(origin + pathname, {
    header,
    places,
    articles,
    changelog,
    model,
    lists,
    leaderboard,
    isSortable
  });
}
