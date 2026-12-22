import { RefreshCw } from 'lucide-react';
import { DAY } from '@/kernel/clock';
import { rate } from '../shared/labels';
import { VastMark } from './brand';
import { Button, Slider, Switch } from './kit';
import { NO_FILTER, stayText } from './market';
import { templateById, vastState } from './state';
import type { MarketFilter } from './market';

/** Days a machine has to stay listed; the knob moves through these. */
const STAYS = [0, 1, 2, 3, 5, 7, 14, 30, 60, 90, 180];

const Group = ({ title, children }: { title: string; children: React.ReactNode }): React.JSX.Element => (
  <section className='grid grid-cols-1 gap-3 border-t border-neutral-200 pt-3 first-of-type:border-0'>
    <h3 className='text-center text-[13px] font-bold'>{title}</h3>
    {children}
  </section>
);

function Check({
  label,
  on,
  onChange
}: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
}): React.JSX.Element {
  return (
    <label className='flex min-h-8 cursor-pointer items-center gap-3 text-[13px]'>
      <input
        type='checkbox'
        checked={on}
        onChange={(e) => onChange(e.target.checked)}
        className='size-3.5 accent-[#315fff]'
      />
      {label}
    </label>
  );
}

export function Filters({
  filter,
  set,
  refresh,
  go
}: {
  filter: MarketFilter;
  set: (patch: Partial<MarketFilter>) => void;
  refresh: () => void;
  go: (to: string) => void;
}): React.JSX.Element {
  const { templateId, mine, diskGb } = vastState.use((s) => s);
  const template = templateById(templateId, mine);
  const setDisk = (gb: number): void => vastState.set((s) => void (s.diskGb = gb));
  const stay = STAYS.findLastIndex((days) => days * DAY <= filter.minStayMs);
  return (
    <div className='grid grid-cols-1 gap-4'>
      {template ? (
        <div className='grid grid-cols-1 gap-3 rounded-lg border border-neutral-200 bg-white p-4'>
          <p className='flex flex-wrap gap-1.5 text-[11px]'>
            {template.tags.map((tag) => (
              <span key={tag} className='rounded-md bg-neutral-100 px-1.5 py-0.5'>
                {tag}
              </span>
            ))}
          </p>
          <div className='flex min-w-0 items-center gap-3'>
            <span className='grid size-10 shrink-0 place-items-center rounded-lg bg-black text-white'>
              <VastMark size={24} />
            </span>
            <div className='min-w-0'>
              <p className='truncate font-bold'>{template.name}</p>
              <p className='truncate text-xs text-neutral-500'>Image: {template.image}</p>
            </div>
          </div>
          <Button tone='primary' onClick={() => go('/templates/')}>
            Change Template
          </Button>
          <p className='text-xs text-neutral-600'>Disk Space (Container): {diskGb.toFixed(2)} GB</p>
        </div>
      ) : (
        <div className='grid min-h-[253px] content-center justify-items-center gap-3 rounded-lg border border-dashed border-neutral-300 p-4 @max-4xl:min-h-36'>
          <p className='text-sm'>No template selected</p>
          <Button tone='primary' onClick={() => go('/templates/')}>
            Select Template
          </Button>
        </div>
      )}
      <div className='flex items-center justify-between'>
        <h2 className='text-[13px] font-bold'>Filter Options</h2>
        <div className='flex gap-2.5'>
          <Button onClick={() => set({ ...NO_FILTER, tier: filter.tier })}>Reset</Button>
          <Button
            tone='rent'
            className='rounded-[2px]! px-2.5!'
            aria-label='Refresh offers'
            onClick={refresh}
          >
            <RefreshCw size={16} />
          </Button>
        </div>
      </div>
      <div className='flex h-[55px] items-center justify-between rounded-lg border border-neutral-200 bg-white px-3 text-[13.5px] font-bold'>
        Show Secure Cloud Only
        <Switch
          label='Secure cloud only'
          on={filter.secureOnly}
          onChange={(secureOnly) => set({ secureOnly })}
        />
      </div>
      <Group title='Disk Space'>
        <Slider
          from
          label='Container Size'
          min={8}
          max={1000}
          step={8}
          value={diskGb}
          onChange={setDisk}
          aside={
            <span className='flex h-[30px] w-[100px] items-center rounded border border-neutral-300 bg-white px-2.5'>
              <input
                type='number'
                aria-label='Container size in gigabytes'
                min={5}
                max={20_000}
                value={diskGb}
                onChange={(e) =>
                  Number(e.target.value) > 0 && setDisk(Math.min(20_000, Math.round(Number(e.target.value))))
                }
                className='w-full min-w-0 [appearance:textfield] bg-transparent text-sm text-neutral-900 outline-none [&::-webkit-inner-spin-button]:hidden'
              />
              <span className='text-[10px] text-neutral-500'>GB</span>
            </span>
          }
        />
      </Group>
      <Group title='Reliability'>
        <Slider
          from
          label='Host Reliability (Current)'
          text={`${(filter.minReliability * 100).toFixed(2)}%`}
          min={0.6}
          max={0.999}
          step={0.001}
          value={filter.minReliability}
          onChange={(minReliability) => set({ minReliability })}
        />
      </Group>
      <Group title='Duration'>
        <Slider
          from
          label='Max Instance Duration'
          text={filter.minStayMs ? stayText(filter.minStayMs) : 'Any'}
          min={0}
          max={STAYS.length - 1}
          value={stay}
          onChange={(i) => set({ minStayMs: STAYS[i] * DAY })}
        />
      </Group>
      <Group title='Machine Options'>
        <div>
          <Check
            label='Unverified Machines'
            on={filter.unverified}
            onChange={(unverified) => set({ unverified })}
          />
          <Check label='Static IP Address' on={filter.staticIp} onChange={(staticIp) => set({ staticIp })} />
          {(
            [
              ['Min Cuda Version', 'minCuda', 'EG: (11.4)'],
              ['Ubuntu Version', 'ubuntu', 'EG: (22.04)']
            ] as const
          ).map(([label, key, example]) => (
            <label key={key} className='mt-2 block w-40 text-xs'>
              {label}
              <input
                inputMode='decimal'
                placeholder={example}
                value={filter[key]}
                onChange={(e) => set({ [key]: e.target.value.replace(/[^\d.]/g, '').slice(0, 6) })}
                className='mt-0.5 h-7 w-full border-b border-neutral-500 bg-transparent text-[13px] outline-none placeholder:text-neutral-400 focus:border-[#315fff]'
              />
            </label>
          ))}
        </div>
      </Group>
      <Group title='Price'>
        <Slider
          label='$/Hour'
          text={filter.maxHourlyCents === null ? 'Any' : `up to ${rate(filter.maxHourlyCents)}`}
          min={10}
          max={3000}
          step={10}
          value={filter.maxHourlyCents ?? 3000}
          onChange={(cents) => set({ maxHourlyCents: cents >= 3000 ? null : cents })}
        />
      </Group>
      <Group title='GPU Resources'>
        <Slider
          from
          label='Per GPU RAM'
          text={filter.minVramGb ? `${filter.minVramGb} GB or more` : 'Any'}
          min={0}
          max={192}
          step={8}
          value={filter.minVramGb}
          onChange={(minVramGb) => set({ minVramGb })}
        />
      </Group>
      <Group title='Network'>
        <Slider
          from
          label='Inet Down'
          text={filter.minDownMbps ? `${filter.minDownMbps} Mbps or more` : 'Any'}
          min={0}
          max={5000}
          step={100}
          value={filter.minDownMbps}
          onChange={(minDownMbps) => set({ minDownMbps })}
        />
      </Group>
    </div>
  );
}
