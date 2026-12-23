import { ExternalLink } from 'lucide-react';
import { usd } from '@/world/money';
import { CopyButton } from '@/ui/code-block';
import { itemsLabel } from '../../engine/checkout';
import { updateLink } from '../../engine/catalog';
import { flows, linkUrl, stripe } from '../../engine/state';
import { Badge, Button } from '../kit/controls';
import { dayTime, priceLabel } from '../kit/format';
import { CopyId, Details, Empty, PageHead, Panel, Table } from '../kit/layout';
import { useNav } from '../kit/nav';
import { PAYMENT_COLUMNS } from './payments';

export default function LinkPage({ id }: { id: string }): React.JSX.Element {
  const { go } = useNav();
  const { links, prices, products } = stripe.use((s) => ({
    links: s.links,
    prices: s.prices,
    products: s.products
  }));
  const { payments, sessions } = flows.use((s) => ({ payments: s.payments, sessions: s.sessions }));
  const link = links[id];
  const crumb = { label: 'Payment Links', to: '/payment-links' };
  if (!link)
    return (
      <>
        <PageHead title='Payment link' crumb={crumb} />
        <Empty title='We couldn’t find that payment link'>It may belong to the other mode.</Empty>
      </>
    );
  // The first payment of a subscription belongs to an invoice: only the checkout knows which link it came through.
  const through = new Set(Object.values(sessions).flatMap((s) => (s.linkId === id && s.paymentId) || []));
  const paid = payments.filter((p) => p.linkId === id || through.has(p.id));
  const total = paid.reduce((sum, p) => sum + (p.status === 'succeeded' ? p.amountCents : 0), 0);
  const url = linkUrl(link);
  return (
    <>
      <PageHead
        crumb={crumb}
        title={itemsLabel(link.items)}
        badge={link.active ? <Badge tone='green'>Active</Badge> : <Badge>Deactivated</Badge>}
        actions={
          <>
            <Button icon={<ExternalLink size={13} />} onClick={() => go(url)}>
              Preview
            </Button>
            <Button onClick={() => updateLink(id, { active: !link.active })}>
              {link.active ? 'Deactivate' : 'Activate'}
            </Button>
          </>
        }
        meta={
          <div className='mt-3 flex max-w-[520px] items-center gap-2 rounded-md bg-[#f5f6f8] py-1 pr-1 pl-3 text-[14px]'>
            <span className='min-w-0 flex-1 truncate'>{url}</span>
            <CopyButton
              text={url}
              label='Copy link'
              size={14}
              className='rounded-md bg-white p-1.5 text-[#474e5a] shadow-[0_0_0_1px_#d8dee4]'
            />
          </div>
        }
      />
      <div className='mt-6 grid gap-x-12 @4xl/page:grid-cols-[1fr_300px]'>
        <div className='min-w-0'>
          <Panel title='Overview'>
            <div className='grid grid-cols-3 gap-4 py-4'>
              {[
                ['Views', link.views.toLocaleString('en-US')],
                ['Payments', link.uses.toLocaleString('en-US')],
                ['Gross volume', usd(total)]
              ].map(([label, value]) => (
                <div key={label}>
                  <p className='text-[13px] text-[#596171]'>{label}</p>
                  <p className='text-[20px] leading-7 font-bold tabular-nums'>{value}</p>
                </div>
              ))}
            </div>
          </Panel>
          <Panel title='Products'>
            {link.items.map((item) => {
              const price = prices[item.priceId];
              return (
                price && (
                  <div
                    key={item.priceId}
                    className='flex justify-between border-b border-[#ebeef1] py-2.5 text-[14px]'
                  >
                    <button
                      type='button'
                      className='font-medium text-[#533afd]'
                      onClick={() => go(`/products/${price.productId}`)}
                    >
                      {products[price.productId]?.name ?? 'Deleted product'}
                    </button>
                    <span className='text-[#596171]'>
                      {priceLabel(price)} × {item.quantity}
                    </span>
                  </div>
                )
              );
            })}
          </Panel>
          <Panel title='Payments'>
            <Table
              rows={paid}
              pageSize={10}
              columns={PAYMENT_COLUMNS}
              to={(p) => `/payments/${p.id}`}
              empty={
                <p className='py-5 text-[14px] text-[#6a7383]'>
                  No payments yet. Share the link to get your first one.
                </p>
              }
            />
          </Panel>
        </div>
        <Panel title='Details'>
          <Details
            stacked
            rows={[
              ['ID', <CopyId key='i' id={link.id} />],
              ['Created', dayTime(link.createdAt)],
              ['Promotion codes', link.allowPromotionCodes ? 'Allowed' : 'Off'],
              ['Adjustable quantity', link.adjustableQuantity ? 'Yes' : 'No'],
              ['Phone numbers', link.collectPhone ? 'Required' : 'Not collected'],
              ['Addresses', link.collectAddress ? 'Billing address required' : 'Only what the card needs'],
              [
                'After payment',
                link.redirectUrl
                  ? `Redirect to ${link.redirectUrl}`
                  : (link.confirmation ?? 'Show Stripe’s confirmation page')
              ]
            ]}
          />
        </Panel>
      </div>
    </>
  );
}
