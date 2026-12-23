import { startHelping } from './helper';
import { bus } from '@/kernel/bus';
import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { pendingTasks, onTask, schedule } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { brainAvailable } from '@/brain';
import { getActor } from '@/world/actors';
import { contributeBrief } from '@/world/brief';
import { startFame } from '@/world/fame';
import { startFans } from '@/world/fans';
import { companies } from '@/world/company';
import { holdings } from '@/world/holdings';
import { grantPowers } from '@/world/powers';
import { placeText, townName } from '@/world/offices';
import { activeSeat } from '@/world/seats';
import { startAutopilotOffice } from './autopilot';
import { startBoard, watchBoards } from './board';
import { affect, book, cashOf, setPlatform } from './books';
import { startCrew } from './crew';
import { startDesk } from './desk';
import { endFirm, onHolding, startExit } from './exit';
import { startFront } from './front';
import { lookAround, ownerBrief, settleFirms, startLife, startMonths } from './life';
import { keepOffices, leaveOldOffice, startOffice } from './office';
import { countAgain, dismissDouble, lacksNumbers, leaves, openFirm } from './opening';
import { insidePowers } from './powers';
import { seatService, startSeat } from './seat';
import { insideService } from './shared';
import { giveOrder, later, startTalk } from './talk';
import { startTrust } from './trust';
import { startVoice } from './voice';
import { activePeople, consoleUrl, edit, getFirm, hq, mayRun, runs } from './state';
import type { Company } from '@/contracts/company';
import type { Holding } from '@/contracts/holdings';
import type { Ms, Unsubscribe } from '@/contracts/common';
import type { Firm } from './state';

/** Hosts of the consoles. The operating system reads this list each time it looks for a site. */
export const HOSTS: string[] = ['admin.internal'];

const blank = (input: Pick<Firm, 'id' | 'kind' | 'name' | 'domain' | 'real' | 'since' | 'stage'>): Firm => ({
  ...input,
  tool: 'Admin',
  accent: '#3b5bdb',
  tagline: '',
  about: { description: '', sector: '', offices: [], investors: [], products: [], unit: 'customers' },
  figures: [],
  business: null,
  effects: [],
  ledger: [],
  months: [],
  departments: [],
  platform: null,
  policy: [],
  budgets: [],
  roadmap: [],
  posts: [],
  incidents: [],
  perks: [],
  bids: [],
  openings: [],
  log: [],
  avoid: []
});

const PALETTE = ['#3b5bdb', '#0b7285', '#2b8a3e', '#9c36b5', '#c2410c', '#1864ab'];

function admit(holding: Holding): void {
  const known = getFirm(holding.companyId);
  if (known && !known.endedAt) {
    if (known.name !== holding.name) edit(known.id, (f) => void (f.name = holding.name));
    return;
  }
  const actor = getActor(holding.companyId);
  const firm = blank({
    id: holding.companyId,
    kind: 'held',
    name: holding.name,
    domain: holding.domain,
    real: actor?.real ?? !holding.business,
    since: clock.now(),
    stage: 'opening'
  });
  // Bought back: its people remember, its books start again.
  hq.set((s) => void (s.firms[firm.id] = { ...firm, logoUrl: actor?.avatarUrl }));
  schedule('hq.open', { firmId: firm.id }, { in: 3 * SECOND, key: `hq.open:${firm.id}` });
}

function follow(company: Company): void {
  const known = getFirm(company.id);
  const alive = mayRun(company.id, 'own') && !!company.incorporatedAt;
  if (!alive) {
    if (known && !known.endedAt && company.incorporatedAt)
      endFirm(company.id, company.status === 'dissolved' ? 'Dissolved' : 'You no longer hold a majority');
    return;
  }
  const facts = {
    name: company.name,
    domain: company.domain,
    logoUrl: company.logoUrl,
    about: {
      description: company.description,
      sector: company.sector,
      founded: String(new Date(company.incorporatedAt!).getFullYear()),
      offices: company.address ? [company.address] : [],
      investors: company.holders.filter((h) => h.investedCents).map((h) => h.name),
      products: known?.about.products ?? [],
      unit: 'customers'
    }
  };
  if (known) {
    edit(company.id, (f) => {
      Object.assign(f, facts);
      delete f.endedAt;
      delete f.endReason;
    });
    return;
  }
  const firm: Firm = {
    ...blank({
      id: company.id,
      kind: 'own',
      name: company.name,
      real: false,
      since: company.incorporatedAt!,
      stage: 'ready'
    }),
    ...facts,
    accent: PALETTE[company.name.length % PALETTE.length]
  };
  hq.set((s) => void (s.firms[firm.id] = firm));
  startMonths(firm);
}

/** Companies that changed hands while this module was not looking, and hosts of all consoles. */
function sync(): void {
  for (const holding of Object.values(holdings.get().items)) if (holding.control) admit(holding);
  for (const company of Object.values(companies.get().items)) follow(company);
  for (const firm of Object.values(hq.get().firms)) {
    dismissDouble(firm.id);
    if (!firm.endedAt && !mayRun(firm.id, firm.kind)) endFirm(firm.id, 'You no longer control the company');
    else if (firm.stage === 'opening' && !firm.endedAt) retry(firm.id);
    else if (!firm.endedAt && lacksNumbers(firm))
      schedule('hq.count', { firmId: firm.id }, { in: 5 * SECOND, key: `hq.count:${firm.id}` });
  }
  syncHosts();
}
function syncHosts(): void {
  for (const firm of Object.values(hq.get().firms)) {
    const host = firm.domain && `admin.${firm.domain}`;
    if (host && !HOSTS.includes(host)) HOSTS.push(host);
  }
}
export function retry(firmId: string): void {
  if (!pendingTasks('hq.open').some((t) => t.payload.firmId === firmId))
    schedule('hq.open', { firmId }, { in: SECOND, key: `hq.open:${firmId}` });
}

/** Every few minutes. Files that were given up on because the phone was put away each time are asked for again. */
function comeBy(now: Ms): void {
  lookAround(now);
  watchBoards(now);
  keepOffices(now);
  for (const firm of Object.values(hq.get().firms))
    if (firm.stage === 'opening' && !firm.endedAt && runs(firm.id)) retry(firm.id);
}

export function startHq(): Unsubscribe[] {
  sync();
  for (const { id, platform } of Object.values(hq.get().firms))
    if (platform === 'ai') setPlatform(id, platform);
  provide('hq', {
    firms: () =>
      Object.values(hq.get().firms)
        .filter(({ id }) => runs(id))
        .map((f) => ({ id: f.id, name: f.name, own: f.kind === 'own', since: f.since, url: consoleUrl(f) })),
    staff: (id) => {
      const firm = getFirm(id);
      return firm && runs(id)
        ? activePeople(firm).map((p) => ({
            actorId: p.id,
            title: p.title,
            department: p.department,
            lead: !p.managerId
          }))
        : [];
    },
    cash: (id) => {
      const firm = getFirm(id);
      return firm ? cashOf(firm) : null;
    },
    book: ({ companyId, ...entry }) => book(companyId, entry),
    affect: (id, effect) => affect(id, effect),
    order: (id, text) => giveOrder(id, text)?.id ?? null,
    ...insideService,
    seats: seatService
  });
  contributeBrief('hq', ownerBrief);
  return [
    ...startFame(),
    ...startFans(),
    startHelping(),
    ...startAutopilotOffice(),
    grantPowers('hq', insidePowers),
    bus.on('holding.changed', ({ holding }) => {
      if (holding.control) admit(holding);
      else onHolding(holding);
      syncHosts();
    }),
    bus.on('office.moved', ({ companyId, move, leave, at }) => {
      if (!getFirm(companyId)) return;
      const at0 = townName(move.to);
      if (move.kind === 'move')
        edit(companyId, (f) => {
          const old = move.from && townName(move.from);
          f.about.offices = [placeText(move.to), ...f.about.offices.filter((o) => !old || !o.includes(old))];
        });
      else if (move.kind === 'open') edit(companyId, (f) => void f.about.offices.push(placeText(move.to)));
      else edit(companyId, (f) => void (f.about.offices = f.about.offices.filter((o) => !o.includes(at0))));
      for (const { actorId, why } of leave) leaves(actorId, `Did not come along to ${at0}: ${why}`, at);
      if (move.kind === 'move') leaveOldOffice(companyId);
    }),
    bus.on('company.changed', ({ company }) => {
      follow(company);
      syncHosts();
    }),
    onTask('hq.open', async ({ firmId }, task) => {
      if (!runs(firmId)) return;
      if (!brainAvailable('react')) return { retryIn: 10 * MINUTE };
      try {
        await openFirm(firmId, Math.max(task.at, clock.now()));
      } catch (error) {
        return later(error) ?? { retryIn: 20 * MINUTE };
      }
      const firm = getFirm(firmId);
      if (firm?.stage !== 'ready') return;
      startMonths(firm);
      // Whoever was appointed finds a desk with a day on it; the first look at how things go comes after that.
      const seated = !!activeSeat(firmId);
      if (seated) schedule('seat.day', { firmId }, { in: SECOND, key: `seat.day:${firmId}` });
      if ((firm.business?.headcount ?? 0) > 40)
        schedule('hq.teams', { firmId }, { in: 20 * SECOND, key: `hq.teams:${firmId}` });
      schedule('hq.week', { firmId }, { in: seated ? 20 * HOUR : 2 * MINUTE, key: `hq.week:${firmId}` });
    }),
    onTask('hq.count', async ({ firmId }, task) => {
      const firm = getFirm(firmId);
      if (!firm || !runs(firmId) || !lacksNumbers(firm)) return;
      if (!brainAvailable('react')) return { retryIn: 10 * MINUTE };
      try {
        await countAgain(firm, Math.max(task.at, clock.now()));
      } catch (error) {
        return later(error) ?? { retryIn: 20 * MINUTE };
      }
      if (!firm.teams && (getFirm(firmId)?.business?.headcount ?? 0) > 40)
        schedule('hq.teams', { firmId }, { in: 20 * SECOND, key: `hq.teams:${firmId}` });
    }),
    ...startTalk(),
    ...startTrust(),
    ...startVoice(),
    ...startCrew(),
    ...startExit(),
    ...startSeat(),
    ...startBoard(),
    ...startDesk(),
    ...startFront(),
    startOffice(),
    ...startLife()
  ];
}

export const hqTicks = [{ everyMs: 20 * MINUTE, run: comeBy }];
export const hqCatchUp = (from: Ms, to: Ms): void => settleFirms(from, to);
