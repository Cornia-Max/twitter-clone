import { useState } from 'react';
import cn from 'clsx';
import { Search } from 'lucide-react';
import { Dialog } from '@/ui/dialog';
import { accountsIn, nameOf, talks, trust, usePeople } from '../engine/state';
import { sectionsOf } from './shell';
import { accentOf, HOVER, LINE, QUIET, useConsole } from './kit';

/** One search over everything in the console. */
export function Finder({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { firm, go } = useConsole();
  const [text, setText] = useState('');
  const people = usePeople(firm);
  const threads = talks.use((s) => s.byId);
  const accounts = trust.use((s) => s.accounts);
  const wanted = text.trim().toLowerCase();
  const hits = [
    ...sectionsOf(firm).map((s) => ({ kind: 'Page', label: s.label, detail: '', path: `/${s.id}` })),
    ...people.map((p) => ({
      kind: 'Person',
      label: nameOf(p.id),
      detail: `${p.title}${p.status === 'left' ? ', left' : ''}`,
      path: `/people/${p.id}`
    })),
    ...Object.values(threads)
      .filter((t) => t.firmId === firm.id && t.order)
      .map((t) => ({ kind: 'Request', label: t.title, detail: t.order!.stage, path: `/requests/${t.id}` })),
    ...firm.roadmap.map((r) => ({ kind: 'Roadmap', label: r.title, detail: r.stage, path: '/roadmap' })),
    ...accountsIn(firm.id, accounts).map((a) => ({
      kind: 'Account',
      label: a.handle,
      detail: `${a.name}, ${a.status}`,
      path: `/accounts/${a.id}`
    }))
  ]
    .filter((h) => (wanted ? `${h.label} ${h.detail}`.toLowerCase().includes(wanted) : h.kind === 'Page'))
    .slice(0, 14);
  const open = (path: string): void => {
    onClose();
    go(path);
  };
  return (
    <Dialog
      open
      onClose={onClose}
      label='Search'
      placement='top'
      style={accentOf(firm.accent)}
      className='w-[560px] rounded-lg bg-white font-sans text-[13px] text-[#1b1d21] shadow-2xl dark:bg-[#1a1c20] dark:text-[#e8eaed]'
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (hits[0]) open(hits[0].path);
        }}
        className={cn('flex h-12 items-center gap-2.5 border-b px-4', LINE)}
      >
        <Search size={16} className={QUIET} />
        <input
          autoFocus
          aria-label='Search'
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`Search ${firm.name}`}
          className='h-full min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-[#8b9099]'
        />
      </form>
      <ul className='max-h-[52cqh] overflow-y-auto py-1.5'>
        {hits.map((h, i) => (
          <li key={`${h.path}${i}`}>
            <button
              type='button'
              onClick={() => open(h.path)}
              className={cn('flex w-full items-center gap-3 px-4 py-2 text-left', HOVER)}
            >
              <span className={cn('w-16 shrink-0 text-[12px]', QUIET)}>{h.kind}</span>
              <span className='min-w-0 truncate font-medium'>{h.label}</span>
              <span className={cn('min-w-0 flex-1 truncate text-right', QUIET)}>{h.detail}</span>
            </button>
          </li>
        ))}
        {!hits.length && (
          <li className={cn('px-4 py-5 text-center', QUIET)}>Nothing here matches “{text}”.</li>
        )}
      </ul>
    </Dialog>
  );
}
