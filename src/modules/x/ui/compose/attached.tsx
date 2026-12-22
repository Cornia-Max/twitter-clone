import { useState } from 'react';
import cn from 'clsx';
import { DialogHeader, XDialog } from '../parts/dialog';
import { XButton } from '../parts/button';
import { Icon } from '../core/icons';
import { isPicture, PostImage, singleFrame } from '../post/media-grid';
import { PostVideo } from '../post/video';
import { pollLength } from './model';
import type { MediaItem } from '@/contracts/common';
import type { PollDraft } from './model';

const MAX_ALT = 1000;

function AltDialog({
  item,
  onSave,
  onClose
}: {
  item: MediaItem;
  onSave: (alt: string) => void;
  onClose: () => void;
}): React.JSX.Element {
  const [alt, setAlt] = useState(item.alt ?? '');
  return (
    <XDialog open onClose={onClose} label='Edit image description'>
      <DialogHeader title='Edit image description' onClose={onClose} back>
        <XButton
          size='sm'
          onClick={() => {
            onSave(alt.trim());
            onClose();
          }}
        >
          Save
        </XButton>
      </DialogHeader>
      <div className='bg-(--x-field)'>
        <PostImage item={item} size='medium' eager className='mx-auto max-h-[45cqh] object-contain' />
      </div>
      <label className='m-4 block rounded-[4px] border border-(--x-line-strong) p-2 focus-within:border-(--x-accent) focus-within:shadow-[0_0_0_1px_var(--x-accent)]'>
        <span className='flex justify-between text-[13px] text-(--x-dim)'>
          <span>Description</span>
          <span>
            {alt.length} / {MAX_ALT}
          </span>
        </span>
        <textarea
          value={alt}
          maxLength={MAX_ALT}
          rows={3}
          data-autofocus
          className='mt-1 block w-full resize-none bg-transparent text-[17px] leading-6 outline-none'
          onChange={(event) => setAlt(event.target.value)}
        />
      </label>
      <p className='px-4 pb-4 text-(--x-dim)'>
        A good description is concise, but presents what’s in the picture accurately enough to understand its
        context.
      </p>
    </XDialog>
  );
}

/** Pictures and videos waiting to be posted: remove, describe. */
export function MediaTray({
  media,
  onChange
}: {
  media: MediaItem[];
  onChange: (media: MediaItem[]) => void;
}): React.JSX.Element | null {
  const [describing, setDescribing] = useState<MediaItem>();
  if (!media.length) return null;
  const single = media.length === 1;
  return (
    <div className={cn('mt-2', !single && 'no-scrollbar flex gap-2 overflow-x-auto')}>
      {media.map((item) => (
        <div
          key={item.id}
          className={cn(
            'relative overflow-hidden rounded-2xl bg-(--x-field)',
            !single && 'h-72 w-[calc(50%-4px)] shrink-0'
          )}
          style={single ? singleFrame(item) : undefined}
        >
          {isPicture(item) ? (
            <PostImage item={item} size='medium' eager className='absolute inset-0 size-full object-cover' />
          ) : (
            <PostVideo item={item} />
          )}
          <button
            type='button'
            aria-label='Remove media'
            className='absolute top-1.5 right-1.5 grid size-8 place-items-center rounded-full bg-[rgb(15_20_25/0.75)] text-white hover:bg-[rgb(39_44_48/0.75)]'
            onClick={() => onChange(media.filter(({ id }) => id !== item.id))}
          >
            <Icon name='close' size={18} />
          </button>
          {isPicture(item) && (
            <button
              type='button'
              className='absolute right-1.5 bottom-1.5 rounded-full bg-[rgb(15_20_25/0.75)] px-4 py-1 text-[14px] font-bold text-white hover:bg-[rgb(39_44_48/0.75)]'
              onClick={() => setDescribing(item)}
            >
              {item.alt ? 'Edit ALT' : 'ALT'}
            </button>
          )}
        </div>
      ))}
      {describing && (
        <AltDialog
          item={describing}
          onClose={() => setDescribing(undefined)}
          onSave={(alt) =>
            onChange(
              media.map((item) => (item.id === describing.id ? { ...item, alt: alt || undefined } : item))
            )
          }
        />
      )}
    </div>
  );
}

const range = (from: number, until: number): number[] =>
  Array.from({ length: until - from + 1 }, (_, i) => from + i);

/** Select with the label inside its frame, as in X's forms. */
export function LabelledSelect<T extends string | number>({
  label,
  value,
  options,
  onChange,
  className
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  className?: string;
}): React.JSX.Element {
  return (
    <label
      className={cn(
        'relative block rounded-[4px] border border-(--x-line-strong) px-2 pt-1 focus-within:border-(--x-accent) focus-within:shadow-[0_0_0_1px_var(--x-accent)]',
        className
      )}
    >
      <span className='block text-[13px] leading-4 text-(--x-dim)'>{label}</span>
      <select
        value={value}
        className='block h-8 w-full cursor-pointer appearance-none bg-(--x-bg) pr-6 text-[17px] outline-none'
        onChange={(event) => {
          const picked = options.find((option) => String(option.value) === event.target.value);
          if (picked) onChange(picked.value);
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <Icon
        name='chevronDown'
        size={20}
        className='pointer-events-none absolute right-2 bottom-2.5 text-(--x-accent)'
      />
    </label>
  );
}

export const numbers = (from: number, until: number): { value: number; label: string }[] =>
  range(from, until).map((value) => ({ value, label: String(value) }));

export function PollEditor({
  poll,
  onChange,
  onRemove
}: {
  poll: PollDraft;
  onChange: (poll: PollDraft) => void;
  onRemove: () => void;
}): React.JSX.Element {
  const set = (patch: Partial<PollDraft>): void => {
    const next = { ...poll, ...patch };
    // Seven days at most, five minutes at least.
    if (next.days === 7) next.hours = next.minutes = 0;
    if (pollLength(next) < 300_000) next.minutes = 5;
    onChange(next);
  };
  return (
    <div className='mt-2 overflow-hidden rounded-2xl border border-(--x-line-strong)'>
      <div className='flex flex-col gap-3 p-3'>
        {poll.options.map((option, i) => (
          <div key={i} className='flex items-center gap-2'>
            <label className='relative block min-w-0 flex-1 rounded-[4px] border border-(--x-line-strong) focus-within:border-(--x-accent) focus-within:shadow-[0_0_0_1px_var(--x-accent)]'>
              <input
                value={option}
                maxLength={25}
                aria-label={`Choice ${i + 1}`}
                placeholder={`Choice ${i + 1}${i > 1 ? ' (optional)' : ''}`}
                className='peer h-12 w-full bg-transparent pr-14 pl-3 text-[17px] outline-none placeholder:text-(--x-dim)'
                onChange={(event) =>
                  set({ options: poll.options.map((old, j) => (i === j ? event.target.value : old)) })
                }
              />
              <span className='absolute top-1/2 right-3 hidden -translate-y-1/2 text-[13px] text-(--x-dim) peer-focus:block'>
                {option.length} / 25
              </span>
            </label>
            {i === poll.options.length - 1 && i < 3 ? (
              <button
                type='button'
                aria-label='Add a choice'
                className='grid size-9 shrink-0 place-items-center rounded-full text-(--x-accent) hover:bg-(--x-accent-soft)'
                onClick={() => set({ options: [...poll.options, ''] })}
              >
                <Icon name='plus' />
              </button>
            ) : (
              <span className='w-9 shrink-0' />
            )}
          </div>
        ))}
      </div>
      <fieldset className='border-t border-(--x-line-strong) p-3'>
        <legend className='sr-only'>Poll length</legend>
        <p className='mb-2'>Poll length</p>
        <div className='flex gap-3'>
          <LabelledSelect
            label='Days'
            value={poll.days}
            options={numbers(0, 7)}
            onChange={(days) => set({ days })}
            className='flex-1'
          />
          <LabelledSelect
            label='Hours'
            value={poll.hours}
            options={numbers(0, poll.days === 7 ? 0 : 23)}
            onChange={(hours) => set({ hours })}
            className='flex-1'
          />
          <LabelledSelect
            label='Minutes'
            value={poll.minutes}
            options={numbers(0, poll.days === 7 ? 0 : 59)}
            onChange={(minutes) => set({ minutes })}
            className='flex-1'
          />
        </div>
      </fieldset>
      <button
        type='button'
        className='h-12 w-full border-t border-(--x-line-strong) text-(--x-danger) hover:bg-(--x-danger)/10'
        onClick={onRemove}
      >
        Remove poll
      </button>
    </div>
  );
}
