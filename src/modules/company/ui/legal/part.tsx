import cn from 'clsx';
import { ChevronRight, FileCheck2 } from 'lucide-react';
import { cabinet, isOrganisation, kindsFor, lineOf, requests } from '@/world/papers';
import { FOCUS, QUIET, SURFACE } from '../look';
import type { Company } from '@/contracts/company';

/** The way from the company to its papers. */
export function LegalPart({ company, open }: { company: Company; open: () => void }): React.JSX.Element {
  cabinet.use((s) => s);
  const asked = requests.use((s) => ({ all: s.byId })).all;
  const waiting = Object.values(asked).filter(
    ({ companyId, none, done, warning }) => companyId === company.id && !none && !done && !warning
  );
  // What the company prints by itself is as good as there.
  const ready = kindsFor(company).filter((kind) =>
    ['ready', ...(isOrganisation(company) ? ['make'] : [])].includes(lineOf(company, kind).state)
  ).length;
  return (
    <section className={cn('mx-3 overflow-hidden rounded-[28px]', SURFACE)}>
      <button
        type='button'
        onClick={open}
        className={cn(
          'flex w-full items-center gap-4 px-5 py-4.5 text-left focus-visible:ring-inset active:bg-black/4 dark:active:bg-white/5',
          FOCUS
        )}
      >
        <span className='grid size-11 shrink-0 place-items-center rounded-[14px] bg-(--co-soft) text-(--co-text)'>
          <FileCheck2 size={23} strokeWidth={1.8} aria-hidden />
        </span>
        <span className='min-w-0 flex-1'>
          <span className='block text-[18px] font-semibold tracking-[-0.01em]'>Legal</span>
          <span className={cn('block text-[14px] leading-5', QUIET)}>
            {waiting.length
              ? `${waiting
                  .slice(0, 2)
                  .map(({ who }) => who)
                  .join(' and ')} ${waiting.length === 1 ? 'waits' : 'wait'} for papers`
              : `${ready} papers ready, and any other you need`}
          </span>
        </span>
        <ChevronRight size={18} className={cn('shrink-0', QUIET)} aria-hidden />
      </button>
    </section>
  );
}
