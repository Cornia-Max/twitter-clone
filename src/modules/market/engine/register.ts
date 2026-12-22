import { clock, DAY } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { mirror } from '@/mirror';
import { deliverEmail } from '@/world/comms';
import { publishHeadline } from '@/world/headlines';
import { holdingOf, setHolding } from '@/world/holdings';
import { findOrg, orgActor, orgOf, ORGS } from '@/world/orgs';
import { playerName } from '@/world/player';
import { book, freshQuote, toCents } from './book';
import type { Org } from '@/world/orgs';
import type { Actor } from '@/contracts/actors';
import type { ListedCompany } from '@/contracts/mirror';
import type { Cents, Id, Ms } from '@/contracts/common';

/** Who is behind a ticker, how many shares there are, and which part of them the player owns. */

/** Units and brands inside a listed company: they have its ticker, but nobody can buy them without the parent. */
const UNITS = new Set([
  'deepmind.google',
  'ai.meta.com',
  'qwen.ai',
  'aws.amazon.com',
  'cloud.google.com',
  'azure.microsoft.com',
  'linkedin.com',
  'youtube.com',
  'github.com'
]);
/** Private companies that belong to another one. */
const OWNED_BY: Record<string, string> = { 'x.com': 'spacex.com', 'x.ai': 'spacex.com' };

export const listedOrg = (ticker: string): Org | undefined =>
  ORGS.find((org) => org.ticker === ticker && !UNITS.has(org.domain));

/** The company that decides about this one, when it does not decide itself. */
export function parentOf(org: Org): { name: string; org?: Org } | undefined {
  const owner = OWNED_BY[org.domain];
  if (owner) {
    const parent = findOrg(owner);
    return parent && { name: parent.name, org: parent };
  }
  if (!UNITS.has(org.domain) || !org.ticker) return undefined;
  const parent = listedOrg(org.ticker);
  return { name: parent?.name ?? book.get().quotes[org.ticker]?.name ?? org.ticker, org: parent };
}

/** Ticker of a company whose own shares are listed. */
export function tickerOf(actor: Actor): string | undefined {
  const org = orgOf(actor);
  return org?.ticker && !UNITS.has(org.domain) ? org.ticker : undefined;
}

export const companyIdOf = (ticker: string): Id => {
  const org = listedOrg(ticker);
  return org ? orgActor(org).id : `stock:${ticker}`;
};

const facts = createSlice(
  'market_facts',
  () => ({ companies: {} as Record<string, ListedCompany & { fetchedAt: Ms }> }),
  {
    compact: (s) => ({
      companies: Object.fromEntries(
        Object.entries(s.companies)
          .sort(([, a], [, b]) => b.fetchedAt - a.fetchedAt)
          .slice(0, 60)
      )
    })
  }
);

/** Shares, earnings and who they are. Kept, because the sources are slow and rarely change. */
export async function companyFacts(ticker: string, name = ''): Promise<ListedCompany | null> {
  const known = facts.get().companies[ticker];
  const complete = known?.sharesOutstanding && known.about;
  if (known && Date.now() - known.fetchedAt < (complete ? 7 * DAY : DAY / 12)) return known;
  const found = await mirror.listedCompany(ticker, name || (await freshQuote(ticker, DAY))?.name || '');
  if (!found) return known ?? null;
  const merged = { ...known, ...found, fetchedAt: Date.now() };
  facts.set((s) => void (s.companies[ticker] = merged));
  return merged;
}
export const knownFacts = (ticker: string): ListedCompany | undefined => facts.get().companies[ticker];
export const useKnownFacts = (ticker: string): ListedCompany | undefined =>
  facts.use((s) => ({ found: s.companies[ticker] })).found;

export async function marketCap(ticker: string): Promise<{ cents: Cents; shares: number } | null> {
  const [quote, company] = await Promise.all([freshQuote(ticker, DAY / 24), companyFacts(ticker)]);
  const shares = company?.sharesOutstanding;
  return quote && shares ? { cents: toCents(quote.price * shares), shares } : null;
}

const DISCLOSURE = 0.05;

/** Keeps `holdings` in step with what the player has at the broker and bought directly. */
export async function syncShares(ticker: string, shares: number, costCents: Cents): Promise<void> {
  const companyId = companyIdOf(ticker);
  const before = holdingOf(companyId);
  const quote = await freshQuote(ticker, DAY);
  const total = (await companyFacts(ticker, quote?.name))?.sharesOutstanding;
  // Without the number of shares the part is unknown; a trillionth keeps it visible without claiming anything.
  const share = shares <= 0 ? 0 : total ? shares / total : 1e-12;
  const org = listedOrg(ticker);
  setHolding({
    companyId,
    name: org?.name ?? quote?.name ?? ticker,
    domain: org?.domain,
    ticker,
    share,
    shares,
    costCents,
    since: before?.since ?? clock.now(),
    control: before?.seat ? before.control : before?.control ? share > 0.25 : share > 0.5,
    ...(before?.seat && { seat: before.seat }),
    agreementId: before?.agreementId
  });
  disclose({ companyId, name: org?.name ?? quote?.name ?? ticker, before: before?.share ?? 0, after: share });
}

/** Whoever passes five percent of a listed company has to say so in public within days. */
export function disclose(input: { companyId: Id; name: string; before: number; after: number }): void {
  const { companyId, name, before, after } = input;
  if (before >= DISCLOSURE || after < DISCLOSURE) return;
  const percent = `${(after * 100).toFixed(1)}%`;
  publishHeadline({
    title: `${playerName()} discloses a ${percent} stake in ${name}`,
    facts: `A Schedule 13D filed with the SEC shows that ${playerName()} owns ${percent} of ${name}. The filing is public.`,
    kind: 'other',
    about: 'player',
    actorId: companyId,
    importance: 0.6,
    tags: ['stake', 'sec']
  });
  deliverEmail({
    from: { name: 'EDGAR Filer Support', email: 'noreply@sec.gov' },
    subject: `Accepted: SCHEDULE 13D, ${name}`,
    text: `The following submission has been accepted by the U.S. Securities and Exchange Commission.\n\nFORM TYPE: SCHEDULE 13D\nFILER: ${playerName()}\nSUBJECT COMPANY: ${name}\nPERCENT OF CLASS: ${percent}\n\nThe filing is public. Changes of one percent or more have to be reported in an amendment.`,
    category: 'updates',
    important: true
  });
}
