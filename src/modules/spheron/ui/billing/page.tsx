import { useState } from 'react';
import { Building2, ExternalLink } from 'lucide-react';
import { DAY, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { billingDetails } from '../../engine/billing';
import { draft } from '../deploy/draft';
import { LinkButton, Note, Outline, Tabs } from '../kit/controls';
import { Caps, IconBox, PageHead, Panel, SectionHead, Square } from '../kit/panel';
import { rate } from '../labels';
import { Checkout } from './checkout';
import { AddCredits } from './credits';
import { Overview } from './overview';
import { StripePortal } from './portal';
import { DepositHistory, UsageAnalytics } from './reports';

type Tab = 'credits' | 'usage' | 'deposits';
type Go = (to: string, options?: { replace?: boolean }) => void;

export function Billing({ query, go }: { query: URLSearchParams; go: Go }): React.JSX.Element {
  const today = useNow(DAY / 24);
  const [paying, setPaying] = useState<number | null>(null);
  const [portal, setPortal] = useState(false);
  const { offerId, gpuName } = draft.use((s) => s);
  const details = billingDetails.use((s) => s);
  const asked = query.get('tab');
  const tab: Tab = asked === 'usage' || asked === 'deposits' ? asked : 'credits';
  return (
    <>
      <PageHead
        title='Billing'
        hint='Manage your credits, monitor GPU spending, and keep your deployments running.'
        aside={
          <span className='flex items-center gap-2 font-mono text-xs tracking-[0.04em] text-(--muted)'>
            <Square />
            {new Date(today).toLocaleDateString('en-US', {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
              year: 'numeric'
            })}
          </span>
        }
      />
      {offerId && (
        <Note className='mt-6'>
          Your {gpuName} deployment is waiting.{' '}
          <LinkButton onClick={() => go(`/deploy/${encodeURIComponent(offerId)}?step=ssh`)}>
            Back to the deployment
          </LinkButton>
        </Note>
      )}
      <div className='mt-10'>
        <SectionHead number='01' title='Overview' hint='Your balance and live GPU usage at a glance' />
        <Overview />
      </div>
      <div className='mt-12'>
        <SectionHead
          number='02'
          title='Credits & Usage'
          hint='Add credits, review usage analytics, and view past deposits'
        />
        <Tabs
          mono
          className='mt-4'
          label='Credits and usage'
          value={tab}
          onChange={(id) => go(id === 'credits' ? '/billing' : `/billing?tab=${id}`, { replace: true })}
          tabs={[
            { id: 'credits', label: 'Add Credits' },
            { id: 'usage', label: 'Usage Analytics' },
            { id: 'deposits', label: 'Deposit History' }
          ]}
        />
        {tab === 'credits' && <AddCredits onPay={setPaying} />}
        {tab === 'usage' && <UsageAnalytics onOpen={(id) => go(`/instances/${id}`)} />}
        {tab === 'deposits' && <DepositHistory />}
      </div>
      <div className='mt-12'>
        <SectionHead
          number='03'
          title='Billing Details'
          hint='Company name, address and tax ID on your invoices'
        />
        <Panel className='mt-4 flex flex-wrap items-center gap-x-4 gap-y-4 p-5 @2xl:p-[25px]'>
          <IconBox className='bg-(--inner)'>
            <Building2 size={17} />
          </IconBox>
          <div className='min-w-0 flex-1 basis-60'>
            <Caps>Card payments only</Caps>
            <p className='mt-1.5 text-[13.5px] leading-5 text-(--soft)'>
              {details.company || details.address || details.taxId
                ? [details.company, details.address.replace(/\n+/g, ', '), details.taxId]
                    .filter(Boolean)
                    .join(' · ')
                : 'Nothing saved yet. Stripe prints these details on every later invoice.'}
            </p>
          </div>
          <Outline
            className='h-9 font-mono text-[11px] tracking-[0.12em] uppercase'
            onClick={() => setPortal(true)}
          >
            Manage on Stripe <ExternalLink aria-hidden size={13} />
          </Outline>
        </Panel>
      </div>
      {paying !== null && (
        <Checkout
          amountCents={paying}
          onClose={() => setPaying(null)}
          onPaid={() => {
            toast(`${rate(paying)} in credits added`);
            setPaying(null);
            if (offerId) go(`/deploy/${encodeURIComponent(offerId)}?step=ssh`);
          }}
        />
      )}
      {portal && <StripePortal onClose={() => setPortal(false)} />}
    </>
  );
}
