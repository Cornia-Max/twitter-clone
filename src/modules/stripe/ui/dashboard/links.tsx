import { useState } from 'react';
import { Plus } from 'lucide-react';
import { CopyButton } from '@/ui/code-block';
import { itemsLabel } from '../../engine/checkout';
import { updateLink } from '../../engine/catalog';
import { linkUrl, stripe } from '../../engine/state';
import { Badge, Button } from '../kit/controls';
import { day, priceLabel } from '../kit/format';
import { Empty, PageHead, StatusBoxes, Table } from '../kit/layout';
import { useNav } from '../kit/nav';
import { useDashboard } from './live';
import type { Link } from '../../engine/types';

export default function Links(): React.JSX.Element {
  const { live } = useDashboard();
  const { go } = useNav();
  const { links, prices } = stripe.use((s) => ({ links: s.links, prices: s.prices }));
  const [box, setBox] = useState<'all' | 'active' | 'off'>('all');
  const mine = Object.values(links)
    .filter((l) => l.live === live)
    .sort((a, b) => b.createdAt - a.createdAt);
  const rows = mine.filter((l) => box === 'all' || l.active === (box === 'active'));
  return (
    <>
      <PageHead
        title='Payment Links'
        actions={
          <Button kind='primary' icon={<Plus size={14} />} onClick={() => go('/payment-links/create')}>
            Create payment link
          </Button>
        }
      />
      <StatusBoxes
        value={box}
        onChange={setBox}
        boxes={[
          { id: 'all', label: 'All', count: mine.length },
          { id: 'active', label: 'Active', count: mine.filter((l) => l.active).length },
          { id: 'off', label: 'Deactivated', count: mine.filter((l) => !l.active).length }
        ]}
      />
      <Table<Link>
        rows={rows}
        to={(l) => `/payment-links/${l.id}`}
        columns={[
          {
            head: 'URL',
            cell: (l) => (
              <span className='flex items-center gap-2'>
                <span className='truncate text-[#353a44]'>{linkUrl(l).replace('https://', '')}</span>
                <CopyButton
                  text={linkUrl(l)}
                  label='Copy link'
                  size={13}
                  className='shrink-0 rounded p-1 text-[#6a7383] hover:bg-[#ebeef1]'
                />
              </span>
            )
          },
          {
            head: '',
            cell: (l) => (l.active ? <Badge tone='green'>Active</Badge> : <Badge>Deactivated</Badge>)
          },
          { head: 'Name', cell: (l) => itemsLabel(l.items), wide: true },
          {
            head: 'Price',
            cell: (l) => prices[l.items[0]?.priceId] && priceLabel(prices[l.items[0].priceId]),
            align: 'right'
          },
          { head: 'Created', cell: (l) => day(l.createdAt), align: 'right', wide: true }
        ]}
        menu={(l) => [
          { label: 'Open link', onSelect: () => go(linkUrl(l)) },
          {
            label: l.active ? 'Deactivate' : 'Activate',
            danger: l.active,
            onSelect: () => updateLink(l.id, { active: !l.active })
          }
        ]}
        empty={
          mine.length ? (
            <Empty title='No payment links here' />
          ) : (
            <Empty
              title='Create a payment link'
              action={
                <Button kind='primary' onClick={() => go('/payment-links/create')}>
                  Create payment link
                </Button>
              }
            >
              Sell a product or service without a website. Share the link by email, on social media, or
              anywhere else, and customers pay on a page hosted by Stripe.
            </Empty>
          )
        }
      />
    </>
  );
}
