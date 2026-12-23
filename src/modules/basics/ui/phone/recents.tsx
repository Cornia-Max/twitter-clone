import { useEffect, useState } from 'react';
import cn from 'clsx';
import { MINUTE, useNow } from '@/kernel/clock';
import { openApp } from '@/os/api';
import { dismissNotifications } from '@/world/comms';
import { SimMark } from '@/ui/sim-mark';
import { running } from '@/world/autopilot';
import { botName, phoneTalks, setLetRing } from '@/world/autopilot/calls';
import { actors } from '@/world/actors';
import { calls } from '../../engine/calls/state';
import { contactsState } from '../../engine/contacts-state';
import { isBlocked, setBlocked } from '../../engine/contacts';
import { shownAt } from '../../engine/directory';
import { numberKey, prettyNumber } from '../../engine/numbers';
import { addDays, clockText, dayAt, dayText, deviceZone } from '../../engine/time';
import { confirmThat, Empty, Face, Icon, IconBtn, Setting, Switch, TAP } from '../kit';
import { shortTime } from '../messages/list';
import { callTime } from './call-screen';
import type { LogEntry } from '../../engine/calls/state';
import type { SurfaceProps } from '@/contracts/module';
import type { IconName } from '../kit';

const ARROW: Record<LogEntry['outcome'], IconName> = {
  answered: 'call_made',
  voicemail: 'call_made',
  cancelled: 'call_made',
  no_answer: 'call_made',
  busy: 'call_made',
  failed: 'call_made',
  missed: 'call_missed',
  declined: 'block'
};
const WORD: Record<LogEntry['outcome'], string> = {
  answered: '',
  voicemail: 'Voicemail',
  cancelled: 'Cancelled',
  no_answer: 'No answer',
  busy: 'Busy',
  failed: 'Not connected',
  missed: 'Missed',
  declined: 'Declined'
};
const arrow = (e: LogEntry): IconName =>
  e.direction === 'in' && e.outcome === 'answered' ? 'call_received' : ARROW[e.outcome];

type Only = 'all' | 'missed' | 'contacts' | 'spam';
const CHIPS: [Only, string][] = [
  ['all', 'All'],
  ['missed', 'Missed'],
  ['contacts', 'Contacts'],
  ['spam', 'Spam']
];
const FITS: Record<Only, (entry: LogEntry) => boolean> = {
  all: () => true,
  missed: ({ outcome }) => outcome === 'missed',
  contacts: ({ number }) => !!shownAt(number).contactId,
  spam: ({ spam }) => !!spam
};
const NONE: Record<Only, string> = {
  all: '',
  missed: 'No missed calls',
  contacts: 'No calls with your contacts yet',
  spam: 'No suspected spam'
};

export function Recents({
  onCall,
  navigate
}: {
  onCall: (number: string) => void;
  navigate: SurfaceProps['navigate'];
}): React.JSX.Element {
  const { log } = calls.use();
  contactsState.use();
  actors.use((s) => Object.keys(s.byId).length);
  const [open, setOpen] = useState<string | null>(null);
  const [only, setOnly] = useState<Only>('all');
  const now = useNow(MINUTE / 2);
  const zone = deviceZone();
  useEffect(() => {
    if (!log.some(({ seen }) => !seen)) return;
    calls.set((s) => {
      for (const entry of s.log) entry.seen = true;
    });
    dismissNotifications((n) => n.appId === 'phone' && Boolean(n.group?.startsWith('calls')));
  }, [log]);

  if (!log.length)
    return (
      <Empty icon='history' title='Your call log is empty' text='Calls you make and get will show up here' />
    );

  // Calls with the same number after each other are one row.
  const rows: LogEntry[][] = [];
  for (const entry of log.filter(FITS[only]).toSorted((a, b) => b.at - a.at)) {
    const last = rows.at(-1);
    if (
      last &&
      numberKey(last[0].number) === numberKey(entry.number) &&
      dayAt(last[0].at, zone) === dayAt(entry.at, zone)
    )
      last.push(entry);
    else rows.push([entry]);
  }
  const today = dayAt(now, zone);
  const headOf = (at: number): string => {
    const day = dayAt(at, zone);
    return day === today ? 'Today' : day === addDays(today, -1) ? 'Yesterday' : 'Older';
  };
  return (
    <>
      <div
        role='group'
        aria-label='Which calls'
        className='flex gap-2 overflow-x-auto px-4 pt-3 [scrollbar-width:none]'
      >
        {CHIPS.map(([id, label]) => (
          <button
            key={id}
            type='button'
            aria-pressed={only === id}
            onClick={() => setOnly(id)}
            className={cn(
              'flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-medium',
              only === id ? 'bg-(--active) text-(--on-active)' : 'border border-(--line) text-(--sub)',
              TAP
            )}
          >
            {only === id && <Icon name='check' size={18} />}
            {label}
          </button>
        ))}
      </div>
      {!rows.length && <p className='px-6 py-10 text-center text-sm text-(--sub)'>{NONE[only]}</p>}
      <ul className='px-3'>
        {rows.map((entries, i) => {
          const [entry] = entries;
          const head = headOf(entry.at);
          const shown = shownAt(entry.number);
          const missed = entry.outcome === 'missed';
          const isOpen = open === entry.id;
          const blocked = isBlocked(entry.number);
          return (
            <li key={entry.id}>
              {(!i || headOf(rows[i - 1][0].at) !== head) && (
                <h2 className='px-3 pt-5 pb-2 text-sm font-medium text-(--sub)'>{head}</h2>
              )}
              <div
                className={cn(
                  'mb-0.5 overflow-hidden bg-(--surface) transition-[border-radius] dark:bg-(--high)',
                  isOpen
                    ? 'my-1 rounded-3xl'
                    : cn(
                        'rounded-[4px]',
                        (!i || headOf(rows[i - 1][0].at) !== head) && 'rounded-t-[20px]',
                        (i === rows.length - 1 || headOf(rows[i + 1][0].at) !== head) && 'rounded-b-[20px]'
                      )
                )}
              >
                <div className='flex items-center'>
                  <button
                    type='button'
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : entry.id)}
                    className={cn(
                      'flex h-[72px] min-w-0 flex-1 items-center gap-4 rounded-3xl pl-3 text-left',
                      TAP
                    )}
                  >
                    <Face
                      name={shown.name}
                      src={shown.avatarUrl}
                      size={44}
                      unknown={!shown.known}
                      business={shown.business}
                    />
                    <span className='min-w-0'>
                      <span className={cn('flex items-center gap-1.5 text-base', missed && 'text-(--error)')}>
                        <span className='truncate'>{shown.name}</span>
                        {entries.length > 1 && <span>({entries.length})</span>}
                        {shown.simulated && <SimMark provenance='simulated' />}
                      </span>
                      <span className='flex items-center gap-1 text-sm text-(--sub)'>
                        <Icon
                          name={arrow(entry)}
                          size={16}
                          className={cn(
                            'shrink-0',
                            missed ? 'text-(--error)' : 'text-(--green-ink,var(--sub))'
                          )}
                        />
                        <span className='truncate'>
                          {[
                            entry.spam && 'Suspected spam',
                            entry.bot &&
                              `${entry.bot} ${entry.direction === 'in' ? 'took' : 'made'} this call, ${callTime(entry.durationMs)}`,
                            WORD[entry.outcome] ||
                              (shown.business ? 'Business' : shown.known ? 'Mobile' : ''),
                            shown.business && entry.as && entry.subject,
                            shortTime(entry.at, now)
                          ]
                            .filter(Boolean)
                            .join(' • ')}
                        </span>
                      </span>
                    </span>
                  </button>
                  <IconBtn
                    icon='call'
                    label={`Call ${shown.name}`}
                    onClick={() => onCall(entry.number)}
                    className='mr-1 text-(--sub)'
                  />
                </div>
                {isOpen && (
                  <div className='grid grid-cols-4 border-t border-(--hair) pt-1 pb-2'>
                    {(
                      [
                        [
                          'chat',
                          'Message',
                          () => openApp('messages', `/thread/${encodeURIComponent(entry.number)}`)
                        ],
                        shown.contactId
                          ? ['person', 'Contact', () => openApp('contacts', `/person/${shown.contactId}`)]
                          : [
                              'person_add',
                              'Add contact',
                              () => openApp('contacts', `/new?phone=${encodeURIComponent(entry.number)}`)
                            ],
                        [
                          'history',
                          'History',
                          () => navigate(`/history/${encodeURIComponent(entry.number)}`)
                        ],
                        [
                          'block',
                          blocked ? 'Unblock' : 'Block/report',
                          () => {
                            if (blocked) return setBlocked(entry.number, false);
                            void confirmThat({
                              title: `Block ${shown.name}?`,
                              text: 'You will no longer get calls or texts from this number.',
                              yes: 'Block'
                            }).then((yes) => yes && setBlocked(entry.number, true));
                          }
                        ]
                      ] as [IconName, string, () => void][]
                    ).map(([icon, label, run]) => (
                      <button
                        key={label}
                        type='button'
                        onClick={run}
                        className={cn('flex flex-col items-center gap-1.5 rounded-2xl py-2.5 text-xs', TAP)}
                      >
                        <Icon name={icon} className='text-(--sub)' />
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function History({
  number,
  call,
  onCall,
  back
}: {
  number: string;
  /** The one to read. */
  call?: string | null;
  onCall: (number: string) => void;
  back: () => void;
}): React.JSX.Element {
  const { log } = calls.use();
  const [open, setOpen] = useState<string | null>(call ?? null);
  const { letRing } = phoneTalks.use((s) => ({ letRing: s.letRing }));
  const zone = deviceZone();
  const shown = shownAt(number);
  const entries = log.filter((e) => numberKey(e.number) === numberKey(number));
  return (
    <section className='flex h-full flex-col'>
      <header className='flex h-16 shrink-0 items-center gap-2 px-1'>
        <IconBtn icon='arrow_back' label='Back' onClick={back} />
        <Face
          name={shown.name}
          src={shown.avatarUrl}
          size={36}
          unknown={!shown.known}
          business={shown.business}
        />
        <span className='min-w-0 flex-1'>
          <span className='block truncate text-lg leading-6'>{shown.name}</span>
          {shown.known && <span className='block text-xs text-(--sub)'>{prettyNumber(number)}</span>}
        </span>
        <IconBtn icon='call' label='Call' onClick={() => onCall(number)} />
      </header>
      <div className='mx-auto min-h-0 w-full max-w-[44rem] flex-1 overflow-y-auto px-3 pb-10'>
        {shown.actorId && running().length > 0 && (
          <div className='mb-3 overflow-hidden rounded-3xl bg-(--surface)'>
            <Setting title='Let it ring for me' text={`${botName()} does not pick up when they call.`}>
              <Switch
                label='Let it ring for me'
                on={letRing.includes(shown.actorId)}
                onChange={(on) => setLetRing(shown.actorId!, on)}
              />
            </Setting>
          </div>
        )}
        <div className='overflow-hidden rounded-3xl bg-(--surface)'>
          {entries.map((entry) => {
            const talk = entry.lines?.filter(({ from }) => from !== 'note');
            const day = dayAt(entry.at, zone);
            return (
              <div key={entry.id} className='border-b border-(--hair) last:border-0'>
                <button
                  type='button'
                  disabled={!talk?.length}
                  aria-expanded={open === entry.id}
                  onClick={() => setOpen(open === entry.id ? null : entry.id)}
                  className={cn(
                    'flex min-h-16 w-full items-center gap-4 px-5 py-3 text-left',
                    TAP,
                    'disabled:opacity-100'
                  )}
                >
                  <Icon
                    name={arrow(entry)}
                    size={20}
                    className={entry.outcome === 'missed' ? 'text-(--error)' : 'text-(--sub)'}
                  />
                  <span className='flex-1'>
                    <span className='block'>
                      {WORD[entry.outcome] || (entry.direction === 'in' ? 'Incoming call' : 'Outgoing call')}
                    </span>
                    <span className='block text-sm text-(--sub)'>
                      {dayText(day, { weekday: 'short', month: 'short', day: 'numeric' })},{' '}
                      {clockText(entry.at, zone)}
                      {!!entry.durationMs && ` • ${callTime(entry.durationMs)}`}
                    </span>
                    {entry.bot && (
                      <span className='block text-sm text-(--sub)'>
                        {entry.direction === 'in'
                          ? `${entry.bot} took this call`
                          : `${entry.bot} made this call`}
                        {entry.tookOver && ', then you took over'}
                      </span>
                    )}
                  </span>
                  {!!talk?.length && <Icon name='closed_caption' className='text-(--sub)' />}
                </button>
                {open === entry.id && (
                  <div className='space-y-2 px-5 pb-5'>
                    {talk?.map((line, i) => (
                      <p key={i} className='text-sm leading-5'>
                        <span className='font-medium'>
                          {line.from === 'player'
                            ? line.bot
                              ? entry.bot
                              : 'You'
                            : line.from === 'them'
                              ? shown.name
                              : line.from === 'screen'
                                ? 'Call Screen'
                                : 'Recording'}
                          :{' '}
                        </span>
                        <span className='text-(--sub)'>{line.text}</span>
                      </p>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {!entries.length && <p className='p-6 text-sm text-(--sub)'>No calls with this number yet</p>}
        </div>
      </div>
    </section>
  );
}
