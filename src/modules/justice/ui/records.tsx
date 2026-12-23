import { useState } from 'react';
import cn from 'clsx';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { SimMark } from '@/ui/sim-mark';
import { criminalLaw } from '@/world/criminal-law';
import { forceHere } from '../engine/calls';
import { askForCopy, sayItIsWrong } from '../engine/copies';
import { justice } from '../engine/state';
import type { SurfaceProps } from '@/contracts/module';
import type { FileEntry } from '@/contracts/justice';

/** Files that began inside the world have long names there. An office gives them a number. */
const refText = (ref: string): string =>
  /^[A-Z]{2}-|\d{4}$/.test(ref) && !ref.includes('_') ? ref : `CR ${100000 + (hash(ref) % 899999)}`;

const day = (at: number): string => new Date(at).toLocaleDateString('en-GB', { dateStyle: 'long' });

const KINDS: Record<FileEntry['kind'], string> = {
  call: 'Emergency call',
  warning: 'Warning',
  fine: 'Fine',
  report: 'Report',
  visit: 'Visit or interview',
  arrest: 'Arrest',
  charge: 'Charge',
  court: 'Court',
  hint: 'Information received',
  note: 'Note'
};

const BUTTON =
  'min-h-11 rounded-[4px] bg-[#1b2f5b] px-5 text-[15px] font-semibold text-white outline-none hover:bg-[#25407a] focus-visible:ring-3 focus-visible:ring-[#f2b705] disabled:opacity-50';

/** Names of officers and of whoever told them something are not for the person concerned. */
const Bar = ({ length }: { length: number }): React.JSX.Element => (
  <span
    role='img'
    aria-label='blacked out'
    className='mx-0.5 inline-block h-[1em] translate-y-[2px] bg-[#16181d]'
    style={{ width: `${Math.min(14, Math.max(4, length * 0.5))}em` }}
  />
);

/** Ranks with the names behind them. */
const PEOPLE =
  /((?:PC|Constable|Sergeant|Corporal|(?:Sub-)?Inspector|Officer|Garda|Detective|Det\.|Polizei(?:haupt)?kommissar(?:in)?|(?:Bezirksi|I)nspektor(?:in)?|Gardien(?:ne)? de la paix|Capitaine)\s+)([A-Z][\p{L}'-]+(?:\s[A-Z][\p{L}'-]+)?)/gu;

function Redacted({ text }: { text: string }): React.JSX.Element {
  const parts: React.ReactNode[] = [];
  let from = 0;
  for (const match of text.matchAll(PEOPLE)) {
    const start = match.index + match[1].length;
    parts.push(text.slice(from, start), <Bar key={start} length={match[2].length} />);
    from = start + match[2].length;
  }
  parts.push(text.slice(from));
  return <>{parts}</>;
}

function Entry({ entry }: { entry: FileEntry }): React.JSX.Element {
  const wish = justice.use((s) => s.corrections.find(({ entryId }) => entryId === entry.id));
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  return (
    <li className='border-t border-[#c9ced8] py-4'>
      <p className='flex flex-wrap items-baseline justify-between gap-x-4 text-[14px] text-[#4a5160]'>
        <span className='font-semibold text-[#16181d]'>{KINDS[entry.kind]}</span>
        <span>
          {day(entry.at)} · {refText(entry.ref)}
        </span>
      </p>
      <p className='mt-1.5 text-[15.5px] leading-normal'>
        {entry.kind === 'hint' ? <Bar length={24} /> : <Redacted text={entry.text} />}
      </p>
      <p className='mt-1 text-[13.5px] text-[#4a5160]'>
        Recorded by <Redacted text={entry.by} />
      </p>
      {wish ? (
        <div className='mt-3 border-l-4 border-[#1b2f5b] pl-3 text-[14.5px]'>
          <p className='text-[#4a5160]'>
            You wrote on {day(wish.at)}: {wish.text}
          </p>
          <p className='mt-1'>{wish.answer ?? 'The records office is looking into it.'}</p>
        </div>
      ) : open ? (
        <form
          className='mt-3'
          onSubmit={(event) => {
            event.preventDefault();
            sayItIsWrong(entry.id, text);
            setOpen(false);
          }}
        >
          <label className='text-[14.5px] font-semibold' htmlFor={`wrong-${entry.id}`}>
            What is wrong, and how do you know?
          </label>
          <textarea
            id={`wrong-${entry.id}`}
            value={text}
            rows={3}
            onChange={({ target }) => setText(target.value)}
            className='mt-1.5 block w-full rounded-[4px] border border-[#7a8191] bg-white px-3 py-2 text-[15px] outline-none focus-visible:ring-3 focus-visible:ring-[#f2b705]'
          />
          <button type='submit' disabled={text.trim().length < 4} className={cn(BUTTON, 'mt-2')}>
            Ask for a correction
          </button>
        </form>
      ) : (
        <button
          type='button'
          onClick={() => setOpen(true)}
          className='mt-2 min-h-10 text-[14.5px] font-semibold text-[#1b4ba0] underline underline-offset-3'
        >
          This is wrong
        </button>
      )}
    </li>
  );
}

/** What the police has on file about the player, for the one person who may ask for all of it. */
export default function Records(_: SurfaceProps): React.JSX.Element {
  const now = useNow(MINUTE);
  const force = forceHere();
  const { file, copies, custody } = justice.use();
  const asked = copies.find(({ office }) => office === 'police');
  const ready = copies.find(({ office, readyAt }) => office === 'police' && readyAt <= now);
  const shown = ready ? file.filter(({ office, at }) => office === 'police' && at <= ready.readyAt) : [];
  const waiting = asked && asked.readyAt > now;
  return (
    <div className='@container min-h-full bg-white font-sans text-[#16181d]'>
      <header className='bg-[#1b2f5b] px-5 py-5 text-white'>
        <div className='mx-auto flex max-w-[760px] items-center gap-3'>
          <p className='text-[20px] leading-tight font-semibold'>{force.name}</p>
          <SimMark provenance='simulated' verbose />
        </div>
      </header>
      <main className='mx-auto max-w-[760px] px-5 py-7'>
        <h1 className='text-[28px] leading-tight font-semibold text-balance'>Your record</h1>
        <p className='mt-3 text-[16px] leading-normal'>
          You may ask for a copy of what is held about you. Names of officers and of people who gave
          information are blacked out. This is a simulation: nobody real keeps or reads this file.
        </p>
        {custody && (
          <p className='mt-4 border-l-4 border-[#f2b705] pl-3 text-[15.5px]'>
            {criminalLaw(custody.country).hold}
          </p>
        )}
        {waiting ? (
          <p role='status' className='mt-6 text-[16px]'>
            Requested on {day(asked.at)}. The office has thirty days and will write to you.
          </p>
        ) : (
          <button type='button' onClick={() => askForCopy()} className={cn(BUTTON, 'mt-6')}>
            {ready ? 'Ask for a new copy' : 'Ask for a copy'}
          </button>
        )}
        {ready && (
          <section className='mt-9'>
            <h2 className='text-[20px] font-semibold'>As of {day(Math.min(ready.readyAt, clock.now()))}</h2>
            {shown.length ? (
              <ul className='mt-3 border-b border-[#c9ced8]'>
                {shown.map((entry) => (
                  <Entry key={entry.id} entry={entry} />
                ))}
              </ul>
            ) : (
              <p className='mt-3 text-[16px]'>Nothing is held about you.</p>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
