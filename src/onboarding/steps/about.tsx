import { useState } from 'react';
import { CircleUserRound } from 'lucide-react';
import { TextField } from '@/modules/settings/shared/controls';
import { checkBirthday } from '../birthday';
import { Frame } from '../frame';
import { setup } from '../state';
import type { StepProps } from '../frame';

const MONTHS = Array.from({ length: 12 }, (_, i) =>
  new Date(2026, i, 1).toLocaleDateString('en-US', { month: 'long' })
);
/** Mouse and keyboard people start typing at once; on a touch screen the keyboard would cover the page. */
const finePointer = (): boolean => matchMedia('(pointer: fine)').matches;

export function About({ next, back }: StepProps): React.JSX.Element {
  const { firstName, lastName, birth } = setup.use((s) => ({
    firstName: s.firstName,
    lastName: s.lastName,
    birth: s.birth
  }));
  const [tried, setTried] = useState(false);
  const birthday = checkBirthday(birth);
  const full = birth.month && birth.day && birth.year.length === 4;
  // Half-typed dates are not mistakes yet.
  const shown = !birthday.ok && (tried || (full && birthday.reason !== 'incomplete')) ? birthday.message : '';
  const nameless = tried && !firstName.trim();
  const setBirth = (patch: Partial<typeof birth>): void =>
    setup.set((s) => void Object.assign(s.birth, patch));
  const digits = (text: string, max: number): string => text.replace(/\D/g, '').slice(0, max);

  return (
    <Frame
      icon={<CircleUserRound size={36} strokeWidth={1.75} />}
      title='Who are you?'
      lead='This name goes on your bank account, contracts and company papers. It does not have to be your own.'
      onBack={back}
      primary={{ label: 'Next' }}
      onSubmit={() => {
        setTried(true);
        if (firstName.trim() && birthday.ok) next();
      }}
    >
      <div className='flex flex-col gap-4'>
        <TextField
          label='First name'
          autoFocus={finePointer()}
          autoComplete='off'
          maxLength={40}
          value={firstName}
          error={nameless ? 'Enter a first name.' : undefined}
          onChange={(e) => setup.set((s) => void (s.firstName = e.target.value))}
        />
        <TextField
          label='Last name (optional)'
          autoComplete='off'
          maxLength={60}
          value={lastName}
          onChange={(e) => setup.set((s) => void (s.lastName = e.target.value))}
        />
        <fieldset className='mt-3 min-w-0'>
          <legend className='mb-3 text-[16px] font-medium'>Birthday</legend>
          <div className='flex gap-3'>
            <div className='relative min-w-0 flex-[1.7]'>
              <select
                aria-label='Month'
                value={birth.month}
                className='h-14 w-full appearance-none rounded-[14px] border border-(--m-line) bg-(--m-bg) pr-9 pl-4 text-[16px] outline-(--m-accent) focus-visible:outline-2'
                onChange={(e) => setBirth({ month: e.target.value })}
              >
                <option value='' disabled>
                  Month
                </option>
                {MONTHS.map((name, i) => (
                  <option key={name} value={i + 1}>
                    {name}
                  </option>
                ))}
              </select>
              <span
                aria-hidden
                className='pointer-events-none absolute top-1/2 right-4 -translate-y-1/4 border-[5px] border-transparent border-t-(--m-sub)'
              />
            </div>
            <TextField
              label='Day'
              className='min-w-0 flex-1'
              inputMode='numeric'
              autoComplete='off'
              value={birth.day}
              onChange={(e) => setBirth({ day: digits(e.target.value, 2) })}
            />
            <TextField
              label='Year'
              className='min-w-0 flex-[1.2]'
              inputMode='numeric'
              autoComplete='off'
              value={birth.year}
              onChange={(e) => setBirth({ year: digits(e.target.value, 4) })}
            />
          </div>
          {shown && (
            <p role='alert' className='mt-3 text-[14px] leading-5 text-(--m-error)'>
              {shown}
            </p>
          )}
        </fieldset>
      </div>
    </Frame>
  );
}
