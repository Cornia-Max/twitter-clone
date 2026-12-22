import { useEffect } from 'react';
import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { useMediaUrl } from '@/ui/media';
import { SimMark } from '@/ui/sim-mark';
import { isInstalled, openApp, openUrl, share, toast } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { cardHue } from '../../engine/calls/calls';
import { calls } from '../../engine/calls/state';
import {
  contactOf,
  isBlocked,
  ownCard,
  removeContact,
  restoreContact,
  setBlocked,
  setLabels,
  toggleFavourite,
  useContacts
} from '../../engine/contacts';
import { contactsState } from '../../engine/contacts-state';
import { numberKey, prettyNumber } from '../../engine/numbers';
import { dayText } from '../../engine/time';
import { confirmThat, copy, Empty, Icon, IconBtn, More, TAP, Face } from '../kit';
import { useCall } from '../phone/dial-pad';
import { shortTime } from '../messages/list';
import { cardText, nextBirthday } from './app';
import { pickLabels } from './organize';
import type { SurfaceProps } from '@/contracts/module';
import type { ReactNode } from 'react';
import type { IconName } from '../kit';

export function Person({
  id,
  navigate,
  back
}: {
  id: string;
  navigate: SurfaceProps['navigate'];
  back: () => void;
}): React.JSX.Element {
  useContacts();
  calls.use();
  const google = useAccount('google');
  const { call, refused } = useCall();
  const mine = id === 'me';
  const own = ownCard();
  const c = mine
    ? own && {
        ...own,
        emails: google?.email ? [{ value: google.email, label: 'Google Account' }] : own.emails
      }
    : contactOf(id);
  const cover = useMediaUrl(c?.business ? undefined : c?.photo);
  useEffect(() => {
    if (mine) return;
    contactsState.set((s) => {
      s.viewed = [{ id, at: clock.now() }, ...s.viewed.filter((v) => v.id !== id)].slice(0, 20);
    });
  }, [id, mine]);

  if (!c)
    return (
      <section className='h-full'>
        <IconBtn icon='arrow_back' label='Back' onClick={back} className='m-2' />
        <Empty icon='person_off' title='This contact is gone' text='It was deleted, or it is in the trash' />
      </section>
    );

  const phone = c.phones[0]?.value;
  const mail = c.emails[0]?.value;
  const blocked = !!phone && isBlocked(phone);
  const hue = cardHue(c.name);
  const text = (number: string): void => openApp('messages', `/thread/${encodeURIComponent(number)}`);
  const write = (to: string): void => openApp('gmail', `/compose?to=${encodeURIComponent(to)}`);
  const last = phone && calls.get().log.find((e) => numberKey(e.number) === numberKey(phone));
  const next = c.birthday ? nextBirthday(c.birthday) : undefined;

  const pills: [IconName, string, (() => void) | undefined][] = [
    ['call_fill', 'Call', phone ? () => call(phone) : undefined],
    ['chat_bubble_fill', 'Message', phone ? () => text(phone) : undefined],
    ['mail_fill', 'Email', mail ? () => write(mail) : undefined]
  ];
  const { x, discord, linkedin, github, huggingface } = c.handles;
  const apps: { app: string; name: string; text: string; icon: IconName; open: () => void }[] = [
    x && {
      app: 'x',
      name: 'X',
      text: `@${x.replace(/^@/, '')}`,
      icon: 'alternate_email',
      open: () => openApp('x', `/${x.replace(/^@/, '')}`)
    },
    discord &&
      c.actorId && {
        app: 'discord',
        name: 'Discord',
        text: discord,
        icon: 'textsms',
        open: () => openApp('discord', `/channels/@me/actor/${c.actorId}`)
      },
    linkedin && {
      app: 'linkedin',
      name: 'LinkedIn',
      text: linkedin.replace(/^.*\/in\//, ''),
      icon: 'work',
      open: () => openApp('linkedin', `/in/${linkedin.replace(/^.*\/in\//, '')}`)
    },
    github && {
      app: 'github',
      name: 'GitHub',
      text: github,
      icon: 'stream',
      open: () => openUrl(`https://github.com/${github}`)
    },
    huggingface && {
      app: 'huggingface',
      name: 'Hugging Face',
      text: huggingface,
      icon: 'mood',
      open: () => openUrl(`https://huggingface.co/${huggingface}`)
    }
  ].filter((a) => !!a) as never;

  return (
    <section className='h-full overflow-y-auto pb-16'>
      <div className='relative'>
        <div
          className='relative h-60 overflow-hidden'
          style={{
            background: `linear-gradient(150deg, hsl(${hue} 55% 78%), hsl(${(hue + 45) % 360} 50% 62%))`
          }}
        >
          {cover && (
            <img src={cover} alt='' className='size-full scale-125 object-cover opacity-90 blur-2xl' />
          )}
        </div>
        <div className='absolute inset-x-0 top-3 flex items-center gap-2 px-3 text-[#1F1F1F]'>
          <IconBtn icon='arrow_back' label='Back' size={40} onClick={back} className='bg-white/80' />
          <span className='flex-1' />
          {!mine && (
            <>
              <IconBtn
                icon={c.favourite ? 'star_fill' : 'star'}
                label={c.favourite ? 'Remove from favorites' : 'Add to favorites'}
                size={40}
                pressed={c.favourite}
                onClick={() => toggleFavourite(c.id)}
                className={cn('bg-white/80', c.favourite && 'text-[#0B57D0]')}
              />
              <IconBtn
                icon='edit'
                label='Edit contact'
                size={40}
                onClick={() => navigate(`/edit/${c.id}`)}
                className='bg-white/80'
              />
            </>
          )}
          <More
            size={40}
            className='bg-white/80'
            items={[
              { label: 'Share', onSelect: () => void share({ title: c.name, text: cardText(c) }) },
              !mine && {
                label: 'Labels',
                onSelect: () => void pickLabels(c.labels).then((labels) => labels && setLabels(c.id, labels))
              },
              !mine &&
                !!phone && {
                  label: blocked ? 'Unblock numbers' : 'Block numbers',
                  onSelect: () => {
                    if (blocked) return c.phones.forEach((p) => setBlocked(p.value, false));
                    void confirmThat({
                      title: `Block ${c.name}?`,
                      text: 'You will no longer get calls or texts from them.',
                      yes: 'Block'
                    }).then((yes) => yes && c.phones.forEach((p) => setBlocked(p.value, true)));
                  }
                },
              !mine && {
                label: 'Delete',
                danger: true,
                onSelect: () =>
                  void confirmThat({
                    title: 'Delete contact?',
                    text: `${c.name} will be moved to the trash and deleted for good after 30 days.`,
                    yes: 'Delete'
                  }).then((yes) => {
                    if (!yes) return;
                    removeContact(c.id);
                    back();
                    toast('1 contact deleted', {
                      label: 'Undo',
                      run: () => restoreContact(c.id)
                    });
                  })
              }
            ]}
          />
        </div>
        <Face
          name={c.name}
          src={c.photo}
          size={184}
          business={c.business}
          className='absolute top-40 left-1/2 -translate-x-1/2 shadow-[0_0_0_4px_var(--page)]'
        />
      </div>
      <div className='mx-auto max-w-[36rem] px-2.5 pt-28'>
        <h1 className='flex items-center justify-center gap-2 text-center text-[32px] leading-10'>
          {c.name}
          {c.real && <SimMark provenance='simulated' />}
        </h1>
        {(c.title || c.company) && (
          <p className='mt-1 text-center text-(--sub)'>
            {[c.title && c.title[0].toUpperCase() + c.title.slice(1), c.company].filter(Boolean).join(' • ')}
          </p>
        )}
        {!!c.labels.length && (
          <div className='mt-3 flex flex-wrap justify-center gap-2'>
            {c.labels.map((label) => (
              <button
                key={label}
                type='button'
                onClick={() => navigate(`/contacts?label=${encodeURIComponent(label)}`)}
                className={cn(
                  'flex h-7 items-center gap-1.5 rounded-lg border border-(--line) px-2.5 text-xs text-(--sub)',
                  TAP
                )}
              >
                <Icon name='label' size={14} /> {label}
              </button>
            ))}
          </div>
        )}
        {blocked && (
          <p className='mt-4 rounded-xl bg-(--error-tint) px-4 py-3 text-sm'>
            This contact is blocked. You will not get their calls and texts.
          </p>
        )}
        {!mine && (
          <div className='mt-6 flex justify-center gap-2'>
            {pills.map(([icon, label, run]) => (
              <button
                key={label}
                type='button'
                disabled={!run}
                onClick={run}
                className='group w-24 text-xs font-medium outline-none disabled:opacity-38'
              >
                <span
                  className={cn(
                    'mb-2 grid h-14 place-items-center rounded-full bg-(--active) text-(--on-active)',
                    TAP,
                    'group-focus-visible:ring-2'
                  )}
                >
                  <Icon name={icon} />
                </span>
                {label}
              </button>
            ))}
          </div>
        )}
        <Card>
          {c.phones.map((p, i) => (
            <Line
              key={p.value}
              icon={i ? undefined : 'call'}
              text={prettyNumber(p.value)}
              sub={p.label}
              copy={prettyNumber(p.value)}
              onClick={mine ? undefined : () => call(p.value)}
            >
              {!mine && (
                <IconBtn
                  icon='chat_bubble'
                  label={`Message ${prettyNumber(p.value)}`}
                  onClick={() => text(p.value)}
                  className='text-(--sub)'
                />
              )}
            </Line>
          ))}
          {c.emails.map((e, i) => (
            <Line
              key={e.value}
              icon={i ? undefined : 'mail'}
              text={e.value}
              sub={e.label}
              copy={e.value}
              onClick={mine ? undefined : () => write(e.value)}
            />
          ))}
          {c.address && (
            <Line
              icon='location_on'
              text={c.address}
              sub='Home'
              copy={c.address}
              onClick={() =>
                openUrl(`https://www.google.com/maps/search/${encodeURIComponent(c.address ?? '')}`)
              }
            >
              <Icon name='directions' className='mr-3 text-(--sub)' />
            </Line>
          )}
          {c.website && (
            <Line
              icon='public'
              text={c.website.replace(/^https?:\/\/(www\.)?|\/$/g, '')}
              sub='Website'
              copy={c.website}
              onClick={() =>
                openUrl(/^https?:/.test(c.website ?? '') ? (c.website ?? '') : `https://${c.website}`)
              }
            />
          )}
          {c.birthday && next && (
            <Line
              icon='cake'
              text={
                dayText(next.day, { month: 'long', day: 'numeric' }) +
                (/^\d{4}/.test(c.birthday) ? `, ${c.birthday.slice(0, 4)}` : '')
              }
              sub={
                next.inDays
                  ? `Birthday • in ${next.inDays} ${next.inDays === 1 ? 'day' : 'days'}`
                  : 'Birthday • today'
              }
            />
          )}
          {!c.phones.length && !c.emails.length && (
            <button
              type='button'
              onClick={() => navigate(`/edit/${c.id}`)}
              className={cn('flex h-16 w-full items-center gap-4 px-4 text-(--primary)', TAP)}
            >
              <Icon name='add_call' /> Add a phone number or email
            </button>
          )}
        </Card>
        {!!apps.length && (
          <Card title='Connected apps'>
            {apps.map((a) => (
              <Line key={a.app} icon={a.icon} text={a.name} sub={a.text} onClick={a.open}>
                {!isInstalled(a.app) && a.app !== 'github' && a.app !== 'huggingface' && (
                  <span className='mr-3 text-xs text-(--sub)'>Not installed</span>
                )}
              </Line>
            ))}
          </Card>
        )}
        {!mine && (c.lastContactAt || last) && (
          <Card title='Last contact'>
            {last && (
              <Line
                icon={
                  last.outcome === 'missed'
                    ? 'call_missed'
                    : last.direction === 'in'
                      ? 'call_received'
                      : 'call_made'
                }
                text={
                  last.outcome === 'missed'
                    ? 'Missed call'
                    : last.direction === 'in'
                      ? 'Incoming call'
                      : 'Outgoing call'
                }
                sub={shortTime(last.at, clock.now())}
                onClick={() => openApp('phone', `/history/${encodeURIComponent(last.number)}`)}
              />
            )}
            {c.lastContactAt && (
              <Line icon='history' text='In touch' sub={shortTime(c.lastContactAt, clock.now())} />
            )}
          </Card>
        )}
        {c.notes && (
          <Card title='Notes'>
            <p className='px-4 py-4 text-sm leading-5 whitespace-pre-wrap'>{c.notes}</p>
          </Card>
        )}
        {mine && (
          <p className='px-4 pt-4 text-center text-sm text-(--sub)'>
            Name and picture come from your profile. Change them in Settings.
          </p>
        )}
      </div>
      {refused}
    </section>
  );
}

const Card = ({ title, children }: { title?: string; children: ReactNode }): React.JSX.Element => (
  <>
    {title && <h2 className='px-2 pt-6 pb-2 text-sm font-medium'>{title}</h2>}
    <div className={cn('space-y-0.5 overflow-hidden rounded-xl *:bg-(--surface)', !title && 'mt-6')}>
      {children}
    </div>
  </>
);

function Line({
  icon,
  text,
  sub,
  onClick,
  copy: copied,
  children
}: {
  icon?: IconName;
  text: string;
  sub?: string;
  onClick?: () => void;
  /** What a right click or long press copies. */
  copy?: string;
  children?: ReactNode;
}): React.JSX.Element {
  const Tag = onClick ? 'button' : 'div';
  return (
    <div className='flex items-center'>
      <Tag
        type={onClick ? 'button' : undefined}
        onClick={onClick}
        onContextMenu={(event) => {
          if (!copied) return;
          event.preventDefault();
          void copy(copied);
        }}
        className={cn('flex min-h-16 min-w-0 flex-1 items-center gap-4 px-4 py-2 text-left', onClick && TAP)}
      >
        <span className='size-6 text-(--sub)'>{icon && <Icon name={icon} />}</span>
        <span className='min-w-0 flex-1'>
          <span className='block [overflow-wrap:anywhere]'>{text}</span>
          {sub && <span className='block text-sm text-(--sub)'>{sub}</span>}
        </span>
      </Tag>
      {children}
    </div>
  );
}
