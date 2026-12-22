import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { clock, DAY, useNow } from '@/kernel/clock';
import { skipTo } from '@/kernel/skip';
import { shortDate } from '@/ui/format';
import { castInside, castKey, needsCast, working } from '../../engine/inside/cast';
import { features, featuresOf } from '../../engine/inside/features';
import { inside, internalsOf } from '../../engine/inside/state';
import {
  greeting,
  lineupKey,
  moveLaunch,
  plannedOf,
  rivalsSince,
  sayLineup,
  table,
  talkOf
} from '../../engine/inside/lineup';
import { modelById } from '../../engine/race/state';
import { FIELD, Main, Outline, RING, TextLink } from '../chat/kit';
import { Body, Invented, longDay, Part, useLab, Waiting } from './kit';

/** How far the calendar looks ahead. */
const SPAN = 120;
const share = (at: number, from: number): number => Math.min(1, Math.max(0, (at - from) / (SPAN * DAY)));

/** One model on its line. The knob is dragged with a finger, or moved a day at a time with the arrow keys. */
function Track({
  name,
  at,
  from,
  onMove
}: {
  name: string;
  at: number;
  from: number;
  onMove: (at: number) => void;
}): React.JSX.Element {
  const line = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<number>();
  const shown = held ?? at;
  const dayAt = (x: number): number => {
    const box = line.current!.getBoundingClientRect();
    const days = Math.round(((x - box.left) / box.width) * SPAN);
    const day = new Date(from + Math.min(SPAN, Math.max(1, days)) * DAY);
    day.setHours(9, 0, 0, 0);
    return day.getTime();
  };
  const place = share(shown, from) * 100;
  return (
    <div ref={line} className='relative mx-3 h-14'>
      <span className='absolute inset-x-0 top-1/2 h-px bg-(--box-line)' />
      <button
        type='button'
        role='slider'
        aria-label={`Day of ${name}`}
        aria-valuemin={1}
        aria-valuemax={SPAN}
        aria-valuenow={Math.round((shown - from) / DAY)}
        aria-valuetext={longDay(shown)}
        style={{ left: `${place}%` }}
        className={cn(
          'absolute top-1/2 grid size-11 -translate-1/2 cursor-grab touch-none place-items-center rounded-full active:cursor-grabbing',
          RING
        )}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          setHeld(at);
        }}
        onPointerMove={(event) => {
          if (held !== undefined) setHeld(dayAt(event.clientX));
        }}
        onPointerUp={() => {
          if (held !== undefined && held !== at) onMove(held);
          setHeld(undefined);
        }}
        onPointerCancel={() => setHeld(undefined)}
        onKeyDown={(event) => {
          const step = { ArrowLeft: -1, ArrowRight: 1, PageDown: -7, PageUp: 7 }[event.key];
          if (!step) return;
          event.preventDefault();
          onMove(Math.max(from + DAY, at + step * DAY));
        }}
      >
        <span className={cn('size-5 rounded-full bg-(--bar) transition-transform', held && 'scale-140')} />
      </button>
      {held !== undefined && (
        <span
          role='status'
          style={{ left: `${Math.min(82, Math.max(18, place))}%` }}
          className='absolute -top-5 -translate-x-1/2 rounded-md bg-(--ink) px-2 py-1 text-[13px] whitespace-nowrap text-(--page)'
        >
          {longDay(held)}
        </span>
      )}
    </div>
  );
}

/** What comes when: said in plain words, carried out on the day, moved with a finger. */
export function Lineup(): React.JSX.Element {
  const { lab, go } = useLab();
  const now = useNow(60_000);
  const { models } = inside.use((s) => ({ models: s.models }));
  const { said } = table.use((s) => ({ said: s.said }));
  features.use((s) => s.byId);
  const { state, asking } = working.use((s) => ({
    state: s.by[castKey(lab.id)],
    asking: s.by[lineupKey(lab.id)]
  }));
  const [text, setText] = useState('');
  const [last, setLast] = useState('');
  const [trouble, setTrouble] = useState('');
  const missing = !state && needsCast(lab.id);
  useEffect(() => {
    if (missing) void castInside(lab.id);
  }, [missing, lab.id]);
  // The calendar begins today and does not crawl on while somebody drags in it.
  const [from] = useState(() => new Date(clock.now()).setHours(0, 0, 0, 0));
  const start = now - from > 1.5 * DAY ? new Date(now).setHours(0, 0, 0, 0) : from;
  const planned = plannedOf(lab.id, models);
  const waiting = internalsOf(lab.id, models).filter((one) => one.state === 'inside');
  const building = featuresOf(lab.id).filter(({ stage }) => stage === 'building' || stage === 'preview');
  const talk = talkOf(lab.id, said);
  const rivals = rivalsSince(lab.id, 45, now);
  const months = [0, 30, 60, 90].map((days) => ({ days, at: start + days * DAY }));
  const tell = (words: string): void => {
    setLast(words);
    void sayLineup(lab.id, words);
  };
  return (
    <Body title='Line-up' text={greeting(lab.id)}>
      <form
        className='mt-5'
        onSubmit={(event) => {
          event.preventDefault();
          if (!text.trim() || asking === 'busy') return;
          tell(text.trim());
          setText('');
        }}
      >
        <textarea
          rows={3}
          aria-label='Say what comes when'
          placeholder={
            waiting.length > 1
              ? `${waiting[0].codename} in three weeks for the paid plans, ${waiting[1].codename} a month later as the cheap one`
              : 'Say what comes when, for whom, and what it costs'
          }
          value={text}
          maxLength={2000}
          onChange={(event) => setText(event.target.value)}
          className={cn(FIELD, 'text-[16px]!')}
        />
        <Main type='submit' className='mt-2.5 h-11! w-full' disabled={!text.trim() || asking === 'busy'}>
          Plan it
        </Main>
      </form>
      <Waiting work={lineupKey(lab.id)} text='They look at the calendar' onAgain={() => last && tell(last)} />
      {talk.length > 0 && (
        <ol className='mt-5 grid gap-3' aria-live='polite'>
          {talk.slice(-5).map((one) => (
            <li
              key={one.id}
              className={cn(
                'max-w-[88%] rounded-2xl px-4 py-2.5 text-[15px] leading-[22px]',
                one.who ? 'justify-self-start border border-(--line)' : 'justify-self-end bg-(--select)'
              )}
            >
              {one.who && (
                <span className='mb-0.5 block text-[13px] leading-5 text-(--soft)'>
                  <span className='font-medium text-(--ink)'>{one.who.name}</span>, {one.who.title}
                </span>
              )}
              {one.text}
            </li>
          ))}
        </ol>
      )}
      <Part title='Planned'>
        {planned.length > 0 ? (
          <>
            <div className='relative mx-3 mt-3 h-5 text-[13px] text-(--soft)' aria-hidden>
              {months.map(({ days, at }) => (
                <span key={days} className='absolute' style={{ left: `${(days / SPAN) * 100}%` }}>
                  {days ? shortDate(at) : 'Today'}
                </span>
              ))}
            </div>
            <ul>
              {planned.map((one) => {
                const gone = one.launch.replaces && modelById(one.launch.replaces)?.name;
                return (
                  <li key={one.id} className='border-b border-(--line) pt-3 pb-3 last:border-0'>
                    <div className='flex items-start justify-between gap-3'>
                      <p className='min-w-0'>
                        <span className='block text-[17px] leading-6 font-medium'>{one.launch.name}</span>
                        <span className='block text-[14px] leading-5 text-(--soft)'>
                          {one.codename}, {longDay(one.launch.at)}
                          {one.launch.audience === 'preview' ? ', as a preview' : ''}. $
                          {one.launch.inputPerMUsd} in, ${one.launch.outputPerMUsd} out for a million tokens.
                          {gone ? ` ${gone} goes.` : ''}
                        </span>
                      </p>
                      <TextLink
                        className='shrink-0 py-1 text-[14px]'
                        onClick={() => go(`/models/${encodeURIComponent(one.id)}`)}
                      >
                        Details
                      </TextLink>
                    </div>
                    <Track
                      name={one.launch.name}
                      at={one.launch.at}
                      from={start}
                      onMove={(at) => setTrouble(moveLaunch(one.id, at) ?? '')}
                    />
                  </li>
                );
              })}
            </ul>
            {trouble && (
              <p role='alert' className='pb-3 text-[14px] text-(--danger)'>
                {trouble}
              </p>
            )}
            <Outline
              className='mt-1 h-11! w-full'
              onClick={() => void skipTo(planned[0].launch.at + 30 * 60_000)}
            >
              Skip to {shortDate(planned[0].launch.at)}, when {planned[0].launch.name} comes out
            </Outline>
          </>
        ) : (
          <p className='py-4 text-(--soft)'>No model has a day yet.</p>
        )}
      </Part>
      <Part title='No day yet'>
        <Waiting
          work={castKey(lab.id)}
          text='Asking the teams what they have'
          onAgain={() => void castInside(lab.id)}
        />
        <ul>
          {waiting.map((one) => (
            <li key={one.id} className='border-b border-(--line) last:border-0'>
              <button
                type='button'
                onClick={() => go(`/models/${encodeURIComponent(one.id)}`)}
                className={cn('w-full cursor-pointer rounded-lg py-3.5 text-left hover:bg-(--hover)', RING)}
              >
                <span className='block text-[16px] leading-6 font-medium'>{one.codename}</span>
                <span className='block text-[14px] leading-5 text-(--soft)'>{one.purpose}</span>
                <span className='block text-[13px] leading-5 text-(--soft)'>
                  {one.candidate.readyAt > now + DAY
                    ? `Finished around ${shortDate(one.candidate.readyAt)}`
                    : 'Finished'}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {!waiting.length && !state && <p className='py-4 text-(--soft)'>Everything finished has a day.</p>}
      </Part>
      {building.length > 0 && (
        <Part title='New in the app'>
          <ul>
            {building.map((one) => (
              <li
                key={one.id}
                className='flex min-h-12 items-center justify-between gap-3 border-b border-(--line) last:border-0'
              >
                <TextLink
                  className='truncate py-2.5 text-[15px]'
                  onClick={() => go(`/team/${encodeURIComponent(one.id)}`)}
                >
                  {one.name}
                </TextLink>
                <span className='shrink-0 text-[13px] text-(--soft)'>
                  {one.held ? 'waits for you' : shortDate(one.dueAt)}
                </span>
              </li>
            ))}
          </ul>
        </Part>
      )}
      {rivals.length > 0 && (
        <Part title='What others brought out lately'>
          <ul className='py-2 text-[15px] leading-6'>
            {rivals.map(({ name, lab: from, at }) => (
              <li key={name} className='flex justify-between gap-3 py-1'>
                <span className='min-w-0 truncate'>
                  {name} <span className='text-(--soft)'>{from}</span>
                </span>
                <span className='shrink-0 text-[13px] text-(--soft)'>{shortDate(at)}</span>
              </li>
            ))}
          </ul>
        </Part>
      )}
      <Invented name={lab.name} />
    </Body>
  );
}
