import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { fastForward } from '@/kernel/world';
import { mirror } from '@/mirror';
import bank from '@/modules/bank/module';
import basics from '@/modules/basics/module';
import compute from '@/modules/compute/module';
import * as machines from '@/modules/compute/engine';
import deals from '@/modules/deals/module';
import google from '@/modules/google/module';
import local from '@/modules/local/module';
import outside from '@/modules/outside/module';
import property from '@/modules/property/module';
import { rulesAt } from '@/modules/property/engine/country';
import { onMarket } from '@/modules/property/engine/market';
import * as state from '@/modules/property/engine/state';
import { completeInstall } from '@/os/api';
import { Bench, devHandle } from '@/os/bench';
import { signAgreement } from '@/world/agreements';
import { perform } from '@/world/deeds';
import { money } from '@/world/money';
import { player, playerName } from '@/world/player';
import { tryService } from '@/kernel/services';
import type { GeoPlace } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { HallPlan } from '@/contracts/property';

const source = (): PaySource => ({
  accountId: Object.values(money.get().accounts).find((a) => a.kind === 'checking')?.id ?? ''
});
const service = (): NonNullable<ReturnType<typeof tryService<'property'>>> => {
  const found = tryService('property');
  if (!found) throw new Error('no property service');
  return found;
};
const home = (): GeoPlace => player.get().me?.home as GeoPlace;

/** Buys the largest hall of the town at its asking price, the way a player would. */
async function buy(): Promise<string> {
  const [portal] = rulesAt(home()).portals;
  await service().look(home(), portal);
  const [one] = onMarket(home(), portal)
    .filter(({ deal, kind }) => deal === 'sale' && kind !== 'land')
    .sort((a, b) => b.floorM2 - a.floorM2);
  if (!one) throw new Error('nothing for sale here');
  service().offer({ listingId: one.id, amount: one.ask });
  await perform(one.brokerId, 'accept_offer', { amount: one.ask });
  const pursuit = state.pursuitOf(one.id);
  if (!pursuit) throw new Error('no pursuit');
  service().wantContract(pursuit.id);
  await fastForward(3 * DAY);
  signAgreement(state.property.get().pursuits[pursuit.id].agreementId ?? '', playerName());
  // Deposit now, the rest on the day of closing.
  const tries = [service().close(pursuit.id, source())];
  for (let i = 0; i < 8 && !state.holdings().length; i++) {
    await fastForward(12 * DAY);
    tries.push(service().close(pursuit.id, source()));
  }
  const [holding] = state.holdings();
  if (!holding)
    throw new Error(`not bought: ${JSON.stringify([state.property.get().pursuits[pursuit.id], tries])}`);
  return holding.id;
}

async function build(
  holdingId: string,
  change: Partial<HallPlan> = {},
  until: 'bids' | 'works' | 'done' = 'done'
): Promise<void> {
  const holding = state.property.get().holdings[holdingId];
  const plan = { ...service().defaultPlan(holding), ...change };
  const project = service().savePlan(holdingId, plan);
  service().askBids(project.id);
  await fastForward(18 * DAY);
  if (until === 'bids') return;
  const [bid] = state.projectById(project.id)?.bids.filter(({ status }) => status === 'open') ?? [];
  service().choose(project.id, bid.id, source());
  signAgreement(state.projectById(project.id)?.agreementId ?? '', playerName());
  service().filePermit(project.id, source());
  if (until === 'works') return fastForward(70 * DAY);
  for (let i = 0; i < 60; i++) {
    const now = state.projectById(project.id);
    if (!now || now.stage === 'defects' || now.stage === 'done') break;
    for (const { id, status } of now.changes)
      if (status === 'open') service().decideChange(project.id, id, true, source());
    await fastForward(10 * DAY);
  }
  await fastForward(30 * DAY);
  service().handover(project.id);
}

/** Servers for the finished hall, with work on them. */
async function fill(quantity: number): Promise<void> {
  const [{ siteId = '' }] = state.holdings();
  const { datacenter } = machines;
  const quote = datacenter.requestQuote({ siteId, items: [{ modelId: 'smci-h100', quantity }] });
  await fastForward(4 * DAY);
  datacenter.order(quote.id, source());
  for (let i = 0; i < 12 && !datacenter.stock().some(({ kind }) => kind === 'server'); i++)
    await fastForward(15 * DAY);
  for (const item of datacenter.stock().filter(({ kind }) => kind === 'server'))
    for (let i = 0; i < item.quantity; i++)
      datacenter.install({ siteId, stockId: item.id, crew: 'contractor', source: source() });
  await fastForward(8 * DAY);
  for (const { id } of datacenter.nodes(siteId))
    machines.compute.attach(id, {
      workId: `bench:${id}`,
      label: 'python train.py',
      gpuUtil: 0.94,
      vramGb: 560
    });
  await fastForward(DAY);
}

/** Options: `town=<city>` moves the demo player there, `cash=<dollars>`, `seed=owned|bids|works|done|full`. */
async function seed(): Promise<void> {
  completeInstall('datacenter');
  Object.assign(devHandle, {
    ...state,
    property: state.property,
    service,
    halls: () => tryService('halls'),
    machines,
    clock,
    bus,
    buy,
    build,
    fill,
    money,
    source,
    perform,
    fastForward,
    signAgreement,
    home
  });
  const params = new URLSearchParams(location.search);
  const skipped = Number(sessionStorage.getItem('bench-property-skipped'));
  if (skipped) clock.advance(skipped);
  const wanted = `${params.get('town')}|${params.get('seed')}`;
  if (sessionStorage.getItem('bench-property') === wanted) return;
  sessionStorage.setItem('bench-property', wanted);
  const town = params.get('town');
  const [place] = town ? await mirror.searchPlace(town) : [];
  if (place) player.set((s) => void (s.me && (s.me.home = place)));
  const cash = Number(params.get('cash')) || (params.get('seed') ? 60_000_000 : 0);
  if (cash)
    money.set(
      (s) => void (s.accounts[(source() as { accountId: string }).accountId].balanceCents = cash * 100)
    );
  const stage = params.get('seed') as 'owned' | 'bids' | 'works' | 'done' | 'full' | null;
  if (stage) {
    const holding = await buy();
    if (stage !== 'owned') await build(holding, {}, stage === 'full' ? 'done' : stage);
    if (stage === 'full') await fill(24);
  }
  sessionStorage.setItem('bench-property-skipped', String(clock.now() - Date.now()));
}

export default function PropertyBench(): React.JSX.Element {
  return <Bench modules={[compute, bank, google, deals, outside, local, basics, property]} seed={seed} />;
}
