import cn from 'clsx';
import { Building2, ChevronRight, FileCheck2, Mail, MessagesSquare, Swords, WandSparkles } from 'lucide-react';
import { MoveCard } from '@/ui/run-company/move';
import { useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { openApp, openUrl } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { useActor } from '@/world/actors';
import { doorsOf } from '@/world/console-sections';
import { companyAddress } from '@/world/inname';
import { legalPath } from '@/world/papers';
import { usePeople } from '../../engine/state';
import { INK, LINE, QUIET, useConsole } from '../kit';
import type { ConsoleDoor } from '@/world/console-sections';
import type { Person } from '../../engine/state';

function Colleague({ person }: { person: Person }): React.JSX.Element {
  const actor = useActor(person.id);
  const name = actor?.name ?? '';
  return (
    <button
      type='button'
      aria-label={`Talk to ${name}, ${person.title}`}
      onClick={() => {
        const there = tryService('hq')?.reach(person.firmId, person.id);
        if (there) openApp(there.app, there.path);
      }}
      className='w-[84px] shrink-0 cursor-pointer rounded-[8px] px-1 py-1.5 text-center outline-none focus-visible:ring-2 focus-visible:ring-[var(--ac)]/60'
    >
      <span className='mx-auto block w-fit'>
        <Avatar src={actor?.avatarUrl} name={name} size={52} />
      </span>
      <span className='mt-1.5 block truncate text-[13px] leading-4 font-medium'>{name.split(' ')[0]}</span>
      <span className={cn('mt-0.5 line-clamp-2 block text-[11.5px] leading-[14px]', QUIET)}>
        {person.title}
      </span>
    </button>
  );
}

/** What somebody who has just sat down at the top of a company wants first: its people, and the few things one does here. */
export function Ways(): React.JSX.Element | null {
  const { firm, go } = useConsole();
  useNow(30_000);
  const people = usePeople(firm).slice(0, 12);
  if (firm.kind !== 'held') return null;
  const doors = doorsOf(firm.id).filter(({ first }) => first);
  const ways: Pick<ConsoleDoor, 'id' | 'label' | 'icon' | 'first' | 'open'>[] = [
    ...doors,
    ...(doors.length
      ? []
      : [
          {
            id: 'people',
            label: 'Talk to your people',
            icon: MessagesSquare,
            first: 'Ask, order, or hear what is wrong',
            open: () => go('/people')
          }
        ]),
    ...(companyAddress(firm.id)
      ? [
          {
            id: 'mailbox',
            label: 'Open the company mailbox',
            icon: Mail,
            first: companyAddress(firm.id)!.email,
            open: () => openApp('gmail', `/company/${encodeURIComponent(firm.id)}`)
          },
          {
            id: 'papers',
            label: 'Papers of the company',
            icon: FileCheck2,
            first: 'Formation, who may sign, insurance and any other',
            open: () => openApp('company', legalPath(firm.id))
          }
        ]
      : []),
    {
      id: 'buy',
      label: 'Buy a company',
      icon: Building2,
      first: 'With the money of this one, and in its name',
      open: () => openUrl(`https://fairbairnvale.com/new?for=${encodeURIComponent(firm.id)}`)
    },
    {
      id: 'front',
      label: 'Change the website',
      icon: WandSparkles,
      first: 'Say it in a sentence and it is online',
      open: () => go('/front')
    },
    {
      id: 'levers',
      label: 'Use what you control',
      icon: Swords,
      first: 'Who depends on you, and who could hurt you',
      open: () => go('/levers')
    }
  ];
  return (
    <section aria-label='Your company' className='mb-5'>
      {firm.stage === 'ready' && <MoveCard companyId={firm.id} className='mb-4' />}
      <div className={cn('overflow-hidden rounded-[14px] border bg-white dark:bg-[#1a1c20]', LINE)}>
        {ways.map(({ id, label, icon: Icon, first, open }) => (
          <button
            key={id}
            type='button'
            onClick={open}
            className={cn(
              'flex min-h-16 w-full cursor-pointer items-center gap-3.5 border-b px-3.5 py-2.5 text-left outline-none last:border-b-0 hover:bg-black/[0.025] focus-visible:ring-2 focus-visible:ring-[var(--ac)]/60 focus-visible:ring-inset dark:hover:bg-white/[0.04]',
              LINE
            )}
          >
            <span
              className={cn(
                'grid size-10 shrink-0 place-items-center rounded-[10px] bg-[color-mix(in_oklab,var(--ac)_14%,transparent)]',
                INK
              )}
            >
              <Icon size={20} strokeWidth={1.8} />
            </span>
            <span className='min-w-0 flex-1'>
              <span className='block text-[16px] leading-[21px] font-semibold tracking-[-0.01em]'>
                {label}
              </span>
              <span className={cn('block text-[13px] leading-[18px]', QUIET)}>{first}</span>
            </span>
            <ChevronRight size={18} className={cn('shrink-0', QUIET)} />
          </button>
        ))}
      </div>
      {people.length > 0 && (
        <>
          <h2 className='mt-5 mb-1 text-[13px] font-semibold'>Who works here</h2>
          <div className='no-scrollbar -mx-4 flex items-start gap-1 overflow-x-auto px-3 @3xl/console:-mx-1 @3xl/console:px-0'>
            {people.map((person) => (
              <Colleague key={person.id} person={person} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
