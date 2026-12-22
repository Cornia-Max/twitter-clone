import { usePlayer } from '@/world/player';
import { setBlocked } from '../../engine/contacts';
import { contactsState } from '../../engine/contacts-state';
import { shownAt } from '../../engine/directory';
import { prettyNumber } from '../../engine/numbers';
import { threadsState } from '../../engine/threads-state';
import { Btn, IconBtn, Setting, Switch } from '../kit';
import type { SurfaceProps } from '@/contracts/module';

export function MessageSettings({
  navigate,
  back
}: {
  navigate: SurfaceProps['navigate'];
  back: () => void;
}): React.JSX.Element {
  const { settings } = threadsState.use();
  const { blocked } = contactsState.use();
  const me = usePlayer();
  const toggle = (name: 'typing' | 'spamProtection'): React.JSX.Element => (
    <Switch
      label={name}
      on={settings[name]}
      onChange={(on) => threadsState.set((s) => void (s.settings[name] = on))}
    />
  );
  return (
    <section className='flex h-full flex-col bg-(--page)'>
      <header className='flex h-16 shrink-0 items-center px-1'>
        <IconBtn icon='arrow_back' label='Back' onClick={back} />
        <h1 className='px-2 text-[22px]'>Messages settings</h1>
      </header>
      <div className='mx-auto w-full max-w-[40rem] flex-1 overflow-y-auto px-3 pb-8'>
        <h2 className='px-4 pt-4 pb-2 text-sm font-medium text-(--primary)'>RCS chats</h2>
        <div className='overflow-hidden rounded-3xl bg-(--surface)'>
          <Setting title='Status: Connected' text={`Your phone number is ${prettyNumber(me?.phone ?? '')}`} />
          <Setting title='Show typing indicators' text='See when somebody is writing to you'>
            {toggle('typing')}
          </Setting>
        </div>
        <h2 className='px-4 pt-6 pb-2 text-sm font-medium text-(--primary)'>Protection</h2>
        <div className='overflow-hidden rounded-3xl bg-(--surface)'>
          <Setting title='Spam protection' text='Warns you about messages that look like spam'>
            {toggle('spamProtection')}
          </Setting>
          <Setting
            title='Spam & blocked'
            text='Conversations you reported or blocked'
            onClick={() => navigate('/spam')}
          />
        </div>
        <h2 className='px-4 pt-6 pb-2 text-sm font-medium text-(--primary)'>Blocked numbers</h2>
        <div className='overflow-hidden rounded-3xl bg-(--surface)'>
          {blocked.length ? (
            blocked.map((number) => {
              const { name, known } = shownAt(number);
              return (
                <Setting key={number} title={name} text={known ? prettyNumber(number) : undefined}>
                  <Btn onClick={() => setBlocked(number, false)}>Unblock</Btn>
                </Setting>
              );
            })
          ) : (
            <p className='px-6 py-5 text-sm text-(--sub)'>No blocked numbers</p>
          )}
        </div>
      </div>
    </section>
  );
}
