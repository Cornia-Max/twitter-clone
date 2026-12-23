import cn from 'clsx';
import { formOf, local, unitsOf, centsOf } from '@/world/companies';
import { usd } from '@/world/money';
import { answersOf, capitalOf } from '../../engine/abroad';
import { FILL, QUIET } from '../look';
import type { Sheet } from '@/world/companies';
import type { Draft } from '../../engine/state';

const FIELD = cn(
  'h-13 w-full rounded-[16px] px-4 text-[16px] outline-none focus-visible:ring-2 focus-visible:ring-(--co-text) placeholder:text-[#6c7481] dark:placeholder:text-[#8f97a5]',
  FILL
);
type Edit = (patch: Partial<Draft>) => void;

const BOX = 'cursor-pointer has-focus-visible:ring-2 has-focus-visible:ring-(--co-text)';

/** Which form, and with how much capital. */
export function Forms({ sheet, draft, edit }: { sheet: Sheet; draft: Draft; edit: Edit }): React.JSX.Element {
  const form = formOf(sheet, draft.form);
  const capital = capitalOf(draft, form);
  return (
    <div className='mt-5 space-y-4'>
      {sheet.forms.length > 1 && (
        <fieldset>
          <legend className='sr-only'>Form</legend>
          <div
            className='grid gap-2'
            style={{ gridTemplateColumns: `repeat(${sheet.forms.length}, minmax(0, 1fr))` }}
          >
            {sheet.forms.map((one) => (
              <label
                key={one.id}
                className={cn('rounded-[18px] p-4', BOX, one.id === form.id ? 'bg-(--co-soft)' : FILL)}
              >
                <span className='flex items-start justify-between gap-2 text-[16px] font-semibold'>
                  <span className='min-w-0 [overflow-wrap:anywhere]'>{one.short}</span>
                  <input
                    type='radio'
                    name='form'
                    checked={one.id === form.id}
                    onChange={() => edit({ form: one.id, capital: undefined })}
                    className='size-5 shrink-0 accent-(--go) outline-none'
                  />
                </span>
                <span className='mt-1 block text-[14px] leading-[19px]'>{one.text}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {form.capital && (
        <label className='block'>
          <span className='mb-1.5 block text-[15px] font-semibold'>Share capital</span>
          <input
            key={form.id}
            inputMode='numeric'
            defaultValue={Math.round(capital).toLocaleString('en-US')}
            onChange={(event) => edit({ capital: Number(event.target.value.replace(/\D/g, '')) || 0 })}
            onBlur={(event) => {
              const now = Math.max(form.capital!.least, Number(event.target.value.replace(/\D/g, '')) || 0);
              event.target.value = now.toLocaleString('en-US');
              edit({ capital: now });
            }}
            className={cn(FIELD, 'tabular-nums')}
          />
          <span className={cn('mt-1.5 block text-[14px] leading-5', QUIET)}>
            {`At least ${local(form.capital.least, sheet.currency)}. `}
            {form.capital.paidPart === 0
              ? 'Nothing has to be paid in at the start.'
              : form.capital.paidPart === 1
                ? 'All of it goes into the account of the company.'
                : `${local(capital * form.capital.paidPart, sheet.currency)} of it goes into the account of the company now.`}
          </span>
        </label>
      )}
    </div>
  );
}

/** What the law wants besides, each as one question. */
export function Wants({
  sheet,
  draft,
  edit
}: {
  sheet: Sheet;
  draft: Draft;
  edit: Edit;
}): React.JSX.Element | null {
  const wants = answersOf(draft, sheet);
  if (!wants.length) return null;
  return (
    <div className='mt-6 space-y-5'>
      {wants.map(({ id, ask, ways, chosen, text }) => (
        <fieldset key={id}>
          <legend className='mb-2 text-[16px] leading-[22px] font-semibold text-balance'>{ask}</legend>
          <div className='space-y-2'>
            {ways.map((way) => (
              <label
                key={way.id}
                className={cn(
                  'flex min-h-13 items-center gap-3 rounded-[16px] px-4 py-2.5',
                  BOX,
                  way.id === chosen.id ? 'bg-(--co-soft)' : FILL
                )}
              >
                <input
                  type='radio'
                  name={`want-${id}`}
                  checked={way.id === chosen.id}
                  onChange={() => edit({ wants: { ...draft.wants, [id]: { way: way.id, text } } })}
                  className='size-5 shrink-0 accent-(--go) outline-none'
                />
                <span className='min-w-0 flex-1 text-[15px] leading-5'>
                  {way.text}
                  {way.days ? (
                    <span className={cn('block text-[13px]', QUIET)}>{`${way.days} days more`}</span>
                  ) : null}
                </span>
                {way.fee ? (
                  <span className='text-right text-[14px] tabular-nums'>
                    {usd(Math.round(centsOf(way.fee, sheet.currency) / 100) * 100).replace(/\.\d\d$/, '')}
                    {way.yearly && <span className={cn('block text-[12px]', QUIET)}>a year</span>}
                  </span>
                ) : null}
              </label>
            ))}
          </div>
          {chosen.asks && (
            <input
              aria-label={chosen.asks}
              placeholder={chosen.asks}
              value={draft.wants?.[id]?.text ?? text}
              maxLength={140}
              autoComplete='off'
              onChange={(event) =>
                edit({ wants: { ...draft.wants, [id]: { way: chosen.id, text: event.target.value } } })
              }
              className={cn(FIELD, 'mt-2')}
            />
          )}
        </fieldset>
      ))}
    </div>
  );
}

/** "J$30,500", with what it is in dollars on the second line. */
export const Both = ({
  cents,
  currency,
  units = unitsOf(cents, currency)
}: {
  cents: number;
  /** As the sheet has it: whole cents of a dollar cannot say every sum of another currency. */
  units?: number;
  currency: string;
}): React.JSX.Element => (
  <>
    {local(units, currency)}
    {currency !== 'USD' && <span className={cn('block text-[13px]', QUIET)}>{usd(cents)}</span>}
  </>
);
