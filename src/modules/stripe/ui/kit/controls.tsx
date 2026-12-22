import { useId } from 'react';
import cn from 'clsx';
import { Check, ChevronsUpDown } from 'lucide-react';
import { Spinner } from '@/ui/spinner';
import type { ComponentProps, ReactNode } from 'react';

export const RING = 'focus-visible:outline-none focus-visible:shadow-[0_0_0_1px_#a497fc,0_0_0_4px_#e0d9fb]';

interface ButtonProps extends ComponentProps<'button'> {
  kind?: 'primary' | 'secondary' | 'danger' | 'plain';
  size?: 'small' | 'medium' | 'large';
  busy?: boolean;
  icon?: ReactNode;
}

export function Button({
  kind = 'secondary',
  size = 'small',
  busy,
  icon,
  className,
  children,
  disabled,
  ...rest
}: ButtonProps): React.JSX.Element {
  return (
    <button
      type='button'
      {...rest}
      disabled={disabled || busy}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center gap-1.5 font-semibold whitespace-nowrap transition-shadow disabled:cursor-default',
        RING,
        {
          small: 'h-7 rounded-md px-2 text-[14px]',
          medium: 'h-8 rounded-md px-3 text-[14px]',
          large: 'h-11 rounded-md px-4 text-[16px]'
        }[size],
        {
          primary:
            'bg-[#675dff] text-white shadow-[0_1px_1px_#2f0e6333] hover:bg-[#533afd] disabled:bg-[#675dff]/50',
          secondary:
            'bg-white text-[#353a44] shadow-[0_0_0_1px_#d8dee4,0_1px_2px_#00000014] hover:bg-[#f5f6f8] disabled:text-[#353a44]/45 disabled:hover:bg-white',
          danger:
            'bg-[#df1b41] text-white shadow-[0_1px_1px_#00000030] hover:bg-[#b3093c] disabled:bg-[#df1b41]/50',
          plain: 'text-[#533afd] hover:text-[#353a44] disabled:text-[#533afd]/50'
        }[kind],
        className
      )}
    >
      {busy ? <Spinner size={14} /> : icon}
      {children}
    </button>
  );
}

const BADGES = {
  green: 'bg-[#eafcdd] text-[#217005] border-[#a8e58a]',
  amber: 'bg-[#fdf8c9] text-[#b13600] border-[#f5d58a]',
  red: 'bg-[#fef4f6] text-[#c0123c] border-[#fbc5d1]',
  grey: 'bg-[#f5f6f8] text-[#596171] border-[#d8dee4]',
  blue: 'bg-[#e2fbfd] text-[#0055bc] border-[#a7e7fc]',
  violet: 'bg-[#f7f5fd] text-[#533afd] border-[#d9cefb]'
} as const;
export type Tone = keyof typeof BADGES;

export const Badge = ({
  tone = 'grey',
  children,
  className
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}): React.JSX.Element => (
  <span
    className={cn(
      'inline-flex h-5 shrink-0 items-center gap-1 rounded border px-1.5 text-[12px] leading-none font-medium whitespace-nowrap',
      BADGES[tone],
      className
    )}
  >
    {children}
  </span>
);

export const FIELD = cn(
  'w-full rounded-md bg-white px-2.5 text-[14px] text-[#353a44] shadow-[0_0_0_1px_#d4dee9,0_1px_1px_#0000000a] outline-none placeholder:text-[#818da0]',
  'focus:shadow-[0_0_0_1px_#a497fc,0_0_0_4px_#e0d9fb] disabled:bg-[#f5f6f8] disabled:text-[#818da0]'
);

/** A label over whatever is inside. */
export function Field({
  label,
  hint,
  error,
  optional,
  aside,
  children,
  className
}: {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  optional?: boolean;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <div className={className}>
      <label className='block'>
        {label && (
          <span className='mb-1 flex items-baseline justify-between gap-2 text-[14px] leading-5 font-medium text-[#353a44]'>
            <span>
              {label}
              {optional && <span className='ml-1 font-normal text-[#818da0]'>(optional)</span>}
            </span>
            {aside}
          </span>
        )}
        {children}
      </label>
      {error ? (
        <p role='alert' className='mt-1.5 text-[13px] leading-[18px] text-[#c0123c]'>
          {error}
        </p>
      ) : (
        hint && <p className='mt-1.5 text-[12px] leading-4 text-[#6a7383]'>{hint}</p>
      )}
    </div>
  );
}

interface TextProps extends Omit<ComponentProps<'input'>, 'onChange' | 'value' | 'prefix'> {
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  prefix?: ReactNode;
  suffix?: ReactNode;
}

export function Input({
  value,
  onChange,
  invalid,
  prefix,
  suffix,
  className,
  ...rest
}: TextProps): React.JSX.Element {
  return (
    <span className='relative block'>
      {prefix && (
        <span className='pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-[14px] text-[#6a7383]'>
          {prefix}
        </span>
      )}
      <input
        autoComplete='off'
        spellCheck={false}
        {...rest}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={invalid}
        className={cn(
          FIELD,
          !/\bh-/.test(className ?? '') && 'h-8',
          prefix && (typeof prefix === 'string' ? 'pl-6' : 'pl-8'),
          suffix && 'pr-12',
          invalid && 'shadow-[0_0_0_1px_#df1b41]',
          className
        )}
      />
      {suffix && (
        <span className='absolute inset-y-0 right-2.5 flex items-center text-[13px] text-[#6a7383]'>
          {suffix}
        </span>
      )}
    </span>
  );
}

export function TextArea({
  value,
  onChange,
  className,
  ...rest
}: Omit<ComponentProps<'textarea'>, 'onChange' | 'value'> & {
  value: string;
  onChange: (value: string) => void;
}): React.JSX.Element {
  return (
    <textarea
      rows={3}
      {...rest}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={cn(FIELD, 'block resize-y py-1.5 leading-5', className)}
    />
  );
}

export function Select<T extends string>({
  value,
  onChange,
  options,
  className,
  ...rest
}: Omit<ComponentProps<'select'>, 'onChange' | 'value'> & {
  value: T;
  onChange: (value: T) => void;
  options: readonly (T | { value: T; label: string })[];
}): React.JSX.Element {
  return (
    <span className='relative block'>
      <select
        {...rest}
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
        className={cn(
          FIELD,
          'appearance-none truncate pr-8 font-medium',
          !/\bh-/.test(className ?? '') && 'h-8',
          className
        )}
      >
        {options.map((option) => {
          const { value: key, label } =
            typeof option === 'string' ? { value: option, label: option } : option;
          return (
            <option key={key} value={key}>
              {label}
            </option>
          );
        })}
      </select>
      <ChevronsUpDown
        size={14}
        className='pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[#6a7383]'
      />
    </span>
  );
}

export function Checkbox({
  checked,
  onChange,
  label,
  description,
  disabled,
  className
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  className?: string;
}): React.JSX.Element {
  return (
    <label
      className={cn(
        'flex cursor-pointer items-start gap-2 text-[14px] leading-5 text-[#353a44]',
        disabled && 'opacity-50',
        className
      )}
    >
      <span className='relative mt-0.5 size-4 shrink-0'>
        <input
          type='checkbox'
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
          className={cn(
            'peer size-4 cursor-pointer appearance-none rounded bg-white shadow-[0_0_0_1px_#c0c8d2,0_1px_1px_#0000000a] checked:bg-[#675dff] checked:shadow-none',
            RING
          )}
        />
        <Check
          size={12}
          strokeWidth={3.5}
          className='pointer-events-none absolute top-0.5 left-0.5 hidden text-white peer-checked:block'
        />
      </span>
      <span>
        {label}
        {description && (
          <span className='block text-[13px] leading-[18px] text-[#6a7383]'>{description}</span>
        )}
      </span>
    </label>
  );
}

export function Radio({
  checked,
  onSelect,
  label,
  description,
  name,
  boxed,
  disabled
}: {
  checked: boolean;
  onSelect: () => void;
  label: ReactNode;
  description?: ReactNode;
  name?: string;
  boxed?: boolean;
  disabled?: boolean;
}): React.JSX.Element {
  const group = useId();
  return (
    <label
      className={cn(
        'flex cursor-pointer items-start gap-2.5 text-[14px] leading-5 text-[#353a44]',
        boxed && 'rounded-lg p-3',
        boxed && (checked ? 'shadow-[0_0_0_2px_#675dff]' : 'shadow-[0_0_0_1px_#d8dee4]'),
        disabled && 'opacity-50'
      )}
    >
      <input
        type='radio'
        name={name ?? group}
        checked={checked}
        disabled={disabled}
        onChange={onSelect}
        className={cn(
          'mt-0.5 size-4 shrink-0 cursor-pointer appearance-none rounded-full bg-white shadow-[0_0_0_1px_#c0c8d2] checked:border-[5px] checked:border-[#675dff] checked:shadow-none',
          RING
        )}
      />
      <span className='min-w-0'>
        <span className={cn(description && 'font-medium')}>{label}</span>
        {description && (
          <span className='block text-[13px] leading-[18px] text-[#6a7383]'>{description}</span>
        )}
      </span>
    </label>
  );
}

export function Toggle({
  on,
  onChange,
  label,
  tone = '#675dff',
  disabled
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
  tone?: string;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      role='switch'
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      style={on ? { background: tone } : undefined}
      className={cn(
        'relative h-[18px] w-[34px] shrink-0 rounded-full bg-[#c0c8d2] transition-colors disabled:opacity-50',
        RING
      )}
    >
      <span
        className={cn(
          'absolute top-0.5 left-0.5 size-3.5 rounded-full bg-white shadow transition-transform',
          on && 'translate-x-4'
        )}
      />
    </button>
  );
}
