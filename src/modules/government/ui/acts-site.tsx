import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Landmark } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { openApp } from '@/os/api';
import { countryName, officialsOf } from '@/world/governments';
import { getPlayer } from '@/world/player';
import { Markdown } from '@/ui/markdown';
import { SimMark } from '@/ui/sim-mark';
import { answerAct } from '../engine/steps';
import { government, KIND_NAME, STATUS_NAME } from '../engine/state';
import type { SurfaceProps } from '@/contracts/module';
import type { Act, Way } from '../engine/state';

const day = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

const TONE: Record<Act['status'], string> = {
  announced: 'bg-[#fff1cc] text-[#6b4b00]',
  in_force: 'bg-[#dcefe0] text-[#14532d]',
  blocked: 'bg-[#fbdcdc] text-[#7f1d1d]',
  withdrawn: 'bg-[#e7e5e4] text-[#44403c]',
  over: 'bg-[#e7e5e4] text-[#44403c]'
};

const Status = ({ act }: { act: Act }): React.JSX.Element => (
  <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', TONE[act.status])}>
    {STATUS_NAME[act.status]}
  </span>
);

/** What governments of this world have decided, for everybody to read, and the desk where one answers. */
export default function ActsSite({ path, navigate }: SurfaceProps): React.JSX.Element {
  const [page, id] = path.split(/[?#]/)[0].split('/').filter(Boolean);
  const { acts } = government.use();
  const act = page === 'act' ? acts.find((one) => one.id === id) : undefined;
  return (
    <div className='@container min-h-full bg-[#f7f5f0] text-[#1c1917]'>
      <header className='border-b-4 border-[#8a6d2f] bg-[#1f2a44] px-4 py-3 text-white'>
        <button className='flex min-h-11 items-center gap-2.5 text-left' onClick={() => navigate('/')}>
          <Landmark className='size-6 shrink-0' aria-hidden />
          <span className='text-lg font-semibold'>Government acts</span>
        </button>
        <p className='text-xs text-white/80'>
          Simulated. Everything here is written by AI for this game. No real government published it.
        </p>
      </header>
      <main className='mx-auto max-w-3xl p-4 pb-16'>
        {page === 'country' && id ? (
          <Country code={id.toUpperCase()} acts={acts} navigate={navigate} />
        ) : page === 'act' ? (
          act ? (
            <Document act={act} navigate={navigate} />
          ) : (
            <p className='py-10 text-center text-[#57534e]'>This document does not exist.</p>
          )
        ) : (
          <Front acts={acts} navigate={navigate} />
        )}
      </main>
    </div>
  );
}

function List({ acts, navigate }: { acts: Act[]; navigate: SurfaceProps['navigate'] }): React.JSX.Element {
  return (
    <ul className='divide-y divide-[#d6d3d1] rounded-lg border border-[#d6d3d1] bg-white'>
      {acts.map((act) => (
        <li key={act.id}>
          <button
            className='w-full p-4 text-left hover:bg-[#fafaf9]'
            onClick={() => navigate(`/act/${act.id}`)}
          >
            <span className='mb-1 flex flex-wrap items-center gap-2 text-xs text-[#57534e]'>
              <span className='font-semibold text-[#1f2a44]'>{countryName(act.country)}</span>
              {KIND_NAME[act.kind]} · {day(act.at)} <Status act={act} /> <SimMark provenance='simulated' />
            </span>
            <span className='block leading-snug font-semibold'>{act.title}</span>
            <span className='mt-1 block text-sm text-[#44403c]'>{act.summary}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Front({ acts, navigate }: { acts: Act[]; navigate: SurfaceProps['navigate'] }): React.JSX.Element {
  const home = getPlayer()?.home.countryCode ?? 'US';
  const countries = [
    ...new Set([home, 'US', 'EU', 'GB', 'FR', 'DE', 'CN', 'IN', 'JP', ...acts.map((a) => a.country)])
  ];
  return (
    <>
      <h1 className='mb-3 text-xl font-semibold'>Latest decisions</h1>
      {acts.length ? (
        <List acts={acts} navigate={navigate} />
      ) : (
        <p className='rounded-lg border border-dashed border-[#a8a29e] p-6 text-center text-sm text-[#57534e]'>
          No government has decided anything yet that concerns you. It appears here when one does.
        </p>
      )}
      <h2 className='mt-7 mb-2 text-lg font-semibold'>Who governs</h2>
      <div className='flex flex-wrap gap-2'>
        {countries.map((code) => (
          <button
            key={code}
            className='min-h-11 rounded-full border border-[#1f2a44] bg-white px-4 text-sm font-medium text-[#1f2a44] hover:bg-[#eef1f8]'
            onClick={() => navigate(`/country/${code}`)}
          >
            {countryName(code)}
          </button>
        ))}
      </div>
    </>
  );
}

const Back = ({ navigate }: { navigate: SurfaceProps['navigate'] }): React.JSX.Element => (
  <button
    className='mb-2 flex min-h-11 items-center gap-1.5 text-sm font-medium text-[#1f4fa3]'
    onClick={() => navigate('/')}
  >
    <ArrowLeft className='size-4' aria-hidden /> All decisions
  </button>
);

function Country({
  code,
  acts,
  navigate
}: {
  code: string;
  acts: Act[];
  navigate: SurfaceProps['navigate'];
}): React.JSX.Element {
  const people = officialsOf(code);
  const own = acts.filter(({ country }) => country === code);
  return (
    <>
      <Back navigate={navigate} />
      <h1 className='mb-1 text-xl font-semibold'>{countryName(code)}</h1>
      <p className='mb-3 text-sm text-[#57534e]'>
        Who holds which office comes from Wikidata. What they answer in this world is simulated.
      </p>
      <ul className='mb-6 divide-y divide-[#d6d3d1] rounded-lg border border-[#d6d3d1] bg-white'>
        {people.map((one) => (
          <li key={`${one.role}${one.name}`} className='flex items-center gap-3 p-3 px-4'>
            <span className='min-w-0 flex-1'>
              <span className='block font-semibold'>{one.name}</span>
              <span className='block text-sm text-[#57534e]'>{one.role}</span>
            </span>
            {one.handle ? (
              <button
                className='min-h-11 shrink-0 rounded-full bg-[#1f2a44] px-4 text-sm font-semibold text-white'
                onClick={() => openApp('x', `/${one.handle}`)}
              >
                Open on X
              </button>
            ) : (
              <span className='text-xs text-[#78716c]'>not on X</span>
            )}
          </li>
        ))}
        {!people.length && <li className='p-4 text-sm'>Nothing is known about this place.</li>}
      </ul>
      {own.length > 0 && <List acts={own} navigate={navigate} />}
    </>
  );
}

const WAYS: { id: Way; label: string }[] = [
  { id: 'comment', label: 'Comment' },
  { id: 'object', label: 'Object' },
  { id: 'support', label: 'Support' }
];

function Document({ act, navigate }: { act: Act; navigate: SurfaceProps['navigate'] }): React.JSX.Element {
  useNow(60_000);
  const closed = act.status === 'withdrawn' || act.status === 'over';
  const waiting = act.answers.some(({ reply }) => !reply);
  return (
    <>
      <Back navigate={navigate} />
      <article className='rounded-lg border border-[#d6d3d1] bg-white p-4 @xl:p-8'>
        <p className='mb-3 rounded bg-[#fff1cc] px-3 py-2 text-xs text-[#6b4b00]'>
          Simulated document, written by AI for this game. {act.byName} and the {countryName(act.country)} did
          not publish it.
        </p>
        <p className='flex flex-wrap items-center gap-2 text-sm text-[#57534e]'>
          {KIND_NAME[act.kind]} {act.number} <Status act={act} /> <SimMark provenance='simulated' />
        </p>
        <h1 className='mt-1 mb-2 text-xl leading-tight font-semibold @xl:text-2xl'>{act.title}</h1>
        <p className='mb-4 text-sm text-[#57534e]'>
          {act.byName}, {act.office}, {countryName(act.country)}. {day(act.at)}. Takes effect{' '}
          {day(act.inForceAt)}
          {act.endsAt ? `, ${closed ? 'ended' : 'open until'} ${day(act.endsAt)}` : ''}.
        </p>
        <div className='text-[15px] leading-relaxed'>
          <Markdown text={act.text} />
        </div>
        <h2 className='mt-6 mb-1 font-semibold'>Why</h2>
        <p className='text-[15px]'>{act.reason}</p>
        <h2 className='mt-4 mb-1 font-semibold'>What you can do</h2>
        <p className='text-[15px]'>{act.fight}</p>
        <h2 className='mt-4 mb-1 font-semibold'>So far</h2>
        <ol className='space-y-2 border-l-2 border-[#d6d3d1] pl-3 text-sm'>
          {act.history.map((entry, i) => (
            <li key={i}>
              <span className='text-[#57534e]'>
                {day(entry.at)}, {entry.by}
              </span>
              <br />
              {entry.text}
            </li>
          ))}
        </ol>
      </article>

      {act.answers.map(({ id, way, at, text, reply }) => (
        <section key={id} className='mt-4 rounded-lg border border-[#d6d3d1] bg-white p-4 text-[15px]'>
          <p className='text-xs text-[#57534e]'>
            You, {day(at)} ({way})
          </p>
          <p className='whitespace-pre-wrap'>{text}</p>
          {reply ? (
            <div className='mt-3 border-t border-[#e7e5e4] pt-3'>
              <p className='text-xs text-[#57534e]'>
                {reply.from}, {day(reply.at)} <SimMark provenance='simulated' />
              </p>
              <p className='whitespace-pre-wrap'>{reply.text}</p>
            </div>
          ) : (
            <p className='mt-2 text-sm text-[#57534e]'>Received. The office answers within a day or two.</p>
          )}
        </section>
      ))}
      {!closed && !waiting && <Desk act={act} />}
    </>
  );
}

function Desk({ act }: { act: Act }): React.JSX.Element {
  const money = act.kind === 'tender' || act.kind === 'subsidy';
  const ways = money ? [{ id: 'apply' as const, label: 'Apply' }, ...WAYS] : WAYS;
  const [way, setWay] = useState<Way>(ways[0].id);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const send = (): void => {
    const result = answerAct(act.id, way, text);
    if (result.ok) setText('');
    setError(result.ok ? '' : result.message);
  };
  return (
    <section className='mt-4 rounded-lg border border-[#d6d3d1] bg-white p-4'>
      <h2 className='mb-2 font-semibold'>Write to the office</h2>
      <div className='mb-3 flex flex-wrap gap-2' role='radiogroup' aria-label='What you want to do'>
        {ways.map(({ id, label }) => (
          <button
            key={id}
            role='radio'
            aria-checked={way === id}
            className={cn(
              'min-h-11 rounded-full border border-[#1f2a44] px-4 text-sm font-medium',
              way === id ? 'bg-[#1f2a44] text-white' : 'bg-white text-[#1f2a44]'
            )}
            onClick={() => setWay(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={5}
        aria-label='Your letter'
        placeholder={
          way === 'apply'
            ? 'What you offer, for how much, by when, and what the country gets'
            : 'What you want them to know'
        }
        className='w-full rounded border border-[#a8a29e] bg-white p-3 text-base'
      />
      {error && (
        <p role='alert' className='mt-1 text-sm font-medium text-[#b91c1c]'>
          {error}
        </p>
      )}
      <button
        className='mt-2 min-h-11 rounded bg-[#1f2a44] px-5 font-semibold text-white disabled:opacity-50'
        disabled={!text.trim()}
        onClick={send}
      >
        Send
      </button>
    </section>
  );
}
