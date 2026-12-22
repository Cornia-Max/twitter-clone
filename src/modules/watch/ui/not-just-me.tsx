import cn from 'clsx';
import { useState } from 'react';
import { useNow } from '@/kernel/clock';
import { duration, fullDate, timeAgo, timeOfDay } from '@/ui/format';
import { SimMark } from '@/ui/sim-mark';
import { openUrl } from '@/os/api';
import { getPlayer } from '@/world/player';
import { reportAs } from '../engine/outage';
import { watch } from '../engine/state';
import type { SurfaceProps } from '@/contracts/module';
import type { Ms } from '@/contracts/common';
import type { Outage } from '../engine/state';

/* Not Just Me: a wall of raised hands. Everybody who cannot use something writes one line, and that line is the page. */

const PAGE = 'min-h-full bg-white font-source text-[17px] text-[#1c1c1c]';

/** '2 hours 5 minutes': nobody times it by the second. */
const minutes = (ms: Ms): string => duration(Math.max(1, Math.floor(ms / 60_000)) * 60_000, 'long');
/** What the company or the browser calls it, without the list of parts. */
const trouble = ({ what }: Outage): string => what.split('. Affected')[0];
const running = ({ endedAt }: Outage, now: Ms): boolean => !endedAt || endedAt > now;

function Line({ outage, now, open }: { outage: Outage; now: Ms; open: () => void }): React.JSX.Element {
  const reports = outage.reports.filter(({ at }) => at <= now);
  const latest = reports.at(-1);
  const down = running(outage, now);
  return (
    <button type='button' onClick={open} className='block w-full border-t-2 border-[#1c1c1c] py-4 text-left'>
      <span className='flex items-baseline justify-between gap-3'>
        <span className='text-[27px] leading-none font-bold tracking-tight'>{outage.name}</span>
        <span
          className={cn('shrink-0 text-[15px] font-semibold', down ? 'text-[#c23522]' : 'text-[#2d6e3e]')}
        >
          {down ? `not working, ${minutes(now - outage.from)}` : 'works again'}
        </span>
      </span>
      <span className='mt-1.5 block text-[15px] font-semibold'>{trouble(outage)}</span>
      {latest && (
        <span className='mt-2 block text-[#444]'>
          {latest.name}, {latest.place}: {latest.text}
        </span>
      )}
    </button>
  );
}

function Detail({ outage, now, home }: { outage: Outage; now: Ms; home: () => void }): React.JSX.Element {
  const [text, setText] = useState('');
  const reports = outage.reports.filter(({ at }) => at <= now).sort((a, b) => b.at - a.at);
  const said = outage.said.filter(({ at }) => at <= now).at(-1);
  const down = running(outage, now);
  const mine = getPlayer()?.home;
  return (
    <>
      <button type='button' onClick={home} className='mt-4 min-h-11 text-[16px] underline underline-offset-4'>
        Everything else
      </button>
      <h1 className='mt-1 text-[40px] leading-[1.02] font-bold tracking-tight text-balance'>
        {down ? `It's not just you. ${outage.name} isn't working.` : `${outage.name} works again.`}
      </h1>
      <p className='mt-3 text-[#444]'>
        {down
          ? `First seen ${fullDate(outage.from)}.`
          : `It was out for ${minutes((outage.endedAt ?? now) - outage.from)}, until ${fullDate(outage.endedAt ?? now)}.`}
      </p>
      <section className='mt-5 border-l-[6px] border-[#1c1c1c] pl-4'>
        <h2 className='text-[15px] font-semibold'>
          What {outage.name} says <SimMark provenance='simulated' />
        </h2>
        <p className='text-[#444]'>
          {said
            ? `${timeOfDay(said.at)}: ${said.text}`
            : outage.statusUrl
              ? 'All Systems Operational'
              : 'Nothing so far.'}
        </p>
        {outage.statusUrl && (
          <button
            type='button'
            className='min-h-9 text-[15px] underline underline-offset-4'
            onClick={() => openUrl(outage.statusUrl!)}
          >
            Their status page
          </button>
        )}
      </section>
      {down && (
        <form
          className='mt-6 flex flex-col gap-2 bg-[#ffe9d1] p-3 @lg/njm:flex-row'
          onSubmit={(event) => {
            event.preventDefault();
            if (!text.trim()) return;
            reportAs(outage.id, text.trim(), mine ? `${mine.city}, ${mine.country}` : '');
            setText('');
          }}
        >
          <input
            aria-label='What does not work for you'
            value={text}
            maxLength={200}
            onChange={(event) => setText(event.target.value)}
            placeholder='What does not work for you?'
            className='h-12 min-w-0 flex-1 border-2 border-[#1c1c1c] bg-white px-3 text-[17px] outline-none placeholder:text-[#6b6b6b] focus:border-[#c23522]'
          />
          <button
            type='submit'
            className='h-12 bg-[#c23522] px-5 font-semibold text-white hover:bg-[#a92c1b]'
          >
            Me too
          </button>
        </form>
      )}
      <ul className='mt-6'>
        {reports.map((one) => (
          <li key={one.id} className='border-t border-[#cfcfcf] py-3'>
            <p className='text-[19px] leading-snug'>{one.text}</p>
            <p className='text-[15px] text-[#5b5b5b]'>
              {[one.name, one.place, timeAgo(one.at)].filter(Boolean).join(', ')}
            </p>
          </li>
        ))}
        {!reports.length && (
          <li className='border-t border-[#cfcfcf] py-3 text-[#444]'>Nobody has written anything yet.</li>
        )}
      </ul>
    </>
  );
}

export default function NotJustMe({ path, navigate }: SurfaceProps): React.JSX.Element {
  const now = useNow();
  const outages = watch.use((s) => s.outages).filter(({ from, rounds }) => rounds > 0 && from <= now);
  const id = decodeURIComponent(path.split('?')[0].replace(/^\//, ''));
  const chosen = outages.find((one) => one.id === id);
  const down = outages.filter((one) => running(one, now));
  const over = outages.filter((one) => !running(one, now)).slice(0, 12);
  return (
    <div className={cn(PAGE, '@container/njm')}>
      <header className='bg-[#d6402b] px-4 py-3 text-white'>
        <button type='button' className='text-[21px] font-bold tracking-tight' onClick={() => navigate('/')}>
          Not Just Me
        </button>
      </header>
      <main className='mx-auto max-w-[680px] px-4 pb-14'>
        {chosen ? (
          <Detail key={chosen.id} outage={chosen} now={now} home={() => navigate('/')} />
        ) : (
          <>
            <h1 className='mt-7 mb-6 text-[36px] leading-[1.04] font-bold tracking-tight text-balance'>
              {down.length ? 'Not working right now' : 'As far as anybody here says, everything works'}
            </h1>
            {down.map((one) => (
              <Line
                key={one.id}
                outage={one}
                now={now}
                open={() => navigate(`/${encodeURIComponent(one.id)}`)}
              />
            ))}
            {over.length > 0 && (
              <>
                <h2 className='mt-10 mb-3 text-[22px] font-bold'>Earlier</h2>
                {over.map((one) => (
                  <Line
                    key={one.id}
                    outage={one}
                    now={now}
                    open={() => navigate(`/${encodeURIComponent(one.id)}`)}
                  />
                ))}
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
