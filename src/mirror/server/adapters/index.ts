import { stopWaiting } from '../waiting';
import { widgetScript } from '../widgets';
import { artificialAnalysis } from './artificial-analysis';

/**
 * Some sites leave to their scripts what would be there without them just as well: a chart of numbers that stand in the
 * page. An adapter gets the parsed page before the scripts are dropped, fills in what is missing from what the page
 * itself delivers, and returns the script its additions need, or nothing.
 */
type Adapter = (document: Document, url: URL) => string;

const ADAPTERS: Record<string, Adapter> = { 'artificialanalysis.ai': artificialAnalysis };

export function adapt(document: Document, url: string): string {
  const address = new URL(url);
  const adapter = ADAPTERS[address.hostname.replace(/^www\./, '')];
  try {
    if (adapter) return adapter(document, address);
  } catch (error) {
    // The site has changed: its page is still worth showing the way it arrived.
    console.warn(`[mirror] adapter for ${url}:`, error);
  }
  stopWaiting(document);
  return widgetScript(document);
}
