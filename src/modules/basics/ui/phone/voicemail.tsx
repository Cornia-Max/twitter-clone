import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { MINUTE, useNow } from '@/kernel/clock';
import { openApp, toast } from '@/os/api';
import { dismissNotifications } from '@/world/comms';
import { SimMark } from '@/ui/sim-mark';
import { canSpeak, speak } from '../../engine/calls/speech';
import { calls } from '../../engine/calls/state';
import { shownAt } from '../../engine/directory';
import { Empty, Face, Icon, IconBtn, TAP } from '../kit';
import { shortTime } from '../messages/list';
import type { Voicemail } from '../../engine/calls/state';

const clockOf = (ms: number): string =>
  `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

export function Voicemails({ onCall }: { onCall: (number: string) => void }): React.JSX.Element {
  const { voicemails } = calls.use();
  const [open, setOpen] = useState<string | null>(null);
  const now = useNow(MINUTE / 2);
  if (!voicemails.length)
    return (
      <Empty
        icon='voicemail'
        title='No voicemails'
        text='When somebody leaves you a message, you can read and hear it here'
      />
    );
  return (
    <ul className='space-y-1 px-3 pt-4'>
      {voicemails.map((mail) => {
        const shown = shownAt(mail.number);
        const isOpen = open === mail.id;
        return (
          <li
            key={mail.id}
            className={cn('overflow-hidden rounded-3xl', isOpen && 'bg-(--surface) dark:bg-(--high)')}
          >
            <button
              type='button'
              aria-expanded={isOpen}
              onClick={() => {
                setOpen(isOpen ? null : mail.id);
                calls.set((s) => {
                  const item = s.voicemails.find(({ id }) => id === mail.id);
                  if (item) item.heard = true;
                });
                dismissNotifications(
                  (n) => n.appId === 'phone' && Boolean(n.group?.startsWith('voicemail')) && n.at === mail.at
                );
              }}
              className={cn('flex w-full items-start gap-4 rounded-3xl p-3 text-left', TAP)}
            >
              <Face
                name={shown.name}
                src={shown.avatarUrl}
                size={44}
                unknown={!shown.known}
                business={shown.business}
              />
              <span className='min-w-0 flex-1'>
                <span className={cn('flex items-center gap-1.5 text-base', !mail.heard && 'font-bold')}>
                  <span className='truncate'>
                    {mail.as && shown.business ? `${mail.as.name}, ${shown.name}` : shown.name}
                  </span>
                  {shown.simulated && <SimMark provenance='simulated' />}
                </span>
                <span className='flex items-center gap-1 text-sm text-(--sub)'>
                  <Icon name='voicemail' size={16} /> {shortTime(mail.at, now)} • {clockOf(mail.durationMs)}
                </span>
                {!isOpen && (
                  <span className='mt-1 line-clamp-2 text-sm leading-5 text-(--sub)'>{mail.text}</span>
                )}
              </span>
              {!mail.heard && <span aria-label='New' className='mt-2 size-2.5 rounded-full bg-(--primary)' />}
            </button>
            {isOpen && (
              <>
                <p className='px-5 pt-1 pb-3 text-base leading-6'>{mail.text}</p>
                <Player mail={mail} />
                <div className='grid grid-cols-3 border-t border-(--hair) py-1'>
                  {(
                    [
                      ['call', 'Call back', () => onCall(mail.number)],
                      [
                        'chat',
                        'Message',
                        () => openApp('messages', `/thread/${encodeURIComponent(mail.number)}`)
                      ],
                      [
                        'delete',
                        'Delete',
                        () => {
                          calls.set(
                            (s) => void (s.voicemails = s.voicemails.filter(({ id }) => id !== mail.id))
                          );
                          toast('Voicemail deleted', {
                            label: 'Undo',
                            run: () =>
                              calls.set(
                                (s) =>
                                  void (s.voicemails = [...s.voicemails, { ...mail, heard: true }].sort(
                                    (a, b) => b.at - a.at
                                  ))
                              )
                          });
                        }
                      ]
                    ] as const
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
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Reads the message aloud; without voices the bar still runs along the transcript. */
function Player({ mail }: { mail: Voicemail }): React.JSX.Element {
  const [at, setAt] = useState<number | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  useEffect(() => {
    if (at === null) return;
    const timer = setInterval(
      () => setAt((ms) => (ms === null ? null : Math.min(mail.durationMs, ms + 200))),
      200
    );
    return () => clearInterval(timer);
  }, [at === null, mail.durationMs]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (): void => {
    if (at !== null) {
      stop.current?.();
      return setAt(null);
    }
    if (!canSpeak()) return void toast('This browser has no voices to read it aloud');
    setAt(0);
    stop.current = speak(
      mail.text,
      mail.as
        ? `as:${mail.actorId ?? mail.number}:${mail.as.name}`
        : mail.actorId
          ? `actor:${mail.actorId}`
          : mail.number,
      () => setAt(null)
    );
  };
  return (
    <div className='flex items-center gap-3 px-3 pb-2 text-xs text-(--sub) tabular-nums'>
      <IconBtn
        icon={at === null ? 'play_arrow' : 'pause'}
        label={at === null ? 'Play voicemail' : 'Stop'}
        onClick={toggle}
      />
      <span>{clockOf(at ?? 0)}</span>
      <span className='h-1 flex-1 overflow-hidden rounded-full bg-(--highest)'>
        <span
          className='block h-full rounded-full bg-(--primary) transition-[width] duration-200 ease-linear'
          style={{ width: `${((at ?? 0) / mail.durationMs) * 100}%` }}
        />
      </span>
      <span className='pr-2'>{clockOf(mail.durationMs)}</span>
    </div>
  );
}
