import { useState } from 'react';
import { Box, Plus } from 'lucide-react';
import { deleteProduct, updateProduct } from '../../engine/catalog';
import { pricesOf, stripe } from '../../engine/state';
import { Badge, Button } from '../kit/controls';
import { day, priceLabel } from '../kit/format';
import { Empty, PageHead, StatusBoxes, Table, Tabs } from '../kit/layout';
import { parsePath, useNav } from '../kit/nav';
import { Coupons } from './coupons';
import { useDashboard } from './live';
import { ProductForm } from './product-form';
import type { Product } from '../../engine/types';

export const Thumb = ({
  product,
  size = 32
}: {
  product?: Pick<Product, 'imageUrl'>;
  size?: number;
}): React.JSX.Element =>
  product?.imageUrl ? (
    <img
      src={product.imageUrl}
      alt=''
      className='shrink-0 rounded object-cover'
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      className='grid shrink-0 place-items-center rounded bg-[#f5f6f8] text-[#818da0]'
      style={{ width: size, height: size }}
    >
      <Box size={size / 2} />
    </span>
  );

export default function Products({ tab = 'products' }: { tab?: 'products' | 'coupons' }): React.JSX.Element {
  const { live } = useDashboard();
  const { path, go } = useNav();
  const creating = parsePath(path).query.has('create');
  const { products } = stripe.use((s) => ({ products: s.products, prices: s.prices }));
  const [box, setBox] = useState<'all' | 'active' | 'archived'>('active');
  const mine = Object.values(products)
    .filter((p) => p.live === live)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const active = mine.filter((p) => p.active);
  const rows = { all: mine, active, archived: mine.filter((p) => !p.active) }[box];
  const tabs = (
    <Tabs
      tabs={[
        { id: 'products', label: 'All products' },
        { id: 'coupons', label: 'Coupons' }
      ]}
      value={tab}
      onChange={(id) => go(`/${id}`)}
    />
  );
  if (tab === 'coupons')
    return (
      <>
        <PageHead
          title='Product catalog'
          actions={
            <Button kind='primary' icon={<Plus size={14} />} onClick={() => go('/coupons?create=1')}>
              New
            </Button>
          }
        />
        {tabs}
        <Coupons creating={creating} />
      </>
    );
  return (
    <>
      <PageHead
        title='Product catalog'
        actions={
          <Button kind='primary' icon={<Plus size={14} />} onClick={() => go('/products?create=1')}>
            Create product
          </Button>
        }
      />
      {tabs}
      <StatusBoxes
        value={box}
        onChange={setBox}
        boxes={[
          { id: 'all', label: 'All', count: mine.length },
          { id: 'active', label: 'Active', count: active.length },
          { id: 'archived', label: 'Archived', count: mine.length - active.length }
        ]}
      />
      <Table<Product>
        rows={rows}
        to={(p) => `/products/${p.id}`}
        columns={[
          {
            head: 'Name',
            cell: (p) => (
              <span className='flex items-center gap-3'>
                <Thumb product={p} />
                <span className='truncate font-semibold text-[#353a44]'>{p.name}</span>
                {!p.active && <Badge>Archived</Badge>}
              </span>
            )
          },
          {
            head: 'Pricing',
            cell: (p) => {
              const prices = pricesOf(p.id);
              return prices.length > 1 ? `${prices.length} prices` : prices[0] ? priceLabel(prices[0]) : '—';
            }
          },
          { head: 'Created', cell: (p) => day(p.createdAt), wide: true, align: 'right' },
          { head: 'Updated', cell: (p) => day(p.updatedAt), wide: true, align: 'right' }
        ]}
        menu={(p) => [
          { label: 'Edit product', onSelect: () => go(`/products/${p.id}`) },
          {
            label: 'Create payment link',
            disabled: !p.active || !pricesOf(p.id).length,
            onSelect: () => go(`/payment-links/create?price=${pricesOf(p.id)[0].id}`)
          },
          'divider',
          {
            label: p.active ? 'Archive product' : 'Unarchive product',
            onSelect: () => updateProduct(p.id, { active: !p.active })
          },
          !pricesOf(p.id, false).length && {
            label: 'Delete product',
            danger: true,
            onSelect: () => void deleteProduct(p.id)
          }
        ]}
        empty={
          mine.length ? (
            <Empty title='No products here' />
          ) : (
            <Empty
              title='Add your first product'
              action={
                <Button kind='primary' onClick={() => go('/products?create=1')}>
                  Create product
                </Button>
              }
            >
              Products are what you sell. Give each one a price, then sell it with payment links, invoices,
              subscriptions, or Checkout on your website.
            </Empty>
          )
        }
      />
      {creating && (
        <ProductForm
          live={live}
          onClose={(made) => go(made ? `/products/${made.id}` : '/products', { replace: true })}
        />
      )}
    </>
  );
}
