import { brain, brainAvailable } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { hash, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { getActor, rememberActor } from '@/world/actors';
import { credit, money } from '@/world/money';
import { actorOfDomain } from '@/world/desks';
import { faces } from '@/world/faces';
import { localName } from '@/world/local-names';
import { fullName, persona } from '@/world/personas';
import { getPlayer, player, simulatedPhoneNumber } from '@/world/player';
import { closeAccount, issue, openCycle } from './billing';
import { rentLevel } from './home';
import { currencyOf, perUsd, refreshRates, toCents } from './money';
import * as notices from './notices';
import { lenderAt, provider, suppliersAt } from './providers';
import { spotsNear, streetOf } from './streets';
import { cycleEnd, dateAt, homeAccounts, local, owedOn, providerById, UTILITY_KINDS } from './state';
import type { Actor } from '@/contracts/actors';

import type { GeoPlace, Id, Ms } from '@/contracts/common';
import type { Account, Dwelling } from './state';
import type { Provider, Supply, Utility } from './providers';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** A bill that was printed before the player's phone existed reaches them. */
    'local.notify': { billId: Id };
    /** The landlord sends back the deposit. */
    'local.deposit': { landlordId: Id; amountCents: number };
  }
}

/** One organisation is one mind: whoever answers at jpsco.com is who sends the bill. */
export function providerActor(company: Provider): Actor {
  return (
    actorOfDomain(company.domain) ??
    rememberActor({
      id: `org:${company.domain}`,
      kind: 'org',
      name: company.name,
      real: !company.domain.endsWith('.example'),
      simulatable: true,
      handles: { email: company.domain },
      website: `https://${company.domain}`,
      headline: company.authority ? 'Public body' : 'Supplies homes in the area',
      interests: [],
      voice: company.authority
        ? 'an office: sober, exact, impersonal, quotes the rule it follows'
        : 'official and to the point; support agents sign with a first name',
      traits: {
        warmth: 0.45,
        skepticism: 0.6,
        humor: 0.05,
        generosity: 0.25,
        techSavvy: 0.6,
        temper: 0.3,
        activity: 0.7
      },
      reach: 60_000,
      relation: { sentiment: 0, familiarity: 0, notes: [] }
    })
  );
}

/** Somebody who owns walls: a first and a last name, and old enough to have paid for them. */
export const ownerSketch = (seed: string, { countryCode }: Pick<GeoPlace, 'countryCode'>): Actor => {
  const one = persona(seed);
  const age = one.age ?? 45;
  const known = localName(seed, countryCode);
  return {
    ...one,
    name: known?.name ?? fullName(seed),
    ...(known && {
      avatarUrl: faces().any(
        one.id,
        known.presents === 'feminine' ? 'woman' : 'man',
        age < 32 ? age + 18 : age
      )
    }),
    age: age < 32 ? age + 18 : age
  };
};

/** Whoever owns the flat. A sketch until the town has been worked out; the name stays. */
export function landlordFor(seed: string, place: GeoPlace, what: string): Actor {
  const drawn = ownerSketch(`landlord:${seed}`, place);
  const known = getActor(drawn.id);
  if (known) return known;
  return rememberActor({
    ...drawn,
    handles: { email: drawn.handles.email, phone: simulatedPhoneNumber(`landlord:${seed}`) },
    location: place.city,
    occupation: `Landlord in ${place.city}`,
    headline: what,
    bio: what,
    interests: ['rents that arrive on time', 'the building'],
    relation: { sentiment: 5, familiarity: 40, notes: [] }
  });
}

const digits = (seed: string, length: number): string => {
  const r = rng(seed);
  return Array.from({ length }, (_, i) => String(r.int(i ? 0 : 1, 9))).join('');
};
const numberFor = (company: Provider | undefined, seed: string): string => {
  const n = digits(`number:${seed}`, 15);
  if (company?.style === 'jps') return `${n.slice(0, 6)}-${n.slice(6, 12)}`;
  if (company?.style === 'coned')
    return `${n.slice(0, 2)}-${n.slice(2, 6)}-${n.slice(6, 10)}-${n.slice(10, 14)}-${n[14]}`;
  if (company?.style === 'pge') return `${n.slice(0, 10)}-${n[10]}`;
  return `${n.slice(0, 4)} ${n.slice(4, 8)} ${n.slice(8, 11)}`;
};

export function openAccount(
  input: Pick<Account, 'kind' | 'dwellingId' | 'day' | 'openedAt'> &
    Partial<
      Pick<
        Account,
        'providerId' | 'fixed' | 'issuer' | 'issuerId' | 'currency' | 'also' | 'premisesId' | 'agreementId'
      >
    >
): Account {
  const company = providerById(input.providerId);
  const id = newId('acct');
  const place = local.get().dwelling?.place;
  const account: Account = {
    currency: currencyOf(place?.countryCode ?? 'US'),
    issuer: company?.short ?? '',
    issuerId: company && providerActor(company).id,
    ...input,
    id,
    number: numberFor(company, id),
    meter: ['electricity', 'water', 'gas'].includes(input.kind) ? digits(`meter:${id}`, 7) : undefined,
    status: 'active',
    since: input.openedAt,
    fees: [],
    meterStart: rng(`start:${id}`).int(2100, 48_000)
  };
  local.set((s) => void (s.accounts[id] = account));
  return account;
}

/* ------------------------------------------------- places nobody wrote down --------------------------------------- */

const RESEARCH = `You find out which companies really supply private homes in one town. Search the web, then answer with nothing but lines of this form, one per service, no other words:
service | company name | website domain
service is electricity, water, internet, mobile or council (the local authority). Name the company most homes there really have. The domain is their own website without www or path. Leave a line out when you did not find it.`;

/** Asks the web who supplies a town. Only companies whose domain really exists are kept. */
async function research(place: GeoPlace): Promise<Supply> {
  if (!brainAvailable('ambient')) return {};
  const answer = await brain
    .research({
      task: 'local.suppliers',
      lane: 'ambient',
      system: RESEARCH,
      prompt: `Town: ${place.city}, ${place.region}, ${place.country}`,
      maxTokens: 600,
      maxSearches: 2
    })
    .catch(() => null);
  const supply: Supply = {};
  for (const line of answer?.text.split('\n') ?? []) {
    const [kind, name, site] = line.split('|').map((part) => part.trim());
    const domain = site
      ?.toLowerCase()
      .replace(/^(https?:\/\/)?(www\.)?/, '')
      .split('/')[0];
    if (!name || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain ?? '')) continue;
    if (!UTILITY_KINDS.includes(kind as Utility)) continue;
    if (!(await mirror.domain(domain))?.registered) continue;
    const id = `web-${domain}`;
    const hue = hash(domain) % 360;
    local.set(
      (s) =>
        void (s.found[id] = provider(
          id,
          name.slice(0, 60),
          name.slice(0, 24),
          domain,
          hex(hue, 0.6, 0.32),
          hex((hue + 40) % 360, 0.7, 0.45)
        ))
    );
    supply[kind as Utility] = id;
  }
  return supply;
}

const hex = (hue: number, saturation: number, light: number): string => {
  const channel = (n: number): string => {
    const k = (n + hue / 30) % 12;
    const value = light - saturation * Math.min(light, 1 - light) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
};

async function suppliers(place: GeoPlace): Promise<Supply> {
  const known = suppliersAt(place);
  return known.electricity ? known : { ...(await research(place)), ...known };
}

/* --------------------------------------------------- moving in ---------------------------------------------------- */

const nice = (amount: number): number => {
  const step = amount > 20_000 ? 1000 : amount > 2000 ? 50 : 25;
  return Math.round(amount / step) * step;
};

/** Accounts for everything that is supplied. `history`: they lived there before, so the first periods lie in the past. */
function connect(dwelling: Dwelling, supply: Supply, at: Ms, history: boolean): void {
  const r = rng(`accounts:${dwelling.id}`);
  const combined = supply.gas && supply.gas === supply.electricity;
  for (const kind of UTILITY_KINDS) {
    const providerId = supply[kind];
    if (!providerId || (kind === 'gas' && combined)) continue;
    // The meter for electricity was read a few days before the game begins: that bill is on its way.
    const day =
      kind === 'electricity' && history
        ? Math.min(28, dateAt(at - r.int(2, 6) * DAY).day)
        : Math.min(28, history ? r.int(1, 28) : dateAt(at).day);
    const account = openAccount({
      kind,
      providerId,
      also: kind === 'electricity' && combined ? 'gas' : undefined,
      day,
      dwellingId: dwelling.id,
      openedAt: history ? dwelling.since + r.int(0, 5) * DAY : at
    });
    if (history) {
      const to = cycleEnd(account, at, -1);
      const open = kind === 'electricity';
      if (open) {
        const before = cycleEnd(account, at, -2);
        issue({ account, from: cycleEnd(account, at, -3), to: before, paidAt: before + r.int(3, 12) * DAY });
      }
      const bill = issue({
        account,
        from: cycleEnd(account, at, -2),
        to,
        paidAt: open ? undefined : Math.min(at - HOUR, to + r.int(2, 11) * DAY)
      });
      if (open) schedule('local.notify', { billId: bill.id }, { at: at + 35 * MINUTE });
    }
    openCycle(account, at);
  }
}

/** A house number in a real street near the centre. */
async function inventAddress(place: GeoPlace): Promise<string> {
  const r = rng(`address:${place.lat}:${place.lon}`);
  const spots = await spotsNear(place, ['[amenity=cafe]', '[shop=convenience]'], 0.03, 1);
  const street = spots.length ? streetOf(r.pick(spots).address) : 'Station Road';
  return `${r.int(3, 240)} ${street}, Apt ${r.int(1, 24)}`;
}

let settling = false;

/** The first time the world runs the player has been living here for a while. After a move they have just arrived. */
export async function settleIn(at: Ms = clock.now()): Promise<void> {
  const me = getPlayer();
  if (settling || local.get().dwelling || !me?.setupComplete) return;
  settling = true;
  try {
    const place = me.home;
    const [spot, supply] = await Promise.all([
      Promise.race([
        tryService('outside')?.nearest('home') ?? Promise.resolve(undefined),
        new Promise<undefined>((resolve) => setTimeout(resolve, 9000))
      ]).catch(() => undefined),
      suppliers(place),
      refreshRates(at)
    ]);
    const known = spot?.address?.split(',')[0] ?? '';
    const address = streetOf(known) ? known : await inventAddress(place);
    if (local.get().dwelling) return;
    // They moved on while the suppliers of the old town were being looked up.
    const now = getPlayer()?.home;
    if (now && (now.city !== place.city || now.countryCode !== place.countryCode)) {
      settling = false;
      return await settleIn(at);
    }
    const id = newId('home');
    const arrived = local.get().movedAt;
    const r = rng(`dwelling:${id}`);
    const age = (at - Date.parse(me.birthday)) / (365.25 * DAY);
    const lender = lenderAt(place);
    const owns = !!lender && age >= 34 && r.chance(0.35);
    const dwelling: Dwelling = {
      id,
      place,
      address,
      since: arrived ?? at - r.int(14, 50) * 30 * DAY,
      tenure: owns ? 'mortgage' : 'rent'
    };
    if (!owns)
      dwelling.landlordId = landlordFor(
        id,
        place,
        `Owns the flat at ${dwelling.address} that the player rents`
      ).id;
    local.set((s) => void (s.dwelling = dwelling));
    const currency = currencyOf(place.countryCode);
    const monthly = nice(rentLevel(place) * r.float(0.88, 1.12) * perUsd(currency) * (owns ? 1.15 : 1));
    const landlord = dwelling.landlordId && getActor(dwelling.landlordId);
    const home = openAccount({
      kind: dwelling.tenure,
      dwellingId: id,
      day: 25,
      openedAt: dwelling.since,
      providerId: owns ? lender : undefined,
      currency,
      ...(landlord && { issuer: landlord.name, issuerId: landlord.id }),
      fixed: { label: owns ? 'Principal, interest and escrow' : 'Monthly rent', amount: monthly }
    });
    openCycle(home, at);
    connect(dwelling, supply, at, arrived === undefined);
  } finally {
    settling = false;
  }
}

onTask('local.notify', ({ billId }, { at }) => {
  const bill = local.get().bills.find(({ id }) => id === billId);
  const account = bill && local.get().accounts[bill.accountId];
  if (bill && account && bill.status === 'open') notices.ready(account, bill, at);
});

/** Leaves the old home and moves into another one, in the same town or on another continent. */
export async function moveHome(
  to: { place: GeoPlace; address: string; landlordId: Id; agreementId: Id; rent: number; currency: string },
  at: Ms
): Promise<void> {
  const old = local.get().dwelling;
  const supply = await suppliers(to.place);
  if (old) {
    const rent = homeAccounts().find(({ kind }) => kind === 'rent');
    const owed = rent ? owedOn(rent.id).reduce((sum, bill) => sum + bill.amountCents, 0) : 0;
    const deposit = rent?.fixed ? toCents(rent.fixed.amount, rent.currency) - owed : 0;
    for (const { id } of homeAccounts()) closeAccount(id, at);
    if (old.landlordId && deposit > 0)
      schedule('local.deposit', { landlordId: old.landlordId, amountCents: deposit }, { at: at + 14 * DAY });
  }
  const dwelling: Dwelling = {
    id: newId('home'),
    place: to.place,
    address: to.address,
    since: at,
    tenure: 'rent',
    landlordId: to.landlordId
  };
  local.set((s) => {
    s.dwelling = dwelling;
    s.weather = {};
    s.outages = s.outages.filter(({ endedAt }) => endedAt);
    s.town = { place: '', people: [], at: 0 };
  });
  player.set((s) => {
    if (s.me) s.me.home = to.place;
  });
  openAccount({
    kind: 'rent',
    dwellingId: dwelling.id,
    day: 1,
    openedAt: at,
    issuer: getActor(to.landlordId)?.name ?? 'Landlord',
    issuerId: to.landlordId,
    currency: to.currency,
    fixed: { label: 'Monthly rent', amount: to.rent },
    agreementId: to.agreementId
  });
  connect(dwelling, supply, at, false);
}

onTask('local.deposit', ({ landlordId, amountCents }, { at }) => {
  const account = Object.values(money.get().accounts).find(
    ({ kind, owner, status }) => kind === 'checking' && owner === 'personal' && status === 'active'
  );
  if (!account) return { retryIn: DAY };
  credit({
    accountId: account.id,
    amountCents,
    merchant: getActor(landlordId)?.name ?? 'Landlord',
    memo: 'Rental deposit returned',
    category: 'refund',
    ref: `deposit:${landlordId}`,
    at
  });
});

/** Everything that belongs to the old flat ends. What was used until today is still billed. */
export function moveOut(at: Ms = clock.now()): void {
  if (!local.get().dwelling) return;
  for (const { id } of homeAccounts()) closeAccount(id, at);
  local.set((s) => {
    s.dwelling = null;
    s.movedAt = at;
    // Measured and lived somewhere else.
    s.weather = {};
    s.warned = [];
    s.moves = [];
    s.town = { place: '', people: [], at: 0 };
  });
}
