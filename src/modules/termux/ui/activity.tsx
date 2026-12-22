import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, EllipsisVertical } from 'lucide-react';
import { Popover } from '@/ui/popover';
import type { ReactNode } from 'react';

/** One of the app's other screens: a red bar with a small title over a white or dark page. */
export function Activity({
  title,
  back,
  actions,
  children
}: {
  title: string;
  back: () => void;
  actions?: { label: string; onSelect: () => void }[];
  children: ReactNode;
}): React.JSX.Element {
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  return (
    <section
      aria-label={title}
      className='absolute inset-0 z-30 flex flex-col bg-white font-roboto text-black dark:bg-[#121212] dark:text-white'
    >
      <div className='h-px shrink-0 bg-[#c4001d]' />
      <header className='flex h-14 shrink-0 items-center bg-[#ff0000] pr-1 text-white shadow-[0_2px_4px_rgb(0_0_0/0.3)]'>
        <button
          type='button'
          aria-label='Navigate up'
          className='grid h-14 w-14 place-items-center active:bg-black/10'
          onClick={back}
        >
          <ArrowLeft size={24} />
        </button>
        <h1 className='flex-1 pl-4 text-[14px] font-medium'>{title}</h1>
        {actions && (
          <button
            type='button'
            aria-label='More options'
            aria-haspopup='menu'
            className='grid h-12 w-10 place-items-center active:bg-black/10'
            onClick={(event) => setMenu(event.currentTarget)}
          >
            <EllipsisVertical size={22} />
          </button>
        )}
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto'>{children}</div>
      <Popover
        open={!!menu}
        onClose={() => setMenu(null)}
        anchor={menu}
        align='end'
        gap={-44}
        role='menu'
        label='More options'
        className='min-w-[112px] rounded-[4px] bg-white py-2 font-roboto text-black shadow-xl dark:bg-[#2c2c2c] dark:text-white'
      >
        {actions?.map((action) => (
          <button
            key={action.label}
            type='button'
            role='menuitem'
            className='block h-12 w-full px-4 text-left text-[16px] hover:bg-black/4 focus:bg-black/8 active:bg-black/12 dark:hover:bg-white/6 dark:focus:bg-white/10'
            onClick={() => {
              setMenu(null);
              action.onSelect();
            }}
          >
            {action.label}
          </button>
        ))}
      </Popover>
    </section>
  );
}

const ROW =
  'flex min-h-[72px] w-full items-center gap-4 py-4 pr-4 pl-[72px] text-left hover:bg-black/3 active:bg-black/10 dark:hover:bg-white/4 dark:active:bg-white/12';
const Lines = ({ title, summary }: { title: string; summary?: string }): React.JSX.Element => (
  <span className='min-w-0 flex-1'>
    <span className='block text-[16px] leading-[22px]'>{title}</span>
    {summary && (
      <span className='block text-[14px] leading-5 text-black/54 dark:text-white/70'>{summary}</span>
    )}
  </span>
);

export const Preference = ({
  title,
  summary,
  onClick
}: {
  title: string;
  summary?: string;
  onClick: () => void;
}): React.JSX.Element => (
  <button type='button' className={ROW} onClick={onClick}>
    <Lines title={title} summary={summary} />
  </button>
);

export const Category = ({ children }: { children: string }): React.JSX.Element => (
  <h2 className='pt-6 pb-2 pl-[72px] text-[14px] font-medium text-[#212121] dark:text-[#bdbdbd]'>
    {children}
  </h2>
);

export const SwitchPreference = ({
  title,
  on,
  whenOn,
  whenOff,
  onChange
}: {
  title: string;
  on: boolean;
  whenOn: string;
  whenOff: string;
  onChange: (on: boolean) => void;
}): React.JSX.Element => (
  <button type='button' role='switch' aria-checked={on} className={ROW} onClick={() => onChange(!on)}>
    <Lines title={title} summary={on ? whenOn : whenOff} />
    <span className='relative h-5 w-9 shrink-0' aria-hidden>
      <span
        className={cn(
          'absolute inset-x-0.5 top-[3px] h-3.5 rounded-full',
          on ? 'bg-[#212121]/54 dark:bg-[#bdbdbd]/54' : 'bg-black/38 dark:bg-white/30'
        )}
      />
      <span
        className={cn(
          'absolute top-0 h-5 w-5 rounded-full shadow-[0_1px_3px_rgb(0_0_0/0.5)] transition-[left]',
          on ? 'left-4 bg-[#212121] dark:bg-[#bdbdbd]' : 'left-0 bg-[#fafafa] dark:bg-[#b9b9b9]'
        )}
      />
    </span>
  </button>
);
