import cn from 'clsx';
import { usd } from '@/world/money';
import { completeSession, sessionTotal, trialOf } from '../../engine/checkout';
import { stripe } from '../../engine/state';
import { isDark } from './colours';
import { OrderSummary, PoweredBy } from './order-summary';
import { PaymentForm } from './payment-form';
import type { Link, Merchant, Session } from '../../engine/types';

const VERBS: Record<Link['submitType'], string> = {
  auto: '',
  pay: 'Pay',
  book: 'Book',
  donate: 'Donate',
  subscribe: 'Subscribe'
};

/** Two halves, or one under the other on a phone. */
export function CheckoutView({
  session,
  merchant,
  link,
  onBack,
  onDone,
  preview
}: {
  session: Session;
  merchant: Merchant;
  link?: Link;
  onBack?: () => void;
  onDone?: (session: Session) => void;
  preview?: boolean;
}): React.JSX.Element {
  stripe.use((s) => ({ prices: s.prices, products: s.products, coupons: s.coupons }));
  const { color, accent } = merchant.branding;
  const dark = isDark(color);
  const { dueCents } = sessionTotal(session);
  const trial = trialOf(session);
  const verb =
    link && link.submitType !== 'auto'
      ? VERBS[link.submitType]
      : trial
        ? 'Start trial'
        : session.mode === 'subscription'
          ? 'Subscribe'
          : 'Pay';
  return (
    <div className='light @container/checkout h-full overflow-y-auto bg-white font-roboto' inert={preview}>
      <div className='flex min-h-full flex-col @3xl/checkout:flex-row'>
        <div
          className='flex justify-center px-4 pt-6 pb-8 @3xl/checkout:w-1/2 @3xl/checkout:justify-end @3xl/checkout:px-[84px] @3xl/checkout:pt-[52px] @3xl/checkout:pb-10'
          style={{ background: color }}
        >
          <OrderSummary
            session={session}
            merchant={merchant}
            dark={dark}
            adjustable={link?.adjustableQuantity}
            onBack={onBack}
          />
        </div>
        <div
          className={cn(
            'flex flex-col items-center bg-white px-4 pt-6 pb-10 @3xl/checkout:w-1/2 @3xl/checkout:items-start @3xl/checkout:px-[84px] @3xl/checkout:pt-[52px] @3xl/checkout:shadow-[-15px_0_30px_#0000001a]'
          )}
        >
          <PaymentForm
            live={session.live}
            merchant={merchant.name}
            accent={accent}
            totalCents={dueCents}
            verb={verb}
            email={session.email}
            lockEmail={!!session.email && !!session.customerId}
            phone={link?.collectPhone}
            address={link?.collectAddress}
            shipsTo={session.shipsTo}
            terms={
              session.mode === 'subscription'
                ? `By confirming your ${trial ? 'trial' : 'subscription'}, you allow ${merchant.name} to charge you ${usd(dueCents || sessionTotal({ ...session, trialDays: 0 }).dueCents)} and for future payments in accordance with their terms. You can always cancel your subscription.`
                : undefined
            }
            onPay={async (payer) => {
              const result = completeSession(session.id, payer);
              if (!result.ok) return result.message;
              setTimeout(() => onDone?.(result.session), 700);
              return null;
            }}
          />
          <div className='mt-10 @3xl/checkout:hidden'>
            <PoweredBy />
          </div>
        </div>
      </div>
    </div>
  );
}
