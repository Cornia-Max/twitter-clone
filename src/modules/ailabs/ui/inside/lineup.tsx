import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { clock, DAY, useNow } from '@/kernel/clock';
import { skipTo } from '@/kernel/skip';
import { shortDate } from '@/ui/format';
import { castInside, castKey, needsCast, working } from '../../engine/inside/cast';
import { features, featuresOf } from '../../engine/inside/features';
import { inside, internalsOf, wanted } from '../../engine/inside/state';
import { cardsOf, movePlan, serve, speakUp, takeBack, unsaidOf } from '../../engine/inside/wanted';
import { greeting, lineupKey, sayLineup, table, talkOf } from '../../engine/inside/lineup';
import { dollars } from '../../engine/race/price';
import { modelById } from '../../engine/race/state';
import { behaviourPath } from './behaviour';
import { FIELD, Main, Outline, RING, TextLink } from '../chat/kit';
import { Body, Invented, longDay, Part, useLab, Waiting } from './kit';
import { Others, PeopleSay, RivalAnswers } from './rivals';
import type { Card } from '../../engine/inside/wanted';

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

const Standing = ({ word }: { word: Card['standing'] }): React.JSX.Element => (
  <span
    className={cn(
      'shrink-0 rounded-full px-2.5 py-1 text-[13px] leading-4 font-medium',
      word === 'ready' || word === 'out' ? 'bg-(--good-bg) text-(--good)' : 'bg-(--hover) text-(--soft)'
    )}
  >
    {word}
  </span>
);

/** One plan: what it is, when it comes, and everything that can still be changed about it. */
function PlanCard({
  card,
  from,
  due,
  onMove
}: {
  card: Card;
  from: number;
  /** Its hour has come: the announcement is being written. */
  due: boolean;
  onMove: (at: number) => void;
}): React.JSX.Element {
  const { go } = useLab();
  const [sure, setSure] = useState(false);
  const { launch, model } = card;
  const gone = launch.replaces && modelById(launch.replaces)?.name;
  const early = card.notBefore ? shortDate(card.notBefore) : '';
  return (
    <li className='border-b border-(--line) pt-4 pb-3 last:border-0'>
      <div className='flex items-start justify-between gap-3'>
        <p className='min-w-0 text-[18px] leading-6 font-medium wrap-anywhere'>{card.name}</p>
        <Standing word={card.standing} />
      </div>
      <p className='mt-1 text-[15px] leading-[22px] text-pretty'>{card.purpose}</p>
      <p className='mt-1 text-[14px] leading-5 text-(--soft)'>
        {longDay(card.at)}
        {launch.audience === 'preview' ? ', as a preview' : ''}. {dollars(launch.inputPerMUsd)} in,{' '}
        {dollars(launch.outputPerMUsd)} out.{launch.openWeights ? ' Open weights.' : ''}
        {gone ? ` ${gone} goes.` : ''}
      </p>
      {due ? (
        <p role='status' className='mt-1 pb-2 text-[14px] leading-5'>
          It is going out now. The announcement is being written.
        </p>
      ) : (
        <>
          {early && (
            <p className='mt-1 text-[14px] leading-5'>
              {model
                ? `The team wants until ${early}. On this day it goes out unfinished.`
                : `Research has nothing free for it before ${early}.`}
            </p>
          )}
          <Track name={card.name} at={card.at} from={from} onMove={onMove} />
          <div className='flex flex-wrap gap-2 pb-1'>
            <Outline
              className='h-11! px-2.5!'
              onClick={() => go(`/lineup/change/${encodeURIComponent(card.id)}`)}
            >
              Change
            </Outline>
            {model && (
              <Outline className='h-11! px-2.5!' onClick={() => go(behaviourPath(model.id))}>
                How it behaves
              </Outline>
            )}
            {model && (
              <Outline
                className='h-11! px-2.5!'
                onClick={() => go(`/models/${encodeURIComponent(model.id)}`)}
              >
                Details
              </Outline>
            )}
            <Outline
              className={cn('h-11! px-2.5!', sure && 'text-(--danger)!')}
              onClick={() => {
                if (sure) takeBack(card.id);
                setSure(!sure);
              }}
            >
              {sure ? 'Take it off now' : 'Take it back'}
            </Outline>
          </div>
        </>
      )}
    </li>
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
  const [trouble, setTrouble] = useState('');
  const missing = !state && needsCast(lab.id);
  useEffect(() => {
    if (missing) void castInside(lab.id);
  }, [missing, lab.id]);
  // The calendar begins today and does not crawl on while somebody drags in it.
  const [from] = useState(() => new Date(clock.now()).setHours(0, 0, 0, 0));
  const start = now - from > 1.5 * DAY ? new Date(now).setHours(0, 0, 0, 0) : from;
  const { plans, unsaid } = wanted.use((s) => ({ plans: s.plans, unsaid: s.unsaid }));
  const cards = cardsOf(lab.id, models, plans, now);
  const planned = cards.filter(({ standing }) => standing !== 'out');
  const next = planned.find(({ at }) => at > now);
  const out = cards.filter(({ standing }) => standing === 'out').reverse();
  const waiting = internalsOf(lab.id, models).filter((one) => one.state === 'inside');
  const building = featuresOf(lab.id).filter(({ stage }) => stage === 'building' || stage === 'preview');
  const talk = talkOf(lab.id, said);
  // A plan without a model takes the first one that is free, also when that happened while nobody looked.
  const ideas = planned.some(({ standing }) => standing === 'idea');
  useEffect(() => {
    if (ideas && !state && asking !== 'busy') serve(lab.id);
  }, [ideas, state, asking, waiting.length, lab.id]);
  const months = [0, 30, 60, 90].map((days) => ({ days, at: start + days * DAY }));
  const tell = (words: string): void => void sayLineup(lab.id, words);
  /** What got no answer: the last thing the head said, or else a plan nobody has said anything to. */
  const again = (): void => {
    const last = talk.at(-1);
    if (last && !last.who) tell(last.text);
    else void speakUp(lab.id);
  };
  const quiet = unsaidOf(lab.id, unsaid).length > 0;
  useEffect(() => {
    // The page was closed while they talked, or before they came to it.
    if (quiet && !asking) void speakUp(lab.id);
  }, [quiet, asking, lab.id]);
  return (
    <Body title='Line-up' text={greeting(lab.id)}>
      <Main className='mt-5 h-14! w-full text-[17px]!' onClick={() => go('/lineup/new')}>
        New model
      </Main>
      <Part title='Planned' className='mt-7'>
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
              {planned.map((one) => (
                <PlanCard
                  key={one.id}
                  card={one}
                  from={start}
                  due={one.at <= now}
                  onMove={(at) => setTrouble(movePlan(one.id, at) ?? '')}
                />
              ))}
            </ul>
            {trouble && (
              <p role='alert' className='pb-3 text-[14px] text-(--danger)'>
                {trouble}
              </p>
            )}
            {next && (
              <Outline
                className='mt-1 h-auto! min-h-11 w-full py-2 whitespace-normal'
                onClick={() => void skipTo(next.at + 30 * 60_000)}
              >
                Skip to {shortDate(next.at)}, when {next.name} comes out
              </Outline>
            )}
          </>
        ) : (
          <p className='py-4 text-(--soft)'>No model has a day yet.</p>
        )}
        {out.length > 0 && (
          <ul className='mt-2'>
            {out.map((one) => (
              <li key={one.id} className='border-b border-(--line) last:border-0'>
                <button
                  type='button'
                  onClick={() => go(`/models/${encodeURIComponent(one.id)}`)}
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg py-3 text-left hover:bg-(--hover)',
                    RING
                  )}
                >
                  <span className='min-w-0'>
                    <span className='block text-[16px] leading-6 font-medium'>{one.name}</span>
                    <span className='block text-[13px] text-(--soft)'>{longDay(one.at)}</span>
                  </span>
                  <Standing word='out' />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Part>
      <form
        className='mt-8'
        onSubmit={(event) => {
          event.preventDefault();
          if (!text.trim() || asking === 'busy') return;
          tell(text.trim());
          setText('');
        }}
      >
        <textarea
          rows={2}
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
        <Outline type='submit' className='mt-2.5 h-11! w-full' disabled={!text.trim() || asking === 'busy'}>
          Tell them
        </Outline>
      </form>
      <Waiting work={lineupKey(lab.id)} text='They look at the calendar' onAgain={again} />
      {talk.length > 0 && (
        <ol className='mt-5 grid gap-3' aria-live='polite'>
          {talk.slice(-4).map((one) => (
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
      <RivalAnswers />
      <PeopleSay />
      <Others />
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
      <Invented name={lab.name} />
    </Body>
  );
}
