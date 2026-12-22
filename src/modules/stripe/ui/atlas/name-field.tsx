import { useEffect, useState } from 'react';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { Spinner } from '@/ui/spinner';
import { nameProblem } from '../../registry/names';
import { namesake, takenBy } from '../../registry/register';
import { Field, Input } from '../kit/controls';
import type { Company } from '@/contracts/company';

type Answer = { name: string; takenBy?: string } | null;

/** A company name that asks the state's register while it is typed. */
export function NameField({
  value,
  onChange,
  type,
  except,
  label = 'Company name',
  hint
}: {
  value: string;
  onChange: (name: string) => void;
  type: Company['type'];
  except?: string;
  label?: string;
  hint?: string;
}): React.JSX.Element {
  const [answer, setAnswer] = useState<Answer>(null);
  const name = value.trim();
  const problem = name ? nameProblem(name, type) : null;
  const asks = !!name && !problem;
  useEffect(() => {
    if (!asks) return;
    let stale = false;
    const timer = setTimeout(
      () =>
        void takenBy(name, except).then((entity) => {
          if (!stale) setAnswer({ name, takenBy: entity?.name });
        }),
      450
    );
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [name, asks, except]);
  const known = asks && answer?.name === name ? answer : null;
  const famous = known && !known.takenBy ? namesake(name) : undefined;
  return (
    <div>
      <Field label={label} hint={!name ? hint : undefined}>
        <Input
          value={value}
          onChange={onChange}
          maxLength={120}
          placeholder={type === 'LLC' ? 'Acme Labs, LLC' : 'Acme Labs, Inc.'}
          suffix={asks && !known ? <Spinner size={14} /> : undefined}
          invalid={!!known?.takenBy}
        />
      </Field>
      {name && (
        <p
          role='status'
          className={`mt-1.5 flex items-start gap-1.5 text-[13px] leading-[18px] ${problem || known?.takenBy ? 'text-[#c0123c]' : known ? 'text-[#217005]' : 'text-[#6a7383]'}`}
        >
          {problem || known?.takenBy ? (
            <CircleAlert size={14} className='mt-0.5 shrink-0' />
          ) : (
            known && <CircleCheck size={14} className='mt-0.5 shrink-0' />
          )}
          {problem
            ? problem.text
            : !known
              ? 'Checking the Delaware register…'
              : known.takenBy
                ? `${known.takenBy} is already registered in Delaware. You can still file, but the state will reject the name.`
                : 'This name looks available in Delaware.'}
        </p>
      )}
      {famous && (
        <p className='mt-1.5 text-[13px] leading-[18px] text-[#983705]'>
          The name contains “{famous.name}”. The state may accept it, but the owner of that trademark can
          object.
        </p>
      )}
    </div>
  );
}
