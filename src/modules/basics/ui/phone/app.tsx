import { useEffect, useState } from 'react';
import cn from 'clsx';
import { openApp } from '@/os/api';
import { getActor } from '@/world/actors';
import {
  canInterrupt,
  canListen,
  LANGUAGES,
  speechService,
  spokenLanguage,
  voiceSettings
} from '@/world/voice';
import { CallSettings } from '@/ui/autopilot/call/settings';
import { PHONE } from '@/ui/autopilot/tone';
import { botName } from '@/world/autopilot/calls';
import { WHO_RINGS } from '../../engine/calls/callers';
import { openCallScreen } from '../../engine/calls/calls';
import { callNow, calls } from '../../engine/calls/state';
import { numberOf } from '../../engine/directory';
import { Btn, choose, Icon, IconBtn, More, Nav, routeOf, SearchField, Setting, Switch, TAP } from '../kit';
import { Root } from '../root';
import { CallBar } from './call-screen';
import { DialPad, useCall } from './dial-pad';
import { ContactsTab, Favourites, SearchPeople } from './people';
import { History, Recents } from './recents';
import { Voicemails } from './voicemail';
import type { SurfaceProps } from '@/contracts/module';

const TABS = [
  { id: 'home', label: 'Home', icon: 'home', iconOn: 'home_fill' },
  { id: 'dial', label: 'Keypad', icon: 'dialpad', iconOn: 'dialpad_fill' },
  { id: 'voicemail', label: 'Voicemail', icon: 'voicemail', iconOn: 'voicemail_fill' }
] as const;

export default function Phone({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const { parts, query } = routeOf(path);
  const [page = 'home', id] = parts;
  const { log, voicemails } = calls.use();
  const active = callNow.use((s) => !!s.call && s.call.phase !== 'ended');
  const { call, refused } = useCall();
  const [text, setText] = useState('');

  // '/call' leads back to the call that is on, '/call/<person>' starts one.
  useEffect(() => {
    if (page !== 'call') return;
    navigate('/home', { replace: true });
    if (active) return openCallScreen();
    const actor = id ? getActor(id) : undefined;
    if (actor) call(actor.handles.phone ?? numberOf(actor));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, id]);

  const missed = log.filter((e) => e.outcome === 'missed' && !e.seen).length;
  const unheard = voicemails.filter(({ heard }) => !heard).length;
  // '/recents' and '/favorites' are both on the first page.
  const tab = TABS.some((t) => t.id === page) ? page : 'home';

  const main =
    page === 'search' ? (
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
      <History key={path} number={id} call={query.get('call')} onCall={call} back={back} />
    ) : page === 'settings' ? (
      <PhoneSettings back={back} />
    ) : page === 'contacts' ? (
      <section className='flex h-full flex-col'>
        <header className='flex h-16 shrink-0 items-center px-1'>
          <IconBtn icon='arrow_back' label='Back' onClick={back} />
          <h1 className='px-2 text-[22px]'>Contacts</h1>
        </header>
        <div className='min-h-0 flex-1 overflow-y-auto pb-6'>
          <ContactsTab />
        </div>
      </section>
    ) : null;

  return (
    <Root className='flex-col bg-(--page)'>
      <CallBar onOpen={openCallScreen} />
      {main ? (
        <div className='min-h-0 flex-1'>{main}</div>
      ) : (
        <div className='flex min-h-0 flex-1 flex-col @min-[44rem]:flex-row'>
          <div className='relative flex min-h-0 min-w-0 flex-1 flex-col'>
            {tab === 'dial' ? (
              <DialPad
                key={path}
                first={query.get('number') ?? ''}
                onClose={back}
                onVoicemail={() => navigate('/voicemail', { replace: true })}
              />
            ) : (
              <>
                <div className='mx-3 mt-3 flex h-14 shrink-0 items-center rounded-full bg-(--surface) dark:bg-(--high) @min-[44rem]:mx-auto @min-[44rem]:w-[calc(100%-3rem)] @min-[44rem]:max-w-[52rem]'>
                  <button
                    type='button'
                    onClick={() => navigate('/search')}
                    className={cn(
                      'flex h-full min-w-0 flex-1 items-center gap-4 rounded-full pl-4 text-left text-(--sub)',
                      TAP
                    )}
                  >
                    <Icon name='search' /> <span className='truncate text-base'>Search contacts</span>
                  </button>
                  <More
                    items={[
                      {
                        label: 'Clear call history',
                        disabled: !log.length,
                        onSelect: () => calls.set((s) => void (s.log = []))
                      },
                      { label: 'Contacts', onSelect: () => navigate('/contacts') },
                      { label: 'Blocked numbers', onSelect: () => openApp('messages', '/settings') },
                      { label: 'Settings', onSelect: () => navigate('/settings') }
                    ]}
                  />
                </div>
                <div className='min-h-0 flex-1 overflow-y-auto pb-6'>
                  <div className='mx-auto max-w-[54rem] @min-[44rem]:px-3'>
                    {tab === 'voicemail' ? (
                      <Voicemails onCall={call} />
                    ) : (
                      <>
                        <Favourites onCall={call} onAll={() => navigate('/contacts')} />
                        <Recents onCall={call} navigate={navigate} />
                      </>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
          <Nav
            className='bg-(--high) dark:bg-(--surface) @min-[44rem]:bg-transparent!'
            active={tab}
            onSelect={(next) => navigate(`/${next}`, { replace: true })}
            items={TABS.map((t) => ({
              ...t,
              badge: t.id === 'home' ? missed : t.id === 'voicemail' ? unheard : 0
            }))}
          />
        </div>
      )}
      {refused}
    </Root>
  );
}

/** The same for calls, Discord, Meet and Spaces. */
function VoiceSettings(): React.JSX.Element {
  const { microphone, captions } = voiceSettings.use();
  const spoken = spokenLanguage();
  const pick = async (): Promise<void> => {
    const language = await choose({
      title: 'What do you speak?',
      options: LANGUAGES.map(([value, label]) => ({ value, label })),
      value: spoken
    });
    if (language) voiceSettings.set((s) => void (s.language = language));
  };
  return (
    <>
      <h2 className='px-4 pt-6 pb-2 text-sm font-medium text-(--primary)'>Talking</h2>
      <div className='mb-6 overflow-hidden rounded-3xl bg-(--surface)'>
        <Setting
          title='Talk with your voice'
          text={
            canListen()
              ? `${speechService()} turns it into text, and the text goes to Claude`
              : 'This browser cannot understand speech. Chrome, Edge and Safari can.'
          }
        >
          <Switch
            label='Talk with your voice'
            on={microphone && canListen()}
            disabled={!canListen()}
            onChange={(on) => voiceSettings.set((s) => void (s.microphone = on))}
          />
        </Setting>
        <Setting title='Captions' text='What everybody says, as text'>
          <Switch
            label='Captions'
            on={captions}
            onChange={(on) => voiceSettings.set((s) => void (s.captions = on))}
          />
        </Setting>
        <Setting
          title='Talk over others'
          text='The microphone stays open while they talk. Best with headphones; without it you tap to interrupt on a phone.'
        >
          <Switch
            label='Talk over others'
            on={canInterrupt()}
            onChange={(on) => voiceSettings.set((s) => void (s.interrupt = on ? 'on' : 'off'))}
          />
        </Setting>
        <Setting title='Your language' text={LANGUAGES.find(([tag]) => tag === spoken)?.[1] ?? spoken}>
          <Btn onClick={() => void pick()}>Change</Btn>
        </Setting>
      </div>
    </>
  );
}

function PhoneSettings({ back }: { back: () => void }): React.JSX.Element {
  const { speaker, holdMusic, keypadTones, whoRings = 'everyone' } = calls.use();
  const rows = [
    ['speaker', 'Speakerphone', 'Voices on a call are louder', speaker],
    ['holdMusic', 'Play hold music', 'While you wait in a company’s queue', holdMusic],
    ['keypadTones', 'Keypad tones', 'The sounds of the dial pad', keypadTones]
  ] as const;
  return (
    <section className='flex h-full flex-col'>
      <header className='flex h-16 shrink-0 items-center px-1'>
        <IconBtn icon='arrow_back' label='Back' onClick={back} />
        <h1 className='px-2 text-[22px]'>Settings</h1>
      </header>
      <div className='mx-auto min-h-0 w-full max-w-[40rem] flex-1 overflow-y-auto px-3'>
        <h2 className='px-4 pt-4 pb-2 text-sm font-medium text-(--primary)'>Calls</h2>
        <div role='radiogroup' aria-label='Who can ring you' className='rounded-3xl bg-(--surface) py-2'>
          {WHO_RINGS.map(([value, label]) => (
            <button
              key={value}
              type='button'
              role='radio'
              aria-checked={whoRings === value}
              onClick={() => calls.set((s) => void (s.whoRings = value))}
              className={cn('flex min-h-14 w-full items-center gap-4 px-6 text-left', TAP)}
            >
              <Icon
                name={whoRings === value ? 'radio_button_checked_fill' : 'radio_button_unchecked'}
                className={whoRings === value ? 'text-(--primary)' : 'text-(--sub)'}
              />
              <span className='flex-1'>{label}</span>
            </button>
          ))}
          <p className='px-6 pt-1 pb-3 text-sm leading-5 text-(--sub)'>
            Everybody else goes to your voicemail without ringing. Calls you agreed on always get through.
          </p>
        </div>
        <h2 className='px-4 pt-6 pb-2 text-sm font-medium text-(--primary)'>
          Calls {botName()} takes for you
        </h2>
        <div className={cn('rounded-3xl bg-(--surface) py-2', PHONE)}>
          <CallSettings />
        </div>
        <h2 className='px-4 pt-6 pb-2 text-sm font-medium text-(--primary)'>Sounds and voices</h2>
        <div className='overflow-hidden rounded-3xl bg-(--surface)'>
          {rows.map(([name, title, text, on]) => (
            <Setting key={name} title={title} text={text}>
              <Switch label={title} on={on} onChange={(next) => calls.set((s) => void (s[name] = next))} />
            </Setting>
          ))}
        </div>
        <VoiceSettings />
      </div>
    </section>
  );
}
