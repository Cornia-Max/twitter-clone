import { useState } from 'react';
import cn from 'clsx';
import { Fan, Fuel, PlugZap, Server, Sun, Zap } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { dateTime } from '../../shared/labels';
import { Badge, Button, Cell, Empty, Field, Input, Meter, Note, Panel, Table } from '../kit';
import { plants } from '../../../engine/datacenter/plant';
import { kw } from '../logic';
import { Facts, numberOf, useRun } from './parts';
import { local } from './use';
import type { PowerChain, PowerStage, Site } from '@/contracts/compute';

const STATE: Record<PowerStage['state'], string> = {
  ok: '#73bf69',
  high: '#ff9830',
  over: '#f2495c',
  off: '#6e7079'
};
const SOURCE: Record<PowerChain['source'], [string, string]> = {
  grid: ['On the grid', '#73bf69'],
  generators: ['On generators', '#b877d9'],
  batteries: ['On batteries', '#ff9830'],
  none: ['No power', '#f2495c']
};
const BECAUSE: Record<NonNullable<PowerChain['because']>, string> = {
  heat: 'the room is too warm',
  cap: 'you set a limit',
  curtailment: 'the utility asked for less',
  contract: 'the connection allows no more'
};

function Node({
  x,
  y,
  icon: Icon,
  stage,
  title,
  note,
  wide = 150
}: {
  x: number;
  y: number;
  icon: typeof Zap;
  stage?: PowerStage;
  title: string;
  note?: string;
  wide?: number;
}): React.JSX.Element {
  const colour = stage ? STATE[stage.state] : '#9fa0ab';
  const share = stage?.limit ? Math.min(1, stage.load / stage.limit) : 0;
  return (
    <g transform={`translate(${x} ${y})`}>
      <title>{`${title}${stage ? `: ${Math.round(stage.load)} of ${Math.round(stage.limit)} ${stage.unit}` : ''}`}</title>
      <rect width={wide} height={58} rx={2} fill='#1d2025' stroke={colour} strokeOpacity={0.7} />
      <Icon x={9} y={9} width={15} height={15} color={colour} />
      <text x={30} y={21} fontSize={12} fill='#e6e6f0'>
        {title}
      </text>
      <text x={9} y={39} fontSize={11.5} fill='#9fa0ab'>
        {stage
          ? `${Math.round(stage.load).toLocaleString('en-US')} / ${Math.round(stage.limit).toLocaleString('en-US')} ${stage.unit}`
          : note}
      </text>
      {stage && (
        <>
          <rect x={9} y={46} width={wide - 18} height={4} fill='#2c2f36' />
          <rect x={9} y={46} width={(wide - 18) * share} height={4} fill={colour} />
        </>
      )}
    </g>
  );
}

/** From the street to the racks: the single line an electrician reads. */
export function SingleLine({
  chain,
  plant
}: {
  chain: PowerChain;
  plant: NonNullable<Site['plant']>;
}): React.JSX.Element {
  const stage = (id: PowerStage['id']): PowerStage | undefined => chain.stages.find((s) => s.id === id);
  const grid = chain.source === 'grid';
  const live = chain.source !== 'none';
  const wire = (
    on: boolean
  ): { stroke: string; strokeWidth: number; fill: 'none'; className?: string; strokeDasharray?: string } => ({
    stroke: on ? '#73bf69' : '#4a4d55',
    strokeWidth: on ? 2 : 1.5,
    fill: 'none',
    strokeDasharray: on ? undefined : '4 4'
  });
  const transfer = (x: number, y: number): React.JSX.Element => (
    <g transform={`translate(${x} ${y})`}>
      <title>Transfer switch</title>
      <circle cx={20} cy={20} r={19} fill='#1d2025' stroke={live ? '#73bf69' : '#f2495c'} />
      <path d={grid ? 'M6 20H34' : 'M20 34V20H34'} stroke='#e6e6f0' strokeWidth={2} fill='none' />
    </g>
  );
  return (
    <>
      {/* On a phone the line runs from top to bottom, as on the drawing inside a switchboard's door. */}
      <svg
        viewBox='0 0 340 480'
        className='block w-full @2xl:hidden'
        role='img'
        aria-label='Single-line diagram of the power chain'
      >
        <path d='M80 60V84M80 144V168M80 228V248' {...wire(grid)} />
        <path d='M190 268H102' {...wire(chain.source === 'generators')} />
        <path d='M80 288V320' {...wire(live)} />
        <path d='M80 380V410' {...wire(live && !!stage('ups') && stage('ups')?.state !== 'off')} />
        <path d='M80 304H172V439H190' {...wire(live)} />
        {plant.solarKwp > 0 && <path d='M190 197H172V268' {...wire(chain.solarKw > 0)} />}
        {plant.battery.kwh > 0 && <path d='M190 349H157' {...wire(chain.source === 'batteries')} />}
        <Node x={5} y={2} icon={Zap} title={`Street, ${plant.feeder.kv} kV`} stage={stage('feeder')} />
        <Node x={5} y={85} icon={PlugZap} title='Meter' stage={stage('contract')} />
        <Node x={5} y={169} icon={PlugZap} title='Transformer' stage={stage('transformer')} />
        {transfer(60, 248)}
        <Node x={5} y={320} icon={Zap} title={`UPS ×${plant.ups.units}`} stage={stage('ups')} />
        <Node
          x={5}
          y={410}
          icon={Server}
          title={`Racks ×${chain.racks.length || 0}`}
          stage={stage('racks')}
          note={kw(chain.itKw + chain.tenantsKw)}
        />
        <Node
          x={190}
          y={410}
          icon={Fan}
          title={`Cooling ×${plant.cooling.units}`}
          stage={stage('cooling')}
          note={kw(chain.coolingKw)}
          wide={145}
        />
        {plant.generators.units > 0 && (
          <Node
            x={190}
            y={239}
            icon={Fuel}
            title={`Generators ×${plant.generators.units}`}
            stage={stage('generators')}
            note={`${plant.generators.litres.toLocaleString('en-US')} l of diesel`}
            wide={145}
          />
        )}
        {plant.solarKwp > 0 && (
          <Node
            x={190}
            y={168}
            icon={Sun}
            title='Solar'
            note={`${Math.round(chain.solarKw)} of ${plant.solarKwp} kWp`}
            wide={145}
          />
        )}
        {plant.battery.kwh > 0 && (
          <Node
            x={190}
            y={320}
            icon={Zap}
            title='Batteries'
            note={`${plant.battery.kwh.toLocaleString('en-US')} kWh`}
            wide={145}
          />
        )}
      </svg>
      <svg
        viewBox='0 0 960 268'
        className='hidden w-full @2xl:block'
        role='img'
        aria-label='Single-line diagram of the power chain'
      >
        <path d='M155 69H185M335 69H365M515 69H552M592 69H630' {...wire(grid)} />
        <path d='M440 209H572V89' {...wire(chain.source === 'generators')} />
        <path d='M572 89V140M572 140H800' {...wire(live)} />
        <path d='M780 69H810' {...wire(live && !!stage('ups') && stage('ups')?.state !== 'off')} />
        <path d='M800 140V180' {...wire(live)} />
        {plant.solarKwp > 0 && <path d='M190 209H215' {...wire(chain.solarKw > 0)} />}
        {plant.battery.kwh > 0 && <path d='M630 210H610V140' {...wire(chain.source === 'batteries')} />}
        <Node x={5} y={40} icon={Zap} title={`Street, ${plant.feeder.kv} kV`} stage={stage('feeder')} />
        <Node x={185} y={40} icon={PlugZap} title='Meter' stage={stage('contract')} />
        <Node x={365} y={40} icon={PlugZap} title='Transformer' stage={stage('transformer')} />
        {transfer(552, 49)}
        <text x={572} y={42} fontSize={11} fill='#9fa0ab' textAnchor='middle'>
          Transfer
        </text>
        <Node x={630} y={40} icon={Zap} title={`UPS ×${plant.ups.units}`} stage={stage('ups')} />
        <Node
          x={810}
          y={40}
          icon={Server}
          title={`Racks ×${chain.racks.length || 0}`}
          stage={stage('racks')}
          note={kw(chain.itKw + chain.tenantsKw)}
          wide={145}
        />
        <Node
          x={725}
          y={180}
          icon={Fan}
          title={`Cooling ×${plant.cooling.units}`}
          stage={stage('cooling')}
          note={kw(chain.coolingKw)}
        />
        {plant.generators.units > 0 && (
          <Node
            x={290}
            y={180}
            icon={Fuel}
            title={`Generators ×${plant.generators.units}`}
            stage={stage('generators')}
            note={`${plant.generators.litres.toLocaleString('en-US')} l of diesel`}
          />
        )}
        {plant.solarKwp > 0 && (
          <Node
            x={40}
            y={180}
            icon={Sun}
            title='Solar'
            note={`${Math.round(chain.solarKw)} of ${plant.solarKwp} kWp`}
          />
        )}
        {plant.battery.kwh > 0 && (
          <Node
            x={630}
            y={180}
            icon={Zap}
            title='Batteries'
            note={`${plant.battery.kwh.toLocaleString('en-US')} kWh`}
            wide={90}
          />
        )}
      </svg>
    </>
  );
}

/** Live power, heat and noise of a hall that belongs to the player. */
export function PlantPanels({ site }: { site: Site }): React.JSX.Element | null {
  const now = useNow(MINUTE / 2);
  // What trips, fails or comes back shows at once, not with the next measurement.
  plants.use((s) => s.state[site.id]);
  plants.use((s) => s.outages);
  const halls = tryService('halls');
  const chain = halls?.chain(site.id);
  const { run, problem } = useRun();
  const [cap, setCap] = useState(String(site.plant?.capKw ?? ''));
  const { plant } = site;
  if (!halls || !chain || !plant) return null;
  const outage = halls.outageOf(plant.feeder.id);
  const cut = halls.outageOf(`meter:${site.id}`);
  const meter = halls.meter(site.id);
  const events = halls.events(site.id).slice(-12).reverse();
  const reset = (what: 'ups' | 'main' | number): void => {
    const done = halls.reset(site.id, what);
    run(
      done.ok ? { ok: true } : { ok: false, message: done.message ?? 'It does not stay in.' },
      'Breaker is in'
    );
  };
  const [word, colour] = SOURCE[chain.source];
  const tripped = chain.racks.filter((r) => r.trippedAt);
  const main = chain.stages.find((s) => s.id === 'transformer')?.state === 'off' && chain.source === 'grid';
  const ups = chain.stages.find((s) => s.id === 'ups')?.state === 'off';
  return (
    <>
      {outage && now < outage.until && (
        <Note tone='error'>
          {plant.feeder.name} is down: {outage.cause}. {plant.feeder.homes.toLocaleString('en-US')} homes are
          dark too. Expected back {dateTime(outage.until)}.
        </Note>
      )}
      {cut && (
        <Note tone='error'>
          Your meter is {cut.cause}. The neighbours have power. Expected back {dateTime(cut.until)}.
        </Note>
      )}
      {chain.tripsAt && (
        <Note tone='error'>
          Overloaded. A breaker opens around {dateTime(chain.tripsAt)} unless the load falls.
        </Note>
      )}
      {chain.speed < 0.995 && chain.because && (
        <Note tone='warning'>
          Servers run at {Math.round(chain.speed * 100)}% of their speed: {BECAUSE[chain.because]}.
        </Note>
      )}
      {plant.curtail && now < plant.curtail.until && (
        <Note tone='warning'>
          {plant.curtail.by} limits this building to {kw(plant.curtail.kw)} until{' '}
          {dateTime(plant.curtail.until)}.
        </Note>
      )}
      {problem}
      <Panel title='Power chain' actions={<Badge colour={colour}>{word}</Badge>}>
        <SingleLine chain={chain} plant={plant} />
        {(main || ups || tripped.length > 0) && (
          <div className='mt-3 flex flex-wrap items-center gap-2 border-t border-[#25272d] pt-3 text-[13px]'>
            <span className='text-[#ff7383]'>Breakers open:</span>
            {main && (
              <Button small onClick={() => reset('main')}>
                Close main breaker
              </Button>
            )}
            {ups && (
              <Button small onClick={() => reset('ups')}>
                Close UPS output
              </Button>
            )}
            {tripped.map((r) => (
              <Button small key={r.rack} onClick={() => reset(r.rack)}>
                Rack {r.rack}
              </Button>
            ))}
          </div>
        )}
      </Panel>
      <div className='grid grid-cols-1 gap-2 @3xl:grid-cols-3'>
        <Panel title={`The street: ${plant.feeder.name}`}>
          <Facts
            rows={[
              ['Homes on the line', plant.feeder.homes.toLocaleString('en-US')],
              ['Everybody else now', kw(chain.street.othersKw)],
              ['Line in use', `${Math.round(chain.street.share * 100)}%`],
              [
                'Voltage at the end',
                <span
                  key='v'
                  className={
                    chain.street.voltage < 0.95
                      ? 'text-[#f2495c]'
                      : chain.street.voltage < 0.97
                        ? 'text-[#ff9830]'
                        : undefined
                  }
                >
                  {(chain.street.voltage * 100).toFixed(1)}%
                </span>
              ],
              ['Substation', `${plant.feeder.substation.name}, ${plant.feeder.substation.km.toFixed(1)} km`]
            ]}
          />
          <div className='mt-2'>
            <Meter share={chain.street.share} label='Line in use' />
          </div>
        </Panel>
        <Panel title='Noise at night'>
          <NoiseScale {...chain.noise} homesM={plant.acoustics.homesM} />
        </Panel>
        <Panel title='Your own limit'>
          <form
            className='grid grid-cols-1 gap-2'
            onSubmit={(event) => {
              event.preventDefault();
              const value = numberOf(cap);
              halls.setCap(site.id, value || undefined);
              run({ ok: true }, value ? `Servers slow down above ${kw(value)}` : 'No limit any more');
            }}
          >
            <Field
              label='Most kilowatts at the meter'
              hint='Servers are slowed down to stay below it. Lowers the demand charge and keeps breakers in.'
            >
              <Input
                inputMode='numeric'
                value={cap}
                placeholder='No limit'
                onChange={(e) => setCap(e.target.value)}
              />
            </Field>
            <Button type='submit' small className='justify-self-start'>
              Set
            </Button>
          </form>
        </Panel>
      </div>
      <div className='grid grid-cols-1 items-start gap-2 @4xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]'>
        <Panel title='Electricity this month'>
          {meter ? (
            <Facts
              rows={[
                ['Highest demand', kw(meter.peakKw)],
                ['Used', `${Math.round(meter.kwh).toLocaleString('en-US')} kWh`],
                ...meter.lines.map((l): [string, string] => [
                  l.label,
                  local(l.amount, plant.tariff.currency)
                ]),
                [
                  'So far',
                  <b key='s'>
                    {local(
                      meter.lines.reduce((sum, l) => sum + l.amount, 0),
                      plant.tariff.currency
                    )}
                  </b>
                ]
              ]}
            />
          ) : (
            <Empty>The meter has not turned yet.</Empty>
          )}
          <p className='mt-2 text-xs text-[#8e8f9a]'>
            {plant.tariff.name}.{' '}
            {plant.tariff.source === 'estimate' ? 'Estimated prices.' : `Prices: ${plant.tariff.source}`}
          </p>
        </Panel>
        <Panel title='Events' flush>
          {events.length ? (
            <Table head={['Time', 'What happened']}>
              {events.map((e) => (
                <tr key={`${e.at}${e.kind}`}>
                  <Cell>{dateTime(e.at)}</Cell>
                  <Cell className='whitespace-normal'>
                    <span
                      className={cn(
                        ['tripped', 'shutdown', 'dark'].includes(e.kind) && 'text-[#ff7383]',
                        ['throttled', 'sagging'].includes(e.kind) && 'text-[#ff9830]'
                      )}
                    >
                      {e.text[0].toUpperCase() + e.text.slice(1)}
                    </span>
                  </Cell>
                </tr>
              ))}
            </Table>
          ) : (
            <Empty>Nothing has tripped, throttled or gone dark.</Empty>
          )}
        </Panel>
      </div>
    </>
  );
}

/** Three marks on one scale: at the fence, at the next bedroom window, and what the town allows there. */
export function NoiseScale({
  boundaryDb,
  homesDb,
  limitDb,
  homesM
}: {
  boundaryDb: number;
  homesDb: number;
  limitDb: number;
  homesM: number;
}): React.JSX.Element {
  const from = 20;
  const to = 90;
  const at = (db: number): string => `${Math.min(100, Math.max(0, ((db - from) / (to - from)) * 100))}%`;
  const loud = homesDb > limitDb;
  return (
    <div className='text-[13px]'>
      <div
        className='relative mt-1 h-2 rounded-[1px] bg-linear-to-r from-[#2f5a34] via-[#7a5a1e] to-[#7a2230]'
        role='img'
        aria-label={`${homesDb.toFixed(0)} dB at the nearest homes, ${limitDb} dB allowed`}
      >
        <span className='absolute -top-1 h-4 w-0.5 bg-[#e6e6f0]' style={{ left: at(limitDb) }} />
        <span
          className='absolute -top-1 size-4 -translate-x-1/2 rounded-full border-2 border-[#181b1f]'
          style={{ left: at(homesDb), background: loud ? '#f2495c' : '#73bf69' }}
        />
        <span
          className='absolute top-0 size-2 -translate-x-1/2 rotate-45 bg-[#ccccdc]'
          style={{ left: at(boundaryDb) }}
        />
      </div>
      <div className='mt-3'>
        <Facts
          rows={[
            [
              `Nearest homes, ${Math.round(homesM)} m`,
              <span key='h' className={loud ? 'text-[#f2495c]' : 'text-[#73bf69]'}>
                {homesDb.toFixed(0)} dB(A)
              </span>
            ],
            ['Allowed there at night', `${limitDb} dB(A)`],
            ['At the property line', `${boundaryDb.toFixed(0)} dB(A)`]
          ]}
        />
      </div>
    </div>
  );
}
