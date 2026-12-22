import { useState } from 'react';
import cn from 'clsx';
import { Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { DAY, HOUR, MINUTE, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { LineChart } from '@/ui/charts';
import { compact, count, duration } from '@/ui/format';
import { useTraffic } from '../../../engine';
import { challengeFor, changeFirewall } from '../engine/firewall';
import { vercel } from '../engine/state';
import { weigh } from '../engine/usage';
import { Button, Field, IconButton, Input, Select } from '../kit/controls';
import { Card, Modal, PageTitle, Pill, Setting } from '../kit/surface';
import type { HostingProject } from '@/contracts/web';
import type { RateLimit } from '../engine/state';

const RANGES = [
  { value: '1', label: 'Past Hour', ms: HOUR, buckets: 1 },
  { value: '24', label: 'Past 24 Hours', ms: DAY, buckets: 24 },
  { value: '168', label: 'Past 7 Days', ms: 7 * DAY, buckets: 28 }
] as const;
const LASTS = [
  { value: '1', label: '1 hour' },
  { value: '6', label: '6 hours' },
  { value: '24', label: '24 hours' }
] as const;
const WINDOWS = [
  { value: '10', label: '10 seconds' },
  { value: '60', label: '60 seconds' },
  { value: '600', label: '10 minutes' }
] as const;

const windowName = (seconds: number): string =>
  WINDOWS.find(({ value }) => Number(value) === seconds)?.label ?? `${seconds} seconds`;

function Traffic({ project }: { project: HostingProject }): React.JSX.Element {
  const [range, setRange] = useState<(typeof RANGES)[number]['value']>('24');
  const { ms, buckets } = RANGES.find(({ value }) => value === range)!;
  const { series, totals } = useTraffic(project.id, ms, buckets);
  const allowed = weigh(project, totals).requests;
  const denied = totals.denied ?? 0;
  const lines = [
    {
      name: 'Allowed',
      color: 'var(--chart-1)',
      all: allowed,
      get: (i: number) => weigh(project, series[i]).requests
    },
    { name: 'Denied', color: 'var(--red)', all: denied, get: (i: number) => series[i].denied ?? 0 }
  ];
  return (
    <Card className='mt-6 overflow-hidden'>
      <header className='flex flex-wrap items-center gap-x-8 gap-y-4 border-b border-(--edge) p-5'>
        {lines.map(({ name, color, all }) => (
          <div key={name}>
            <p className='flex items-center gap-2 text-[13px] text-(--muted)'>
              <span className='size-2 rounded-full' style={{ background: color }} />
              {name}
            </p>
            <p className='mt-1 text-2xl font-semibold tracking-[-0.03em] tabular-nums'>{count(all)}</p>
          </div>
        ))}
        <Select
          label='Time'
          value={range}
          onChange={setRange}
          options={[...RANGES]}
          className='ml-auto min-w-36'
        />
      </header>
      <div className='p-3 @3xl:p-5'>
        {allowed + denied > 0 && buckets > 1 ? (
          <LineChart
            label='Requests'
            height={240}
            legend={false}
            yZero
            xType='time'
            series={lines.map(({ name, color, get }) => ({
              name,
              color,
              points: series.map(({ at }, i) => ({ x: at, y: get(i) }))
            }))}
            formatX={(x) =>
              new Date(x).toLocaleString(
                'en-US',
                ms <= DAY ? { hour: 'numeric' } : { month: 'short', day: 'numeric' }
              )
            }
            formatY={compact}
          />
        ) : (
          <p className='py-14 text-center text-(--muted)'>
            {allowed + denied > 0
              ? `${count(allowed + denied)} requests in the past hour.`
              : 'No requests in this time.'}
          </p>
        )}
      </div>
    </Card>
  );
}

function RuleDialog({
  rule,
  onSave,
  onClose
}: {
  rule?: RateLimit;
  onSave: (rule: RateLimit) => void;
  onClose: () => void;
}): React.JSX.Element {
  const [path, setPath] = useState(rule?.path ?? '/api');
  const [requests, setRequests] = useState(String(rule?.requests ?? 60));
  const [windowS, setWindow] = useState(String(rule?.windowS ?? 60));
  const [tried, setTried] = useState(false);
  const wrongPath = path.trim().startsWith('/') ? null : 'A path begins with a slash.';
  const amount = Number(requests);
  const wrongAmount =
    Number.isInteger(amount) && amount >= 1 && amount <= 100_000 ? null : 'Enter a number from 1 to 100,000.';
  return (
    <Modal
      open
      onClose={onClose}
      title={rule ? 'Edit Rule' : 'New Rate Limit Rule'}
      text='Counts the requests of each IP address. Whoever sends more gets a 429 until the window is over.'
      action='Save Rule'
      onAction={() => {
        setTried(true);
        if (!wrongPath && !wrongAmount)
          onSave({ path: path.trim(), requests: amount, windowS: Number(windowS) });
      }}
    >
      <div className='grid gap-5'>
        <Field label='If Request Path starts with' error={tried ? wrongPath : null}>
          {(props) => (
            <Input {...props} mono value={path} maxLength={200} onChange={(e) => setPath(e.target.value)} />
          )}
        </Field>
        <div className='grid grid-cols-2 gap-4'>
          <Field label='Request limit' error={tried ? wrongAmount : null}>
            {(props) => (
              <Input
                {...props}
                inputMode='numeric'
                value={requests}
                onChange={(e) => setRequests(e.target.value)}
              />
            )}
          </Field>
          <Field label='Time window'>
            {() => (
              <Select
                label='Time window'
                value={windowS}
                onChange={setWindow}
                options={WINDOWS.map(({ value, label }) => ({ value: value as string, label }))}
              />
            )}
          </Field>
        </div>
      </div>
    </Modal>
  );
}

export function FirewallPage({ project }: { project: HostingProject }): React.JSX.Element {
  const now = useNow(10_000);
  const { rules } = vercel.use((s) => ({ rules: s.firewall[project.id] }));
  const [lasts, setLasts] = useState<(typeof LASTS)[number]['value']>('1');
  const [asked, setAsked] = useState(false);
  const [editing, setEditing] = useState(false);
  const until = rules?.challengeUntil ?? 0;
  const challenging = until > now;
  const limit = rules?.limit;
  return (
    <>
      <PageTitle title='Firewall' text='Protects this project from attacks and unwanted traffic.' />
      <Traffic project={project} />
      <div className='mt-6 grid gap-6'>
        <Card className='flex flex-wrap items-center gap-4 p-5'>
          <ShieldCheck size={20} className='shrink-0 text-(--green-ink)' />
          <div className='min-w-0 flex-1 basis-56'>
            <h2 className='font-medium'>DDoS Mitigation</h2>
            <p className='mt-1 leading-6 text-(--muted)'>
              Vercel blocks most of the traffic of a flood by itself. What gets through counts towards your
              usage.
            </p>
          </div>
          <Pill tone='blue'>Active</Pill>
        </Card>
        <Setting
          title='Attack Challenge Mode'
          text='Every visitor passes a security check before the site loads. Browsers get through after some seconds; scripts, bots and calls to your API from elsewhere do not.'
          note={
            challenging ? (
              <span className='text-(--amber-ink)'>
                On for another {duration(Math.max(MINUTE, until - now))}.
              </span>
            ) : (
              'Turn it on only while the site is under attack.'
            )
          }
          action={
            challenging ? (
              <Button
                look='secondary'
                onClick={() => {
                  challengeFor(project.id, 0);
                  toast('Attack Challenge Mode is off');
                }}
              >
                Disable
              </Button>
            ) : (
              <Button look='secondary' onClick={() => setAsked(true)}>
                Enable
              </Button>
            )
          }
        />
        <Setting
          title='Rate Limiting'
          text='Limit how often one IP address may ask for a path. One rule is part of every plan.'
          note={
            limit
              ? 'Changes take effect right away.'
              : 'Protects forms, logins and functions that cost money.'
          }
          action={
            !limit && (
              <Button icon={<Plus size={16} />} onClick={() => setEditing(true)}>
                Add Rule
              </Button>
            )
          }
        >
          {limit && (
            <div className='flex items-center gap-3 rounded-lg px-4 py-3 shadow-[0_0_0_1px_var(--edge)]'>
              <button
                type='button'
                className={cn('min-w-0 flex-1 text-left')}
                onClick={() => setEditing(true)}
              >
                <span className='block truncate font-[family-name:var(--mono)] text-[13px]'>
                  {limit.path}
                </span>
                <span className='text-(--muted)'>
                  {count(limit.requests)} requests per {windowName(limit.windowS)}, then 429
                </span>
              </button>
              <IconButton
                label='Delete rule'
                onClick={() => {
                  changeFirewall(project.id, { limit: undefined });
                  toast('Rule deleted');
                }}
              >
                <Trash2 size={16} />
              </IconButton>
            </div>
          )}
        </Setting>
      </div>
      <Modal
        open={asked}
        onClose={() => setAsked(false)}
        title='Enable Attack Challenge Mode'
        text='Known search engines still get through. Webhooks and other automated callers of this project are blocked while it is on.'
        action='Enable'
        look='warning'
        onAction={() => {
          challengeFor(project.id, Number(lasts) * HOUR);
          setAsked(false);
          toast('Attack Challenge Mode is on');
        }}
      >
        <Field label='Turn off automatically after'>
          {() => (
            <Select
              label='Turn off automatically after'
              value={lasts}
              onChange={setLasts}
              options={[...LASTS]}
              className='w-full'
            />
          )}
        </Field>
      </Modal>
      {editing && (
        <RuleDialog
          rule={limit}
          onClose={() => setEditing(false)}
          onSave={(rule) => {
            changeFirewall(project.id, { limit: rule });
            setEditing(false);
            toast('Rule published');
          }}
        />
      )}
    </>
  );
}
