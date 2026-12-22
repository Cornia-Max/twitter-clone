import { useMemo, useState } from 'react';
import { CircleX, Search } from 'lucide-react';
import { flows } from '../../engine/state';
import { parsePath, useNav } from '../kit/nav';
import { useDashboard } from '../dashboard/live';
import { HIT_ICONS, searchAll } from '../dashboard/search';
import { AppTab } from './frame';
import { More, None, Row, TabBar } from './parts';
import type { Hit } from '../dashboard/search';

const TABS = ['All', 'Customers', 'Payments', 'Invoices'] as const;
type Tab = (typeof TABS)[number];

const HitRow = ({ hit }: { hit: Pick<Hit, 'kind' | 'title' | 'detail' | 'to'> }): React.JSX.Element => {
  const { go } = useNav();
  return (
    <div className='flex items-center gap-3 pl-4'>
      <span className='grid size-10 shrink-0 place-items-center rounded-md bg-[#f5f6f8] text-[#414552]'>
        {HIT_ICONS[hit.kind]}
      </span>
      <Row onClick={() => go(hit.to)} className='pr-4'>
        <span className='block truncate text-[15px] leading-6 font-medium'>{hit.title}</span>
        <span className='block truncate text-[14px] leading-5 text-[#596171]'>{hit.detail}</span>
      </Row>
    </div>
  );
};

export function AppSearch(): React.JSX.Element {
  const { live } = useDashboard();
  const { path, go } = useNav();
  const [text, setText] = useState(parsePath(path).query.get('q') ?? '');
  const [tab, setTab] = useState<Tab>('All');
  const hits = useMemo(() => searchAll(text, live, 60), [text, live]);
  const kinds = tab === 'All' ? (['Customers', 'Payments', 'Invoices', 'Products'] as const) : [tab];
  const shown = kinds
    .map((kind) => ({ kind, found: hits.filter((h) => h.kind === kind) }))
    .filter((g) => g.found.length > 0);
  const header = (
    <form
      role='search'
      className='mx-4 mt-3 mb-1 flex h-11 shrink-0 items-center gap-2 rounded-md px-3 shadow-[inset_0_0_0_1px_#c0c8d2]'
      onSubmit={(event) => {
        event.preventDefault();
        go(`/search?q=${encodeURIComponent(text)}`, { replace: true });
      }}
    >
      <Search size={19} className='text-[#596171]' />
      <input
        autoFocus
        value={text}
        onChange={(event) => setText(event.target.value)}
        aria-label='Search'
        placeholder='Search'
        className='h-full min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-[#818da0]'
      />
      {text && (
        <button type='button' aria-label='Clear' onClick={() => setText('')}>
          <CircleX size={19} fill='#596171' className='text-white' />
        </button>
      )}
    </form>
  );
  return (
    <AppTab header={header} under={<TabBar tabs={TABS} value={tab} onChange={setTab} />}>
      {!text.trim() && <None>Search by name, email, amount, card or ID.</None>}
      {text.trim() && shown.length === 0 && <None>No results for “{text.trim()}”.</None>}
      {shown.map(({ kind, found }) => (
        <section key={kind} className='pt-5'>
          <h2 className='flex justify-between px-4 pb-1 text-[16px] font-medium'>
            {kind}
            {tab === 'All' && kind !== 'Products' && found.length > 3 && (
              <button type='button' onClick={() => setTab(kind)} className='text-[15px] text-[#635bff]'>
                View all
              </button>
            )}
          </h2>
          {found.slice(0, tab === 'All' ? 3 : 60).map((hit) => (
            <HitRow key={hit.id} hit={hit} />
          ))}
        </section>
      ))}
    </AppTab>
  );
}

export function AppCustomers(): React.JSX.Element {
  const { live } = useDashboard();
  const { customers } = flows.use((s) => ({ customers: s.customers }));
  const [shown, setShown] = useState(30);
  const rows = Object.values(customers)
    .filter((c) => c.live === live)
    .sort((a, b) => b.createdAt - a.createdAt);
  return (
    <AppTab title='Customers'>
      {rows.length === 0 && (
        <None>Customers appear here when someone buys from you, or when you add them on the web.</None>
      )}
      {rows.slice(0, shown).map((c) => (
        <HitRow
          key={c.id}
          hit={{ kind: 'Customers', title: c.name || c.email, detail: c.email, to: `/customers/${c.id}` }}
        />
      ))}
      <More hidden={rows.length - shown} onClick={() => setShown(shown + 60)} />
    </AppTab>
  );
}
