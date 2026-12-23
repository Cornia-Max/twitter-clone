import { useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { toast } from '@/os/api';
import { MINUTE, SECOND, useNow } from '@/kernel/clock';
import { SimMark } from '@/ui/sim-mark';
import { computesNow, loadComputes, nameOf, perHour } from '../../engine/endpoints/hardware';
import { lookUpAs } from '../../engine/endpoints/kinds';
import { hurry, pause, remove, sleep, update, urlOf, wake } from '../../engine/endpoints/life';
import { endpoints } from '../../engine/endpoints/state';
import { benchAt } from '../../engine/endpoints/try';
import { canPay, dollars } from '../../engine/endpoints/wallet';
import { useMe } from '../../engine/me';
import { btn, Busy, Copy, Empty, line, Modal, mono, Notice, Time } from '../kit';
import { Code } from './code';
import { PayModal } from './credits';
import { blue, Go, pathOf, sheet, StageBadge, useGo } from './kit';
import { Playground } from './play';
import { asRecord, Hardware, Options, Section } from './setup';
import type { Done } from '../../engine/endpoints/life';
import type { Answerer } from '../../engine/endpoints/kinds';
import type { Endpoint } from '../../engine/endpoints/state';
import type { Draft } from './setup';

const TABS = [
  ['overview', 'Overview'],
  ['logs', 'Logs'],
  ['usage', 'Usage & Cost'],
  ['settings', 'Settings']
] as const;

export function Detail({ endpoint, tab }: { endpoint: Endpoint; tab: string }): React.JSX.Element {
  const me = useMe();
  const [busy, setBusy] = useState(false);
  const [paying, setPaying] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [model, setModel] = useState<Answerer | null>(null);
  const { stage, repository, head } = endpoint;

  useEffect(() => {
    let alive = true;
    void lookUpAs(repository, endpoint.payer).then(
      (found) => alive && setModel(found.ok ? found.model : null)
    );
    return () => {
      alive = false;
    };
  }, [repository, endpoint.payer, head]);

  const act = async (what: () => Done | Promise<Done>, said: string): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const done = await what();
    setBusy(false);
    if (done.ok) toast(said);
    else setProblem(done.error);
  };
  const resume = (): void => {
    if (!canPay(endpoint.payer)) return setPaying(true);
    void act(() => wake(endpoint.id, 'resume'), 'Endpoint is starting');
  };
  const starting = stage === 'pending' || stage === 'initializing';
  return (
    <main className='mx-auto w-full max-w-4xl flex-1 px-4 py-5 pb-20'>
      <Go to='/' className='text-sm text-gray-500 hover:underline'>
        {endpoint.owner}
      </Go>
      <div className='mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-2'>
        <h1 className='min-w-0 text-xl font-bold break-all'>{endpoint.name}</h1>
        <StageBadge stage={stage} />
        <span className='ml-auto flex gap-2'>
          {starting && endpoint.dueAt !== undefined && (
            <button type='button' className={cn(btn, 'text-sm')} onClick={() => hurry(endpoint.id)}>
              Speed up
            </button>
          )}
          {(stage === 'paused' || stage === 'scaledToZero' || stage === 'failed') && (
            <button type='button' disabled={busy} className={cn(blue, 'h-8 text-sm')} onClick={resume}>
              {stage === 'failed' ? 'Try again' : stage === 'paused' ? 'Resume' : 'Wake up'}
            </button>
          )}
          {(stage === 'running' || starting) && (
            <button
              type='button'
              disabled={busy}
              className={cn(btn, 'text-sm')}
              onClick={() => void act(() => pause(endpoint.id), 'Endpoint paused')}
            >
              Pause
            </button>
          )}
        </span>
      </div>
      <p className='mt-1 flex items-center gap-1.5 text-sm text-gray-500'>
        <Go
          to={`https://huggingface.co/${repository}`}
          className={cn(mono, 'truncate underline underline-offset-2')}
        >
          {repository}
        </Go>
        {endpoint.kind === 'played' && <SimMark provenance='simulated' />}
      </p>
      <nav className={cn('mt-4 mb-4 flex gap-5 overflow-x-auto border-b', line)}>
        {TABS.map(([id, label]) => (
          <Go
            key={id}
            to={pathOf(endpoint, id === 'overview' ? '' : id)}
            aria-current={id === tab ? 'page' : undefined}
            className={cn(
              '-mb-px shrink-0 border-b-2 pb-2 text-[.95rem]',
              id === tab ? 'border-black font-semibold dark:border-white' : 'border-transparent text-gray-500'
            )}
          >
            {label}
          </Go>
        ))}
      </nav>
      {problem && (
        <Notice tone='red' className='mb-4'>
          <span role='alert'>{problem}</span>
        </Notice>
      )}
      {endpoint.message && (stage === 'failed' || stage === 'paused') && (
        <Notice tone={stage === 'failed' ? 'red' : 'yellow'} className='mb-4 break-words'>
          {endpoint.message}
        </Notice>
      )}
      {tab === 'logs' ? (
        <Logs endpoint={endpoint} />
      ) : tab === 'usage' ? (
        <Usage endpoint={endpoint} />
      ) : tab === 'settings' ? (
        <Settings endpoint={endpoint} model={model} act={act} busy={busy} />
      ) : (
        <Overview endpoint={endpoint} model={model} />
      )}
      {me && (
        <PayModal
          username={endpoint.payer}
          open={paying}
          onClose={() => setPaying(false)}
          onDone={() => void act(() => wake(endpoint.id, 'resume'), 'Endpoint is starting')}
        />
      )}
    </main>
  );
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element => (
  <div className='flex justify-between gap-4 py-1.5 text-sm'>
    <dt className='shrink-0 text-gray-500'>{label}</dt>
    <dd className='min-w-0 text-right break-words'>{children}</dd>
  </div>
);
const ACCESS = { protected: 'Private', authenticated: 'HF Auth.', public: 'Public' };

function Overview({ endpoint, model }: { endpoint: Endpoint; model: Answerer | null }): React.JSX.Element {
  const { stage, compute } = endpoint;
  const bench = useMemo(() => benchAt(endpoint), [endpoint]);
  const url = urlOf(endpoint);
  return (
    <div className='grid gap-4 @4xl:grid-cols-[1fr_300px]'>
      <div className='min-w-0'>
        <section className={cn(sheet, 'mb-4 p-4')}>
          <h2 className='mb-2 font-semibold'>Endpoint URL</h2>
          <p
            className={cn(
              'flex items-center gap-2 rounded-lg border bg-gray-50 px-3 py-2 dark:bg-gray-900',
              line
            )}
          >
            <span className={cn(mono, 'min-w-0 flex-1 text-xs break-all')}>{url}</span>
            <Copy text={url} label='Copy the address' />
          </p>
        </section>
        <section className={cn(sheet, 'mb-4 p-4')}>
          <h2 className='mb-3 font-semibold'>Playground</h2>
          {stage !== 'running' ? (
            <p className='flex items-center gap-2 text-sm text-gray-500'>
              {(stage === 'pending' || stage === 'initializing') && <Busy />}
              {stage === 'pending'
                ? 'Waiting for a machine.'
                : stage === 'initializing'
                  ? endpoint.kind === 'computes'
                    ? 'The weights are being loaded on this device. The first time takes a minute.'
                    : 'The endpoint is starting.'
                  : stage === 'scaledToZero'
                    ? 'It sleeps and costs nothing. The next call wakes it up.'
                    : stage === 'failed'
                      ? 'It did not start. The log says why.'
                      : 'It is paused and costs nothing.'}
            </p>
          ) : model ? (
            <Playground id={endpoint.id} model={model} bench={bench} />
          ) : (
            <Busy />
          )}
        </section>
        {model && model.kind !== 'empty' && (
          <section className={cn(sheet, 'p-4')}>
            <h2 className='mb-3 font-semibold'>Call it from your code</h2>
            <Code model={model} url={url} />
          </section>
        )}
      </div>
      <dl className={cn(sheet, 'h-fit px-4 py-2.5')}>
        <Row label='Hardware'>{`${compute.architecture}, ${nameOf(compute)}`}</Row>
        <Row label='Region'>{`${compute.vendor.toUpperCase()} ${compute.region}`}</Row>
        <Row label='Price'>{`${perHour(compute.usdPerHour)} / h`}</Row>
        <Row label='Access'>{ACCESS[endpoint.access]}</Row>
        <Row label='Scale to zero'>
          {endpoint.scaleToZero ? `after ${endpoint.scaleToZero} min` : 'never'}
        </Row>
        <Row label='Task'>{endpoint.task}</Row>
        <Row label='Revision'>
          <span className={mono}>{endpoint.head.slice(0, 7)}</span>
        </Row>
        <Row label='Requests'>{endpoint.calls.toLocaleString('en-US')}</Row>
        <Row label='Cost so far'>{dollars(endpoint.micro)}</Row>
        <Row label='Created'>
          <Time at={endpoint.createdAt} /> by {endpoint.by}
        </Row>
      </dl>
    </div>
  );
}

const stamp = (at: number): string => new Date(at).toLocaleTimeString('en-US', { hour12: false });

function Logs({ endpoint }: { endpoint: Endpoint }): React.JSX.Element {
  const lines = endpoints.use((s) => s.logs[endpoint.id]) ?? [];
  const pane = useRef<HTMLPreElement>(null);
  const follow = useRef(true);
  useEffect(() => {
    if (follow.current) pane.current?.scrollTo(0, pane.current.scrollHeight);
  }, [lines.length]);
  return (
    <section className={cn(sheet, 'overflow-hidden')}>
      <div className={cn('flex items-center justify-between border-b px-4 py-2 text-sm text-gray-500', line)}>
        {`${lines.length} lines`}
        <Copy
          text={lines.map(({ at, text }) => `${new Date(at).toISOString()} ${text}`).join('\n')}
          label='Copy the log'
        />
      </div>
      <pre
        ref={pane}
        role='log'
        onScroll={({ currentTarget: el }) =>
          (follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40)
        }
        className={cn(
          mono,
          'h-[min(65vh,620px)] overflow-y-auto bg-[#0b0f19] p-3 text-[11px] leading-[1.55] break-words whitespace-pre-wrap text-gray-300'
        )}
      >
        {lines.map(({ at, text, by }, i) => (
          <span key={i} className='block'>
            <span className='text-gray-500'>{stamp(at)} </span>
            <span className={by === 'endpoint' ? 'text-sky-300' : undefined}>{text}</span>
          </span>
        ))}
      </pre>
    </section>
  );
}

const inTime = (ms: number): string => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);

function Usage({ endpoint }: { endpoint: Endpoint }): React.JSX.Element {
  const calls = endpoints.use((s) => s.calls[endpoint.id]) ?? [];
  const wallet = endpoints.use((s) => s.wallets[endpoint.payer.toLowerCase()]);
  const now = useNow(10 * SECOND);
  const minutes = Object.values(wallet?.usage ?? {})
    .flat()
    .filter(({ ref }) => ref === `endpoint:${endpoint.id}`)
    .reduce((sum, { units }) => sum + units, 0);
  const good = calls.filter(({ status }) => status < 400);
  const tile = (label: string, value: string): React.JSX.Element => (
    <div className={cn(sheet, 'px-4 py-3')}>
      <p className='text-xs text-gray-500'>{label}</p>
      <p className='mt-0.5 text-lg font-semibold'>{value}</p>
    </div>
  );
  return (
    <>
      <div className='mb-4 grid grid-cols-2 gap-3 @3xl:grid-cols-4'>
        {tile('Cost so far', dollars(endpoint.micro))}
        {tile('Minutes billed', minutes.toLocaleString('en-US'))}
        {tile('Requests', endpoint.calls.toLocaleString('en-US'))}
        {tile(
          'Average answer',
          good.length ? inTime(good.reduce((sum, { ms }) => sum + ms, 0) / good.length) : 'none yet'
        )}
      </div>
      <p className='mb-4 text-sm text-gray-500'>
        {`Every minute that has begun counts: ${perHour(endpoint.compute.usdPerHour)} an hour.`}
        {endpoint.from !== undefined &&
          ` Running for ${Math.max(1, Math.ceil((now - endpoint.from) / MINUTE))} min.`}
      </p>
      {calls.length ? (
        <ul className={cn(sheet, 'divide-y divide-gray-200 overflow-hidden dark:divide-gray-800')}>
          {calls.slice(0, 100).map((call) => (
            <li key={call.id} className='flex items-center gap-3 px-4 py-2 text-sm'>
              <span
                className={cn(
                  mono,
                  'w-9 shrink-0 font-semibold',
                  call.status < 400 ? 'text-green-600' : 'text-red-600'
                )}
              >
                {call.status}
              </span>
              <span className='min-w-0 flex-1'>
                <span className={cn(mono, 'block truncate text-xs')}>{`${call.method} ${call.path}`}</span>
                <span className='block truncate text-xs text-gray-500'>
                  {[
                    call.from,
                    call.who,
                    call.tokensOut !== undefined && `${call.tokensIn} in, ${call.tokensOut} out`
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <span className='shrink-0 text-right text-xs text-gray-500'>
                <span className='block'>{`${call.ms.toLocaleString('en-US')} ms`}</span>
                <Time at={call.at} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>Nobody has called it yet. Every request that is really made stands here.</Empty>
      )}
    </>
  );
}

function Settings({
  endpoint,
  model,
  act,
  busy
}: {
  endpoint: Endpoint;
  model: Answerer | null;
  act: (what: () => Done | Promise<Done>, said: string) => Promise<void>;
  busy: boolean;
}): React.JSX.Element {
  const go = useGo();
  const [computes, setComputes] = useState(computesNow);
  const [deleting, setDeleting] = useState(false);
  const [draft, setDraft] = useState<Draft>({
    ...endpoint,
    env: Object.entries(endpoint.env),
    secrets: Object.entries(endpoint.secrets)
  });
  useEffect(() => void loadComputes().then(setComputes), []);
  const save = (): Promise<void> =>
    act(
      () =>
        update(endpoint.id, {
          compute: draft.compute ?? endpoint.compute,
          access: draft.access,
          scaleToZero: draft.scaleToZero,
          image: draft.image,
          imageUrl: draft.imageUrl,
          args: draft.args,
          env: asRecord(draft.env),
          secrets: asRecord(draft.secrets)
        }),
      'Settings saved'
    );
  return (
    <>
      <Section title='Hardware Configuration'>
        <Hardware
          model={model}
          computes={computes}
          value={draft.compute}
          onChange={(compute) => setDraft({ ...draft, compute })}
        />
      </Section>
      <Options draft={draft} onChange={(patch) => setDraft({ ...draft, ...patch })} />
      <div className='mb-8 flex flex-wrap items-center gap-3'>
        <button type='button' disabled={busy} className={cn(blue, 'h-9')} onClick={() => void save()}>
          Update Endpoint
        </button>
        <span className='text-sm text-gray-500'>Another machine or other variables start a new replica.</span>
      </div>
      <Section title='Stop or delete'>
        <div className='flex flex-wrap gap-2'>
          {endpoint.stage === 'running' && (
            <button
              type='button'
              disabled={busy}
              className={btn}
              onClick={() => void act(() => sleep(endpoint.id), 'Scaled to zero')}
            >
              Scale to zero now
            </button>
          )}
          <button
            type='button'
            className={cn(btn, 'text-red-600! dark:text-red-400!')}
            onClick={() => setDeleting(true)}
          >
            Delete endpoint
          </button>
        </div>
      </Section>
      <Modal open={deleting} onClose={() => setDeleting(false)} title='Delete endpoint'>
        <p className='mb-4'>
          {`${endpoint.owner}/${endpoint.name} stops at once, and its address answers nobody any more. This cannot be undone. The model stays where it is.`}
        </p>
        <button
          type='button'
          className='h-10 w-full cursor-pointer rounded-lg bg-red-600 font-medium text-white hover:bg-red-700'
          onClick={() => {
            remove(endpoint.id);
            toast('Endpoint deleted');
            go('/');
          }}
        >
          Delete
        </button>
      </Modal>
    </>
  );
}
