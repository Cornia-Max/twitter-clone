import cn from 'clsx';
import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { companyFor, KINDS } from '@/world/papers';
import { bracketsIn, gapsIn } from '@/world/helper';
import type { ButtonHTMLAttributes } from 'react';

/** Everything is mixed from the text colour of the app around it, so it is at home in every theme. */
export const SOFT = 'bg-[color-mix(in_srgb,currentColor_8%,transparent)]';
export const EDGE = 'border-[color-mix(in_srgb,currentColor_20%,transparent)]';
export const FADED = 'opacity-65';
/** The colour of the phone itself, for sheets that belong to no app. */
export const PHONE = '[--ai:#1a73e8] [--ai-on:#fff] dark:[--ai:#8ab4f8] dark:[--ai-on:#062e6f]';
export const FIELD = cn(
  'h-11 min-w-0 flex-1 rounded-full border bg-transparent px-4 text-[16px] outline-none placeholder:opacity-60 focus:border-(--ai)',
  EDGE
);

export function Chip({
  strong,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { strong?: boolean }): React.JSX.Element {
  return (
    <button
      type='button'
      // The keyboard stays where it is.
      onMouseDown={(event) => event.preventDefault()}
      {...rest}
      className={cn(
        'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[14px] leading-none font-medium whitespace-nowrap outline-offset-2 transition-transform active:scale-[0.97] disabled:opacity-40',
        strong ? 'border border-(--ai) text-(--ai)' : SOFT,
        className
      )}
    />
  );
}

export const Mark = ({ size = 18 }: { size?: number }): React.JSX.Element => (
  <Sparkles size={size} strokeWidth={1.9} className='shrink-0' aria-hidden />
);

export function Thinking({ text }: { text: string }): React.JSX.Element {
  return (
    <span role='status' className='inline-flex h-9 items-center gap-2 text-[14px]'>
      <span className='animate-pulse text-(--ai)'>
        <Mark />
      </span>
      <span className={FADED}>{text}</span>
    </span>
  );
}

/** One field for each gap: whatever is typed goes into the text. */
export function GapFields({
  text,
  all,
  write
}: {
  text: string;
  /** Every bracket counts, not only those the helper remembers leaving. */
  all?: boolean;
  write: (text: string) => void;
}): React.JSX.Element | null {
  const [values, setValues] = useState<Record<string, string>>({});
  const gaps = (all ? bracketsIn : gapsIn)(text);
  if (!gaps.length) return null;
  const fill = (gap: string): void => {
    const value = values[gap]?.trim();
    if (value) write(text.replaceAll(gap, value));
  };
  return (
    <div className='space-y-2'>
      {gaps.map((gap) => {
        const name = gap.slice(1, -1);
        return (
          <form
            key={gap}
            className='flex items-center gap-2'
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              fill(gap);
            }}
          >
            <input
              aria-label={`Fill in: ${name}`}
              placeholder={`Fill in: ${name}`}
              className={cn(FIELD, 'border-dashed border-(--ai)!')}
              value={values[gap] ?? ''}
              onChange={({ target }) => setValues((v) => ({ ...v, [gap]: target.value }))}
            />
            <Chip type='submit' className='h-11!' disabled={!values[gap]?.trim()}>
              Fill in
            </Chip>
          </form>
        );
      })}
    </div>
  );
}

/** The papers by the names they have in the company's folder. */
export function paperNames(ids: string[]): string {
  const company = companyFor('');
  return ids
    .flatMap((id) => {
      const kind = KINDS.find((one) => one.id === id);
      return kind && company ? [kind.title(company)] : [];
    })
    .join(', ');
}
