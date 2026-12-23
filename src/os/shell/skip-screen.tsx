import { useEffect, useMemo, useRef } from 'react';
import cn from 'clsx';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarX2,
  ChevronRight,
  DoorOpen,
  Newspaper,
  Package,
  ShipWheel,
  TriangleAlert
} from 'lucide-react';
import { DAY, MINUTE, SECOND, useNow } from '@/kernel/clock';
import { restScreens } from '@/kernel/rest';
import { unfinishedTasks } from '@/kernel/scheduler';
import { closeSkip, skip, stopSkip } from '@/kernel/skip';
import { heldBy as stillHeldBy } from '@/kernel/time';
import { notifications } from '@/world/comms';
import { headlines } from '@/world/headlines';
import { recap, useArrivals } from '@/world/meanwhile';
import { usd } from '@/world/money';
import { useActor } from '@/world/actors';
import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import { duration, plural } from '@/ui/format';
import { getApp, isInstalled, openApp, openUrl, os } from '../api';
import { Wallpaper } from '../wallpapers';
import { whenUnlocked } from './lock';
import { openNotification } from './notifications';
import { clockTime } from './time';
import type { OsNotification } from '@/contracts/comms';
import type { Ms } from '@/contracts/common';
import type { Skip } from '@/kernel/skip';
import type { Recap } from '@/world/meanwhile';

/** The year is said when it is another one than where the skip began. */
const yearSince = (at: Ms, from: Ms): Intl.DateTimeFormatOptions =>
  new Date(at).getFullYear() === new Date(from).getFullYear() ? {} : { year: 'numeric' };
const dayLine = (at: Ms, from: Ms): string =>
  new Date(at).toLocaleDateString([], {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    ...yearSince(at, from)
  });
const shortLine = (at: Ms, from = at): string =>
  new Date(at).toLocaleDateString([], { month: 'short', day: 'numeric', ...yearSince(at, from) }) +
  `, ${new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;

const PILL =
  'h-14 w-full max-w-[420px] shrink-0 rounded-full text-[16px] font-medium outline-offset-4 outline-white transition-[background-color,scale] active:scale-[.98] focus-visible:outline-2';
const CARD = 'rounded-[24px] bg-white/12 px-4 text-left';

function BigTime({ at, from, small }: { at: Ms; from: Ms; small?: boolean }): React.JSX.Element {
  return (
    <div className='text-center'>
      <p
        className={cn(
          'font-medium tracking-[-0.03em] tabular-nums',
          small ? 'text-[56px] leading-[60px]' : 'text-[92px] leading-[96px]'
        )}
      >
        {clockTime(at)}
      </p>
      <p className='mt-1 text-[18px] opacity-90'>{dayLine(at, from)}</p>
    </div>
  );
}

function Arrival({ item }: { item: OsNotification }): React.JSX.Element {
  const app = getApp(item.appId);
  return (
    <motion.li
      initial={{ opacity: 0, y: -18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.22 }}
      className={cn(CARD, 'flex items-center gap-3 py-3')}
    >
      <BrandLogo brand={app?.brand ?? item.appId} size={34} variant='tile' className='rounded-full!' />
      <span className='min-w-0 flex-1'>
        <span className='flex items-baseline gap-2'>
          <span className='min-w-0 flex-1 truncate text-[14px] leading-5 font-medium'>{item.title}</span>
          <span className='shrink-0 text-[12px] opacity-75'>{shortLine(item.at)}</span>
        </span>
        <span className='block truncate text-[13px] leading-[18px] opacity-85'>{item.body}</span>
      </span>
    </motion.li>
  );
}

/** What this screen shows itself. */
const SHOWN = [skip.name, notifications.name, os.name];

function Running({ now }: { now: Skip }): React.JSX.Element {
  useEffect(() => restScreens(SHOWN), []);
  const arrivals = useArrivals(now.from + 1, 4);
  const share = (now.at - now.from) / (now.to - now.from);
  const stopping = now.stage === 'stopping';
  return (
    <>
      <div className='flex w-full flex-col items-center pt-[9cqh] [@container(height<700px)]:pt-4'>
        <BigTime at={now.at} from={now.from} />
        <div
          role='progressbar'
          aria-label='Skipping ahead'
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(share * 100)}
          className='mt-8 h-1.5 w-full max-w-[320px] overflow-hidden rounded-full bg-white/25'
        >
          <div
            className='h-full origin-left rounded-full bg-[var(--accent)] transition-transform duration-150 ease-linear'
            style={{ transform: `scaleX(${share})` }}
          />
        </div>
        <p className='mt-3 h-5 text-[14px] opacity-85' aria-live='polite'>
          {stopping
            ? 'Stopping…'
            : now.waiting
              ? 'Somebody is making up their mind…'
              : `Until ${shortLine(now.to, now.from)}`}
        </p>
      </div>
      <ul className='mt-6 flex min-h-0 w-full max-w-[440px] flex-1 flex-col gap-2 overflow-hidden'>
        <AnimatePresence initial={false}>
          {arrivals.map((item) => (
            <Arrival key={item.id} item={item} />
          ))}
        </AnimatePresence>
      </ul>
      <button
        autoFocus
        disabled={stopping}
        className={cn(PILL, 'bg-white/20 hover:bg-white/28 disabled:opacity-60')}
        onClick={stopSkip}
      >
        Stop here
      </button>
    </>
  );
}

/** Leaves the recap for the place a line is about. */
const go = (appId: string, path?: string): void => {
  closeSkip();
  whenUnlocked(() => openApp(appId, path));
};

function Line({
  icon,
  title,
  detail,
  end,
  full,
  onClick
}: {
  icon: React.ReactNode;
  title: string;
  detail?: string;
  end?: React.ReactNode;
  /** Too important to be cut short. */
  full?: boolean;
  onClick?: () => void;
}): React.JSX.Element {
  const body = (
    <>
      <span className='grid w-9 shrink-0 place-items-center'>{icon}</span>
      <span className='min-w-0 flex-1'>
        <span className={cn('block text-[15px] leading-5 font-medium', full ? 'line-clamp-2' : 'truncate')}>
          {title}
        </span>
        {detail && (
          <span
            className={cn('block text-[13px] leading-[18px] opacity-80', full ? 'line-clamp-3' : 'truncate')}
          >
            {detail}
          </span>
        )}
      </span>
      {end && <span className='shrink-0 text-[14px] font-medium tabular-nums'>{end}</span>}
      {onClick && <ChevronRight size={18} className='-mr-1 shrink-0 opacity-60' />}
    </>
  );
  const look = 'flex min-h-[60px] w-full items-center gap-3 py-2.5 text-left';
  return onClick ? (
    <button className={cn(look, 'outline-white focus-visible:outline-2')} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className={look}>{body}</div>
  );
}

/** Who made the news. A paper stands in for somebody the phone has no picture of. */
function Maker({ actorId = '' }: { actorId?: string }): React.JSX.Element {
  const actor = useActor(actorId);
  return actor ? <Avatar src={actor.avatarUrl} name={actor.name} size={34} /> : <Newspaper size={22} />;
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }): React.JSX.Element => (
  <section>
    <h2 className='px-4 pb-1.5 text-[13px] font-medium opacity-80'>{title}</h2>
    <div className={cn(CARD, 'divide-y divide-white/12')}>{children}</div>
  </section>
);

function MoneySection({ money }: { money: NonNullable<Recap['money']> }): React.JSX.Element {
  const open = isInstalled('bank') ? () => go('bank', '/') : undefined;
  const names = (sign: 1 | -1): string =>
    money.biggest
      .filter(({ cents }) => Math.sign(cents) === sign)
      .map(({ name }) => name)
      .join(', ');
  return (
    <Section title='Money'>
      {money.inCents > 0 && (
        <Line
          icon={<ArrowDownLeft size={22} />}
          title='Came in'
          detail={names(1)}
          end={usd(money.inCents)}
          onClick={open}
        />
      )}
      {money.outCents > 0 && (
        <Line
          icon={<ArrowUpRight size={22} />}
          title='Went out'
          detail={names(-1)}
          end={usd(money.outCents)}
          onClick={open}
        />
      )}
      {money.declined > 0 && (
        <Line
          icon={<ArrowUpRight size={22} />}
          title={plural(money.declined, 'payment was declined', 'payments were declined')}
          onClick={open}
        />
      )}
    </Section>
  );
}

function Over({ now }: { now: Skip }): React.JSX.Element {
  // Late answers still come in while the player is reading.
  const items = notifications.use((s) => s.items);
  const news = headlines.use((s) => s.items);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- read again whenever something else arrives
  const { deputies, industry, trouble, apps, money, deliveries, missed } = useMemo(
    () => recap(now.from, now.at),
    [now, items, news]
  );
  useNow(SECOND);
  // The car stops first; who stands at the door comes a moment later, and then there is somewhere to go.
  const heldBy = now.heldBy && (stillHeldBy() ?? now.heldBy);
  const empty =
    !heldBy && ![deputies, trouble, apps, deliveries, missed, industry].some((list) => list.length) && !money;
  // To the minute: between the tap and the start lie a few seconds.
  const passed = now.at - now.from;
  const unit = passed > 3 * DAY ? DAY : MINUTE;
  const later = Math.max(1, Math.round(passed / unit)) * unit;
  return (
    <>
      <div className='pt-6'>
        <BigTime at={now.at} from={now.from} small />
        <p className='mt-1.5 text-center text-[14px] opacity-80'>
          {duration(later, 'long')} later
          {now.at < now.to && (heldBy ? ', because you are needed' : ', where you stopped')}
        </p>
      </div>
      <div className='thin-scrollbar mt-6 min-h-0 w-full max-w-[440px] flex-1 overflow-y-auto'>
        <div className='flex flex-col gap-5 pb-4'>
          {empty && (
            <p className='px-6 pt-10 text-center text-[15px] opacity-85'>
              A quiet time. Nothing that concerns you has happened.
            </p>
          )}
          {heldBy && (
            <Section title='Now'>
              <Line
                full
                icon={<DoorOpen size={22} />}
                title={heldBy.why}
                detail={heldBy.open && 'Tap to go there'}
                onClick={heldBy.open && (() => heldBy.open && go(heldBy.open.appId, heldBy.open.path))}
              />
            </Section>
          )}
          {trouble.length > 0 && (
            <Section title='Needs you'>
              {trouble.slice(0, 6).map((one) => (
                <Line
                  key={one.title + one.path}
                  full
                  icon={<TriangleAlert size={22} />}
                  title={one.title}
                  detail={one.detail}
                  onClick={isInstalled(one.appId) ? () => go(one.appId, one.path) : undefined}
                />
              ))}
            </Section>
          )}
          {deputies.length > 0 && (
            <Section title='Autopilot'>
              {deputies.map((one) => (
                <Line
                  key={one.path}
                  full
                  icon={<ShipWheel size={22} />}
                  title={[
                    `${plural(one.decided, 'decision', 'decisions')} for ${one.name}`,
                    one.spentCents > 0 && `${usd(one.spentCents)} spent`,
                    one.open > 0 && plural(one.open, 'question for you', 'questions for you')
                  ]
                    .filter(Boolean)
                    .join(', ')}
                  detail={one.did.join('. ')}
                  onClick={() => go(one.appId, one.path)}
                />
              ))}
            </Section>
          )}
          {missed.length > 0 && (
            <Section title='Missed'>
              {missed.slice(0, 6).map((one) => (
                <Line
                  key={one.title + one.at}
                  icon={<CalendarX2 size={22} />}
                  title={one.title}
                  detail={shortLine(one.at)}
                  onClick={() => go(one.appId, one.path)}
                />
              ))}
            </Section>
          )}
          {industry.length > 0 && (
            <Section title='While you were away'>
              {industry.slice(0, 10).map((one) => (
                <Line
                  key={one.title}
                  full
                  icon={<Maker actorId={one.actorId} />}
                  title={one.title}
                  detail={`${one.own ? 'Your company, ' : ''}${shortLine(one.at)}`}
                  onClick={() => {
                    const to = one.open;
                    if ('appId' in to) return go(to.appId, to.path);
                    closeSkip();
                    whenUnlocked(() => openUrl(to.url));
                  }}
                />
              ))}
            </Section>
          )}
          {money && <MoneySection money={money} />}
          {deliveries.length > 0 && (
            <Section title='Delivered'>
              {deliveries.slice(0, 5).map((parcel) => (
                <Line
                  key={parcel.title + parcel.at}
                  icon={<Package size={22} />}
                  title={parcel.title}
                  detail={shortLine(parcel.at)}
                  onClick={isInstalled('amazon') ? () => go('amazon', '/orders') : undefined}
                />
              ))}
            </Section>
          )}
          {apps.length > 0 && (
            <Section title='New for you'>
              {apps.slice(0, 10).map(({ appId, count, newest, same }) => {
                const app = getApp(appId);
                return (
                  <Line
                    key={appId}
                    icon={
                      <BrandLogo
                        brand={app?.brand ?? appId}
                        size={34}
                        variant='tile'
                        className='rounded-full!'
                      />
                    }
                    title={
                      count === 1
                        ? newest.title
                        : same
                          ? `${newest.title}, ${count} times`
                          : `${app?.name ?? appId}: ${count} new`
                    }
                    detail={
                      count === 1 || same || newest.body.startsWith(newest.title)
                        ? newest.body
                        : [newest.title, newest.body].filter(Boolean).join(': ')
                    }
                    onClick={
                      count === 1
                        ? () => {
                            closeSkip();
                            openNotification(newest);
                          }
                        : () => go(appId)
                    }
                  />
                );
              })}
            </Section>
          )}
          {unfinishedTasks() > 0 && (
            <p className='px-4 text-center text-[13px] opacity-80'>
              Some answers are still being written. They arrive in a moment.
            </p>
          )}
        </div>
      </div>
      <button
        autoFocus
        className={cn(PILL, 'mt-3 bg-white text-black hover:bg-white/90')}
        onClick={closeSkip}
      >
        Continue
      </button>
    </>
  );
}

/** Covers the phone while time is being skipped, and tells afterwards what the player has missed. */
export function SkipScreen(): React.JSX.Element {
  const now = skip.use((s) => s.now);
  const wallpaper = os.use((s) => s.wallpaper);
  const panel = useRef<HTMLDivElement>(null);
  const over = now?.stage === 'over';
  useEffect(() => {
    // The button that was under the finger is gone.
    if (now) panel.current?.querySelector('button')?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the page changes, not with every step
  }, [over, !now]);
  return (
    <AnimatePresence>
      {now && (
        <motion.div
          ref={panel}
          role='dialog'
          aria-modal
          aria-label={over ? 'What happened meanwhile' : 'Skipping ahead'}
          className='@container-size absolute inset-0 z-[68] overflow-hidden bg-black font-google text-white [--accent:#fff]'
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.18 } }}
          transition={{ duration: 0.25 }}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <Wallpaper id={wallpaper} className='absolute inset-0 h-full w-full scale-110 blur-2xl' />
          <div className='absolute inset-0 bg-black/55' />
          <div className='absolute inset-0 flex flex-col items-center px-5 pt-12 pb-8'>
            {over ? <Over now={now} /> : <Running now={now} />}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
