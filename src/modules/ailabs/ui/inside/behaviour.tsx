import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { openUrl, os } from '@/os/api';
import { Spinner } from '@/ui/spinner';
import { shortDate, timeAgo } from '@/ui/format';
import { Markdown } from '@/ui/markdown';
import {
  appKey,
  behaviour,
  dropExample,
  putIn,
  putKey,
  readTrialNow,
  showFew,
  stopTrial,
  toldNow,
  trialKey,
  tryIt,
  trying
} from '../../engine/inside/behaviour';
import { working } from '../../engine/inside/cast';
import { productOfLab } from '../../engine/inside/launch';
import { chatsOf, messages } from '../../engine/inside/messages';
import { inside, internalById, internalsOf } from '../../engine/inside/state';
import { productOf, useRules } from '../../engine/chat/rules';
import { liveModels, modelById, race } from '../../engine/race/state';
import { themeOf } from '../chat/app';
import { FIELD, Main, Outline, RING, TextLink } from '../chat/kit';
import { Body, Part, Said, Trouble, useLab, Waiting } from './kit';
import type { ProductId } from '../../engine/chat/products';

export const behaviourPath = (key: string): string => `/behaviour/${encodeURIComponent(key)}`;

/** Which assistant: the app itself, a model that is out, or one nobody outside has seen. */
export function Behaviours(): React.JSX.Element {
  const { lab, go } = useLab();
  const { models } = inside.use((s) => ({ models: s.models }));
  race.use((s) => s.real);
  behaviour.use((s) => s.versions);
  const app = productOfLab(lab.id);
  const out = liveModels()
    .filter((model) => model.labId === lab.id)
    .slice(0, 6);
  const row = (key: string, name: string, line: string): React.JSX.Element => (
    <li key={key} className='border-b border-(--line) last:border-0'>
      <button
        type='button'
        onClick={() => go(behaviourPath(key))}
        className={cn('w-full cursor-pointer rounded-lg py-3.5 text-left hover:bg-(--hover)', RING)}
      >
        <span className='block text-[17px] leading-6 font-medium'>{name}</span>
        <span className='line-clamp-2 text-[14px] leading-5 text-(--soft)'>{line}</span>
      </button>
    </li>
  );
  return (
    <Body title='How it behaves' text='What the assistant is told before every chat, in your own words.'>
      <ul className='mt-4'>
        {app &&
          row(
            appKey(lab.id),
            `${productOf(app.id).name}, whichever model answers`,
            toldNow(appKey(lab.id)) || 'Its usual manner'
          )}
        {out.map((model) => row(model.id, model.name, toldNow(model.id) || 'Its usual manner'))}
        {internalsOf(lab.id, models).map((model) =>
          row(model.id, model.launch?.name ?? model.codename, toldNow(model.id) || 'Its usual manner')
        )}
      </ul>
    </Body>
  );
}

function Answer({
  title,
  text,
  busy,
  product
}: {
  title: string;
  text: string;
  busy?: boolean;
  product?: ProductId;
}): React.JSX.Element {
  const dark = os.use((s) => s.theme === 'dark');
  return (
    <div className='min-w-0'>
      <p
        className={cn(
          'items-center gap-2 pb-2 text-[13px] font-semibold text-(--soft) @2xl/app:flex',
          busy ? 'flex' : 'hidden'
        )}
      >
        {title} {busy && <Spinner size={13} />}
      </p>
      <div
        className={cn(
          product && themeOf(product, dark),
          'min-h-24 rounded-xl border border-(--line) bg-(--page) p-4 text-(--ink)'
        )}
      >
        <div dir='auto' className='font-(family-name:--answer) text-[16px] leading-[25px] wrap-anywhere'>
          <Markdown text={text} />
        </div>
      </div>
    </div>
  );
}

export function Behaviour({ id }: { id: string }): React.JSX.Element {
  const { lab, go } = useLab();
  const app = productOfLab(lab.id);
  useRules(app?.id ?? 'claude');
  inside.use((s) => s.models);
  const isApp = id === appKey(lab.id);
  const internal = internalById(id);
  const model = isApp ? undefined : modelById(internal?.releasedAs ?? id);
  const { versions, trial, tries, saved, examples } = behaviour.use((s) => ({
    versions: s.versions[id],
    trial: s.trials[id],
    tries: s.tries[id],
    saved: s.drafts[id],
    examples: s.examples[lab.id]
  }));
  const { live } = trying.use((s) => ({ live: s.by[id] }));
  const { chats } = messages.use((s) => ({ chats: s.chats }));
  const { putting } = working.use((s) => ({ putting: s.by[putKey(id)] }));
  const [question, setQuestion] = useState('');
  const [half, setHalf] = useState<'today' | 'fresh'>('fresh');
  const now = useNow(60_000);
  const today = toldNow(id);
  const text = saved ?? today;
  const changed = text.trim() !== today.trim();
  const write = (words: string): void => behaviour.set((s) => void (s.drafts[id] = words));
  const name = isApp
    ? productOf(app!.id).name
    : (model?.name ?? internal?.launch?.name ?? internal?.codename ?? '');
  const outside = isApp || !!model;
  const last = tries?.at(-1);
  const shown = live ?? last;
  const suggestions = [
    ...(examples ?? []),
    ...chatsOf(lab.id, chats).flatMap(({ opening }) => (opening && opening.length < 300 ? [opening] : []))
  ]
    .filter((one, i, list) => list.indexOf(one) === i)
    .slice(0, 6);
  const ask = (words: string): void => {
    if (!words.trim() || live) return;
    setQuestion(words);
    void tryIt(id, words, text);
  };
  return (
    <Body
      title={`How ${name} behaves`}
      text='What it is told before every chat: tone, what comes first, how long it talks, its speciality, what it refuses.'
      aside={
        <TextLink className='flex items-center gap-1 py-2 text-[14px]' onClick={() => go('/behaviour')}>
          <ArrowLeft size={15} /> All
        </TextLink>
      }
    >
      <textarea
        rows={6}
        aria-label={`What ${name} is told`}
        placeholder='Answer in at most four sentences. Dry humour, never at the person’s cost. Ask back when something is missing.'
        value={text}
        maxLength={1200}
        onChange={(event) => write(event.target.value)}
        className={cn(FIELD, 'mt-4 text-[16px]! leading-6')}
      />
      <Part title='Try it' className='mt-6'>
        <form
          className='mt-4'
          onSubmit={(event) => {
            event.preventDefault();
            ask(question);
          }}
        >
          <textarea
            rows={2}
            aria-label='A message to try it with'
            placeholder='A message somebody would write'
            value={question}
            maxLength={3000}
            onChange={(event) => setQuestion(event.target.value)}
            className={cn(FIELD, 'text-[16px]!')}
          />
          <Main type='submit' className='mt-2.5 h-11! w-full' disabled={!question.trim() || !!live}>
            Show both answers
          </Main>
        </form>
        {suggestions.length > 0 && (
          <div
            className='no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4'
            aria-label='From the messages'
          >
            {suggestions.map((one) => (
              <button
                key={one}
                type='button'
                dir='auto'
                disabled={!!live}
                onClick={() => ask(one)}
                className={cn(
                  'min-h-11 w-56 shrink-0 cursor-pointer rounded-xl border border-(--line) px-3.5 py-2 text-left text-[14px] leading-5 hover:bg-(--hover)',
                  RING
                )}
              >
                <span className='line-clamp-2'>{one}</span>
              </button>
            ))}
          </div>
        )}
        {shown && (
          <div className='mt-5'>
            <p dir='auto' className='line-clamp-4 text-[15px] leading-[22px] text-(--soft)'>
              {shown.question}
            </p>
            {(!!live || !!shown.today || !!shown.fresh) && (
              <>
                <div className='mt-3 grid grid-cols-2 gap-1 rounded-xl bg-(--hover) p-1 @2xl/app:hidden'>
                  {(['today', 'fresh'] as const).map((side) => (
                    <button
                      key={side}
                      type='button'
                      aria-pressed={half === side}
                      onClick={() => setHalf(side)}
                      className={cn(
                        'h-10 cursor-pointer rounded-lg text-[15px]',
                        RING,
                        half === side ? 'bg-(--page) font-medium shadow-sm' : 'text-(--soft)'
                      )}
                    >
                      {side === 'today' ? 'Today' : 'With the new words'}
                    </button>
                  ))}
                </div>
                <div className='mt-3 grid grid-cols-[minmax(0,1fr)] gap-4 @2xl/app:grid-cols-2'>
                  {(['today', 'fresh'] as const).map((side) => (
                    <div key={side} className={cn(half !== side && 'hidden @2xl/app:block')}>
                      <Answer
                        title={side === 'today' ? 'Today' : 'With the new words'}
                        text={shown[side]}
                        busy={!!live}
                        product={app?.id}
                      />
                    </div>
                  ))}
                </div>
              </>
            )}
            {!live && last?.failed && <Trouble problem={last.failed} onAgain={() => ask(last.question)} />}
          </div>
        )}
        {!!examples?.length && (
          <details className='mt-4 text-[14px]'>
            <summary className='min-h-11 cursor-pointer py-3 text-(--soft)'>Messages you kept</summary>
            <ul>
              {examples.map((one) => (
                <li
                  key={one}
                  className='flex items-center justify-between gap-3 border-b border-(--line) last:border-0'
                >
                  <span dir='auto' className='line-clamp-2 min-w-0 py-2.5 text-[15px] leading-5'>
                    {one}
                  </span>
                  <TextLink className='shrink-0 py-3' onClick={() => dropExample(lab.id, one)}>
                    Remove
                  </TextLink>
                </li>
              ))}
            </ul>
          </details>
        )}
      </Part>
      {outside && (
        <Part title='Show it to a few people first'>
          {trial && !trial.heard && (
            <div className='py-4'>
              <p className='text-[15px] leading-6'>
                {trial.until > now
                  ? `A handful of people have it until ${shortDate(trial.until)}. What they say comes back then.`
                  : 'What they said is on its way.'}
              </p>
              <Waiting
                work={trialKey(id)}
                text='Reading what they said'
                onAgain={() => void readTrialNow(id)}
              />
              <Outline className='mt-3 h-11!' onClick={() => stopTrial(id)}>
                Take it back from them
              </Outline>
            </div>
          )}
          {trial?.heard && (
            <>
              <ul>
                {trial.heard.map((one) => (
                  <Said key={one.name} who={{ name: one.name, title: one.who }} text={one.text} />
                ))}
              </ul>
              {trial.keeper && (
                <div className='mt-2 rounded-xl bg-(--hover) px-4'>
                  <ul>
                    <Said who={trial.keeper.who} text={trial.keeper.text} />
                  </ul>
                </div>
              )}
              <TextLink className='mt-2 py-2.5' onClick={() => stopTrial(id)}>
                Put this away
              </TextLink>
            </>
          )}
          {!trial && (
            <div className='flex flex-wrap items-center gap-2 py-4'>
              {changed ? (
                [2, 4, 7].map((days) => (
                  <Outline key={days} className='h-11!' onClick={() => showFew(id, text, days)}>
                    For {days} days
                  </Outline>
                ))
              ) : (
                <p className='text-[15px] text-(--soft)'>Write something new above first.</p>
              )}
            </div>
          )}
        </Part>
      )}
      <Main
        className='mt-6 h-12! w-full text-[16px]!'
        disabled={!changed || putting === 'busy'}
        onClick={() => void putIn(id, text)}
      >
        {isApp ? 'Put it into the app' : outside ? `Tell ${name} from now on` : 'Give it this manner'}
      </Main>
      <Waiting work={putKey(id)} text='Going in' onAgain={() => void putIn(id, text)} />
      {!changed && !!versions?.length && isApp && app && (
        <Outline className='mt-2.5 h-11! w-full' onClick={() => openUrl(`https://${app.host}/`)}>
          Talk to it in the app
        </Outline>
      )}
      {!!versions?.length && (
        <Part title='Before'>
          <ul>
            {versions.toReversed().map((one, i) => (
              <li key={one.id} className='border-b border-(--line) py-3.5 last:border-0'>
                <p className='text-[15px] leading-[22px] whitespace-pre-wrap'>
                  {one.text || 'Its usual manner'}
                </p>
                <p className='mt-1 flex items-center gap-3 text-[13px] text-(--soft)'>
                  <span>
                    {one.by}, {timeAgo(one.at)}
                  </span>
                  {i === 0 ? (
                    <span className='font-medium text-(--good)'>In force</span>
                  ) : (
                    <TextLink className='py-2.5' onClick={() => write(one.text)}>
                      Take these words again
                    </TextLink>
                  )}
                </p>
              </li>
            ))}
          </ul>
        </Part>
      )}
    </Body>
  );
}
