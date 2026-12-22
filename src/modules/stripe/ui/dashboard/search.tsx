import { useMemo, useState } from 'react';
import { Box, FileText, Search, UserRound, WalletMinimal } from 'lucide-react';
import { Dialog } from '@/ui/dialog';
import { usd } from '@/world/money';
import { flows, stripe } from '../../engine/state';
import { invoiceTotal } from '../../engine/api-objects';
import { day } from '../kit/format';
import { useNav } from '../kit/nav';
import { useDashboard } from './live';
import { GROUPS, MAIN } from './nav-items';
import type { ReactNode } from 'react';

export interface Hit {
  id: string;
  kind: 'Customers' | 'Payments' | 'Invoices' | 'Products';
  title: string;
  detail: string;
  to: string;
}

/** Everything that contains the words, or is worth the amount. */
export function searchAll(text: string, live: boolean, limit = 6): Hit[] {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  const has = (...fields: (string | undefined)[]): boolean =>
    fields.some((f) => f?.toLowerCase().includes(q));
  const f = flows.get();
  const pick = <T extends { live: boolean }>(rows: T[], test: (row: T) => boolean): T[] => {
    const found: T[] = [];
    for (const row of rows) if (row.live === live && test(row) && found.push(row) >= limit) break;
    return found;
  };
  return [
    ...pick(Object.values(f.customers), (c) => has(c.name, c.email, c.id)).map((c): Hit => ({
      id: c.id,
      kind: 'Customers',
      title: c.name || c.email,
      detail: c.email,
      to: `/customers/${c.id}`
    })),
    ...pick(f.payments, (p) =>
      has(p.name, p.email, p.id, p.card?.last4, usd(p.amountCents), p.description)
    ).map((p): Hit => ({
      id: p.id,
      kind: 'Payments',
      title: `${usd(p.amountCents)} USD`,
      detail: `${p.name || p.email || p.description} · ${day(p.at)}`,
      to: `/payments/${p.id}`
    })),
    ...pick(Object.values(f.invoices), (i) =>
      has(i.number, i.id, usd(invoiceTotal(i)), f.customers[i.customerId]?.name)
    ).map((i): Hit => ({
      id: i.id,
      kind: 'Invoices',
      title: i.number || 'Draft invoice',
      detail: `${usd(invoiceTotal(i))} · ${f.customers[i.customerId]?.name ?? ''}`,
      to: `/invoices/${i.id}`
    })),
    ...pick(Object.values(stripe.get().products), (p) => has(p.name, p.id)).map((p): Hit => ({
      id: p.id,
      kind: 'Products',
      title: p.name,
      detail: p.description,
      to: `/products/${p.id}`
    }))
  ];
}

export const HIT_ICONS: Record<Hit['kind'], ReactNode> = {
  Customers: <UserRound size={16} />,
  Payments: <WalletMinimal size={16} />,
  Invoices: <FileText size={16} />,
  Products: <Box size={16} />
};
const PAGES = [
  ...MAIN,
  ...GROUPS.flatMap((g) => g.items),
  { label: 'Settings', to: '/settings' },
  { label: 'API keys', to: '/apikeys' },
  { label: 'Webhooks', to: '/webhooks' }
];

export function SearchBox({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const { live } = useDashboard();
  const { go } = useNav();
  const [text, setText] = useState('');
  const hits = useMemo(() => searchAll(text, live), [text, live]);
  const pages = PAGES.filter(
    (p) => !text.trim() || p.label.toLowerCase().includes(text.trim().toLowerCase())
  ).slice(0, 5);
  const visit = (to: string): void => {
    onClose();
    setText('');
    go(to);
  };
  const row =
    'flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-[14px] text-[#353a44] outline-none hover:bg-[#f5f6f8] focus-visible:bg-[#f5f6f8]';
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label='Search'
      placement='top'
      backdropClassName='bg-[#6b7c93]/40'
      className='light mt-2 flex max-h-[80%] w-[min(620px,calc(100%-24px))] flex-col overflow-hidden rounded-xl bg-white font-sans shadow-[0_15px_35px_#30313d40]'
    >
      <form
        className='flex h-12 shrink-0 items-center gap-2.5 border-b border-[#ebeef1] px-4'
        onSubmit={(event) => {
          event.preventDefault();
          const first = hits[0]?.to ?? pages[0]?.to;
          if (first) visit(first);
        }}
      >
        <Search size={16} className='text-[#6a7383]' />
        <input
          autoFocus
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder='Search payments, customers, products…'
          aria-label='Search'
          className='h-full flex-1 bg-transparent text-[15px] text-[#353a44] outline-none placeholder:text-[#818da0]'
        />
      </form>
      <div className='min-h-0 flex-1 overflow-y-auto p-2'>
        {(['Customers', 'Payments', 'Invoices', 'Products'] as const).map((kind) => {
          const found = hits.filter((h) => h.kind === kind);
          return (
            found.length > 0 && (
              <section key={kind} className='mb-2'>
                <h3 className='px-3 py-1.5 text-[12px] font-semibold text-[#6a7383]'>{kind}</h3>
                {found.map((h) => (
                  <button key={h.id} type='button' className={row} onClick={() => visit(h.to)}>
                    <span className='text-[#6a7383]'>{HIT_ICONS[kind]}</span>
                    <span className='shrink-0 font-semibold'>{h.title}</span>
                    <span className='truncate text-[#6a7383]'>{h.detail}</span>
                  </button>
                ))}
              </section>
            )
          );
        })}
        {pages.length > 0 && <h3 className='px-3 py-1.5 text-[12px] font-semibold text-[#6a7383]'>Go to</h3>}
        {pages.map((p) => (
          <button key={p.to} type='button' className={row} onClick={() => visit(p.to)}>
            {p.label}
          </button>
        ))}
        {text.trim() && !hits.length && !pages.length && (
          <p className='px-3 py-8 text-center text-[14px] text-[#6a7383]'>No results for “{text.trim()}”</p>
        )}
      </div>
    </Dialog>
  );
}
