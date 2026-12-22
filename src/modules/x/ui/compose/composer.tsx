import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { WalletMinimal } from 'lucide-react';
import { filesFromDrop, pickFiles } from '@/ui/file-picker';
import { EmojiPicker } from '@/ui/emoji-picker';
import { HelperPanel, useHelperOn } from '@/ui/helper';
import { openShareWallet, realNumberIn } from '@/ui/pay';
import { openGap } from '@/world/helper';
import { lengthLimit, postLength, useMe } from '../../engine';
import { useActions } from '../core/act';
import { GrokIcon, Icon } from '../core/icons';
import { useNav } from '../core/nav';
import { useXClass } from '../core/theme';
import { XAvatar } from '../parts/avatar';
import { IconButton, XButton } from '../parts/button';
import { XMenu } from '../parts/menu';
import { QuoteCard } from '../post/quote-card';
import { MediaTray, PollEditor } from './attached';
import { AUDIENCES } from './audiences';
import { ACCEPT, fromDevice, toMedia } from './files';
import { GifPicker } from './gif-picker';
import { isEmpty, MAX_MEDIA, overflowAt } from './model';
import { LengthRing } from './ring';
import { ScheduleDialog } from './schedule-dialog';
import { sendTime } from './send-time';
import { useSend } from './sent';
import { TextField } from './text-field';
import type { XPost } from '../../engine';
import type { MediaItem } from '@/contracts/common';
import type { Audience, Composer } from './model';
import type { TextFieldHandle } from './text-field';
import type { IconName } from '../core/icons';

function AudiencePicker({
  value,
  onChange
}: {
  value: Audience;
  onChange: (value: Audience) => void;
}): React.JSX.Element {
  const { icon, note } = AUDIENCES[value];
  return (
    <XMenu
      align='start'
      label='Who can reply?'
      trigger={
        <button
          type='button'
          className='-ml-3 flex h-6 items-center gap-1 rounded-full px-3 text-[14px] font-bold text-(--x-accent) transition-colors hover:bg-(--x-accent-soft)'
        >
          <Icon name={icon} size={16} /> {note}
        </button>
      }
      items={(Object.keys(AUDIENCES) as Audience[]).map((id) => ({
        label: AUDIENCES[id].label,
        icon: <Icon name={AUDIENCES[id].icon} size={20} />,
        checked: id === value,
        onSelect: () => onChange(id)
      }))}
    />
  );
}

/** Text boxes, attachments and the toolbar. `full` is the dialog, the others sit in a page. */
export function ComposerForm({
  composer,
  variant,
  onSent,
  autoFocus
}: {
  composer: Composer;
  variant: 'home' | 'reply' | 'full';
  onSent?: (posts: XPost[]) => void;
  autoFocus?: boolean;
}): React.JSX.Element | null {
  const me = useMe();
  const theme = useXClass();
  const { layout } = useNav();
  const { toast } = useActions();
  const [open, setOpen] = useState(variant !== 'reply');
  const [gifs, setGifs] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dropping, setDropping] = useState(false);
  const helps = useHelperOn();
  const [assisting, setAssisting] = useState(false);
  const field = useRef<TextFieldHandle>(null);
  const { segments, active, change, replyTo, quote, audience } = composer;
  const current = segments[active];
  const limit = lengthLimit(me?.id);
  const reply = !!replyTo;

  useEffect(() => {
    if (variant === 'full' || autoFocus) field.current?.focus();
  }, [active, variant, autoFocus]);
  const helping = gifs || planning;
  const helped = useRef(false);
  useEffect(() => {
    if (helped.current && !helping) field.current?.focus();
    helped.current = helping;
  }, [helping]);

  const attach = async (load: Promise<{ media: MediaItem[]; refused?: string }>): Promise<void> => {
    setBusy(true);
    const { media, refused } = await load.finally(() => setBusy(false));
    if (current.media.length + media.length > MAX_MEDIA)
      toast('Please choose up to 4 photos, videos, or GIFs.');
    else if (refused) toast(refused);
    setOpen(true);
    composer.addMedia(active, media);
  };
  const { label, send } = useSend(composer, (posts) => {
    if (variant === 'reply') setOpen(false);
    onSent?.(posts);
  });
  const submit = (): void => {
    const said = segments.map(({ text }) => text).join('\n');
    const real = realNumberIn(said) || openGap(said);
    if (real) return toast(real);
    if (!busy) send();
  };
  if (!me) return null;
  const mediaFull = current.media.length >= MAX_MEDIA || !!current.poll;
  const used = postLength(current.text);

  const tool = (name: IconName, label: string, run: () => void, disabled = false): React.JSX.Element => (
    <IconButton label={label} tone='accent' onClick={run} disabled={disabled}>
      <Icon name={name} />
    </IconButton>
  );
  const button = (
    <XButton
      look={variant === 'home' && layout === 'narrow' ? 'accent' : 'solid'}
      disabled={!composer.ready || busy}
      onClick={submit}
      data-act='send'
    >
      {label}
    </XButton>
  );

  return (
    <div
      className={cn('relative', variant !== 'full' && 'px-4 pt-3', !open && 'pb-3')}
      onDragOver={(event) => {
        if (![...event.dataTransfer.types].includes('Files')) return;
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={(event) => {
        if (![...event.dataTransfer.types].includes('Files')) return;
        event.preventDefault();
        setDropping(false);
        void attach(
          filesFromDrop(event.dataTransfer).then((files) => fromDevice(files.map(({ file }) => file)))
        );
      }}
    >
      {dropping && (
        <div className='pointer-events-none absolute inset-1 z-10 grid place-items-center rounded-2xl border-2 border-dashed border-(--x-accent) bg-(--x-glass) font-bold'>
          Drop your photos or videos here
        </div>
      )}
      <div className={cn(variant === 'full' && 'px-4')}>
        {composer.scheduledFor && (
          <button
            type='button'
            className='mb-2 ml-12 flex items-center gap-2 text-[13px] text-(--x-dim) hover:underline'
            onClick={() => setPlanning(true)}
          >
            <Icon name='schedule' size={16} /> Will send on {sendTime(composer.scheduledFor)}
          </button>
        )}
        {segments.map((segment, i) => (
          <div
            key={segment.key}
            className={cn('relative flex gap-2 transition-opacity', i !== active && 'opacity-50')}
            onClick={() => i !== active && composer.setActive(i)}
          >
            <div className='flex w-10 shrink-0 flex-col items-center'>
              <XAvatar account={me} />
              {i < segments.length - 1 && <span className='mt-1 mb-1 w-0.5 flex-1 bg-(--x-thread)' />}
            </div>
            <div
              className={cn(
                'min-w-0 flex-1',
                i < segments.length - 1 && 'pb-4',
                i > 0 && !isEmpty(segment) && 'pr-1'
              )}
            >
              {i > 0 && isEmpty(segment) && (
                <button
                  type='button'
                  aria-label='Remove post'
                  className='absolute top-1 right-0 z-10 grid size-7 place-items-center rounded-full text-(--x-accent) hover:bg-(--x-accent-soft)'
                  onClick={(event) => {
                    event.stopPropagation();
                    composer.removeSegment(i);
                  }}
                >
                  <Icon name='close' size={16} />
                </button>
              )}
              <TextField
                ref={i === active ? field : undefined}
                value={segment.text}
                minRows={
                  variant === 'full' &&
                  segments.length === 1 &&
                  !segment.media.length &&
                  !segment.poll &&
                  !quote
                    ? 4
                    : 1
                }
                limit={overflowAt(segment.text, limit)}
                placeholder={
                  segment.poll
                    ? 'Ask a question'
                    : reply && i === 0
                      ? 'Post your reply'
                      : i > 0
                        ? 'Add another post'
                        : 'What’s happening?'
                }
                className='py-2 text-xl leading-6'
                onChange={(text) => change(i, { text })}
                onFocus={() => {
                  setOpen(true);
                  if (i !== active) composer.setActive(i);
                }}
                onFiles={(files) => void attach(fromDevice(files))}
                onSubmit={submit}
              />
              <MediaTray media={segment.media} onChange={(media) => change(i, { media })} />
              {segment.poll && (
                <PollEditor
                  poll={segment.poll}
                  onChange={(poll) => change(i, { poll })}
                  onRemove={() => change(i, { poll: undefined })}
                />
              )}
              {i === 0 && quote && (
                <div className='mt-2'>
                  <QuoteCard id={quote} still />
                </div>
              )}
              {variant === 'reply' && !open && <span className='absolute top-1.5 right-0'>{button}</span>}
            </div>
          </div>
        ))}
      </div>
      {open && (
        <div className={cn(variant === 'full' ? 'sticky bottom-0 bg-(--x-bg) px-4 pt-3' : 'pl-12')}>
          {!reply && (variant === 'full' || composer.dirty) && (
            <div className='border-b border-(--x-line) pb-3'>
              <AudiencePicker value={audience} onChange={composer.setAudience} />
            </div>
          )}
          {assisting && helps && (
            <HelperPanel
              app='x'
              talk={replyTo ?? 'new'}
              tone='[--ai:var(--x-accent)] [--ai-on:var(--x-on-accent)]'
              text={current.text}
              write={(text) => change(active, { text })}
              onClose={() => setAssisting(false)}
              className='border-t border-(--x-line) py-3'
            />
          )}
          <div className='flex items-center justify-between gap-2 py-2'>
            <div className='-ml-2 flex min-w-0 items-center'>
              {tool(
                'image',
                'Add photos or video',
                () => {
                  void pickFiles({
                    accept: ACCEPT,
                    multiple: true,
                    max: MAX_MEDIA - current.media.length,
                    title: 'Add photos or video'
                  }).then((files) => void (files.length && attach(toMedia(files))));
                },
                mediaFull
              )}
              {tool('gif', 'Add a GIF', () => setGifs(true), mediaFull)}
              {!reply &&
                tool(
                  'poll',
                  'Add poll',
                  () => change(active, { poll: { options: ['', ''], days: 1, hours: 0, minutes: 0 } }),
                  !!current.poll || current.media.length > 0
                )}
              <EmojiPicker
                className={theme}
                side='bottom'
                align='center'
                keepOpen
                trigger={tool('emoji', 'Add emoji', () => undefined)}
                onPick={(emoji) => field.current?.insert(emoji)}
              />
              <IconButton
                label='Share wallet'
                tone='accent'
                onClick={() =>
                  void openShareWallet({ audience: 'Everybody on X will see it', everybody: true }).then(
                    (url) => url && field.current?.insert(/\S$/.test(current?.text ?? '') ? ` ${url}` : url)
                  )
                }
              >
                <WalletMinimal className='size-5' strokeWidth={1.8} />
              </IconButton>
              {helps && (
                <IconButton
                  label={reply ? 'Write a reply with Grok' : 'Write with Grok'}
                  tone='accent'
                  onClick={() => setAssisting(!assisting)}
                >
                  <GrokIcon size={19} />
                </IconButton>
              )}
              {!reply && tool('schedule', 'Schedule post', () => setPlanning(true), segments.length > 1)}
            </div>
            <div className='flex shrink-0 items-center gap-3'>
              <LengthRing used={used} limit={limit} />
              {variant !== 'reply' && !composer.scheduledFor && (composer.dirty || segments.length > 1) && (
                <>
                  <span className='h-8 w-px bg-(--x-line-strong)' />
                  <button
                    type='button'
                    aria-label='Add post'
                    title='Add post'
                    disabled={isEmpty(current) || segments.length >= 25}
                    className='grid size-6 place-items-center rounded-full border border-(--x-line-strong) text-(--x-accent) hover:bg-(--x-accent-soft) disabled:opacity-50'
                    onClick={composer.addSegment}
                  >
                    <Icon name='plus' size={16} />
                  </button>
                </>
              )}
              {!(variant === 'full' && layout === 'narrow') && button}
            </div>
          </div>
        </div>
      )}
      {gifs && (
        <GifPicker onClose={() => setGifs(false)} onPick={(item) => composer.addMedia(active, [item])} />
      )}
      {planning && (
        <ScheduleDialog
          value={composer.scheduledFor}
          onChange={composer.setSchedule}
          onClose={() => setPlanning(false)}
        />
      )}
    </div>
  );
}
