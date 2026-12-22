import cn from 'clsx';
import { Check, X } from 'lucide-react';
import { CodeBlock } from '@/ui/code-block';
import type { ComponentProps, ReactNode } from 'react';

/** Dark pieces of the developer panel. */
export const LINE = 'border-[#2c2f38]';
export const LINK = 'font-semibold text-[#7f75ff] hover:text-[#b0a9ff]';

export const Card = ({
  title,
  action,
  children,
  className
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}): React.JSX.Element => (
  <section className={cn('rounded-xl bg-[#1c1e24] p-5', className)}>
    <div className='mb-3 flex min-h-5 items-center justify-between text-[13px] font-medium text-[#8a93a3]'>
      {title}
      {action}
    </div>
    {children}
  </section>
);

export const DarkButton = ({ className, ...rest }: ComponentProps<'button'>): React.JSX.Element => (
  <button
    type='button'
    {...rest}
    className={cn(
      'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-[#3a3e49] px-2.5 text-[13px] font-semibold text-[#d3d8e0] outline-none hover:bg-[#262932] focus-visible:border-[#7f75ff] disabled:opacity-45',
      className
    )}
  />
);

export const DARK_FIELD =
  'w-full rounded-md border border-[#3a3e49] bg-[#15171c] px-2.5 text-[14px] text-[#e6e9ee] outline-none placeholder:text-[#6b7484] focus:border-[#7f75ff]';

export const StatusTag = ({ status }: { status: number }): React.JSX.Element => {
  const ok = status >= 200 && status < 300;
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center gap-1 rounded border px-1.5 font-mono text-[12px]',
        ok ? 'border-[#3a3e49] text-[#a6afbd]' : 'border-[#6d1a33] bg-[#3a0f1d] text-[#ff6b8a]'
      )}
    >
      {ok ? <Check size={11} /> : <X size={11} />}
      {status || 'ERR'}
    </span>
  );
};

/** List left, details right; on a phone the details replace the list. */
export function Split({
  list,
  detail,
  open,
  onBack
}: {
  list: ReactNode;
  detail: ReactNode;
  open: boolean;
  onBack: () => void;
}): React.JSX.Element {
  return (
    <div className='flex h-full min-h-0'>
      <div
        className={cn(
          'no-scrollbar h-full w-full overflow-y-auto border-r px-4 py-4 @3xl/bench:block @3xl/bench:w-[46%]',
          LINE,
          open && 'hidden'
        )}
      >
        {list}
      </div>
      <div
        className={cn('h-full min-w-0 flex-1 overflow-y-auto px-5 py-4 @3xl/bench:block', !open && 'hidden')}
      >
        <button type='button' onClick={onBack} className={cn(LINK, 'mb-3 text-[13px] @3xl/bench:hidden')}>
          ‹ Back to list
        </button>
        {detail}
      </div>
    </div>
  );
}

export const Row = ({
  on,
  onClick,
  children,
  mono
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
  mono?: boolean;
}): React.JSX.Element => (
  <button
    type='button'
    aria-pressed={on}
    onClick={onClick}
    className={cn(
      'flex w-full items-center gap-2.5 border-b px-2 py-2.5 text-left text-[13px] outline-none',
      mono && 'font-mono',
      on
        ? 'rounded-md border-transparent text-[#a59dff] shadow-[0_0_0_1px_#7f75ff]'
        : cn(LINE, 'text-[#d3d8e0] hover:bg-[#1c1e24]')
    )}
  >
    {children}
  </button>
);

export const Pairs = ({ rows }: { rows: [string, ReactNode][] }): React.JSX.Element => (
  <dl className={cn('mb-4 border-b pb-4 text-[14px]', LINE)}>
    {rows.map(([label, value]) => (
      <div key={label} className='flex gap-4 py-1.5'>
        <dt className='w-28 shrink-0 text-[#8a93a3]'>{label}</dt>
        <dd className='min-w-0 flex-1 break-words text-[#e6e9ee]'>{value}</dd>
      </div>
    ))}
  </dl>
);

export function pretty(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}
export const Json = ({ title, text }: { title: string; text: string }): React.JSX.Element => (
  <div className='mb-5'>
    <p className='mb-2 text-[13px] font-medium text-[#8a93a3]'>{title}</p>
    <CodeBlock language='json' theme='dark' wrap code={pretty(text)} className='text-[12.5px]' />
  </div>
);

export const Nothing = ({ title, children }: { title: string; children?: ReactNode }): React.JSX.Element => (
  <div className='mx-auto max-w-[420px] py-14 text-center'>
    <p className='text-[15px] font-semibold text-[#e6e9ee]'>{title}</p>
    {children && <div className='mt-1.5 text-[14px] leading-5 text-[#8a93a3]'>{children}</div>}
  </div>
);
