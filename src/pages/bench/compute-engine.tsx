import { useState } from 'react';
import cn from 'clsx';
import { clock, DAY, HOUR, MINUTE, useNow } from '@/kernel/clock';
import { fastForward } from '@/kernel/world';
import compute from '@/modules/compute/module';
import * as engine from '@/modules/compute/engine';
import { cloud, compute as machines, datacenter, mustSku, regionById } from '@/modules/compute/engine';
import { Bench } from '@/os/bench';
import { LineChart } from '@/ui/charts';
import { PayWith } from '@/ui/pay-with';
import { usd } from '@/world/money';
import type { CloudProvider, Machine, MachineStatus } from '@/contracts/compute';
import type { ModuleDef } from '@/contracts/module';
import type { PaySource } from '@/contracts/money';

const PROVIDERS: [CloudProvider, string][] = [
  ['spheron', 'Spheron'],
  ['runpod', 'RunPod'],
  ['vast', 'Vast.ai']
];
const TORCH = 'runpod/pytorch:2.8.0-py3.11-cuda12.8.1-cudnn-devel-ubuntu22.04';
const DOT: Record<MachineStatus, string> = {
  provisioning: 'bg-sky-400',
  starting: 'bg-sky-400',
  running: 'bg-emerald-400',
  degraded: 'bg-amber-400',
  stopped: 'bg-neutral-500',
  offline: 'bg-red-500',
  maintenance: 'bg-amber-400',
  terminated: 'bg-neutral-700'
};

const place = (id: string): string => regionById(id)?.city ?? id;
const gpuName = (m: { skuId: string; gpuCount: number }): string => `${m.gpuCount}x ${mustSku(m.skuId).name}`;

function Button({
  onClick,
  children,
  main,
  disabled
}: {
  onClick: () => void;
  children: React.ReactNode;
  main?: boolean;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'h-9 shrink-0 rounded-md px-3 text-[13px] font-medium disabled:opacity-40',
        main ? 'bg-sky-500 text-black' : 'bg-white/8 text-neutral-100 hover:bg-white/14'
      )}
    >
      {children}
    </button>
  );
}

function Section({
  title,
  aside,
  children
}: {
  title: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <section className='min-w-0 border-t border-white/10 px-4 py-4'>
      <header className='mb-3 flex items-center justify-between gap-3'>
        <h2 className='text-sm font-semibold'>{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

const Figure = ({ label, value }: { label: string; value: string }): React.JSX.Element => (
  <div className='min-w-0'>
    <dt className='truncate text-xs text-neutral-400'>{label}</dt>
    <dd className='truncate text-[15px] font-semibold tabular-nums'>{value}</dd>
  </div>
);

async function testKey(): Promise<string> {
  const pair = (await crypto.subtle.generateKey('Ed25519', true, ['sign'])) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const type = [...'ssh-ed25519'].map((c) => c.charCodeAt(0));
  const bytes = [0, 0, 0, type.length, ...type, 0, 0, 0, raw.length, ...raw];
  return `ssh-ed25519 ${btoa(String.fromCharCode(...bytes))} bench`;
}

function Credits({
  provider,
  say
}: {
  provider: CloudProvider;
  say: (text: string) => void;
}): React.JSX.Element {
  const credits = engine.useCredits(provider);
  const keys = engine.useSshKeys(provider);
  const [source, setSource] = useState<PaySource | null>(null);
  const [paying, setPaying] = useState(false);
  const add = (cents: number): void => {
    const paid = cloud.topUp(cents, source ?? undefined, provider);
    say(paid.ok ? `Receipt ${paid.payment.receiptNumber}: ${usd(cents)} added` : paid.message);
    if (paid.ok) setPaying(false);
  };
  const saveKey = async (): Promise<void> => {
    const added = cloud.addSshKey({ name: 'bench', publicKey: await testKey() }, provider);
    say(added.ok ? `Saved ${added.key.publicKey}` : added.message);
  };
  return (
    <Section
      title='Prepaid credits'
      aside={
        <div className='flex gap-2'>
          <Button onClick={() => void saveKey()}>{`SSH keys: ${keys.length}`}</Button>
          <Button main onClick={() => setPaying(!paying)}>
            Add credits
          </Button>
        </div>
      }
    >
      <dl className='grid grid-cols-3 gap-3'>
        <Figure label='Balance' value={`$${(credits.balanceCents / 100).toFixed(4)}`} />
        <Figure label='Per hour' value={`$${(credits.burnRateCents / 100).toFixed(3)}`} />
        <Figure
          label='Lasts until'
          value={
            credits.runsOutAt
              ? new Date(credits.runsOutAt).toLocaleString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit'
                })
              : 'nothing is billed'
          }
        />
      </dl>
      {paying && (
        <div className='mt-4 grid gap-3'>
          <PayWith value={source} onChange={setSource} autoSelect allowAccounts={false} />
          <div className='flex gap-2'>
            {[1500, 5000, 50000].map((cents) => (
              <Button key={cents} main={cents === 5000} disabled={!source} onClick={() => add(cents)}>
                {usd(cents)}
              </Button>
            ))}
          </div>
        </div>
      )}
    </Section>
  );
}

function Offers({
  provider,
  limit,
  say
}: {
  provider: CloudProvider;
  limit: number;
  say: (text: string) => void;
}): React.JSX.Element {
  const [skuId, setSkuId] = useState('h100-sxm');
  const { offers, loading } = engine.useOffers({ provider, skuId });
  const [busy, setBusy] = useState('');
  const rent = async (id: string): Promise<void> => {
    setBusy(id);
    const rented = await machines.rent(id, { name: '', image: TORCH, diskGb: 100, containerDiskGb: 40 });
    setBusy('');
    say(rented.ok ? `Deploying ${rented.machine.name}` : rented.message);
  };
  const shown = offers.slice(0, limit);
  return (
    <Section
      title='Market'
      aside={
        <select
          aria-label='GPU'
          value={skuId}
          onChange={(event) => setSkuId(event.target.value)}
          className='h-9 rounded-md bg-white/8 px-2 text-[13px]'
        >
          {machines.skus().map((sku) => (
            <option key={sku.id} value={sku.id} className='text-black'>
              {sku.name}
            </option>
          ))}
        </select>
      }
    >
      {!shown.length && (
        <p className='text-[13px] text-neutral-400'>
          {loading ? 'Asking for prices.' : 'This provider has none of these right now.'}
        </p>
      )}
      <ul className='divide-y divide-white/8'>
        {shown.map((offer) => (
          <li key={offer.id} className='flex items-center gap-3 py-2 text-[13px]'>
            <div className='min-w-0 grow'>
              <p className='truncate font-medium'>
                {gpuName(offer)} <span className='font-normal text-neutral-400'>{offer.tier}</span>
              </p>
              <p className='truncate text-xs text-neutral-400'>
                {offer.vm ? `${offer.vm.operatorName}, ${offer.vm.cluster}` : place(offer.regionId)}
                {`, ${offer.vcpus} vCPU, ${offer.ramGb} GB`}
              </p>
            </div>
            <div className='text-right tabular-nums'>
              <p className='font-semibold'>${(offer.hourlyCents / 100).toFixed(2)}/h</p>
              <p className={cn('text-xs', offer.live ? 'text-emerald-400' : 'text-neutral-400')}>
                {offer.live
                  ? 'live price'
                  : offer.priceAsOf
                    ? `price of ${new Date(offer.priceAsOf).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
                    : 'last known'}
              </p>
            </div>
            <Button disabled={!offer.available || !!busy} onClick={() => void rent(offer.id)}>
              {busy === offer.id ? 'Renting' : offer.available ? 'Rent' : 'Sold out'}
            </Button>
          </li>
        ))}
      </ul>
    </Section>
  );
}

const SPAN = 30 * MINUTE;

function MachineView({ id, say }: { id: string; say: (text: string) => void }): React.JSX.Element | null {
  const machine = engine.useMachine(id);
  const now = useNow(3000);
  const util = engine.useSeries(id, 'gpu', SPAN, 90);
  const power = engine.useSeries(id, 'power', SPAN, 90);
  const temperature = engine.useSeries(id, 'temperature', SPAN, 90);
  const logs = engine.useMachineLogs(id).slice(-9);
  const [load, setLoad] = useState('90');
  if (!machine || machine.status === 'terminated') return null;
  const up = machine.status === 'running' || machine.status === 'degraded';
  const sku = mustSku(machine.skuId);
  const attach = (): void => {
    machines.detach(id, 'bench');
    const result = machines.attach(id, {
      workId: 'bench',
      label: 'test load',
      gpuUtil: Number(load) / 100,
      vramGb: (sku.vramGb * machine.gpuCount * Number(load)) / 100
    });
    say(result.ok ? `Test load of ${load}% attached` : result.error);
  };
  const act = async (result: Promise<{ ok: boolean; message?: string }>): Promise<void> => {
    const { ok, message } = await result;
    if (!ok) say(message ?? 'Not possible');
  };
  return (
    <>
      <Section
        title={machine.name}
        aside={
          <span className='text-xs text-neutral-400'>
            {machine.status}
            {machine.statusReason ? `: ${machine.statusReason}` : ''}
          </span>
        }
      >
        <p className='mb-3 truncate font-mono text-xs text-neutral-300'>
          {`ssh ${machine.ssh.user}@${machine.ssh.host}${machine.ssh.port === 22 ? '' : ` -p ${machine.ssh.port}`}`}
        </p>
        <div className='flex flex-wrap gap-2'>
          {up ? (
            <Button onClick={() => machines.stop(id)} disabled={machine.vm && !machine.vm.canStop}>
              Stop
            </Button>
          ) : (
            <Button onClick={() => void act(machines.start(id))} disabled={machine.status !== 'stopped'}>
              Start
            </Button>
          )}
          <Button
            onClick={() => {
              const { now: allowed, at } = cloud.canTerminate(id);
              machines.terminate(id);
              say(
                allowed
                  ? `${machine.name} was terminated`
                  : `Terminates ${at ? `at ${new Date(at).toLocaleTimeString('en-US')}` : 'later'}, once the minimum runtime is met`
              );
            }}
          >
            {machine.kind === 'owned' ? 'Take out' : 'Terminate'}
          </Button>
          <select
            aria-label='Test load'
            value={load}
            onChange={(event) => setLoad(event.target.value)}
            className='h-9 rounded-md bg-white/8 px-2 text-[13px]'
          >
            {['30', '60', '90', '130'].map((value) => (
              <option key={value} value={value} className='text-black'>
                {value}% load
              </option>
            ))}
          </select>
          <Button main onClick={attach} disabled={!up}>
            Attach
          </Button>
          <Button onClick={() => machines.detach(id, 'bench')} disabled={!machine.load.length}>
            Detach
          </Button>
        </div>
      </Section>
      <Section title='Last 30 minutes'>
        <LineChart
          height={170}
          label='GPU utilisation and temperature'
          yDomain={[0, 100]}
          xDomain={[now - SPAN, now]}
          series={[
            { name: 'GPU %', color: '#38bdf8', points: util },
            { name: 'Temperature °C', color: '#fb923c', points: temperature }
          ]}
        />
        <LineChart
          className='mt-3'
          height={120}
          area
          label='Power'
          xDomain={[now - SPAN, now]}
          series={[{ name: 'Power W', color: '#a3e635', points: power }]}
          legend
        />
      </Section>
      <Section title='nvidia-smi'>
        <pre className='overflow-x-auto text-[clamp(6.5px,1.65cqw,11px)] leading-[1.35] text-neutral-200'>
          {up ? machines.nvidiaSmi(id) : `The machine is ${machine.status}.`}
        </pre>
      </Section>
      <Section title='Log'>
        <pre className='overflow-x-auto text-[11px] leading-5 text-neutral-300'>
          {logs.map((line) => `${new Date(line.at).toISOString().slice(11, 19)}  ${line.text}`).join('\n') ||
            'No output yet.'}
        </pre>
      </Section>
    </>
  );
}

function Site({ say }: { say: (text: string) => void }): React.JSX.Element {
  const [site] = engine.useSites();
  const climate = engine.useClimate(site?.id);
  const bill = engine.useRunningBill(site?.id);
  const stock = engine.useStock();
  const orders = engine.useHardwareOrders();
  const quotes = engine.useQuotes();
  const work = engine.useWorkOrders({ open: true });
  const [source, setSource] = useState<PaySource | null>(null);
  const [planId, setPlanId] = useState('dallas:cabinet');
  const plans = [...datacenter.plans('home'), ...datacenter.plans('dallas'), ...datacenter.plans('reno')];
  const plan = plans.find(({ id }) => id === planId) ?? plans[0];
  if (!site || site.status === 'closed')
    return (
      <Section title='Open a site'>
        <div className='grid gap-3'>
          <select
            aria-label='Plan'
            value={plan?.id}
            onChange={(event) => setPlanId(event.target.value)}
            className='h-10 w-full rounded-md bg-white/8 px-2 text-[13px]'
          >
            {plans.map((item) => (
              <option key={item.id} value={item.id} className='text-black'>
                {`${item.name}, ${item.powerKw} kW`}
              </option>
            ))}
          </select>
          {plan && (
            <dl className='grid grid-cols-3 gap-3'>
              <Figure label='Now' value={usd(plan.upfrontCents)} />
              <Figure label='Per month' value={usd(plan.monthlyCents)} />
              <Figure label='Ready in' value={`${plan.leadDays} days`} />
            </dl>
          )}
          <PayWith value={source} onChange={setSource} autoSelect />
          <Button
            main
            disabled={!source || !plan}
            onClick={() => {
              const opened = datacenter.open(plan.id, { source: source as PaySource });
              say(opened.ok ? `${opened.site.name} is on the way` : opened.message);
            }}
          >
            Sign
          </Button>
        </div>
      </Section>
    );
  const quote = quotes.find((q) => !orders.some((o) => o.quoteId === q.id));
  return (
    <>
      <Section
        title={site.name}
        aside={<span className='text-xs text-neutral-400'>{`${site.status}, ${place(site.regionId)}`}</span>}
      >
        <dl className='grid grid-cols-3 gap-3'>
          <Figure label='IT load' value={`${(climate?.itKw ?? 0).toFixed(1)} of ${site.powerKw} kW`} />
          <Figure label='PUE' value={(climate?.pue ?? site.pue).toFixed(2)} />
          <Figure label='Inlet' value={`${(climate?.inletC ?? 0).toFixed(1)} °C`} />
          <Figure label='Outside' value={`${(climate?.outsideC ?? 0).toFixed(1)} °C`} />
          <Figure label='Bill so far' value={usd(bill?.totalCents ?? 0)} />
          <Figure label='Per kWh' value={`${site.kwhCents.toFixed(1)} ct`} />
        </dl>
      </Section>
      <Section title='Hardware'>
        <div className='flex flex-wrap gap-2'>
          <Button
            onClick={() => {
              const asked = datacenter.requestQuote({
                siteId: site.id,
                items: [{ modelId: 'ws-4090x4', quantity: 1 }]
              });
              say(`Quote for ${usd(asked.totalCents)} requested, answered on the next working day`);
            }}
          >
            Quote for a 4x 4090 server
          </Button>
          {quote && (
            <Button
              main
              onClick={() => {
                if (!site.payWith) return say('The site has no payment method');
                const ordered = datacenter.order(quote.id, site.payWith);
                say(ordered.ok ? 'Ordered' : ordered.message);
              }}
            >
              {`Order for ${usd(quote.totalCents)}`}
            </Button>
          )}
          {stock.map((item) => (
            <Button
              key={item.id}
              main
              onClick={() => {
                const crew = datacenter.crews(site.id).find((c) => c.available);
                const result = datacenter.install({
                  siteId: site.id,
                  stockId: item.id,
                  crew: crew?.crew ?? 'self'
                });
                say(result.ok ? `${crew?.label ?? 'You'} will rack it` : result.message);
              }}
            >
              {`Install ${datacenter.catalogue().find((model) => model.id === item.modelId)?.name ?? 'server'}`}
            </Button>
          ))}
        </div>
        <ul className='mt-3 grid gap-1 text-[13px] text-neutral-300'>
          {orders.map((order) => (
            <li key={order.id}>{`Order ${order.number}: ${order.status}`}</li>
          ))}
          {work.map((job) => (
            <li key={job.id}>{`${job.title}: ${job.status}`}</li>
          ))}
        </ul>
      </Section>
    </>
  );
}

function Hazards(): React.JSX.Element {
  const hazards = engine.useHazards({ active: true }).slice(0, 5);
  return (
    <Section title='Hazards where something of yours runs'>
      {hazards.length ? (
        <ul className='grid gap-2 text-[13px]'>
          {hazards.map((h) => (
            <li key={h.id}>
              <p className='font-medium'>
                {h.title} <span className='font-normal text-neutral-400'>{`${h.severity}, ${h.source}`}</span>
              </p>
              <p className='line-clamp-2 text-xs text-neutral-400'>{h.detail}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className='text-[13px] text-neutral-400'>None right now.</p>
      )}
    </Section>
  );
}

function Workbench(): React.JSX.Element {
  const [tab, setTab] = useState<CloudProvider | 'site'>('spheron');
  const [picked, setPicked] = useState<string>();
  const [message, setMessage] = useState('');
  const now = useNow(1000);
  const all = engine.useMachines();
  const mine = (m: Machine): boolean => (tab === 'site' ? m.kind === 'owned' : m.provider === tab);
  const list = all.filter(mine);
  const selected = list.find((m) => m.id === picked) ?? list[0];
  return (
    <div className='@container h-full overflow-y-auto bg-[#0c0f14] text-neutral-100 [color-scheme:dark]'>
      <header className='flex items-center gap-2 px-4 pt-4 pb-3'>
        <div className='min-w-0 grow'>
          <h1 className='text-lg font-semibold'>Compute engine</h1>
          <p className='text-xs text-neutral-400 tabular-nums'>
            {new Date(now).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'medium' })}
          </p>
        </div>
        <Button onClick={() => void fastForward(HOUR)}>+1 h</Button>
        <Button onClick={() => void fastForward(DAY)}>+1 day</Button>
      </header>
      <nav className='flex gap-1 px-4 pb-3'>
        {[...PROVIDERS, ['site', 'Own site'] as const].map(([id, label]) => (
          <button
            key={id}
            type='button'
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              'h-9 rounded-md px-3 text-[13px] font-medium',
              tab === id ? 'bg-white text-black' : 'text-neutral-300'
            )}
          >
            {label}
          </button>
        ))}
      </nav>
      {message && (
        <p role='status' className='bg-sky-500/15 px-4 py-2 text-[13px] break-words text-sky-200'>
          {message}
        </p>
      )}
      <div className='@4xl:grid @4xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] @4xl:divide-x @4xl:divide-white/10'>
        <div className='min-w-0'>
          {tab === 'site' ? (
            <Site say={setMessage} />
          ) : (
            <Credits key={`c${tab}`} provider={tab} say={setMessage} />
          )}
          {list.length > 0 && (
            <Section title='Machines'>
              <ul className='grid gap-1'>
                {list.map((m) => (
                  <li key={m.id}>
                    <button
                      type='button'
                      onClick={() => setPicked(m.id)}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-md px-2 py-2 text-left text-[13px]',
                        m.id === selected?.id && 'bg-white/8'
                      )}
                    >
                      <span className={cn('size-2 shrink-0 rounded-full', DOT[m.status])} />
                      <span className='min-w-0 grow truncate'>{m.name}</span>
                      <span className='text-neutral-400'>{gpuName(m)}</span>
                      <span className='text-neutral-400'>{place(m.regionId)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {tab !== 'site' && (
            <Offers key={`o${tab}`} provider={tab} limit={list.length ? 6 : 12} say={setMessage} />
          )}
          <Hazards />
        </div>
        <div className='min-w-0'>
          {selected ? (
            <MachineView key={selected.id} id={selected.id} say={setMessage} />
          ) : (
            <p className='border-t border-white/10 px-4 py-6 text-[13px] text-neutral-400'>
              {tab === 'site'
                ? 'Installed servers show their telemetry here.'
                : 'Add credits and an SSH key, then rent a machine to see its telemetry here.'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

const bench: ModuleDef = {
  id: 'compute-bench',
  apps: [
    { id: 'compute-bench', name: 'Compute engine', brand: 'nvidia', component: Workbench, preinstalled: true }
  ]
};

const seed = (): void => void Object.assign(window, { __compute: { ...engine, clock } });

const modules = [bench, compute];
export default function Page(): React.JSX.Element {
  return <Bench modules={modules} seed={seed} />;
}
