import { useEffect, useState } from 'react';
import cn from 'clsx';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { Spinner } from '@/ui/spinner';
import { formOf, nameIn } from '@/world/companies';
import { checkNameIn } from '@/world/companies/register';
import { legalNameOf, plainName, register } from '../engine';
import { useSettled } from './look';
import type { NameAnswer } from '@/contracts/register';
import type { Id } from '@/contracts/common';
import type { Sheet } from '@/world/companies';
import type { Kind } from '../engine/state';

export type Check = NameAnswer | 'asking' | null;

/** Where it is asked, when that is not Delaware. */
export interface Abroad {
  sheet: Sheet;
  form?: string;
}
/** With the ending of the form, wherever that stands. */
export const fullName = (typed: string, kind: Kind, abroad?: Abroad): string =>
  abroad ? nameIn(abroad.sheet, formOf(abroad.sheet, abroad.form), typed) : legalNameOf(typed, kind);

/** Asks the register while the name is typed. */
export function useNameCheck(typed: string, kind: Kind, except?: Id, abroad?: Abroad): Check {
  const legal = fullName(typed, kind, abroad);
  const sheet = abroad?.sheet;
  const settled = useSettled(legal, 380);
  const [answer, setAnswer] = useState<{ for: string; is: NameAnswer }>();
  useEffect(() => {
    if (!settled) return;
    let stale = false;
    const answered = sheet
      ? checkNameIn(sheet, settled, except)
      : register()?.checkName(settled, kind, except);
    void answered?.then((is) => !stale && setAnswer({ for: settled, is }));
    return () => void (stale = true);
  }, [settled, kind, except, sheet]);
  return !legal ? null : answer?.for === legal ? answer.is : 'asking';
}

const capital = (name: string): string =>
  name
    .toLowerCase()
    .replace(/(^|[\s\-.&(])\p{L}/gu, (c) => c.toUpperCase())
    .replace(/\b(Llc|Lp|Usa)\b/g, (c) => c.toUpperCase());

const RED = 'text-[#b3261e] dark:text-[#ffb4ab]';
const AMBER = 'text-[#8a5300] dark:text-[#ffc46b]';
const GREEN = 'text-[#1a6b3c] dark:text-[#7fdca4]';

/** The legal name, and what the register says to it. */
export function Verdict({
  typed,
  kind,
  check,
  abroad
}: {
  typed: string;
  kind: Kind;
  check: Check;
  abroad?: Abroad;
}): React.JSX.Element {
  if (!plainName(typed) || !check) return <p className='min-h-5' />;
  const legal = fullName(typed, kind, abroad);
  if (check === 'asking')
    return (
      <p role='status' className='flex min-h-5 items-center gap-1.5 text-[14px] leading-5'>
        <Spinner size={13} /> <span className='min-w-0 truncate'>{legal}</span>
      </p>
    );
  const by = check.by ? capital(check.by) : 'Somebody else';
  const good = check.state === 'free';
  const text = good
    ? 'is free'
    : check.state === 'real'
      ? `${by} is a real company’s name`
      : check.state === 'taken'
        ? (check.text ?? `Taken in Delaware by ${by}`)
        : check.text;
  return (
    <div role='status' className='text-[14px] leading-5'>
      <p className={cn('flex items-start gap-1.5', good ? GREEN : RED)}>
        {good ? (
          <CircleCheck size={16} className='mt-0.5 shrink-0' aria-hidden />
        ) : (
          <CircleAlert size={16} className='mt-0.5 shrink-0' aria-hidden />
        )}
        <span className='min-w-0 [overflow-wrap:anywhere]'>
          {good && <span className='font-semibold'>{legal} </span>}
          {text}
        </span>
      </p>
      {good && check.near && (
        <p className={cn('mt-0.5', AMBER)}>It contains “{check.near}”. That owner may object to it later.</p>
      )}
    </div>
  );
}
