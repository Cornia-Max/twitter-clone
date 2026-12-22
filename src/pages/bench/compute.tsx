import * as engine from '@/modules/compute/engine';
import { raiseHazard, strike } from '@/modules/compute/engine/hazards/engine';
import { failNode } from '@/modules/compute/engine/datacenter/failures';
import compute from '@/modules/compute/module';
import google from '@/modules/google/module';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { fastForward } from '@/kernel/world';
import { completeInstall } from '@/os/api';
import { Bench, devHandle } from '@/os/bench';
import { accountsState, createAccount, restrictAccount } from '@/world/accounts';
import { money } from '@/world/money';
import type { ModuleDef, SurfaceProps } from '@/contracts/module';
import type { PaySource } from '@/contracts/money';

const Blank = ({ host, path }: SurfaceProps): React.JSX.Element => (
  <div className='h-full bg-black p-6 text-white' data-landed>
    {host}
    {path}
  </div>
);
/** Where the consoles lead: enough to see that a link arrives. */
const others: ModuleDef = {
  id: 'bench-apps',
  apps: ['terminal', 'colab', 'chrome'].map((id) => ({ id, name: id, brand: id, component: Blank }))
};

const checkingId = (): string =>
  Object.values(money.get().accounts).find((a) => a.kind === 'checking')?.id ?? '';
const checking = (): PaySource => ({ accountId: checkingId() });
const TORCH = 'runpod/pytorch:1.0.2-cu1281-torch280-ubuntu2404';

/** A customer with credits and three Pods: running, busy and stopped. */
async function pods(): Promise<void> {
  const { cloud, compute: machines } = engine;
  for (const service of ['runpod', 'vast'])
    await createAccount({
      service,
      displayName: 'Alex Rivera',
      email: 'alex.rivera.sim@gmail.com',
      password: 'demo-password'
    });
  cloud.topUp(150_000, checking(), 'runpod');
  cloud.topUp(20_000, checking(), 'vast');
  const rent = async (skuId: string, tier: 'secure' | 'community', gpuCount: number, name: string) => {
    const offers = await machines.offers({ provider: 'runpod', skuId, tier, gpuCount, allRegions: true });
    const offer = offers.find((o) => o.available > 0);
    if (!offer) return;
    const result = await machines.rent(offer.id, {
      name,
      image: TORCH,
      diskGb: 100,
      containerDiskGb: 40,
      templateId: 'runpod-torch-v280'
    });
    return result.ok ? result.machine.id : undefined;
  };
  const big = await rent('h100-sxm', 'secure', 2, 'finetune-7b');
  await rent('rtx-4090', 'community', 1, 'notebook');
  const old = await rent('a40', 'secure', 1, 'dataset-prep');
  await fastForward(26 * HOUR);
  if (big) machines.attach(big, { workId: 'bench', label: 'python train.py', gpuUtil: 0.93, vramGb: 118 });
  if (old) machines.stop(old);
  const vast = (await machines.offers({ provider: 'vast', skuId: 'rtx-4090', tier: 'community' })).find(
    (o) => o.available > 0
  );
  if (vast) await machines.rent(vast.id, { name: 'vast-box', image: 'pytorch/pytorch:latest', diskGb: 32 });
  await fastForward(2 * HOUR);
}

/** A cage with servers, one of them with a dead card, and a second site under construction. */
async function sites(): Promise<void> {
  const { datacenter } = engine;
  const source = checking();
  money.set((s) => void (s.accounts[checkingId()].balanceCents = 900_000_000));
  const colo = datacenter.plans().find((p) => p.id.endsWith(':cage'));
  const next = datacenter.plans().find((p) => p.id.endsWith(':suite') && p.regionId !== colo?.regionId);
  if (!colo) return;
  const opened = datacenter.open(colo.id, { name: 'Main cage', source });
  if (!opened.ok) return;
  const items = [
    { modelId: 'smci-h100', quantity: 2 },
    { modelId: 'smci-l40s', quantity: 1 }
  ];
  const quote = datacenter.requestQuote({ siteId: opened.site.id, items });
  await fastForward(4 * DAY);
  datacenter.order(quote.id, source);
  await fastForward(80 * DAY);
  const names = ['ash-h100-01', 'ash-h100-02', 'ash-l40s-01'];
  for (const item of datacenter.stock().filter((s) => s.kind === 'server'))
    for (let i = 0; i < item.quantity; i++)
      datacenter.install({
        siteId: opened.site.id,
        stockId: item.id,
        name: names.shift(),
        crew: 'contractor',
        source
      });
  await fastForward(6 * DAY);
  const [first, second] = datacenter.nodes(opened.site.id);
  if (first)
    engine.compute.attach(first.id, {
      workId: 'bench',
      label: 'python train.py',
      gpuUtil: 0.94,
      vramGb: 560
    });
  if (second) datacenter.listForRent(second.id, 190, checkingId());
  await fastForward(3 * DAY);
  if (next) datacenter.open(next.id, { name: 'Second hall', source });
}

/** Things that go wrong, for the dev console: `__world.trouble.storm(machineId)`. */
const trouble = {
  storm: (machineId: string): void => {
    const machine = engine.compute.machine(machineId);
    if (!machine) return;
    const hazard = raiseHazard({
      kind: 'hurricane',
      title: 'Hurricane warning',
      detail: 'Utility power is lost across the region.',
      severity: 'extreme',
      regionId: machine.regionId,
      startsAt: clock.now(),
      endsAt: clock.now() + 9 * HOUR,
      source: 'simulated',
      machineIds: []
    });
    strike(hazard.id, [machineId], {
      reason: 'Data centre without power',
      durationMs: 6 * HOUR,
      status: 'offline',
      cause: 'power',
      delayMs: 0,
      damaged: false
    });
  },
  breakNode: failNode,
  suspend: (service: string): void => {
    const account = Object.values(accountsState.get().accounts).find((a) => a.service === service);
    if (account)
      restrictAccount(account.id, {
        kind: 'suspended',
        reason: 'Payment dispute under review',
        label: service
      });
  }
};

/** ?seed=pods a customer with machines · ?seed=sites an owner of hardware (slow: months pass) · nothing: a newcomer */
async function seed(): Promise<void> {
  Object.assign(devHandle, { engine, trouble });
  completeInstall('datacenter');
  const wanted = new URLSearchParams(location.search).get('seed');
  // World time is real time again after a reload, so the months a seed has skipped are skipped once more.
  const skipped = Number(sessionStorage.getItem('bench-compute-skipped'));
  if (skipped) clock.advance(skipped);
  if (!wanted || sessionStorage.getItem('bench-compute') === wanted) return;
  sessionStorage.setItem('bench-compute', wanted);
  if (wanted === 'pods') await pods();
  if (wanted === 'sites') await sites();
  sessionStorage.setItem('bench-compute-skipped', String(clock.now() - Date.now()));
}

const Page = (): React.JSX.Element => <Bench modules={[compute, google, others]} seed={seed} />;
export default Page;
