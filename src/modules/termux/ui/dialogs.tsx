import { useState } from 'react';
import cn from 'clsx';
import { Dialog } from '@/ui/dialog';
import { useLongPress } from '@/ui/gestures';
import { Spinner } from '@/ui/spinner';
import type { ReactNode } from 'react';

const SURFACE = 'bg-white font-roboto text-black/87 dark:bg-[#424242] dark:text-white';

export interface DialogButton {
  label: string;
  onClick: () => void;
}

const Button = ({ label, onClick }: DialogButton): React.JSX.Element => (
  <button
    type='button'
    className='h-9 min-w-16 rounded-[2px] px-2 text-[14px] font-medium tracking-[0.02em] text-[#212121] uppercase hover:bg-black/6 focus-visible:bg-black/8 active:bg-black/12 dark:text-[#bdbdbd] dark:hover:bg-white/8 dark:focus-visible:bg-white/10 dark:active:bg-white/14'
    onClick={onClick}
  >
    {label}
  </button>
);

/** Android's plain Material alert dialog: title, message or custom content, up to three buttons. */
export function AlertDialog({
  title,
  icon,
  onClose,
  neutral,
  negative,
  positive,
  children,
  flush,
  label
}: {
  title?: string;
  icon?: ReactNode;
  onClose: () => void;
  neutral?: DialogButton;
  negative?: DialogButton;
  positive?: DialogButton;
  children?: ReactNode;
  /** The content is a list or brings its own padding. */
  flush?: boolean;
  label: string;
}): React.JSX.Element {
  const buttons = neutral ?? negative ?? positive;
  return (
    <Dialog
      open
      onClose={onClose}
      label={label}
      backdropClassName='bg-black/60'
      className={cn(
        SURFACE,
        'flex max-h-[calc(100cqh-48px)] w-full max-w-[380px] flex-col overflow-hidden rounded-[2px] shadow-[0_11px_15px_-7px_rgb(0_0_0/0.4),0_24px_38px_3px_rgb(0_0_0/0.28)]'
      )}
    >
      {title && (
        <h2 className='flex shrink-0 items-center gap-2 px-6 pt-[18px] text-[20px] leading-7 font-medium'>
          {icon}
          {title}
        </h2>
      )}
      {children !== undefined && (
        <div
          className={cn(
            'min-h-0 flex-1 overflow-y-auto',
            flush
              ? 'py-2'
              : 'px-6 pt-5 pb-2 text-[16px] leading-6 whitespace-pre-line text-black/54 dark:text-white/70',
            !buttons && !flush && 'pb-6'
          )}
        >
          {children}
        </div>
      )}
      {buttons && (
        <div className='flex min-h-[52px] shrink-0 items-center justify-end gap-2 px-3 py-2'>
          {neutral && (
            <span className='mr-auto'>
              <Button {...neutral} />
            </span>
          )}
          {negative && <Button {...negative} />}
          {positive && <Button {...positive} />}
        </div>
      )}
    </Dialog>
  );
}

/** Termux's own message dialog, with the red title panel. */
export function MessageDialog({
  title,
  message,
  onClose,
  negative,
  positive
}: {
  title: string;
  message: string;
  onClose: () => void;
  negative?: DialogButton;
  positive: DialogButton;
}): React.JSX.Element {
  return (
    <Dialog
      open
      onClose={onClose}
      label={title}
      backdropClassName='bg-black/32 dark:bg-black/60'
      className='w-full max-w-[332px] overflow-hidden rounded-[4px] bg-white font-roboto text-black shadow-2xl dark:bg-[#424242] dark:text-white'
    >
      <h2 className='bg-[#ff0000] px-6 py-3.5 text-[20px] leading-6 font-medium text-white dark:text-black'>
        {title}
      </h2>
      <p className='px-6 pt-5 pb-3 text-[14px] leading-5'>{message}</p>
      <div className='flex justify-end gap-2 p-2'>
        {negative && <Button {...negative} />}
        <Button {...positive} />
      </div>
    </Dialog>
  );
}

/** A single line of text: session names. */
export function TextInputDialog({
  title,
  initial = '',
  positive,
  neutral,
  onClose
}: {
  title: string;
  initial?: string;
  positive: { label: string; run: (text: string) => void };
  neutral?: { label: string; run: (text: string) => void };
  onClose: () => void;
}): React.JSX.Element {
  const [text, setText] = useState(initial);
  const submit = (run: (text: string) => void): void => {
    onClose();
    run(text);
  };
  return (
    <AlertDialog
      label={title}
      title={title}
      onClose={onClose}
      flush
      neutral={neutral && { label: neutral.label, onClick: () => submit(neutral.run) }}
      negative={{ label: 'Cancel', onClick: onClose }}
      positive={{ label: positive.label, onClick: () => submit(positive.run) }}
    >
      <div className='px-4 pt-2 pb-4'>
        <input
          autoFocus
          aria-label={title}
          value={text}
          autoCapitalize='none'
          autoComplete='off'
          spellCheck={false}
          className='h-11 w-full border-b border-black/42 bg-transparent px-1 text-[18px] outline-none focus:border-b-2 focus:border-[#212121] dark:border-white/50 dark:focus:border-[#bdbdbd]'
          onFocus={(event) => event.target.select()}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            submit(positive.run);
          }}
        />
      </div>
    </AlertDialog>
  );
}

export interface ListEntry {
  key: string;
  label: string;
  onSelect: () => void;
  onHold?: () => void;
  disabled?: boolean;
  checked?: boolean;
}

function ListRow({ label, onSelect, onHold, disabled, checked }: ListEntry): React.JSX.Element {
  const press = useLongPress(() => onHold?.(), { disabled: !onHold });
  return (
    <button
      type='button'
      role={checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
      aria-checked={checked}
      disabled={disabled}
      className='flex min-h-12 w-full touch-manipulation items-center justify-between gap-6 px-6 py-3 text-left text-[16px] leading-6 break-all outline-none select-none hover:bg-black/4 focus-visible:bg-black/8 active:bg-black/12 disabled:text-black/38 dark:hover:bg-white/6 dark:focus-visible:bg-white/10 dark:active:bg-white/14 dark:disabled:text-white/38'
      {...press}
      onClick={onSelect}
    >
      {label}
      {checked !== undefined && <CheckBox checked={checked} />}
    </button>
  );
}

const CheckBox = ({ checked }: { checked: boolean }): React.JSX.Element => (
  <svg viewBox='0 0 24 24' width={24} height={24} aria-hidden className='shrink-0'>
    {checked ? (
      <>
        <rect x={3} y={3} width={18} height={18} rx={2} className='fill-[#212121] dark:fill-[#bdbdbd]' />
        <path
          d='m6.5 12.2 3.7 3.7 7.3-7.4'
          fill='none'
          strokeWidth={2}
          className='stroke-white dark:stroke-[#424242]'
        />
      </>
    ) : (
      <rect
        x={4}
        y={4}
        width={16}
        height={16}
        rx={1}
        fill='none'
        strokeWidth={2}
        className='stroke-black/54 dark:stroke-white/70'
      />
    )}
  </svg>
);

/** A dialog that is a list: the context menu and the addresses found in the terminal. */
export function ListDialog({
  title,
  label,
  entries,
  onClose
}: {
  title?: string;
  label: string;
  entries: ListEntry[];
  onClose: () => void;
}): React.JSX.Element {
  return (
    <AlertDialog title={title} label={label} onClose={onClose} flush>
      <div role='menu' aria-label={label}>
        {entries.map(({ key, ...entry }) => (
          <ListRow key={key} {...entry} />
        ))}
      </div>
    </AlertDialog>
  );
}

/** "Installing bootstrap packages…" with Android's turning ring; cannot be dismissed. */
export function ProgressDialog({ message }: { message: string }): React.JSX.Element {
  return (
    <Dialog
      open
      onClose={() => undefined}
      dismissable={false}
      label={message}
      backdropClassName='bg-black/60'
      className={cn(SURFACE, 'flex w-full max-w-[380px] items-center gap-5 rounded-[2px] p-6 shadow-2xl')}
    >
      <Spinner variant='android' size={44} className='shrink-0 text-[#212121] dark:text-[#bdbdbd]' />
      <span className='text-[14px]' role='status'>
        {message}
      </span>
    </Dialog>
  );
}

export const AlertIcon = (): React.JSX.Element => (
  <svg
    viewBox='0 0 24 24'
    width={32}
    height={32}
    aria-hidden
    className='-ml-1 fill-black/54 dark:fill-white/70'
  >
    <path d='M12 3 1.5 21h21L12 3zm-1 7h2v5.4h-2V10zm0 7h2v2h-2v-2z' fillRule='evenodd' />
  </svg>
);
