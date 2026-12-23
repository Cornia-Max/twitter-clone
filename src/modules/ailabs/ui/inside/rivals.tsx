import { useEffect, useState } from 'react';
import cn from 'clsx';
import { useNow } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { shortDate, timeAgo } from '@/ui/format';
import { SimMark } from '@/ui/sim-mark';
import { once, working } from '../../engine/inside/cast';
import { messages, whatPeopleSay } from '../../engine/inside/messages';
import { lookAtPress, othersOf, press } from '../../engine/inside/others';
import { answers, answersTo, ownChart, postChart } from '../../engine/race/answer-back';
import { labEntry } from '../../engine/race/labs';
import { modelById, race } from '../../engine/race/state';
import { FIELD, Main, Outline, RING, TextLink } from '../chat/kit';
import { Part, Said, useLab, Waiting } from './kit';
import type { Answer, OwnChart } from '../../engine/race/answer-back';

const Chart = ({ media }: { media: NonNullable<Answer['chart']> }): React.JSX.Element => (
  <img
    src={media.url}
    alt={media.alt}
    width={media.width}
    height={media.height}
    className='mt-3 h-auto w-full rounded-xl border border-(--line)'
  />
);
const compose = (postUrl: string): string => `https://x.com/compose/post?url=${encodeURIComponent(postUrl)}`;

/** What rivals did about our last model, and what we can do about that. */
export function RivalAnswers(): React.JSX.Element | null {
  const { lab } = useLab();
  const { items, charts } = answers.use((s) => ({ items: s.items, charts: s.charts }));
  const { models } = race.use((s) => ({ models: s.sims }));
  const mine = answersTo(lab.id, items).slice(0, 3);
  const own = (charts ?? []).filter(({ labId }) => labId === lab.id).slice(0, 2);
  const ours = models.some((model) => model.labId === lab.id);
  if (!mine.length && !own.length && !ours) return null;
  return (
    <Part title={mine.length ? 'Rivals answer' : 'Our own chart'}>
      <ul>
        {mine.map((one) => (
          <OneAnswer key={one.id} one={one} />
        ))}
      </ul>
      <MakeChart />
      {own.map((one) => (
        <Drawn key={one.id} one={one} />
      ))}
    </Part>
  );
}

function OneAnswer({ one }: { one: Answer }): React.JSX.Element {
  const lab = labEntry(one.byLab);
  const ours = modelById(one.modelId);
  return (
    <li className='border-b border-(--line) py-4 last:border-0'>
      <p className='flex items-center gap-2.5'>
        <BrandLogo brand={lab?.brand ?? ''} size={28} variant='tile' />
        <span className='min-w-0 flex-1 text-[16px] leading-5 font-medium'>
          {lab?.name}
          <span className='block text-[13px] font-normal text-(--soft)'>
            {one.kind === 'price' ? 'Cut a price' : one.kind === 'release' ? 'Released a model' : 'Posted'}{' '}
            after {ours?.name}, {timeAgo(one.at)}
          </span>
        </span>
        <SimMark provenance='simulated' />
      </p>
      <p className='mt-2.5 text-[15px] leading-[23px]'>{one.text}</p>
      {one.chart && <Chart media={one.chart} />}
      {one.ours && (
        <p className='mt-3 rounded-xl bg-(--hover) px-4 py-3 text-[15px] leading-[22px]'>
          {one.ours.text}
          <span className='mt-1 block text-[13px] text-(--soft)'>
            <span className='font-medium text-(--ink)'>{one.ours.who.name}</span>, {one.ours.who.title}
          </span>
        </p>
      )}
      {one.postUrl && (
        <div className='mt-3 flex flex-wrap gap-2'>
          {/\/status\//.test(one.postUrl) && (
            <Outline className='h-11!' onClick={() => openUrl(compose(one.postUrl!))}>
              Quote it
            </Outline>
          )}
          <Outline className='h-11!' onClick={() => openUrl(one.postUrl!)}>
            {/\/status\//.test(one.postUrl) ? 'Answer it on X' : 'See it on X'}
          </Outline>
        </div>
      )}
    </li>
  );
}

const chartKey = (labId: string): string => `chart:${labId}`;
function MakeChart(): React.JSX.Element {
  const { lab } = useLab();
  const [text, setText] = useState('');
  const [last, setLast] = useState('');
  const { state } = working.use((s) => ({ state: s.by[chartKey(lab.id)] }));
  const make = (words: string): void => {
    setLast(words);
    void once(chartKey(lab.id), () => ownChart(lab.id, words));
  };
  return (
    <form
      className='py-4'
      onSubmit={(event) => {
        event.preventDefault();
        if (!text.trim() || state === 'busy') return;
        make(text.trim());
        setText('');
      }}
    >
      <textarea
        rows={2}
        aria-label='What our own chart should show'
        placeholder='Tell the team what our own chart should show'
        value={text}
        maxLength={600}
        onChange={(event) => setText(event.target.value)}
        className={cn(FIELD, 'text-[16px]!')}
      />
      <Main type='submit' className='mt-2.5 h-11! w-full' disabled={!text.trim() || state === 'busy'}>
        Make the chart
      </Main>
      <Waiting
        work={chartKey(lab.id)}
        text='They draw it from the published results'
        onAgain={() => last && make(last)}
      />
    </form>
  );
}

function Drawn({ one }: { one: OwnChart }): React.JSX.Element {
  const { lab } = useLab();
  const [text, setText] = useState(one.text);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <div className='border-t border-(--line) pt-4 pb-5'>
      <ul>
        <Said who={one.who} text={one.said} />
      </ul>
      {one.media && <Chart media={one.media} />}
      {one.postUrl ? (
        <Outline className='mt-3 h-11!' onClick={() => openUrl(one.postUrl!)}>
          See the post on X
        </Outline>
      ) : (
        <>
          <textarea
            rows={3}
            aria-label='The post that goes with it'
            value={text}
            maxLength={280}
            onChange={(event) => setText(event.target.value)}
            className={cn(FIELD, 'mt-3 text-[16px]!')}
          />
          <Main
            className='mt-2.5 h-11! w-full'
            disabled={!text.trim()}
            onClick={() => setProblem(postChart(one.id, text))}
          >
            Post it as {lab.name}
          </Main>
          {problem && (
            <p role='alert' className='mt-2 text-[14px] text-(--danger)'>
              {problem}
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** Three voices, each with the way to where it was said. */
export function PeopleSay(): React.JSX.Element | null {
  const { lab, go } = useLab();
  messages.use((s) => s.chats);
  const quotes = whatPeopleSay(lab.id);
  if (!quotes.length) return null;
  return (
    <Part
      title='What people say'
      aside={
        <TextLink className='py-1 text-[14px]' onClick={() => go('/messages')}>
          All messages
        </TextLink>
      }
    >
      <ul>
        {quotes.map((one) => (
          <li key={one.id} className='border-b border-(--line) last:border-0'>
            <button
              type='button'
              onClick={() => (one.path ? go(one.path) : one.url && openUrl(one.url))}
              className={cn(
                '-mx-3 w-[calc(100%+24px)] px-3 cursor-pointer rounded-lg py-3.5 text-left hover:bg-(--hover)',
                RING
              )}
            >
              <span dir='auto' className='line-clamp-3 text-[15px] leading-[22px]'>
                “{one.text}”
              </span>
              <span className='mt-1 block text-[13px] text-(--soft)'>{one.who}</span>
            </button>
          </li>
        ))}
      </ul>
    </Part>
  );
}

/** One line for every rival: what came, and what the press says is coming. */
export function Others(): React.JSX.Element | null {
  const { lab } = useLab();
  const now = useNow(60_000);
  race.use((s) => s.real);
  race.use((s) => s.sims);
  press.use((s) => s.byLab);
  useEffect(() => {
    void lookAtPress(lab.id);
  }, [lab.id]);
  const list = othersOf(lab.id, now);
  if (!list.length) return null;
  return (
    <Part title='The others'>
      <ul>
        {list.map((one) => (
          <li key={one.labId} className='border-b border-(--line) py-3.5 last:border-0'>
            <div className='flex items-start gap-3'>
              <BrandLogo brand={one.brand} size={28} variant='tile' />
              <div className='min-w-0 flex-1'>
                <p className='text-[16px] leading-7 font-medium'>{one.name}</p>
                {one.out.length > 0 && (
                  <div className='no-scrollbar -mr-4 mt-1 flex gap-2 overflow-x-auto pr-4'>
                    {one.out.map((model) => (
                      <button
                        key={model.id}
                        type='button'
                        onClick={() => openUrl(model.url)}
                        className={cn(
                          'min-h-11 shrink-0 cursor-pointer rounded-xl border border-(--line) px-3 py-1.5 text-left hover:bg-(--hover)',
                          RING
                        )}
                      >
                        <span className='flex items-center gap-1.5 text-[14px] leading-5 whitespace-nowrap'>
                          {model.name} {!model.real && <SimMark provenance='simulated' />}
                        </span>
                        <span className='block text-[13px] leading-4 text-(--soft)'>
                          {shortDate(model.at)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {one.coming && (
                  <button
                    type='button'
                    onClick={() => openUrl(one.coming!.url)}
                    className={cn('mt-1.5 min-h-11 w-full cursor-pointer rounded-lg py-1.5 text-left', RING)}
                  >
                    <span className='line-clamp-2 text-[14px] leading-5'>{one.coming.title}</span>
                    <span className='mt-0.5 flex items-center gap-1.5 text-[13px] text-(--soft)'>
                      {one.coming.source || 'In the press'}, {shortDate(one.coming.at)}
                      {!one.coming.real && <SimMark provenance='simulated' />}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </Part>
  );
}
