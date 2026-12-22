import cn from 'clsx';
import { openApp, toast } from '@/os/api';
import { copyText } from '@/os/share-sheet';
import { Media } from '@/ui/media';
import { SimMark } from '@/ui/sim-mark';
import { setBlocked } from '../../engine/contacts';
import { kindOfNumber, prettyNumber } from '../../engine/numbers';
import { threadsState } from '../../engine/threads-state';
import { changeThread, threadOf } from '../../engine/threads';
import { Face, Icon, IconBtn, Setting, Switch, TAP } from '../kit';
import { useThreads } from './app';
import type { SurfaceProps } from '@/contracts/module';
import type { IconName } from '../kit';

export function Details({
  threadId,
  navigate,
  back
}: {
  threadId: string;
  navigate: SurfaceProps['navigate'];
  back: () => void;
}): React.JSX.Element {
  useThreads();
  const { media, starred } = threadsState.use();
  const thread = threadOf(threadId);
  const { shown, meta, key, messages, address } = thread;
  const pictures = messages.flatMap(({ id }) => media[id] ?? []);
  const stars = messages.filter(({ id }) => starred.includes(id)).length;
  const callable = kindOfNumber(address) === 'line';
  const blocked = thread.blocked || !!meta.spam;
  const actions: [IconName, string, () => void][] = [
    ...(callable
      ? ([['call', 'Call', () => openApp('phone', `/dial?number=${encodeURIComponent(address)}`)]] as [
          IconName,
          string,
          () => void
        ][])
      : []),
    ...(shown.contactId
      ? ([['person', 'Contact info', () => openApp('contacts', `/person/${shown.contactId}`)]] as [
          IconName,
          string,
          () => void
        ][])
      : callable
        ? ([
            [
              'person_add',
              'Add contact',
              () => openApp('contacts', `/new?phone=${encodeURIComponent(address)}`)
            ]
          ] as [IconName, string, () => void][])
        : []),
    ['search', 'Search', () => navigate(`/search?in=${encodeURIComponent(key)}`)]
  ];
  return (
    <section className='flex h-full flex-col bg-(--page)'>
      <header className='flex h-16 shrink-0 items-center px-1'>
        <IconBtn icon='arrow_back' label='Back' onClick={back} />
        <h1 className='px-2 text-[22px]'>Details</h1>
      </header>
      <div className='mx-auto w-full max-w-[40rem] flex-1 overflow-y-auto px-3 pb-8'>
        <div className='flex flex-col items-center py-6 text-center'>
          <Face
            name={shown.name}
            src={shown.avatarUrl}
            size={104}
            unknown={!shown.known}
            business={shown.business || (shown.known && !shown.actorId && !shown.contactId)}
            spam={!!meta.spam}
          />
          <h2 className='mt-4 flex items-center gap-2 text-2xl'>
            {shown.name}
            {shown.simulated && <SimMark provenance='simulated' />}
          </h2>
          {shown.known && <p className='mt-1 text-sm text-(--sub)'>{prettyNumber(address)}</p>}
          <div className='mt-6 flex gap-2'>
            {actions.map(([icon, label, run]) => (
              <button
                key={label}
                type='button'
                onClick={run}
                className='flex w-24 flex-col items-center gap-2 text-xs outline-none'
              >
                <span
                  className={cn(
                    'grid h-14 w-20 place-items-center rounded-full bg-(--tint) text-(--on-tint)',
                    TAP
                  )}
                >
                  <Icon name={icon} />
                </span>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className='overflow-hidden rounded-3xl bg-(--surface) *:px-5'>
          <Setting
            title='Notifications'
            text={meta.muted ? 'Off for this conversation' : 'On'}
            icon='notifications'
          >
            <Switch
              label='Notifications'
              on={!meta.muted}
              onChange={(on) => changeThread(key, (m) => void (m.muted = !on || undefined))}
            />
          </Setting>
          <Setting
            title='Starred messages'
            text={stars ? `${stars} in this conversation` : 'None in this conversation'}
            icon='star'
            onClick={() => navigate('/starred')}
          />
          <Setting
            title='Phone number'
            text={prettyNumber(address)}
            icon='smartphone'
            onClick={() =>
              void copyText(prettyNumber(address)).then((ok) =>
                toast(ok ? 'Copied' : 'Copying is not allowed in this browser')
              )
            }
          />
          <Setting
            title={blocked ? 'Unblock' : 'Block & report spam'}
            icon='block'
            danger={!blocked}
            onClick={() => {
              setBlocked(address, !blocked);
              changeThread(key, (m) => {
                if (blocked) delete m.spam;
                else m.spam = true;
              });
              toast(blocked ? 'Unblocked' : 'Blocked and reported as spam');
            }}
          />
        </div>
        {!!pictures.length && (
          <>
            <h3 className='px-3 pt-6 pb-3 text-sm font-medium text-(--sub)'>Photos and videos</h3>
            <div className='grid grid-cols-3 gap-1 overflow-hidden rounded-3xl'>
              {pictures.map((item) => (
                <Media key={item.id} item={item} className='aspect-square w-full object-cover' />
              ))}
            </div>
          </>
        )}
        <p className='flex items-start gap-3 px-3 pt-6 text-xs leading-4 text-(--sub)'>
          <Icon name='lock' size={16} />
          {thread.rcs
            ? 'RCS chat: delivery and read receipts, reactions and typing indicators work with this person.'
            : 'Text messages (SMS/MMS): plain messages without read receipts.'}
        </p>
      </div>
    </section>
  );
}
