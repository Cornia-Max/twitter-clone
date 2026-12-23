import { clock, DAY } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { mirror } from '@/mirror';
import { wikidataAbout } from '@/mirror/wikidata';
import { getActor, rememberActor } from '@/world/actors';
import { ownHost } from '@/world/desks';
import { deliverEmail } from '@/world/comms';
import { publishHeadline } from '@/world/headlines';
import { holdingOf, setHolding } from '@/world/holdings';
import { findOrg, orgActor, orgOf, ORGS } from '@/world/orgs';
import { playerName } from '@/world/player';
import { book, freshQuote, shortName, toCents } from './book';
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

const STOCK = 'stock:';

/** Ticker of a company whose own shares are listed. */
export function tickerOf(actor: Actor): string | undefined {
  if (actor.id.startsWith(STOCK)) return actor.id.slice(STOCK.length);
  const org = orgOf(actor);
  return org?.ticker && !UNITS.has(org.domain) ? org.ticker : undefined;
}

export const companyIdOf = (ticker: string): Id => {
  const org = listedOrg(ticker);
  return org ? orgActor(org).id : `${STOCK}${ticker}`;
};

/** A listed company outside of the directory gets a mind of its own as soon as somebody deals with it. */
export function listedActor(companyId: Id, name?: string): Actor | undefined {
  const known = getActor(companyId);
  if (!companyId.startsWith(STOCK)) return known;
  const ticker = companyId.slice(STOCK.length);
  const called = shortName(name ?? book.get().quotes[ticker]?.name ?? ticker);
  // Met by its ticker alone, before anybody had looked up what it is called.
  if (known)
    return known.name === ticker && called !== ticker ? rememberActor({ ...known, name: called }) : known;
  return rememberActor({
    id: companyId,
    kind: 'org',
    name: called,
    real: true,
    simulatable: true,
    handles: {},
    bio: facts.get().companies[ticker]?.about,
    interests: [],
    voice: 'official and to the point',
    traits: {
      warmth: 0.4,
      skepticism: 0.7,
      humor: 0.15,
      generosity: 0.2,
      techSavvy: 0.5,
      temper: 0.4,
      activity: 0.5
    },
    reach: 5000,
    relation: { sentiment: 0, familiarity: 0, notes: [] }
  });
}

/** The company behind an address, under its ticker when its shares are listed: a desk of it is not a company. */
export async function companyBehind(actor: Actor): Promise<Id> {
  const ticker = tickerOf(actor);
  if (ticker) return companyIdOf(ticker);
  const host = ownHost(actor.website ?? '') ?? actor.handles.email?.split('@').pop();
  const label = host?.split('.')[0];
  if (orgOf(actor) || !actor.real || !label) return actor.id;
  const plain = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const found = (await mirror.tickers(label).catch(() => [])).find(
    ({ etf, name }) => !etf && plain(shortName(name)) === plain(label)
  );
  if (!found) return actor.id;
  const id = companyIdOf(found.symbol);
  listedActor(id, found.name);
  await meetCompany(id, found.name);
  return id;
}

/** Meets such a company: what it does and the address where it can be written to. */
export async function meetCompany(companyId: Id, name: string): Promise<void> {
  if (!companyId.startsWith(STOCK) || getActor(companyId)?.website) return;
  const ticker = companyId.slice(STOCK.length);
  const [found, entry] = await Promise.all([
    companyFacts(ticker, name),
    wikidataAbout(shortName(name)).catch(() => null)
  ]);
  const actor = listedActor(companyId);
  const domain = entry?.website && ownHost(entry.website);
  if (actor)
    rememberActor({
      ...actor,
      bio: found?.about ?? entry?.about ?? actor.bio,
      ...(domain && { website: `https://${domain}`, handles: { ...actor.handles, email: domain } })
    });
}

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
