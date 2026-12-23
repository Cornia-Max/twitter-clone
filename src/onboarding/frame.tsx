import { useEffect, useRef } from 'react';
import cn from 'clsx';
import { ArrowLeft } from 'lucide-react';
import { motion } from 'framer-motion';
import { onSetupBack } from '@/os/api';
import { Button, FOCUS } from '@/modules/settings/shared/controls';
import type { ReactNode } from 'react';

interface FrameProps {
  icon: ReactNode;
  title: string;
  lead?: ReactNode;
  children?: ReactNode;
  onBack?: () => void;
  /** Text button on the left: skip, or another way. */
  secondary?: { label: string; onClick: () => void; disabled?: boolean };
  primary: { label: string; disabled?: boolean; busy?: boolean };
  onSubmit: () => void;
}

/** One screen of Android's setup wizard: icon, large title, one question, buttons at the bottom. */
export function Frame({
  icon,
  title,
  lead,
  children,
  onBack,
  secondary,
  primary,
  onSubmit
}: FrameProps): React.JSX.Element {
  const heading = useRef<HTMLHeadingElement>(null);
  // Every screen starts at its title for keyboards and screen readers, unless a field asked for the focus.
  useEffect(() => {
    const form = heading.current?.closest('form');
    if (!form?.contains(document.activeElement)) heading.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => onSetupBack(() => onBack?.()), [onBack]);

  return (
    <form
      noValidate
      className='relative flex h-full flex-col'
      onSubmit={(event) => {
        event.preventDefault();
        if (!primary.disabled && !primary.busy) onSubmit();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && onBack && !event.defaultPrevented) onBack();
      }}
    >
      <div className='flex h-14 shrink-0 items-center px-3 short:absolute short:top-1 short:left-0 short:z-10 short:h-12 short:px-1'>
        {onBack && (
          <button
            type='button'
            aria-label='Back'
            className={`grid h-11 w-11 place-items-center rounded-full hover:bg-(--m-text)/8 ${FOCUS}`}
            onClick={onBack}
          >
            <ArrowLeft size={24} />
          </button>
        )}
      </div>
      <motion.div
        initial={{ opacity: 0, x: 36 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.32, ease: [0.2, 0, 0, 1] }}
        className='thin-scrollbar min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-6 pb-6 short:pt-3 short:pb-3'
      >
        {/* On its side the question stands next to its answers, or none of them would be seen. */}
        <div className='mx-auto max-w-[560px] short:grid short:max-w-[960px] short:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] short:gap-x-8'>
          <div className={cn('short:sticky short:top-0 short:self-start', onBack && 'short:pl-7')}>
            <span className='flex h-12 items-center text-(--m-accent) short:hidden'>{icon}</span>
            <h1
              ref={heading}
              tabIndex={-1}
              className='mt-3 text-[34px] leading-[42px] font-normal tracking-[-0.01em] outline-none short:mt-0 short:text-[24px] short:leading-8'
            >
              {title}
            </h1>
            {lead && (
              <div className='mt-3 text-[16px] leading-6 text-(--m-sub) short:mt-2 short:text-[14px] short:leading-5'>
                {lead}
              </div>
            )}
          </div>
          {children && <div className='mt-7 min-w-0 short:mt-0'>{children}</div>}
        </div>
      </motion.div>
      <div className='shrink-0 px-6 pt-3 pb-4 short:py-1.5'>
        <div className='mx-auto flex max-w-[560px] short:max-w-[960px] items-center justify-between gap-3'>
          {secondary ? (
            <Button look='text' className='-ml-4' disabled={secondary.disabled} onClick={secondary.onClick}>
              {secondary.label}
            </Button>
          ) : (
            <span />
          )}
          <Button type='submit' disabled={primary.disabled} busy={primary.busy}>
            {primary.label}
          </Button>
        </div>
      </div>
    </form>
  );
}

/** A line with an icon, as the setup wizard explains things. */
export function Point({
  icon,
  title,
  children
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <li className='flex gap-5'>
      <span className='mt-0.5 shrink-0 text-(--m-accent)'>{icon}</span>
      <div>
        <h2 className='text-[16px] leading-6 font-medium'>{title}</h2>
        <p className='text-[14px] leading-5 text-(--m-sub)'>{children}</p>
      </div>
    </li>
  );
}

export interface StepProps {
  next: () => void;
  back: () => void;
}
