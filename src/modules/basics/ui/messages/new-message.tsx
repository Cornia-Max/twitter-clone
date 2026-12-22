import { useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { parseVfsUrl } from '@/ui/media';
import { mimeOf } from '@/ui/mime';
import { findContacts, useContacts } from '../../engine/contacts';
import { inService, isOwnNumber, shownAt } from '../../engine/directory';
import {
  EMERGENCY_NUMBER,
  kindOfNumber,
  prettyNumber,
  REAL_NUMBER,
  storedNumber,
  threadKey
} from '../../engine/numbers';
import { sendLater, sendText } from '../../engine/texting';
import { allThreads } from '../../engine/threads';
import { Alert, Btn, Face, Icon, IconBtn, TAP } from '../kit';
import { Composer } from './composer';
import type {} from '@/contracts/emergency';
import type { SurfaceProps } from '@/contracts/module';
import type { MediaItem } from '@/contracts/common';

/** Why a number cannot be written to from this phone. */
export function refusal(number: string): { title: string; text: string } | null {
  const kind = kindOfNumber(number);
  const emergency = tryService('emergency');
  if (kind === 'emergency' && !emergency?.line(number))
    return { title: 'This number does not work here', text: emergency?.refusal(number) ?? EMERGENCY_NUMBER };
  if (kind === 'real') return { title: 'Can’t reach this number', text: REAL_NUMBER };
  if (kind === 'partial') return { title: 'Check the number', text: 'Enter a complete phone number.' };
  if (isOwnNumber(number)) return { title: 'That’s you', text: 'This is your own number.' };
  return null;
}

const mediaFrom = (url: string | undefined): MediaItem | undefined => {
  if (!url) return undefined;
  const file = parseVfsUrl(url);
  const mime = file ? mimeOf(file.path) : /\.(mp4|webm|mov)\b/i.test(url) ? 'video/mp4' : 'image/png';
  return {
    id: newId('media'),
    kind: mime.startsWith('video') ? 'video' : 'image',
    url,
    provenance: 'player'
  };
};

export function NewMessage({
  to,
  body,
  media: mediaUrl,
  navigate,
  back
}: {
  to: string;
  body: string;
  media?: string;
  navigate: SurfaceProps['navigate'];
  back: () => void;
}): React.JSX.Element {
  const contacts = useContacts();
  const known = to ? shownAt(to) : undefined;
  const [target, setTarget] = useState<{ address: string; name: string } | null>(
    to && !refusal(to) ? { address: to, name: known?.name ?? prettyNumber(to) } : null
  );
  const [query, setQuery] = useState(to && refusal(to) ? to : '');
  const [dial, setDial] = useState(false);
  const [text, setText] = useState(body);
  const [note, setNote] = useState(to ? refusal(to) : null);
  const [media] = useState(() => mediaFrom(mediaUrl));
  const field = useRef<HTMLInputElement>(null);

  const recent = useMemo(() => {
    const seen = new Set<string>();
    return allThreads()
      .filter((t) => t.shown.known && !t.shown.business && t.shown.contactId)
      .flatMap((t) => contacts.find((c) => c.id === t.shown.contactId || c.actorId === t.shown.actorId) ?? [])
      .filter((c) => !seen.has(c.id) && seen.add(c.id))
      .slice(0, 8);
  }, [contacts]);
  const reachable = contacts.filter(({ phones }) => phones.length);
  const found = findContacts(reachable, query);
  const digits = query.replace(/\D/g, '');
  const asNumber = digits.length >= 3 && /^[\d\s()+\-.*#]+$/.test(query);

  const choose = (address: string, name: string): void => {
    const problem = refusal(address);
    if (problem) return setNote(problem);
    // A conversation that exists is opened; what was written comes along.
    if (!text && !media) return navigate(`/thread/${encodeURIComponent(address)}`, { replace: true });
    setTarget({ address, name });
  };
  const sent = (address: string): void =>
    navigate(`/thread/${encodeURIComponent(threadKey(storedNumber(address)))}`, { replace: true });

  const row = (c: (typeof reachable)[number], phone: { value: string; label: string }): React.JSX.Element => (
    <button
      key={`${c.id}${phone.value}`}
      type='button'
      onClick={() => choose(phone.value, c.name)}
      className={cn('flex h-[72px] w-full items-center gap-4 rounded-2xl px-4 text-left', TAP)}
    >
      <Face name={c.name} src={c.photo} business={c.business} />
      <span className='min-w-0 flex-1'>
        <span className='block truncate text-base'>{c.name}</span>
        <span className='block truncate text-sm text-(--sub)'>
          {prettyNumber(phone.value)} • {phone.label}
        </span>
      </span>
    </button>
  );

  return (
    <section className='flex h-full flex-col bg-(--page)'>
      <header className='flex h-16 shrink-0 items-center px-1'>
        <IconBtn icon='arrow_back' label='Back' onClick={back} />
        <h1 className='px-2 text-[22px]'>New conversation</h1>
      </header>
      <div className='mx-3 flex min-h-14 items-center gap-3 rounded-[28px] bg-(--surface) pr-1 pl-5 dark:bg-(--high)'>
        <span className='text-base text-(--sub)'>To:</span>
        {target ? (
          <button
            type='button'
            onClick={() => setTarget(null)}
            aria-label={`Remove ${target.name}`}
            className={cn(
              'flex h-9 min-w-0 items-center gap-2 rounded-full bg-(--tint) pr-2 pl-1 text-sm text-(--on-tint)',
              TAP
            )}
          >
            <Face
              name={target.name}
              size={28}
              src={shownAt(target.address).avatarUrl}
              unknown={!shownAt(target.address).known}
            />
            <span className='truncate'>{target.name}</span>
            <Icon name='close' size={18} />
          </button>
        ) : (
          <>
            <input
              ref={field}
              key={String(dial)}
              autoFocus
              value={query}
              inputMode={dial ? 'tel' : 'text'}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || !query.trim()) return;
                if (asNumber) choose(query, prettyNumber(query));
                else if (found[0]) choose(found[0].phones[0].value, found[0].name);
              }}
              placeholder='Type a name or phone number'
              aria-label='Recipient'
              className='h-14 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-(--sub)'
            />
            <IconBtn
              icon={dial ? 'keyboard' : 'dialpad'}
              label={dial ? 'Use letters' : 'Use numbers'}
              onClick={() => setDial(!dial)}
              className='text-(--sub)'
            />
          </>
        )}
      </div>
      <div className='mt-3 flex min-h-0 flex-1 flex-col rounded-t-[28px] bg-(--surface) @min-[50rem]:mr-3 @min-[50rem]:mb-3 @min-[50rem]:rounded-[28px]'>
        <div className='min-h-0 flex-1 overflow-y-auto p-2'>
          {!target && (
            <>
              {asNumber && (
                <button
                  type='button'
                  onClick={() => choose(query, prettyNumber(query))}
                  className={cn('flex h-[72px] w-full items-center gap-4 rounded-2xl px-4 text-left', TAP)}
                >
                  <span className='grid size-10 place-items-center rounded-full bg-(--tint) text-(--on-tint)'>
                    <Icon name='dialpad' />
                  </span>
                  <span className='text-base'>Send to {prettyNumber(query)}</span>
                </button>
              )}
              {!query && !!recent.length && (
                <>
                  <h2 className='px-4 pt-4 pb-2 text-sm font-medium text-(--sub)'>Top contacts</h2>
                  <div className='grid grid-cols-4 gap-y-4 px-1 pb-2'>
                    {recent.map((c) => (
                      <button
                        key={c.id}
                        type='button'
                        onClick={() => choose(c.phones[0].value, c.name)}
                        className={cn('flex flex-col items-center gap-2 rounded-2xl py-2 text-xs', TAP)}
                      >
                        <Face name={c.name} src={c.photo} size={56} business={c.business} />
                        <span className='max-w-full truncate px-1'>{c.first || c.name}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
              {!!found.length && !query && (
                <h2 className='px-4 pt-4 pb-1 text-sm font-medium text-(--sub)'>All contacts</h2>
              )}
              {found.flatMap((c) => c.phones.map((phone) => row(c, phone)))}
              {!found.length && !asNumber && (
                <p className='px-6 py-12 text-center text-sm text-(--sub)'>
                  {query
                    ? `No contacts found for “${query}”`
                    : 'People you get to know appear here. You can also type a phone number.'}
                </p>
              )}
            </>
          )}
        </div>
        {(target || !!text || !!media) && (
          <Composer
            placeholder={
              target && inService(target.address) && !shownAt(target.address).business
                ? 'RCS message'
                : 'Text message'
            }
            value={text}
            onChange={setText}
            initialMedia={media}
            autoFocus={!!target}
            onSend={(message, item) => {
              if (!target)
                return setNote({
                  title: 'Who is it for?',
                  text: 'Choose a contact or type a phone number first.'
                });
              sendText(target.address, message, item);
              sent(target.address);
            }}
            onLater={(message, at, item) => {
              if (!target)
                return setNote({
                  title: 'Who is it for?',
                  text: 'Choose a contact or type a phone number first.'
                });
              sendLater(target.address, message, at, item);
              sent(target.address);
            }}
          />
        )}
      </div>
      <Alert
        open={!!note}
        title={note?.title ?? ''}
        onClose={() => setNote(null)}
        actions={<Btn onClick={() => setNote(null)}>OK</Btn>}
      >
        {note?.text}
      </Alert>
    </section>
  );
}
