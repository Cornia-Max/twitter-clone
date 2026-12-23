import { stopWaiting } from '../waiting';
import { widgetScript } from '../widgets';
import { arcPrize } from './arc-prize';
import { artificialAnalysis } from './artificial-analysis';
import { epoch, fillEpoch } from './epoch';
import { fillLiveBench, liveBench } from './livebench';
import { sweBench } from './swe-bench';
import { terminalBench } from './terminal-bench';

/**
 * Some sites leave to their scripts what would be there without them just as well: a chart of numbers that stand in the
 * page. An adapter gets the parsed page before the scripts are dropped, fills in what is missing from what the page
 * itself delivers, and returns the script its additions need, or nothing.
 */
type Adapter = (document: Document, url: URL) => string;

const ADAPTERS: Record<string, Adapter> = {
  'artificialanalysis.ai': artificialAnalysis,
  'arcprize.org': arcPrize,
  'epoch.ai': epoch,
  'swebench.com': sweBench,
  'livebench.ai': liveBench,
  'tbench.ai': terminalBench
};
/** A page that arrives empty and fetches what it shows: the same public files are fetched here and put into it. */
const FILLED: Record<string, (html: string, url: string) => Promise<string | undefined>> = {
  'epoch.ai': fillEpoch,
  'livebench.ai': fillLiveBench
};
const siteOf = (url: string): string => new URL(url).hostname.replace(/^www\./, '');

export async function fill(html: string, url: string): Promise<string> {
  try {
    return (await FILLED[siteOf(url)]?.(html, url)) ?? html;
  } catch (error) {
    // The site has changed: its page is still worth showing the way it arrived.
    console.warn(`[mirror] filling ${url}:`, error);
    return html;
  }
}

export function adapt(document: Document, url: string): string {
  const address = new URL(url);
  const adapter = ADAPTERS[siteOf(url)];
  try {
    if (adapter) return adapter(document, address);
  } catch (error) {
    // The site has changed: its page is still worth showing the way it arrived.
    console.warn(`[mirror] adapter for ${url}:`, error);
  }
  stopWaiting(document);
  return widgetScript(document);
}
