import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { WalletMinimal } from 'lucide-react';
import { newId } from '@/kernel/ids';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { toast } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { EmojiPicker } from '@/ui/emoji-picker';
import { pickFile } from '@/ui/file-picker';
import { useLongPress } from '@/ui/gestures';
import { Media } from '@/ui/media';
import { openShareWallet, realNumberIn } from '@/ui/pay';
import { openGap } from '@/world/helper';
import { getPlayer } from '@/world/player';
import { canListen, listen } from '../../engine/calls/speech';
import { allContacts } from '../../engine/contacts';
import { prettyNumber } from '../../engine/numbers';
import { addDays, clockText, dayAt, dayText, deviceZone, momentOf } from '../../engine/time';
import { Face, Icon, IconBtn, M3, TAP, useAutoGrow } from '../kit';
import { pickDate, pickTime } from '../pickers';
import { ask } from '../root';
import type { MediaItem } from '@/contracts/common';
import type { IconName } from '../kit';

/** 'Later today, 6:00 PM' and the like, then a time of one's own. */
async function askWhen(): Promise<number | undefined> {
  const zone = deviceZone();
  const now = clock.now();
  const today = dayAt(now, zone);
  const options = [
    ['Later today', today, 18 * 60],
    ['Later tonight', today, 21 * 60],
    ['Tomorrow', addDays(today, 1), 8 * 60],
    ['Tomorrow afternoon', addDays(today, 1), 13 * 60]
  ]
    .map(([label, day, minutes]) => ({
      label: label as string,
      at: momentOf(day as string, minutes as number, zone)
    }))
    .filter(({ at }) => at > now + 20 * MINUTE)
    .slice(0, 3);
  const picked = await ask<number | 'own'>((close) => (
    <Dialog
      open
      onClose={() => close()}
      label='Schedule message'
      className={cn(M3, 'w-[21rem] rounded-[28px] bg-(--surface) py-6 dark:bg-(--high)')}
    >
      <h2 className='px-6 pb-3 text-2xl'>Schedule message</h2>
      {options.map(({ label, at }) => (
        <button
          key={label}
          type='button'
          onClick={() => close(at)}
          className={cn('flex h-14 w-full items-center gap-4 px-6 text-left', TAP)}
        >
          <Icon name='schedule' className='text-(--sub)' />
          <span className='flex-1'>{label}</span>
          <span className='text-sm text-(--sub)'>{clockText(at, zone)}</span>
        </button>
      ))}
      <button
        type='button'
        onClick={() => close('own')}
        className={cn('flex h-14 w-full items-center gap-4 px-6 text-left', TAP)}
      >
        <Icon name='edit_calendar' className='text-(--sub)' /> Pick date & time
      </button>
    </Dialog>
  ));
  if (picked !== 'own') return picked;
  const day = await pickDate(today, { min: today });
  if (!day) return undefined;
  const minutes = await pickTime(9 * 60);
  if (minutes === undefined) return undefined;
  const at = momentOf(day, minutes, zone);
  if (at > clock.now()) return at;
  toast('Choose a time in the future');
  return undefined;
}

export function Composer({
  placeholder,
  value,
  onChange,
  onSend,
  onLater,
  initialMedia,
  autoFocus,
  help
}: {
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onSend: (text: string, media?: MediaItem) => void;
  onLater: (text: string, at: number, media?: MediaItem) => void;
  initialMedia?: MediaItem;
  autoFocus?: boolean;
  /** Suggested answers above the field. */
  help?: React.ReactNode;
}): React.JSX.Element {
  const [media, setMedia] = useState<MediaItem | undefined>(initialMedia);
  const [tray, setTray] = useState(false);
  const [hearing, setHearing] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const field = useAutoGrow(value, 144);
  useEffect(() => () => stop.current?.(), []);

  const ready = !!value.trim() || !!media;
  const clear = (): void => {
    onChange('');
    setMedia(undefined);
    setTray(false);
    field.current?.focus();
  };
  const send = (): void => {
    if (!ready) return;
    const real = realNumberIn(value) || openGap(value);
    if (real) return toast(real);
    onSend(value.trim(), media);
    clear();
  };
  const later = async (): Promise<void> => {
    if (!ready) return void toast('Write a message first');
    const real = realNumberIn(value) || openGap(value);
    if (real) return toast(real);
    const at = await askWhen();
    if (!at) return;
    onLater(value.trim(), at, media);
    clear();
    toast(
      `Scheduled for ${dayText(dayAt(at, deviceZone()), { month: 'short', day: 'numeric' })}, ${clockText(at, deviceZone())}`
    );
  };
  const press = useLongPress(() => void later(), { disabled: !ready });

  const attach = async (accept: string): Promise<void> => {
    setTray(false);
    const file = await pickFile({ accept, title: 'Send a picture' });
    if (!file) return;
    if (!/^(image|video)\//.test(file.mime)) return void toast('Only photos and videos can be sent');
    setMedia({
      id: newId('media'),
      kind: file.mime.startsWith('video') ? 'video' : file.mime === 'image/gif' ? 'gif' : 'image',
      url: file.url,
      name: file.name,
      sizeBytes: file.sizeBytes,
      provenance: 'player'
    });
  };
  const insert = (text: string): void => {
    const area = field.current;
    const at = area?.selectionStart ?? value.length;
    onChange(value.slice(0, at) + text + value.slice(area?.selectionEnd ?? at));
    requestAnimationFrame(() => area?.setSelectionRange(at + text.length, at + text.length));
  };
  const dictate = (): void => {
    if (hearing) return stop.current?.();
    if (!canListen()) return void toast('Voice typing is not available in this browser');
    const before = value ? `${value.replace(/\s$/, '')} ` : '';
    setHearing(true);
    stop.current = listen({
      onText: (text) => onChange(before + text),
      onDone: (problem) => {
        setHearing(false);
        stop.current = null;
        if (problem)
          toast(problem === 'denied' ? 'Allow the microphone to use voice typing' : 'Voice typing stopped');
      }
    });
  };
  const sendContact = async (): Promise<void> => {
    setTray(false);
    const contact = await ask<string>((close) => (
      <Dialog
        open
        onClose={() => close()}
        label='Share a contact'
        className={cn(
          M3,
          'flex max-h-[75%] w-[22rem] flex-col rounded-[28px] bg-(--surface) py-5 dark:bg-(--high)'
        )}
      >
        <h2 className='px-6 pb-3 text-2xl'>Share a contact</h2>
        <div className='min-h-0 overflow-y-auto'>
          {allContacts()
            .filter(({ phones }) => phones.length)
            .map((c) => (
              <button
                key={c.id}
                type='button'
                onClick={() => close(`${c.name}\n${prettyNumber(c.phones[0].value)}`)}
                className={cn('flex h-15 w-full items-center gap-4 px-6 text-left', TAP)}
              >
                <Face name={c.name} src={c.photo} business={c.business} />
                <span className='truncate'>{c.name}</span>
              </button>
            ))}
        </div>
      </Dialog>
    ));
    if (contact) insert(contact);
  };
  const sendPlace = (): void => {
    setTray(false);
    const home = getPlayer()?.home;
    if (home)
      insert(
        `${home.city}, ${home.region}\nhttps://www.google.com/maps/@${home.lat.toFixed(3)},${home.lon.toFixed(3)},13z`
      );
  };

  const sendWallet = async (): Promise<void> => {
    setTray(false);
    const url = await openShareWallet({ audience: 'Only the people in this chat will see it' });
    if (url) insert(value && !/\s$/.test(value) ? ` ${url}` : url);
  };

  return (
    <div className='shrink-0 px-3 pt-1 pb-3'>
      {help}
      <div className='flex items-end gap-2'>
        <div className='min-w-0 flex-1 rounded-[28px] bg-(--page) dark:bg-(--high)'>
          {media && (
            <div className='relative w-fit p-3 pb-0'>
              <Media item={media} className='max-h-40 max-w-56 rounded-2xl object-cover' />
              <IconBtn
                icon='close'
                label='Remove attachment'
                onClick={() => setMedia(undefined)}
                size={32}
                iconSize={18}
                className='absolute! top-4 right-1 bg-black/60 text-white'
              />
            </div>
          )}
          <div className='flex items-end'>
            <IconBtn
              icon={tray ? 'close' : 'add_circle'}
              label={tray ? 'Close attachments' : 'Attach'}
              onClick={() => setTray(!tray)}
              className='my-1 ml-1 text-(--sub)'
            />
            <textarea
              ref={field}
              rows={1}
              autoFocus={autoFocus}
              value={value}
              placeholder={hearing ? 'Listening…' : media ? 'Add a message' : placeholder}
              aria-label='Message'
              onChange={(event) => onChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                send();
              }}
              className='my-4 min-w-0 flex-1 resize-none bg-transparent px-1 text-base leading-6 outline-none placeholder:text-(--sub)'
            />
            <EmojiPicker
              keepOpen
              onPick={insert}
              trigger={<IconBtn icon='mood' label='Emoji' className='my-1 mr-1 text-(--sub)' />}
            />
          </div>
        </div>
        <span {...press}>
          <button
            type='button'
            aria-label={ready ? 'Send message' : hearing ? 'Stop voice typing' : 'Voice typing'}
            title={ready ? 'Send (hold to schedule)' : 'Voice typing'}
            onClick={ready && !hearing ? send : dictate}
            className={cn(
              'grid size-14 place-items-center rounded-full',
              ready && !hearing
                ? 'bg-(--primary) text-(--on-primary)'
                : hearing
                  ? 'animate-pulse bg-(--error) text-(--surface)'
                  : 'bg-(--green) text-(--on-green)',
              TAP
            )}
          >
            <Icon name={ready && !hearing ? 'send' : hearing ? 'stop_fill' : 'mic'} />
          </button>
        </span>
      </div>
      {tray && (
        <div className='grid grid-cols-4 gap-2 px-2 pt-5 pb-2'>
          <Extra icon='photo_library' label='Gallery' onClick={() => void attach('image/*,video/*')} />
          <Extra icon='location_on' label='Location' onClick={sendPlace} />
          <Extra icon='person' label='Contact' onClick={() => void sendContact()} />
          <Extra
            icon={<WalletMinimal className='size-6' />}
            label='Share wallet'
            onClick={() => void sendWallet()}
          />
          <Extra icon='schedule_send' label='Schedule' onClick={() => void later()} />
        </div>
      )}
    </div>
  );
}

const Extra = ({
  icon,
  label,
  onClick
}: {
  icon: IconName | React.JSX.Element;
  label: string;
  onClick: () => void;
}): React.JSX.Element => (
  <button type='button' onClick={onClick} className='flex flex-col items-center gap-2 text-xs outline-none'>
    <span className={cn('grid size-14 place-items-center rounded-full bg-(--tint) text-(--on-tint)', TAP)}>
      {typeof icon === 'string' ? <Icon name={icon} /> : icon}
    </span>
    {label}
  </button>
);

/** Whether a scheduled time is near enough to say it as a time only. */
export const laterText = (at: number): string => {
  const zone = deviceZone();
  const day = dayAt(at, zone);
  const today = dayAt(clock.now(), zone);
  const time = clockText(at, zone);
  if (day === today)
    return at - clock.now() < HOUR
      ? `in ${Math.max(1, Math.round((at - clock.now()) / MINUTE))} min`
      : `today, ${time}`;
  return `${dayText(day, { weekday: 'short', month: 'short', day: 'numeric' })}, ${time}`;
};
