import { useState } from 'react';
import cn from 'clsx';
import { brainAvailable } from '@/brain';
import { DAY, HOUR, useNow } from '@/kernel/clock';
import { pendingTasks } from '@/kernel/scheduler';
import { service } from '@/kernel/services';
import { fastForward } from '@/kernel/world';
import { runBeat } from '@/modules/agency/engine/beat';
import { touchpoints } from '@/modules/agency/engine/strangers';
import { agency, agencyLog } from '@/modules/agency/engine/state';
import agencyModule from '@/modules/agency/module';
import compute from '@/modules/compute/module';
import discord from '@/modules/discord/module';
import google from '@/modules/google/module';
import web from '@/modules/web/module';
import x from '@/modules/x/module';
import { Bench } from '@/os/bench';
import { getActor } from '@/world/actors';
import { useJournal } from '@/world/journal';
import type { ModuleDef } from '@/contracts/module';
import type { Ms } from '@/contracts/common';
import type { DeedStatus, LoggedBeat } from '@/modules/agency/engine/state';

const TABS = ['Rounds', 'Waiting', 'Chronicle', 'Strangers'] as const;
const STATUS: Record<DeedStatus, string> = {
  waiting: 'text-sky-300',
  done: 'text-emerald-300',
  failed: 'text-amber-300',
  dropped: 'text-neutral-400'
};

const dollars = (usd: number): string => `$${usd.toFixed(4)}`;
const moment = (at: Ms): string =>
  new Date(at).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
const span = (ms: Ms): string =>
  ms < HOUR ? `${Math.max(0, Math.round(ms / 60_000))} min` : `${(ms / HOUR).toFixed(1)} h`;

function Button({
  onClick,
  children,
  disabled
}: {
  onClick: () => void;
  children: React.ReactNode;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      onClick={onClick}
      disabled={disabled}
      className='h-9 shrink-0 rounded-md bg-white/8 px-3 text-[13px] font-medium hover:bg-white/14 disabled:opacity-40'
    >
      {children}
    </button>
  );
}

const Figure = ({ label, value }: { label: string; value: string }): React.JSX.Element => (
  <div>
    <dt className='text-xs text-neutral-400'>{label}</dt>
    <dd className='text-[15px] font-medium tabular-nums'>{value}</dd>
  </div>
);

const Empty = ({ children }: { children: string }): React.JSX.Element => (
  <p className='py-6 text-[13px] text-neutral-400'>{children}</p>
);

function Lines({ title, items }: { title: string; items: string[] }): React.JSX.Element | null {
  if (!items.length) return null;
  return (
    <div>
      <h4 className='text-xs text-neutral-400'>{title}</h4>
      <ul className='mt-0.5 grid gap-1'>
        {items.map((item, i) => (
          <li key={i} className='break-words text-neutral-200'>
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Round({ beat }: { beat: LoggedBeat }): React.JSX.Element {
  return (
    <li className='py-4'>
      <p className='flex justify-between gap-3 text-xs text-neutral-400 tabular-nums'>
        <span>{`${moment(beat.at)}, ${beat.why}`}</span>
        <span>{dollars(beat.usd)}</span>
      </p>
      <ul className='mt-2 grid gap-1 text-[13px]'>
        {beat.cast.map((seat) => {
          const deeds = beat.deeds.filter(({ actorId }) => actorId === seat.actorId);
          return (
            <li key={seat.actorId}>
              <details>
                <summary className='cursor-pointer py-1 marker:text-neutral-500'>
                  <span className='font-medium'>{seat.name}</span>
                  <span className='text-neutral-400'>
                    {`${seat.heard.length ? ', heard something' : ''}${deeds.length ? '' : ', did nothing'}`}
                  </span>
                </summary>
                <div className='grid gap-3 py-2 pl-4'>
                  <Lines title='Busy with' items={seat.now ? [seat.now] : []} />
                  <Lines title='Just heard' items={seat.heard} />
                  <Lines title='Remembered' items={seat.knew} />
                  <Lines title='Will keep in mind' items={seat.remembers ? [seat.remembers] : []} />
                  <Lines title='Could' items={[seat.could.join(', ')]} />
                </div>
              </details>
              {deeds.map((deed) => (
                <div key={deed.id} className='mb-2 ml-4 grid gap-0.5'>
                  <p>
                    <span className='font-mono text-xs'>{deed.powerId}</span>{' '}
                    <span className={cn('text-xs', STATUS[deed.status])}>
                      {deed.status === 'waiting' ? `at ${moment(deed.at)}` : deed.status}
                    </span>
                  </p>
                  <p className='break-words whitespace-pre-wrap'>
                    {[deed.amount, deed.text].filter((part) => part !== undefined).join(' ')}
                  </p>
                  <p className='text-neutral-400'>{`Because: ${deed.because}`}</p>
                  {deed.outcome && <p className='text-neutral-300'>{deed.outcome}</p>}
                </div>
              ))}
            </li>
          );
        })}
      </ul>
    </li>
  );
}

function Rounds(): React.JSX.Element {
  const beats = agencyLog.use((s) => s.beats);
  if (!beats.length) return <Empty>Nobody has been asked yet. Ask somebody now, or let time pass.</Empty>;
  return (
    <ul className='divide-y divide-white/10'>
      {beats.map((beat) => (
        <Round key={beat.id} beat={beat} />
      ))}
    </ul>
  );
}

function Waiting({ now }: { now: Ms }): React.JSX.Element {
  const stirs = agency.use((s) => s.stirs);
  const ties = agency.use((s) => s.ties);
  const intents = pendingTasks('agency.intend');
  const consequences = pendingTasks('deeds.later');
  const name = (id: string): string => getActor(id)?.name ?? id;
  return (
    <div className='grid gap-5 py-4 text-[13px]'>
      <section>
        <h3 className='font-semibold'>Have heard something</h3>
        {stirs.length ? (
          <ul className='mt-2 grid gap-3'>
            {[...stirs]
              .sort((a, b) => a.noticeAt - b.noticeAt)
              .map(({ actorId, about, noticeAt }) => (
                <li key={actorId}>
                  <p>
                    <span className='font-medium'>{name(actorId)}</span>{' '}
                    <span className='text-xs text-neutral-400'>
                      {noticeAt > now ? `in ${span(noticeAt - now)}` : 'ready'}
                    </span>
                  </p>
                  <p className='break-words text-neutral-300'>{about.join(' / ')}</p>
                </li>
              ))}
          </ul>
        ) : (
          <Empty>Nobody.</Empty>
        )}
      </section>
      <section className='grid gap-3'>
        <h3 className='font-semibold'>Still to come</h3>
        {intents.length + consequences.length ? (
          <>
            {intents.map(({ id, at, payload }) => (
              <p key={id}>{`${moment(at)}, ${name(payload.actorId)}: ${payload.about}`}</p>
            ))}
            {consequences.map(({ id, at, payload }) => (
              <p key={id}>{`${moment(at)}: ${payload.what}`}</p>
            ))}
          </>
        ) : (
          <Empty>Nothing is planned.</Empty>
        )}
      </section>
      <section className='grid gap-2'>
        <h3 className='font-semibold'>Who stands how with whom</h3>
        {ties.length ? (
          ties.map(({ a, b, mood, why }) => (
            <p key={`${a}${b}`}>{`${name(a)} and ${name(b)}, ${Math.round(mood)}: ${why}`}</p>
          ))
        ) : (
          <Empty>No history between anyone yet.</Empty>
        )}
      </section>
    </div>
  );
}

function Chronicle(): React.JSX.Element {
  const [about, setAbout] = useState('');
  const { entries, chapters } = useJournal({ about, everything: true });
  return (
    <div className='py-4 text-[13px]'>
      <input
        value={about}
        onChange={(event) => setAbout(event.target.value)}
        placeholder='Search'
        aria-label='Search the chronicle'
        className='h-10 w-full rounded-md bg-white/8 px-3 text-[13px] placeholder:text-neutral-400'
      />
      {chapters.map(({ from, text }) => (
        <div key={from} className='mt-4'>
          <h3 className='font-semibold'>
            {new Date(from).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
          </h3>
          <p className='mt-1 text-neutral-300'>{text}</p>
        </div>
      ))}
      {entries.length ? (
        <ul className='mt-3 divide-y divide-white/10'>
          {entries.map(({ id, at, text, who, public: open, mine, weight }) => (
            <li key={id} className='py-2.5'>
              <p className='break-words'>{text}</p>
              <p className='mt-0.5 text-xs text-neutral-400 tabular-nums'>
                {[
                  moment(at),
                  open ? 'public' : mine ? 'the player knows' : 'secret',
                  who.length
                    ? `known to ${who.map((actorId) => getActor(actorId)?.name ?? actorId).join(', ')}`
                    : '',
                  weight.toFixed(2)
                ]
                  .filter(Boolean)
                  .join(', ')}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>Nothing written down.</Empty>
      )}
    </div>
  );
}

function Strangers({ now }: { now: Ms }): React.JSX.Element {
  const { published, strangers } = agency.use((s) => s);
  const due = pendingTasks('agency.stranger');
  return (
    <div className='grid gap-4 py-4 text-[13px]'>
      <Lines
        title='Where people come across the player'
        items={touchpoints(now).map(
          ({ text, reach }) => `${Math.round(reach).toLocaleString('en-US')}: ${text}`
        )}
      />
      <Lines
        title='How they can write'
        items={[
          published.email
            ? `${published.email}, ${published.emailWhere}`
            : 'No mail address stands anywhere.',
          published.phone ? `${published.phone}, ${published.phoneWhere}` : 'No phone number stands anywhere.'
        ]}
      />
      <p className='tabular-nums'>
        {`Expected so far ${strangers.due.toFixed(2)}, next one at ${strangers.mark.toFixed(2)}`}
      </p>
      <Lines
        title='On their way'
        items={due.map(
          ({ at, payload }) =>
            `${moment(at)}, ${getActor(payload.actorId)?.name ?? payload.actorId} by ${payload.channel}: ${payload.because}`
        )}
      />
    </div>
  );
}

function Workbench(): React.JSX.Element {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Rounds');
  const [busy, setBusy] = useState('');
  const now = useNow(1000);
  const pace = service('agency').pace();
  const run = (label: string, work: () => Promise<unknown>): void => {
    setBusy(label);
    void work().finally(() => setBusy(''));
  };
  return (
    <div className='h-full overflow-y-auto bg-[#101012] text-neutral-100 [color-scheme:dark]'>
      <header className='px-4 pt-4'>
        <h1 className='text-lg font-semibold'>Free will</h1>
        <p className='text-xs text-neutral-400 tabular-nums'>
          {busy || `${new Date(now).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'medium' })}`}
        </p>
        <dl className='mt-3 grid grid-cols-3 gap-3'>
          <Figure label='Next round' value={pace.nextAt ? `in ${span(pace.nextAt - now)}` : 'none'} />
          <Figure label='Every' value={pace.nextAt ? span(pace.everyMs) : 'never'} />
          <Figure label='Waiting' value={String(pace.waiting)} />
          <Figure label='Per hour' value={dollars(pace.usdPerHour)} />
          <Figure label='Today' value={dollars(pace.spentUsd)} />
          <Figure label='At most' value={dollars(pace.shareUsd)} />
        </dl>
        <p className='mt-2 text-xs text-neutral-400'>{`Pace: ${pace.because}.`}</p>
        <div className='mt-3 flex gap-2 overflow-x-auto'>
          <Button
            disabled={!!busy || !brainAvailable('ambient')}
            onClick={() => run('Asking', () => runBeat(undefined, 'asked from the bench'))}
          >
            Ask now
          </Button>
          <Button disabled={!!busy} onClick={() => run('One hour passes', () => fastForward(HOUR))}>
            +1 h
          </Button>
          <Button disabled={!!busy} onClick={() => run('One day passes', () => fastForward(DAY))}>
            +1 day
          </Button>
          <Button disabled={!!busy} onClick={() => run('A week passes', () => fastForward(7 * DAY))}>
            +1 week
          </Button>
        </div>
      </header>
      <nav className='mt-3 flex gap-4 border-b border-white/10 px-4'>
        {TABS.map((name) => (
          <button
            key={name}
            type='button'
            aria-current={tab === name}
            onClick={() => setTab(name)}
            className={cn(
              '-mb-px h-10 border-b-2 text-[13px] font-medium',
              tab === name ? 'border-neutral-100' : 'border-transparent text-neutral-400'
            )}
          >
            {name}
          </button>
        ))}
      </nav>
      <main className='px-4 pb-8'>
        {tab === 'Rounds' && <Rounds />}
        {tab === 'Waiting' && <Waiting now={now} />}
        {tab === 'Chronicle' && <Chronicle />}
        {tab === 'Strangers' && <Strangers now={now} />}
      </main>
    </div>
  );
}

const bench: ModuleDef = {
  id: 'agency-bench',
  apps: [{ id: 'agency-bench', name: 'Free will', brand: 'claude', component: Workbench, preinstalled: true }]
};

const modules = [bench, compute, web, x, google, discord, agencyModule];

/** What everybody knew, decided and did. For us; nothing of this is ever shown to the player. */
export default function AgencyBench(): React.JSX.Element {
  return <Bench modules={modules} />;
}
