import { useEffect, useState } from 'react';
import cn from 'clsx';
import { openApp } from '@/os/api';
import { getActor } from '@/world/actors';
import { openCallScreen } from '../../engine/calls/calls';
import { callNow, calls } from '../../engine/calls/state';
import { numberOf } from '../../engine/directory';
import { Fab, Icon, IconBtn, More, Nav, routeOf, SearchField, Setting, Switch, TAP } from '../kit';
import { Root } from '../root';
import { CallBar } from './call-screen';
import { DialPad, useCall } from './dial-pad';
import { ContactsTab, Favourites, SearchPeople } from './people';
import { History, Recents } from './recents';
import { Voicemails } from './voicemail';
import type { SurfaceProps } from '@/contracts/module';

const TABS = [
  { id: 'favorites', label: 'Favorites', icon: 'star', iconOn: 'star_fill' },
  { id: 'recents', label: 'Recents', icon: 'schedule', iconOn: 'schedule_fill' },
  { id: 'contacts', label: 'Contacts', icon: 'perm_contact_calendar', iconOn: 'perm_contact_calendar_fill' },
  { id: 'voicemail', label: 'Voicemail', icon: 'voicemail', iconOn: 'voicemail_fill' }
] as const;

export default function Phone({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const { parts, query } = routeOf(path);
  const [page = 'recents', id] = parts;
  const { log, voicemails } = calls.use();
  const active = callNow.use((s) => !!s.call && s.call.phase !== 'ended');
  const { call, refused } = useCall();
  const [text, setText] = useState('');

  // '/call' leads back to the call that is on, '/call/<person>' starts one.
  useEffect(() => {
    if (page !== 'call') return;
    navigate('/recents', { replace: true });
    if (active) return openCallScreen();
    const actor = id ? getActor(id) : undefined;
    if (actor) call(actor.handles.phone ?? numberOf(actor));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, id]);

  const missed = log.filter((e) => e.outcome === 'missed' && !e.seen).length;
  const unheard = voicemails.filter(({ heard }) => !heard).length;
  const tab = TABS.some((t) => t.id === page) ? page : 'recents';

  const main =
    page === 'dial' ? (
      <DialPad
        key={path}
        first={query.get('number') ?? ''}
        onClose={back}
        onVoicemail={() => navigate('/voicemail', { replace: true })}
      />
    ) : page === 'search' ? (
      <section className='flex h-full flex-col'>
        <SearchField
          value={text}
          onChange={setText}
          onClose={() => {
            setText('');
            back();
          }}
          placeholder='Search contacts & places'
          className='m-3 rounded-full bg-(--surface) dark:bg-(--high)'
        />
        <SearchPeople query={text} onCall={call} />
      </section>
    ) : page === 'history' && id ? (
      <History number={id} onCall={call} back={back} />
    ) : page === 'settings' ? (
      <PhoneSettings back={back} />
    ) : null;

  return (
    <Root className='flex-col bg-(--page)'>
      <CallBar onOpen={openCallScreen} />
      {main ? (
        <div className='min-h-0 flex-1'>{main}</div>
      ) : (
        <div className='flex min-h-0 flex-1 flex-col @min-[44rem]:flex-row'>
          <div className='relative flex min-h-0 min-w-0 flex-1 flex-col'>
            <div className='mx-3 mt-3 flex h-14 shrink-0 items-center rounded-full bg-(--surface) dark:bg-(--high) @min-[44rem]:mx-auto @min-[44rem]:w-[calc(100%-3rem)] @min-[44rem]:max-w-[52rem]'>
              <button
                type='button'
                onClick={() => navigate('/search')}
                className={cn(
                  'flex h-full min-w-0 flex-1 items-center gap-4 rounded-full pl-4 text-left text-(--sub)',
                  TAP
                )}
              >
                <Icon name='search' /> <span className='truncate text-base'>Search contacts & places</span>
              </button>
              <More
                items={[
                  {
                    label: 'Clear call history',
                    disabled: !log.length,
                    onSelect: () => calls.set((s) => void (s.log = []))
                  },
                  { label: 'Blocked numbers', onSelect: () => openApp('messages', '/settings') },
                  { label: 'Settings', onSelect: () => navigate('/settings') }
                ]}
              />
            </div>
            <div className='min-h-0 flex-1 overflow-y-auto pb-24'>
              <div className='mx-auto max-w-[54rem] @min-[44rem]:px-3'>
                {tab === 'favorites' ? (
                  <Favourites onCall={call} />
                ) : tab === 'contacts' ? (
                  <ContactsTab />
                ) : tab === 'voicemail' ? (
                  <Voicemails onCall={call} />
                ) : (
                  <Recents onCall={call} navigate={navigate} />
                )}
              </div>
            </div>
            <Fab
              icon='dialpad'
              label='Dial pad'
              onClick={() => navigate('/dial')}
              className='absolute right-4 bottom-4'
            />
          </div>
          <Nav
            className='bg-(--high) dark:bg-(--surface) @min-[44rem]:bg-transparent!'
            active={tab}
            onSelect={(next) => navigate(`/${next}`, { replace: true })}
            items={TABS.map((t) => ({
              ...t,
              badge: t.id === 'recents' ? missed : t.id === 'voicemail' ? unheard : 0
            }))}
          />
        </div>
      )}
      {refused}
    </Root>
  );
}

function PhoneSettings({ back }: { back: () => void }): React.JSX.Element {
  const { speaker, holdMusic, keypadTones } = calls.use();
  const rows = [
    [
      'speaker',
      'Read the other side aloud',
      'Uses your computer’s voices. Captions are always shown.',
      speaker
    ],
    ['holdMusic', 'Play hold music', 'While you wait in a company’s queue', holdMusic],
    ['keypadTones', 'Keypad tones', 'The sounds of the dial pad', keypadTones]
  ] as const;
  return (
    <section className='flex h-full flex-col'>
      <header className='flex h-16 shrink-0 items-center px-1'>
        <IconBtn icon='arrow_back' label='Back' onClick={back} />
        <h1 className='px-2 text-[22px]'>Settings</h1>
      </header>
      <div className='mx-auto w-full max-w-[40rem] px-3'>
        <h2 className='px-4 pt-4 pb-2 text-sm font-medium text-(--primary)'>Sounds and voices</h2>
        <div className='overflow-hidden rounded-3xl bg-(--surface)'>
          {rows.map(([name, title, text, on]) => (
            <Setting key={name} title={title} text={text}>
              <Switch label={title} on={on} onChange={(next) => calls.set((s) => void (s[name] = next))} />
            </Setting>
          ))}
        </div>
      </div>
    </section>
  );
}
