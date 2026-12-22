import { useEffect, useRef, useState } from 'react';
import { CircleCheck, CircleAlert } from 'lucide-react';
import { Spinner } from '@/ui/spinner';
import { usd } from '@/world/money';
import { couponByCode } from '../../engine/catalog';
import { linkBySlug, sessionForLink, successUrlOf } from '../../engine/checkout';
import { descriptor } from '../../engine/api-objects';
import { flows, getMerchant, stripe, useMerchant } from '../../engine/state';
import { NavProvider, parsePath, useNav } from '../kit/nav';
import { CheckoutView } from './checkout-view';
import { PoweredBy } from './order-summary';
import { isTheirs, TheirLink } from './theirs';
import type { ReactNode } from 'react';
import type { Session } from '../../engine/types';
import type { SurfaceProps } from '@/contracts/module';

function Notice({
  icon,
  title,
  children
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className='light grid h-full place-items-center overflow-y-auto bg-white p-6 font-roboto text-[#1a1a1a]'>
      <div className='flex max-w-[420px] flex-col items-center text-center'>
        {icon}
        <h1 className='mt-5 text-[24px] leading-8 font-bold'>{title}</h1>
        <div className='mt-2 text-[16px] leading-6 text-[#1a1a1a]/65'>{children}</div>
        <div className='mt-12'>
          <PoweredBy />
        </div>
      </div>
    </div>
  );
}

function Thanks({ session, message }: { session: Session; message?: string }): React.JSX.Element {
  const merchant = useMerchant();
  const subscribed = session.mode === 'subscription';
  return (
    <Notice
      icon={<CircleCheck size={56} strokeWidth={1.6} className='text-[#24b47e]' />}
      title={subscribed ? 'Thanks for subscribing' : 'Thanks for your payment'}
    >
      <p>
        {message ??
          (session.totalCents
            ? `A payment to ${descriptor()} will appear on your statement.`
            : `Your subscription to ${merchant?.name} is active.`)}
      </p>
      {session.totalCents > 0 && (
        <p className='mt-6 flex w-full min-w-[260px] justify-between rounded-lg bg-[#f7f8f9] px-4 py-3 text-[14px] text-[#1a1a1a]'>
          <span className='font-medium'>{merchant?.name}</span>
          <span className='tabular-nums'>{usd(session.totalCents)}</span>
        </p>
      )}
    </Notice>
  );
}

const Gone = ({
  children,
  title = 'Something went wrong'
}: {
  children: ReactNode;
  title?: string;
}): React.JSX.Element => (
  <Notice icon={<CircleAlert size={44} strokeWidth={1.6} className='text-[#1a1a1a]/45' />} title={title}>
    {children}
  </Notice>
);

function Page({ sessionId }: { sessionId: string }): React.JSX.Element {
  const { go, back } = useNav();
  const merchant = useMerchant();
  const { session } = flows.use((s) => ({ session: s.sessions[sessionId] }));
  const { links } = stripe.use((s) => ({ links: s.links }));
  if (!session || !merchant)
    return (
      <Gone>
        The page you were looking for could not be found. Please check the URL or contact the merchant.
      </Gone>
    );
  const link = session.linkId ? links[session.linkId] : undefined;
  if (session.status === 'complete') return <Thanks session={session} message={link?.confirmation} />;
  if (session.status === 'expired')
    return (
      <Gone title='This page has expired'>
        You weren’t charged. Return to {merchant.name} and start again.
      </Gone>
    );
  return (
    <CheckoutView
      session={session}
      merchant={merchant}
      link={link}
      onBack={() => (session.cancelUrl ? go(session.cancelUrl) : back())}
      onDone={(done) => {
        const next = successUrlOf(done);
        if (next) go(next, { replace: true });
      }}
    />
  );
}

/** buy.stripe.com/<slug>: opening the link starts a checkout of its own. */
function LinkVisit({ slug, query }: { slug: string; query: URLSearchParams }): React.JSX.Element {
  const [id, setId] = useState('');
  const link = linkBySlug(slug);
  const started = useRef('');
  useEffect(() => {
    if (!link?.active || started.current === slug) return;
    started.current = slug;
    const code = query.get('prefilled_promo_code');
    const session = sessionForLink(link, {
      email: query.get('prefilled_email') ?? undefined,
      clientReferenceId: query.get('client_reference_id') ?? undefined,
      couponId: code && link.allowPromotionCodes ? couponByCode(code, link.live)?.id : undefined
    });
    setId(session.id);
  }, [slug, link, query]);
  if (!link || !getMerchant())
    return (
      <Gone>
        The page you were looking for could not be found. Please check the URL or contact the merchant.
      </Gone>
    );
  if (!link.active && !id)
    return (
      <Gone title='This link is no longer active'>
        {getMerchant()?.name} has turned off this payment link. Contact them if you think this is a mistake.
      </Gone>
    );
  if (!id)
    return (
      <div className='light grid h-full place-items-center bg-white text-[#1a1a1a]/40'>
        <Spinner size={28} />
      </div>
    );
  return <Page sessionId={id} />;
}

export default function Checkout(props: SurfaceProps): React.JSX.Element {
  const { parts, query } = parsePath(props.path.split('#')[0]);
  return (
    <NavProvider surface={props}>
      {props.host === 'buy.stripe.com' && isTheirs(parts[0] ?? '') ? (
        <TheirLink slug={parts[0]} />
      ) : props.host === 'buy.stripe.com' ? (
        <LinkVisit key={parts[0]} slug={parts[0] ?? ''} query={query} />
      ) : (
        <Page sessionId={parts.at(-1) ?? ''} />
      )}
    </NavProvider>
  );
}
