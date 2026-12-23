import { useState } from 'react';
import cn from 'clsx';
import { Check, Search } from 'lucide-react';
import { BrainError } from '@/brain';
import { Spinner } from '@/ui/spinner';
import { centsOf, checkedSheets, daysText, daysTo, DELAWARE, insideOf, sheetOf } from '@/world/companies';
import { learn, otherCountries } from '@/world/companies/learn';
import { usd } from '@/world/money';
import { homePlace } from '../../engine/abroad';
import { register } from '../../engine';
import { FILL, FOCUS, QUIET } from '../look';
import { Row, Sheet } from '../parts';
import { Flag } from './flag';
import type { Sheet as Country } from '@/world/companies';

const sum = (cents: number): string =>
  cents >= 10_000 ? usd(Math.round(cents / 100) * 100).replace('.00', '') : usd(cents).replace('.00', '');
/** What it costs and how long it takes, in the shortest form. */
const inShort = (sheet: Country): string => {
  const [form] = sheet.forms;
  const fees = centsOf(
    form.fees.reduce((all, [, units]) => all + units, 0),
    sheet.currency
  );
  return `${fees ? sum(fees) : 'Free'}, ${daysText(daysTo(form))}. ${sheet.needs}`;
};
const flat = (text: string): string => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

/** Every country there is. Those with rules written down first, the others are looked up when they are tapped. */
export function Where({
  at,
  onPick,
  onClose
}: {
  at: string;
  onPick: (place: string) => void;
  onClose: () => void;
}): React.JSX.Element {
  const [typed, setTyped] = useState('');
  const [asking, setAsking] = useState('');
  const [trouble, setTrouble] = useState('');
  const find = flat(typed.trim());
  const delaware =
    register()
      ?.cost('formation', 'LLC')
      .reduce((all, { cents }) => all + cents, 0) ?? 0;
  const known = [
    {
      id: DELAWARE,
      flag: 'us',
      name: 'Delaware, United States',
      words: 'usa america',
      detail: `${sum(delaware)}, the same day. Takes founders from everywhere`
    },
    ...checkedSheets().map((sheet) => ({
      id: sheet.id,
      flag: sheet.flag,
      name: sheet.name,
      words: `${sheet.id.startsWith('US-') ? 'usa united states america' : ''} ${sheet.forms.map(({ short }) => short).join(' ')}`,
      detail: inShort(sheet)
    }))
  ];
  const home = homePlace();
  const rank = (id: string): number => (id === at ? 0 : id === home ? 1 : id === DELAWARE ? 2 : 3);
  const shown = known
    .filter(({ name, words }) => !find || flat(`${name} ${words}`).includes(find))
    .sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name));
  const others = find.length > 1 ? otherCountries().filter(({ name }) => flat(name).includes(find)) : [];

  const ask = async (id: string): Promise<void> => {
    if (asking) return;
    setTrouble('');
    if (sheetOf(id)) return onPick(id);
    setAsking(id);
    try {
      await learn(id);
      onPick(id);
    } catch (error) {
      setTrouble(
        error instanceof BrainError
          ? 'Nobody can be asked about it right now. Try it again in a moment.'
          : 'That did not work. Try it once more.'
      );
    } finally {
      setAsking('');
    }
  };

  return (
    <Sheet title='Registered in' onClose={onClose}>
      <div className='sticky top-0 z-10 bg-white px-5 pb-2 dark:bg-[#1a1d23]'>
        <label className={cn('flex h-12 items-center gap-3 rounded-[16px] px-4', FILL)}>
          <Search size={19} aria-hidden className={QUIET} />
          <input
            aria-label='Find a country'
            placeholder='Any country'
            value={typed}
            autoComplete='off'
            onChange={(event) => (setTrouble(''), setTyped(event.target.value))}
            className='min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-[#6c7481] dark:placeholder:text-[#8f97a5]'
          />
        </label>
        {trouble && (
          <p role='alert' className='mt-2 text-[14px] text-[#b3261e] dark:text-[#ffb4ab]'>
            {trouble}
          </p>
        )}
      </div>
      <div className='min-h-[52cqh]'>
        {shown.map(({ id, flag, name, detail }) => (
          <Row
            key={id}
            icon={<Flag code={flag} />}
            title={name}
            detail={detail}
            end={id === at ? <Check size={20} aria-label='Chosen' className='text-(--co-text)' /> : <span />}
            onClick={() => onPick(id)}
          />
        ))}
        {others.map(({ id, name }) => (
          <Row
            key={id}
            icon={<Flag code={id} />}
            title={name}
            detail={
              asking === id
                ? 'Looking up its fees and rules. Up to a minute'
                : sheetOf(id)
                  ? `${inShort(sheetOf(id)!)}. Not checked`
                  : 'Its rules are looked up when you tap it'
            }
            end={asking === id ? <Spinner size={20} /> : <span />}
            onClick={() => void ask(id)}
          />
        ))}
        {!shown.length && !others.length && (
          <p className={cn('px-6 py-8 text-[15px]', QUIET)}>No country is called that.</p>
        )}
      </div>
    </Sheet>
  );
}

/** The one line under the name: where, and what that means. */
export function WhereLine({ place, onClick }: { place: string; onClick: () => void }): React.JSX.Element {
  const sheet = place === DELAWARE ? undefined : sheetOf(place);
  return (
    <button
      type='button'
      onClick={onClick}
      className={cn('flex min-h-13 w-full items-center gap-3 rounded-[16px] px-4 text-left', FILL, FOCUS)}
    >
      <Flag code={sheet?.flag ?? 'us'} />
      <span className='min-w-0 flex-1 truncate text-[16px]'>
        Registered in <span className='font-semibold'>{sheet ? insideOf(sheet) : 'Delaware'}</span>
      </span>
      <span className='text-[14px] font-semibold text-(--co-text)'>Change</span>
    </button>
  );
}
