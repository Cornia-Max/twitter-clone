import { useEffect, useState } from 'react';
import cn from 'clsx';
import { openApp, openUrl, toast } from '@/os/api';
import { clock, useNow } from '@/kernel/clock';
import { timeAgo } from '@/ui/format';
import { localTime } from '@/world/orgs';
import { playerName } from '@/world/player';
import { AccountPicture, Btn, Empty, Icon, Sheet, TAP } from '../../shared/kit';
import { findSpots, metresBetween, standing } from '../../shared/places';
import { openAt, parseHours, weekLines } from '../hours';
import { maps, placePath, review, samePlace } from '../places';
import type { MapPlace, Review } from '../places';

/** Day of the week and minute at a place. Only close to where the player is: elsewhere its clock is not known. */
function useTimeAt(place: MapPlace): { day: number; minute: number } | null {
  const now = useNow(60_000);
  const me = standing();
  if (!me?.city.timezone || metresBetween(me, place) > 400_000) return null;
  const { hour, weekday } = localTime(me.city.timezone, now);
  return { day: weekday, minute: Math.floor(hour * 60 + 0.001) };
}

/** 'Open · Closes 11 PM', where the map knows the hours. */
export function OpenLine({ place }: { place: MapPlace }): React.JSX.Element | null {
  const at = useTimeAt(place);
  const week = place.more?.hours ? parseHours(place.more.hours) : null;
  if (!week || !at) return null;
  const { open, then } = openAt(week, at.day, at.minute);
  return (
    <span className='block text-sm text-(--sub)'>
      <span className={open ? 'text-[#188038] dark:text-[#81c995]' : 'text-[#c5221f] dark:text-[#f28b82]'}>
        {open ? 'Open' : 'Closed'}
      </span>
      {then && ` · ${then}`}
    </span>
  );
}

const Stars = ({ count, size = 14 }: { count: number; size?: number }): React.JSX.Element => (
  <span role='img' aria-label={`${count} of 5 stars`} className='inline-flex align-[-2px]'>
    {[1, 2, 3, 4, 5].map((n) => (
      <Icon
        key={n}
        name={n <= count ? 'star_fill' : 'star'}
        size={size}
        className={n <= count ? 'text-[#fbbc04]' : 'text-(--line)'}
      />
    ))}
  </span>
);

const useReview = (place: MapPlace): Review | undefined =>
  maps.use((s) => (s.reviews ?? []).find((one) => samePlace(one.place, place)));

/** The player's own stars. Nobody else's are shown: the map this is drawn from has none. */
export function OwnStars({ place }: { place: MapPlace }): React.JSX.Element | null {
  const mine = useReview(place);
  return mine ? (
    <span className='block text-sm text-(--sub)'>
      Your rating <Stars count={mine.stars} />
    </span>
  ) : null;
}

/** What the map knows about a place that was only touched on it, so that its page is not empty. */
export function useFacts(place: MapPlace): MapPlace['more'] {
  const [more, setMore] = useState(place.more);
  useEffect(() => {
    if (place.more || place.name === 'Dropped pin' || place.icon === 'home') return;
    let gone = false;
    void findSpots(place.name, { near: place, radius: 0.02, bounded: true, limit: 4 }).then((spots) => {
      const same = spots?.find((spot) => spot.more && metresBetween(spot, place) < 200);
      if (!gone && same) setMore(same.more);
    });
    return () => void (gone = true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the panel is made anew for every place
  }, []);
  return more;
}

const pictureOf = (name: string): string =>
  `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(name.replace(/^File:/, ''))}?width=800`;

export function PlacePicture({ place }: { place: MapPlace }): React.JSX.Element | null {
  const [bad, setBad] = useState(false);
  const file = place.more?.picture;
  if (!file || bad) return null;
  return (
    <button
      type='button'
      aria-label={`Photo of ${place.name} on Wikimedia Commons`}
      onClick={() =>
        openUrl(`https://commons.wikimedia.org/wiki/${encodeURIComponent(file.replace(/ /g, '_'))}`)
      }
      className='mx-5 mb-4 block w-[calc(100%-40px)] overflow-hidden rounded-2xl'
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a picture of a foreign site, already in the right size */}
      <img src={pictureOf(file)} alt='' onError={() => setBad(true)} className='h-48 w-full object-cover' />
    </button>
  );
}

/** Hours, telephone and page of a place, as lines of its panel. */
export function FactRows({ place }: { place: MapPlace }): React.JSX.Element {
  const at = useTimeAt(place);
  const [open, setOpen] = useState(false);
  const { hours, phone, website, cuisine } = place.more ?? {};
  const week = hours ? parseHours(hours) : null;
  const line = cn('flex min-h-13 w-full items-center gap-5 px-5 py-2 text-left text-[15px]', TAP);
  const number = phone?.split(/[;,/]/)[0].trim();
  return (
    <>
      {week && (
        <div>
          <button type='button' aria-expanded={open} onClick={() => setOpen(!open)} className={line}>
            <Icon name='schedule' size={22} className='text-(--primary)' />
            <span className='min-w-0 flex-1'>
              {at ? <OpenLine place={place} /> : weekLines(week, 1)[0].join(' ')}
            </span>
            <Icon name={open ? 'expand_less' : 'expand_more'} size={22} className='text-(--sub)' />
          </button>
          {open && (
            <dl className='grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 pr-5 pb-3 pl-[62px] text-sm'>
              {weekLines(week, at?.day ?? 1).map(([day, text], i) => (
                <div key={day} className={cn('contents', at && !i && '*:font-medium')}>
                  <dt>{day}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
      {number && (
        <button
          type='button'
          className={line}
          onClick={() => openApp('phone', `/dial?number=${encodeURIComponent(number)}`)}
        >
          <Icon name='call' size={22} className='text-(--primary)' /> {number}
        </button>
      )}
      {website && (
        <button type='button' className={line} onClick={() => openUrl(website)}>
          <Icon name='public' size={22} className='text-(--primary)' />
          <span className='min-w-0 flex-1 truncate'>
            {website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
          </span>
        </button>
      )}
      {cuisine && (
        <p className={cn(line, 'cursor-default')}>
          <Icon name='restaurant' size={22} className='text-(--primary)' />
          {cuisine
            .split(';')
            .map((one) => one.trim().replace(/_/g, ' '))
            .map((one) => one.charAt(0).toUpperCase() + one.slice(1))
            .join(', ')}
        </p>
      )}
    </>
  );
}

function ReviewSheet({
  place,
  stars,
  look,
  onClose
}: {
  place: MapPlace;
  stars: number;
  look: string;
  onClose: () => void;
}): React.JSX.Element {
  const mine = useReview(place);
  const [count, setCount] = useState(stars || mine?.stars || 0);
  const [text, setText] = useState(mine?.text ?? '');
  return (
    <Sheet open onClose={onClose} label={`Review ${place.name}`} className={look}>
      <div className='px-6 pb-4'>
        <h2 className='text-[22px] leading-7'>{place.name}</h2>
        <div className='flex items-center gap-3 pt-3 text-sm'>
          <AccountPicture size={36} />
          <span>
            <span className='block font-medium'>{playerName()}</span>
            <span className='text-(--sub)'>Posting publicly</span>
          </span>
        </div>
        <div className='flex justify-center gap-2 py-4'>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type='button'
              aria-label={`${n} stars`}
              onClick={() => setCount(n)}
              className='p-1'
            >
              <Icon
                name={n <= count ? 'star_fill' : 'star'}
                size={38}
                className={n <= count ? 'text-[#fbbc04]' : 'text-(--sub)'}
              />
            </button>
          ))}
        </div>
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={2000}
          rows={4}
          aria-label='Your review'
          placeholder='Share details of your own experience at this place'
          className='w-full resize-none rounded-lg border border-(--line) bg-transparent p-3 text-base outline-none focus:border-(--primary)'
        />
        <div className='flex justify-end gap-2 pt-3'>
          {mine && (
            <Btn
              onClick={() => {
                review(place, 0, '', clock.now());
                toast('Review deleted');
                onClose();
              }}
            >
              Delete
            </Btn>
          )}
          <Btn
            look='filled'
            disabled={!count}
            onClick={() => {
              review(place, count, text.trim(), clock.now());
              toast('Thanks for sharing!');
              onClose();
            }}
          >
            Post
          </Btn>
        </div>
      </div>
    </Sheet>
  );
}

/** "Rate and review" on the page of a place, and what the player wrote there. */
export function RateIt({ place, look }: { place: MapPlace; look: string }): React.JSX.Element {
  const mine = useReview(place);
  const [asked, setAsked] = useState<number>();
  return (
    <section className='border-t border-(--hair) px-5 py-4'>
      <h2 className='text-base font-medium'>{mine ? 'Your review' : 'Rate and review'}</h2>
      {mine ? (
        <button type='button' onClick={() => setAsked(0)} className='block w-full pt-2 text-left text-sm'>
          <Stars count={mine.stars} size={18} />{' '}
          <span className='text-(--sub)'>{timeAgo(mine.at, { style: 'long' })}</span>
          {mine.text && <span className='block pt-1 leading-5 whitespace-pre-line'>{mine.text}</span>}
        </button>
      ) : (
        <>
          <p className='text-sm text-(--sub)'>Share your experience to help others</p>
          <div className='flex items-center gap-3 pt-3'>
            <AccountPicture size={32} />
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type='button'
                aria-label={`Rate ${n} of 5 stars`}
                onClick={() => setAsked(n)}
                className={cn('rounded-full p-1', TAP)}
              >
                <Icon name='star' size={30} className='text-(--sub)' />
              </button>
            ))}
          </div>
        </>
      )}
      {asked !== undefined && (
        <ReviewSheet place={place} stars={asked} look={look} onClose={() => setAsked(undefined)} />
      )}
    </section>
  );
}

/** The third tab: what the player gave to the map. */
export function Contribute({
  go,
  close,
  look
}: {
  go: (path: string) => void;
  close: React.ReactNode;
  look: string;
}): React.JSX.Element {
  const {
    reviews = [],
    recent,
    saved
  } = maps.use((s) => ({
    reviews: s.reviews,
    recent: s.recent,
    saved: s.saved
  }));
  const [asked, setAsked] = useState<MapPlace>();
  const open = [...recent, ...saved].filter(
    (place, i, all) =>
      !['home', 'civic'].includes(place.icon) &&
      place.category !== 'Street' &&
      !reviews.some((one) => samePlace(one.place, place)) &&
      all.findIndex((other) => samePlace(other, place)) === i
  );
  return (
    <div>
      <header className='flex items-center gap-4 px-5 pb-4'>
        <AccountPicture size={52} />
        <div className='min-w-0 flex-1'>
          <h1 className='truncate text-[22px] leading-7'>{playerName()}</h1>
          <p className='text-sm text-(--sub)'>
            {reviews.length} {reviews.length === 1 ? 'review' : 'reviews'}
          </p>
        </div>
        {close}
      </header>
      {reviews.length > 0 && (
        <ul className='border-t border-(--hair)'>
          {reviews.map((one) => (
            <li key={placePath(one.place)}>
              <button
                type='button'
                onClick={() => go(placePath(one.place))}
                className={cn('block w-full px-5 py-3 text-left', TAP)}
              >
                <span className='block text-base font-medium'>{one.place.name}</span>
                <span className='block truncate text-sm text-(--sub)'>{one.place.address}</span>
                <span className='block pt-1 text-sm text-(--sub)'>
                  <Stars count={one.stars} size={16} /> {timeAgo(one.at, { style: 'long' })}
                </span>
                {one.text && <span className='line-clamp-3 block pt-1 text-sm leading-5'>{one.text}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <h2 className='border-t border-(--hair) px-5 pt-4 pb-1 text-base font-medium'>
        Rate places you looked at
      </h2>
      {open.length ? (
        <ul>
          {open.slice(0, 8).map((place) => (
            <li key={placePath(place)}>
              <button
                type='button'
                onClick={() => setAsked(place)}
                className={cn('flex w-full items-center gap-4 px-5 py-3 text-left', TAP)}
              >
                <span className='min-w-0 flex-1'>
                  <span className='block truncate text-base'>{place.name}</span>
                  <span className='block truncate text-sm text-(--sub)'>
                    {place.address || place.category}
                  </span>
                </span>
                <Stars count={0} size={20} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty icon='reviews' title='Nothing to rate yet'>
          Look for a restaurant or a shop you know, and it shows up here.
        </Empty>
      )}
      {asked && <ReviewSheet place={asked} stars={0} look={look} onClose={() => setAsked(undefined)} />}
    </div>
  );
}
