import { useEffect, useState } from 'react';
import cn from 'clsx';
import { ChevronRight, FastForward, MessageCircle } from 'lucide-react';
import { clock, useNow } from '@/kernel/clock';
import { skipTo } from '@/kernel/skip';
import { tryService } from '@/kernel/services';
import { openApp, openUrl, toast } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { shortDate } from '@/ui/format';
import { HtmlFrame } from '@/ui/html-frame';
import { currentAccount } from '@/world/accounts';
import { useActor } from '@/world/actors';
import { useSeats } from '@/world/seats';
import { productOf } from '../../engine/chat/rules';
import { drop, hold, notesUrl, releaseNow, tryEarly } from '../../engine/inside/build';
import { buildersOf, castCrew, crewKey, crews, needsCrew } from '../../engine/inside/crew';
import { features, featuresOf, SPOTS } from '../../engine/inside/features';
import { productOfLab } from '../../engine/inside/launch';
import { FEATURE_ICONS } from '../chat/added';
import { FIELD, Main, Outline, RING, Switch, TextLink } from '../chat/kit';
import { Body, Invented, longDay, Part, useLab, Waiting } from './kit';
import type { AppFeature } from '../../engine/inside/features';

/** Opens the conversation with somebody of the staff, and says something in it when there is something to say. */
export function reach(companyId: string, actorId: string, text = ''): void {
  const there = tryService('hq')?.reach(companyId, actorId, text);
  if (there) openApp(there.app, there.path);
  else toast('They do not work here any more');
}

const Face = ({ id, name, size }: { id: string; name: string; size: number }): React.JSX.Element => {
  const actor = useActor(id);
  return <Avatar src={actor?.avatarUrl} name={name} size={size} />;
};

export const standing = (one: AppFeature): string =>
  one.stage === 'out'
    ? `Out since ${shortDate(one.outAt ?? one.dueAt)}`
    : one.stage === 'preview'
      ? one.held
        ? 'Waits for your word'
        : `Ready to try, out on ${shortDate(one.dueAt)}`
      : `Being built, out on ${shortDate(one.dueAt)}`;

/** Something new for the app, as a row: whose it is and how far. */
export function FeatureRow({ one, open }: { one: AppFeature; open: () => void }): React.JSX.Element {
  const Icon = FEATURE_ICONS[one.icon];
  return (
    <li className='border-b border-(--line) last:border-0'>
      <button
        type='button'
        onClick={open}
        className={cn(
          'flex w-full cursor-pointer items-center gap-3.5 rounded-lg py-3.5 text-left hover:bg-(--hover)',
          RING
        )}
      >
        <span className='grid size-10 shrink-0 place-items-center rounded-xl bg-(--hover)'>
          <Icon size={19} strokeWidth={1.7} />
        </span>
        <span className='min-w-0 flex-1'>
          <span className='block truncate text-[16px] leading-6 font-medium'>{one.name}</span>
          <span className='block truncate text-[13px] leading-5 text-(--soft)'>
            {standing(one)} · {one.by.name}
          </span>
        </span>
        <ChevronRight size={18} className='shrink-0 text-(--faint)' />
      </button>
    </li>
  );
}

export function Team(): React.JSX.Element {
  const { lab, chair, go } = useLab();
  useSeats();
  crews.use((s) => s.by);
  features.use((s) => s.byId);
  useNow(5000);
  const [to, setTo] = useState<string>();
  const [text, setText] = useState('');
  const missing = needsCrew(lab.id);
  useEffect(() => {
    if (missing) void castCrew(lab.id);
  }, [missing, lab.id]);
  const people = buildersOf(lab.id);
  const chosen = people.find(({ actorId }) => actorId === to) ?? people[0];
  const list = featuresOf(lab.id);
  const app = productOfLab(lab.id);
  const ready = tryService('hq')?.inside(chair.companyId)?.ready;
  return (
    <Body
      title='The engineers'
      text={
        app
          ? `Tell one of them what ${productOf(app.id).name} should be able to do. They ask back, say what it takes, and build it.`
          : `${lab.name} has no chat app in this world, so they work on the API and the site.`
      }
    >
      {!ready && (
        <p role='status' className='py-6 text-(--soft)'>
          The staff files are still being put together. That takes a minute or two after the appointment.
        </p>
      )}
      {people.length > 0 && chosen && (
        <form
          className='mt-5'
          onSubmit={(event) => {
            event.preventDefault();
            if (!text.trim()) return;
            reach(chair.companyId, chosen.actorId, text.trim());
            setText('');
          }}
        >
          <label className='block'>
            <span className='sr-only'>What do you want built?</span>
            <textarea
              rows={3}
              value={text}
              maxLength={2000}
              onChange={(event) => setText(event.target.value)}
              placeholder='What do you want built?'
              className={cn(FIELD, 'text-[16px]!')}
            />
          </label>
          <Main type='submit' className='mt-2.5 h-11! w-full' disabled={!text.trim()}>
            Tell {chosen.name.split(' ')[0]}
          </Main>
        </form>
      )}
      <Part title='Who is there'>
        <ul>
          {people.map((one) => {
            const builds = list.find((entry) => entry.by.id === one.actorId && entry.stage !== 'out');
            return (
              <li
                key={one.actorId}
                className='flex items-center gap-1 border-b border-(--line) last:border-0'
              >
                <button
                  type='button'
                  aria-pressed={one.actorId === chosen?.actorId}
                  onClick={() => setTo(one.actorId)}
                  className={cn(
                    'flex min-w-0 flex-1 cursor-pointer items-center gap-3.5 rounded-lg py-3 text-left hover:bg-(--hover)',
                    RING
                  )}
                >
                  <span
                    className={cn(
                      'shrink-0 rounded-full p-0.5',
                      one.actorId === chosen?.actorId && 'ring-2 ring-(--bar)'
                    )}
                  >
                    <Face id={one.actorId} name={one.name} size={42} />
                  </span>
                  <span className='min-w-0'>
                    <span className='block truncate text-[16px] leading-6 font-medium'>{one.name}</span>
                    <span className='block truncate text-[13px] leading-5 text-(--soft)'>
                      {one.trade ?? one.title}
                    </span>
                    <span className='block text-[13px] leading-5 text-(--soft) first-letter:uppercase'>
                      {builds ? `Building ${builds.name}` : one.doing}
                    </span>
                  </span>
                </button>
                <button
                  type='button'
                  aria-label={`Chat with ${one.name}`}
                  onClick={() => reach(chair.companyId, one.actorId)}
                  className={cn(
                    'grid size-11 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-(--hover)',
                    RING
                  )}
                >
                  <MessageCircle size={20} strokeWidth={1.7} />
                </button>
              </li>
            );
          })}
        </ul>
        <Waiting
          work={crewKey(lab.id)}
          text='Finding out who builds what'
          onAgain={() => void castCrew(lab.id)}
        />
      </Part>
      {app && (
        <Part title='What you ordered'>
          {list.length ? (
            <ul>
              {list.map((one) => (
                <FeatureRow key={one.id} one={one} open={() => go(`/team/${encodeURIComponent(one.id)}`)} />
              ))}
            </ul>
          ) : (
            <p className='py-4 text-(--soft)'>
              Nothing yet. What they agree to build shows up here, with the day it is ready.
            </p>
          )}
        </Part>
      )}
      <Invented name={lab.name} />
    </Body>
  );
}

export function FeaturePage({ one }: { one: AppFeature }): React.JSX.Element {
  const { lab, chair, go } = useLab();
  const now = useNow(10_000);
  const [dropping, setDropping] = useState(false);
  const app = productOfLab(lab.id)!;
  const product = productOf(app.id);
  const out = one.stage === 'out';
  const notes = notesUrl(lab.id);
  // Claude asks who is there and then goes on to the page. The others show their first screen to anybody.
  const openInApp = (): void => {
    if (one.stage === 'preview') tryEarly(one.id, true);
    openUrl(
      `https://${product.host}/${one.spot === 'page' && (currentAccount(app.id) || app.id === 'claude') ? `tools/${one.id}` : ''}`
    );
  };
  // The next moment at which there is something to see.
  const soon = one.stage === 'building' ? one.startedAt + one.days * 0.35 * 86_400_000 : out ? 0 : one.dueAt;
  return (
    <Body
      title={one.name}
      text={one.what}
      aside={
        <TextLink className='text-[14px]' onClick={() => go('/team')}>
          Engineers
        </TextLink>
      }
    >
      <p className='mt-3 text-[15px] font-medium'>
        {out
          ? `Everybody has had it since ${longDay(one.outAt ?? one.dueAt)}.`
          : one.stage === 'building'
            ? one.dueAt < now
              ? `${one.by.name.split(' ')[0]} is still on it. It should have been out on ${longDay(one.dueAt)}.`
              : `${one.by.name.split(' ')[0]} is building it. Out on ${longDay(one.dueAt)}.`
            : one.held
              ? 'Finished, and waits for your word.'
              : `Ready to try. Out for everybody on ${longDay(one.dueAt)}.`}
      </p>
      <p className='mt-1 text-[14px] text-(--soft)'>{SPOTS[one.spot]}.</p>
      <div className='mt-4 flex flex-wrap gap-2'>
        {one.stage !== 'building' && (
          <Main className='h-11!' onClick={openInApp}>
            {out ? `Open it in ${product.name}` : `Try it in ${product.name}`}
          </Main>
        )}
        <Outline className='h-11!' onClick={() => reach(chair.companyId, one.by.id)}>
          <MessageCircle size={16} /> {one.by.name.split(' ')[0]}
        </Outline>
        {!out && soon > now && (
          <Outline className='h-11!' onClick={() => void skipTo(soon + 2 * 60_000)}>
            <FastForward size={16} /> Skip to {shortDate(soon)}
          </Outline>
        )}
        {out && notes && one.url && (
          <Outline className='h-11!' onClick={() => openUrl(notes)}>
            Release notes
          </Outline>
        )}
      </div>
      {one.stage === 'preview' && (
        <div className='mt-6 divide-y divide-(--line) border-y border-(--line)'>
          <div className='flex items-center justify-between gap-4 py-3.5'>
            <span>
              <span className='font-medium'>Early access</span>
              <span className='block text-[13px] text-(--soft)'>
                You have it in your own app already. Nobody else does.
              </span>
            </span>
            <Switch on={!!one.early} onChange={(on) => tryEarly(one.id, on)} label='Early access' />
          </div>
          <div className='flex items-center justify-between gap-4 py-3.5'>
            <span>
              <span className='font-medium'>Wait for my word</span>
              <span className='block text-[13px] text-(--soft)'>
                It does not go out by itself on its day.
              </span>
            </span>
            <Switch on={!!one.held} onChange={(on) => hold(one.id, on)} label='Wait for my word' />
          </div>
        </div>
      )}
      {one.html && (
        <Part title='How it looks'>
          <div className='mt-3 h-[420px] overflow-hidden rounded-xl border border-(--line)'>
            <HtmlFrame
              html={`<script>window.app={saved:null,ask:function(){},save:function(){}}</script>${one.html}`}
              css=':root{--page:#fff;--box:#fff;--ink:#141413;--soft:#5e5d59;--line:#dedcd6;--accent:#c6613f;--accent-ink:#fff}'
              scripts
              title={one.name}
            />
          </div>
        </Part>
      )}
      <Part title='How it went'>
        <ol className='py-1'>
          {one.log.map((entry) => (
            <li key={`${entry.at}${entry.text}`} className='flex gap-4 py-2 text-[15px] leading-[22px]'>
              <span className='w-14 shrink-0 text-[13px] text-(--soft)'>{shortDate(entry.at)}</span>
              <span className='min-w-0'>{entry.text}</span>
            </li>
          ))}
        </ol>
        {one.price && (
          <p className='pb-2 text-[14px] leading-5 text-(--soft)'>
            What {one.by.name.split(' ')[0]} said it takes: {one.price}
          </p>
        )}
      </Part>
      <div className='mt-6 flex flex-wrap gap-2'>
        {one.stage === 'preview' && (
          <Outline className='h-11!' onClick={() => releaseNow(one.id)}>
            {one.repaired ? 'Let it out now' : 'Let it out now, without the review'}
          </Outline>
        )}
        {dropping ? (
          <>
            <Outline
              className='h-11! text-(--danger)!'
              onClick={() => {
                drop(one.id, '', clock.now());
                go('/team', { replace: true });
              }}
            >
              {out ? `Yes, take it out of ${product.name}` : 'Yes, give it up'}
            </Outline>
            <Outline className='h-11!' onClick={() => setDropping(false)}>
              Keep it
            </Outline>
          </>
        ) : (
          <Outline className='h-11!' onClick={() => setDropping(true)}>
            {out ? 'Take it out again' : 'Give it up'}
          </Outline>
        )}
      </div>
    </Body>
  );
}
