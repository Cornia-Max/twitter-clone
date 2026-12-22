import { useId, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { openApp } from '@/os/api';
import { REAL_CARD_WARNING } from '@/world/money';
import { checkCard, digitsOf, EMPTY_CARD, formatExpiry, formatPan, mustRefuse } from './card-check';
import { CardNetworkIcon, NETWORK_NAME, networkOf } from './card-network';
import { usePaymentSources } from './payment-sources';
import type { FormEvent, ReactNode, Ref } from 'react';
import type { PaymentCard } from '@/contracts/money';
import type { CardField, CardValues } from './card-check';

export interface CardFormHandle {
  /** Validates, shows what is wrong and returns the card when everything matches. For a pay button of your own. */
  submit: () => PaymentCard | null;
  clear: () => void;
  focus: () => void;
}

export interface CardFormAppearance {
  root?: string;
  /** Wrapper of a label and its field. */
  field?: string;
  label?: string;
  /** Replaces the neutral look of the inputs entirely. */
  input?: string;
  inputError?: string;
  error?: string;
  button?: string;
  /** Small print and the autofill link. */
  note?: string;
}

export interface CardFormProps {
  /** `joined` only: the caption over the block of number, expiry and code. */
  title?: ReactNode;
  /**
   * With `submitLabel`: called when the form is submitted and valid. Without it: called as soon as the details match a
   * card, so the host's own button can use it.
   */
  onCard: (card: PaymentCard) => void;
  /** Without a `submitLabel`: the details stopped matching after `onCard`. */
  onIncomplete?: () => void;
  /** Adds a submit button. */
  submitLabel?: ReactNode;
  busy?: boolean;
  ref?: Ref<CardFormHandle>;
  /** `stacked` one labelled field after the other; `joined` number, expiry and CVC in one block (Stripe Checkout). */
  layout?: 'stacked' | 'joined';
  showName?: boolean;
  showZip?: boolean;
  labels?: Partial<Record<CardField, string>>;
  placeholders?: Partial<Record<CardField, string>>;
  appearance?: CardFormAppearance;
  autoFocus?: boolean;
  className?: string;
}

const LABELS: Record<CardField, string> = {
  number: 'Card number',
  expiry: 'Expiration date',
  cvc: 'Security code',
  name: 'Name on card',
  zip: 'ZIP code'
};
const PLACEHOLDERS: Record<CardField, string> = {
  number: '1234 1234 1234 1234',
  expiry: 'MM / YY',
  cvc: 'CVC',
  name: '',
  zip: '12345'
};
const INPUT =
  'h-10 w-full rounded-md border border-neutral-300 bg-white px-3 text-[15px] text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-blue-600 focus:ring-1 focus:ring-blue-600 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100 dark:placeholder:text-neutral-500 dark:focus:border-blue-400 dark:focus:ring-blue-400';

/** Browsers and password managers must not offer the player's real cards here. */
const NO_AUTOFILL = {
  autoComplete: 'off',
  autoCorrect: 'off',
  spellCheck: false,
  'data-1p-ignore': true,
  'data-lpignore': 'true',
  'data-bwignore': true,
  'data-form-type': 'other'
} as const;

/** Card details, checked against the cards issued in this world. Refuses anything that could be a real card. */
export function CardForm({
  onCard,
  onIncomplete,
  submitLabel,
  busy,
  ref,
  title = 'Card information',
  layout = 'stacked',
  showName = true,
  showZip = true,
  labels,
  placeholders,
  appearance = {},
  autoFocus,
  className
}: CardFormProps): React.JSX.Element {
  const id = useId();
  const inputs = useRef<Partial<Record<CardField, HTMLInputElement | null>>>({});
  const [values, setValues] = useState<CardValues>(EMPTY_CARD);
  const [error, setError] = useState<{ field: CardField; message: string } | null>(null);
  const [suggest, setSuggest] = useState(false);
  const caret = useRef<{ field: CardField; digits: number } | null>(null);
  const announced = useRef(false);
  const refusedAt = useRef(-Infinity);
  const wallet = usePaymentSources().filter((source) => source.card && !source.disabled);
  const network = networkOf(digitsOf(values.number));
  const required = { name: showName, zip: showZip };

  const refuse = (field: CardField): void => {
    refusedAt.current = performance.now();
    setValues((old) => ({ ...old, [field]: '' }));
    if (inputs.current[field]) inputs.current[field].value = '';
    setError({ field, message: REAL_CARD_WARNING });
    setSuggest(false);
    if (announced.current) onIncomplete?.();
    announced.current = false;
  };

  const apply = (next: CardValues): void => {
    setValues(next);
    if (submitLabel) return;
    const { card } = checkCard(next, required);
    if (card) {
      announced.current = true;
      onCard(card);
    } else if (announced.current) {
      announced.current = false;
      onIncomplete?.();
    }
  };

  const type = (field: CardField, text: string, at: number | null): void => {
    // Whoever types a real number is still typing when it is refused; the rest of it must not land in the empty field.
    if (performance.now() - refusedAt.current < 1200) return void (refusedAt.current = performance.now());
    // Checked in every field: a real number pasted into the wrong box is just as real.
    if (mustRefuse(text)) return refuse(field);
    setError(null);
    setSuggest(false);
    let value = text;
    if (field === 'number') value = formatPan(text);
    else if (field === 'expiry') value = formatExpiry(text, values.expiry);
    else if (field === 'cvc') value = digitsOf(text).slice(0, network === 'amex' ? 4 : 3);
    else if (field === 'zip') value = text.replace(/[^\d-]/g, '').slice(0, 10);
    if (field === 'number' && at !== null)
      caret.current = { field, digits: digitsOf(text.slice(0, at)).length };
    apply({ ...values, [field]: value });
    const digits = digitsOf(value);
    if (
      field === 'number' &&
      digits.length === (networkOf(digits) === 'amex' ? 15 : 16) &&
      at === text.length
    )
      inputs.current.expiry?.focus();
    if (field === 'expiry' && digits.length === 4 && at === text.length) inputs.current.cvc?.focus();
  };

  useLayoutEffect(() => {
    const target = caret.current;
    caret.current = null;
    const input = target && inputs.current[target.field];
    if (!target || !input || document.activeElement !== input) return;
    let at = 0;
    for (let left = target.digits; at < input.value.length && left > 0; at++)
      if (/\d/.test(input.value[at])) left--;
    input.setSelectionRange(at, at);
  });

  const fill = (card: PaymentCard): void => {
    setSuggest(false);
    setError(null);
    apply({
      number: formatPan(card.pan),
      expiry: `${String(card.expMonth).padStart(2, '0')} / ${String(card.expYear).slice(-2)}`,
      cvc: card.cvc,
      name: card.holder,
      zip: card.zip
    });
  };

  const submit = (): PaymentCard | null => {
    const result = checkCard(values, required);
    if (result.card) return result.card;
    if (result.message === REAL_CARD_WARNING) refuse('number');
    else setError({ field: result.field, message: result.message });
    inputs.current[result.field]?.focus();
    return null;
  };
  const clear = (): void => {
    setValues(EMPTY_CARD);
    setError(null);
    announced.current = false;
  };
  useImperativeHandle(ref, () => ({ submit, clear, focus: () => inputs.current.number?.focus() }));

  const input = (field: CardField, extra?: string): React.JSX.Element => (
    <input
      ref={(element) => void (inputs.current[field] = element)}
      {...NO_AUTOFILL}
      id={`${id}-${field}`}
      name={`mw-${{ number: 'a', expiry: 'b', cvc: 'c', name: 'd', zip: 'e' }[field]}`}
      type='text'
      inputMode={field === 'name' ? 'text' : 'numeric'}
      aria-label={labels?.[field] ?? LABELS[field]}
      aria-invalid={error?.field === field}
      aria-describedby={error?.field === field ? `${id}-error` : undefined}
      autoFocus={autoFocus && field === 'number'}
      placeholder={
        placeholders?.[field] ?? (field === 'cvc' && network === 'amex' ? '4 digits' : PLACEHOLDERS[field])
      }
      value={values[field]}
      disabled={busy}
      className={cn(
        appearance.input ?? INPUT,
        extra,
        error?.field === field &&
          (appearance.inputError ?? 'border-red-600! ring-red-600! dark:border-red-400! dark:ring-red-400!')
      )}
      onChange={(e) => type(field, e.target.value, e.target.selectionStart)}
      onFocus={() => field === 'number' && !values.number && setSuggest(true)}
      onBlur={() => setSuggest(false)}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && suggest) {
          e.preventDefault();
          setSuggest(false);
        }
        if (e.key === 'Backspace' && !values[field]) {
          const before = { expiry: 'number', cvc: 'expiry' }[field as string] as CardField | undefined;
          inputs.current[before ?? field]?.focus();
        }
      }}
    />
  );

  const suggestions = suggest && wallet.length > 0 && (
    <div
      role='listbox'
      aria-label='Cards in Wallet'
      className='absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-lg border border-black/10 bg-white py-1 text-sm text-neutral-900 shadow-[0_4px_16px_rgb(0_0_0/0.25)] dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-100'
      // Keeps the field focused, so its blur does not close the list before the click lands.
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
    >
      {wallet.map(({ card }) => (
        <button
          key={card!.id}
          type='button'
          role='option'
          aria-selected={false}
          className='flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-black/5 dark:hover:bg-white/10'
          onClick={() => fill(card!)}
        >
          <CardNetworkIcon network={card!.network} width={30} />
          <span className='min-w-0'>
            <span className='block truncate'>
              {NETWORK_NAME[card!.network]} •••• {card!.last4}
            </span>
            <span className='block text-xs opacity-65'>
              Expires {String(card!.expMonth).padStart(2, '0')}/{String(card!.expYear).slice(-2)}
            </span>
          </span>
        </button>
      ))}
      <button
        type='button'
        className='mt-1 w-full border-t border-black/10 px-3 pt-2 pb-1 text-left text-xs opacity-75 hover:opacity-100 dark:border-white/10'
        onClick={() => openApp('wallet')}
      >
        Manage payment methods…
      </button>
    </div>
  );

  const marks = (
    <span className='pointer-events-none absolute inset-y-0 right-3 z-10 flex items-center gap-1'>
      {network ? (
        <CardNetworkIcon network={network} width={28} />
      ) : (
        (['visa', 'mastercard', 'amex'] as const).map((n) => (
          <CardNetworkIcon key={n} network={n} width={26} />
        ))
      )}
    </span>
  );
  const labelled = (field: CardField, node: ReactNode): React.JSX.Element => (
    <div className={cn('min-w-0', appearance.field)}>
      <label htmlFor={`${id}-${field}`} className={appearance.label ?? 'mb-1 block text-sm font-medium'}>
        {labels?.[field] ?? LABELS[field]}
      </label>
      {node}
    </div>
  );
  const problem = (fields: CardField[]): ReactNode =>
    error &&
    fields.includes(error.field) && (
      <p
        id={`${id}-error`}
        role='alert'
        className={appearance.error ?? 'mt-1 text-sm text-red-600 dark:text-red-400'}
      >
        {error.message}
      </p>
    );
  const number = (
    <div className='relative'>
      {input(
        'number',
        cn(network ? 'pr-12!' : 'pr-28!', layout === 'joined' && 'relative rounded-b-none! focus:z-10')
      )}
      {marks}
      {suggestions}
    </div>
  );

  const body = (
    <>
      {layout === 'joined' ? (
        <div className={appearance.field}>
          <span className={appearance.label ?? 'mb-1 block text-sm font-medium'}>{title}</span>
          {number}
          <div className='flex *:focus:z-10'>
            {input('expiry', 'relative -mt-px rounded-t-none! rounded-br-none!')}
            {input('cvc', 'relative -mt-px -ml-px rounded-t-none! rounded-bl-none!')}
          </div>
          {problem(['number', 'expiry', 'cvc'])}
        </div>
      ) : (
        <>
          {labelled(
            'number',
            <>
              {number}
              {problem(['number'])}
            </>
          )}
          <div className='grid grid-cols-2 gap-3'>
            {labelled('expiry', input('expiry'))}
            {labelled('cvc', input('cvc'))}
            {error && (error.field === 'expiry' || error.field === 'cvc') && (
              <div className='col-span-2 -mt-3'>{problem(['expiry', 'cvc'])}</div>
            )}
          </div>
        </>
      )}
      {showName &&
        labelled(
          'name',
          <>
            {input('name')}
            {problem(['name'])}
          </>
        )}
      {showZip &&
        labelled(
          'zip',
          <>
            {input('zip')}
            {problem(['zip'])}
          </>
        )}
      <p className={appearance.note ?? 'text-xs opacity-70'}>
        Use a card issued in this simulation.{' '}
        {wallet.length > 0 && !values.number && (
          <button
            type='button'
            className='underline underline-offset-2'
            onClick={() => {
              if (wallet.length === 1) return fill(wallet[0].card!);
              inputs.current.number?.focus();
              setSuggest(true);
            }}
          >
            Autofill from Wallet
          </button>
        )}
      </p>
      {submitLabel && (
        <button
          type='submit'
          disabled={busy}
          className={
            appearance.button ??
            'h-10 w-full rounded-md bg-blue-600 text-[15px] font-medium text-white hover:bg-blue-700 disabled:opacity-60'
          }
        >
          {submitLabel}
        </button>
      )}
    </>
  );
  const rootClass = cn(appearance.root ?? 'flex flex-col gap-4 text-left', className);

  // Inside a host's own <form> a nested one is invalid HTML, so only make a form when we own the button.
  return submitLabel ? (
    <form
      noValidate
      autoComplete='off'
      className={rootClass}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const card = submit();
        if (card) onCard(card);
      }}
    >
      {body}
    </form>
  ) : (
    <div className={rootClass}>{body}</div>
  );
}
