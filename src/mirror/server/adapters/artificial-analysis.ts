import { fillCards } from './artificial-analysis/cards';
import { STYLE } from './artificial-analysis/style';
import { readFlight } from './flight';

/**
 * artificialanalysis.ai: benchmarks of AI models. Its pages arrive with every heading, table and number, but the charts
 * are drawn by scripts. They are drawn here instead, from the numbers the page itself brings along.
 */
export function artificialAnalysis(document: Document): string {
  const flight = readFlight(document);
  if (!flight) return '';
  fillCards(document, flight);
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.append(style);
  return '';
}
