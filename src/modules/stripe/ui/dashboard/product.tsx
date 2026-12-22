import { useState } from 'react';
import { copyText } from '@/ui/code-block';
import { usd } from '@/world/money';
import { copyToLive, deleteProduct, updatePrice, updateProduct } from '../../engine/catalog';
import { changeMerchant, flows, getMerchant, linkUrl, pricesOf, stripe } from '../../engine/state';
import { Badge, Button } from '../kit/controls';
import { day, dayTime, priceLabel } from '../kit/format';
import { CopyId, Details, Empty, MoreMenu, PageHead, Panel, Table } from '../kit/layout';
import { useNav } from '../kit/nav';
import { PriceForm, ProductForm } from './product-form';
import { Thumb } from './products';

export default function ProductPage({ id }: { id: string }): React.JSX.Element {
  const { go } = useNav();
  const { products, links, prices } = stripe.use((s) => ({
    products: s.products,
    links: s.links,
    prices: s.prices
  }));
  const { subscriptions } = flows.use((s) => ({ subscriptions: s.subscriptions }));
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const product = products[id] ?? products[prices[id]?.productId];
  const crumb = { label: 'Product catalog', to: '/products' };
  if (!product)
    return (
      <>
        <PageHead title='Product' crumb={crumb} />
        <Empty title='We couldn’t find that product'>
          It may have been deleted, or belong to the other mode.
        </Empty>
      </>
    );
  const mine = pricesOf(product.id, false);
  const active = mine.filter((p) => p.active);
  const subscribers = (priceId: string): number =>
    Object.values(subscriptions).filter(
      (s) => s.priceId === priceId && s.status !== 'canceled' && s.status !== 'incomplete'
    ).length;
  const sold = Object.values(links).filter((l) =>
    l.items.some((i) => prices[i.priceId]?.productId === product.id)
  );
  return (
    <>
      <PageHead
        crumb={crumb}
        title={
          <span className='flex items-center gap-3'>
            <Thumb product={product} size={40} />
            {product.name}
          </span>
        }
        badge={product.active ? <Badge tone='green'>Active</Badge> : <Badge>Archived</Badge>}
        meta={active[0] && <p className='mt-1 text-[14px] text-[#596171]'>{priceLabel(active[0])}</p>}
        actions={
          <>
            <Button onClick={() => setEditing(true)}>Edit product</Button>
            <MoreMenu
              items={[
                {
                  label: 'Create payment link',
                  disabled: !product.active || !active.length,
                  onSelect: () => go(`/payment-links/create?price=${active[0].id}`)
                },
                !product.live && {
                  label: 'Copy to live mode',
                  disabled: getMerchant()?.status !== 'active',
                  onSelect: () => {
                    const copy = copyToLive(product.id);
                    if (!copy) return;
                    changeMerchant((m) => void (m.liveView = true));
                    go(`/products/${copy.id}`);
                  }
                },
                'divider',
                {
                  label: product.active ? 'Archive product' : 'Unarchive product',
                  onSelect: () => updateProduct(product.id, { active: !product.active })
                },
                !mine.length && {
                  label: 'Delete product',
                  danger: true,
                  onSelect: () => deleteProduct(product.id) && go('/products', { replace: true })
                }
              ]}
            />
          </>
        }
      />
      <div className='grid gap-x-12 @4xl/page:grid-cols-[1fr_300px]'>
        <div className='min-w-0'>
          <Panel
            title='Pricing'
            actions={<Button onClick={() => setAdding(true)}>+ Add another price</Button>}
          >
            <Table
              rows={mine}
              columns={[
                {
                  head: 'Price',
                  cell: (p) => (
                    <span className='flex items-center gap-2'>
                      <span className='font-semibold text-[#353a44]'>{priceLabel(p)}</span>
                      {p.id === product.defaultPriceId && <Badge tone='blue'>Default</Badge>}
                      {!p.active && <Badge>Archived</Badge>}
                    </span>
                  )
                },
                { head: 'API ID', cell: (p) => <CopyId id={p.id} className='max-w-[180px]' /> },
                { head: 'Description', cell: (p) => p.nickname ?? '—', wide: true },
                {
                  head: 'Subscriptions',
                  cell: (p) => (p.interval === 'one_time' ? '—' : `${subscribers(p.id)} active`),
                  align: 'right'
                },
                { head: 'Created', cell: (p) => day(p.createdAt), align: 'right', wide: true }
              ]}
              menu={(p) => [
                { label: 'Copy price ID', onSelect: () => void copyText(p.id) },
                {
                  label: 'Create payment link',
                  disabled: !p.active,
                  onSelect: () => go(`/payment-links/create?price=${p.id}`)
                },
                {
                  label: 'Set as default price',
                  disabled: !p.active || p.id === product.defaultPriceId,
                  onSelect: () => updateProduct(product.id, { defaultPriceId: p.id })
                },
                'divider',
                {
                  label: p.active ? 'Archive price' : 'Unarchive price',
                  disabled: p.id === product.defaultPriceId,
                  onSelect: () => updatePrice(p.id, { active: !p.active })
                }
              ]}
              empty={
                <p className='py-5 text-[14px] text-[#6a7383]'>No prices. Add one to sell this product.</p>
              }
            />
          </Panel>
          <Panel title='Payment links'>
            <Table
              rows={sold}
              to={(l) => `/payment-links/${l.id}`}
              columns={[
                { head: 'URL', cell: (l) => <span className='text-[#353a44]'>{linkUrl(l)}</span> },
                {
                  head: '',
                  cell: (l) => (l.active ? <Badge tone='green'>Active</Badge> : <Badge>Deactivated</Badge>)
                },
                { head: 'Payments', cell: (l) => l.uses, align: 'right' }
              ]}
              empty={
                <p className='py-5 text-[14px] text-[#6a7383]'>No payment links sell this product yet.</p>
              }
            />
          </Panel>
        </div>
        <Panel title='Details'>
          <Details
            stacked
            rows={[
              ['Product ID', <CopyId key='i' id={product.id} />],
              ['Description', product.description || '—'],
              ['Default price', active[0] ? usd(active[0].amountCents) : '—'],
              ['Created', dayTime(product.createdAt)],
              [
                'Metadata',
                Object.keys(product.metadata).length
                  ? Object.entries(product.metadata)
                      .map(([k, v]) => `${k}: ${v}`)
                      .join(', ')
                  : '—'
              ]
            ]}
          />
        </Panel>
      </div>
      {editing && <ProductForm live={product.live} product={product} onClose={() => setEditing(false)} />}
      {adding && <PriceForm product={product} onClose={() => setAdding(false)} />}
    </>
  );
}
