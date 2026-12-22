import { Trash2 } from 'lucide-react';
import cn from 'clsx';
import { useNow } from '@/kernel/clock';
import { usd } from '@/world/money';
import { useServices } from '../../../engine/hosted/mailboxes';
import { useHostingAccounts } from '../../../engine/hosted/state';
import { Button, focus, Notice, PANEL, Switch } from '../kit';
import { openCpanel } from './open-cpanel';
import { changeProduct, removeProduct } from './cart';
import type { Id } from '@/contracts/common';
import type { Go } from '../shop/frame';
import type { ProductItem } from './cart';

/** One product in the shopping cart. */
export function ProductLine({ item }: { item: ProductItem }): React.JSX.Element {
  return (
    <li className='border-b border-(--hair) py-5'>
      <div className='flex flex-wrap items-center gap-x-5 gap-y-3'>
        <div className='min-w-0 flex-1 basis-52'>
          <p className='text-[13px] text-(--muted)'>{item.category}</p>
          <p className='text-lg font-bold text-(--strong)'>{item.title}</p>
          <p className='text-[13px] leading-5 break-words text-(--muted)'>
            {item.domain && <b className='text-(--ink)'>{item.domain}</b>}
            {item.domain && item.detail && ' · '}
            {item.detail}
          </p>
        </div>
        <span className='text-sm text-(--muted)'>{item.period}</span>
        <span className='w-20 text-right font-bold text-(--strong) tabular-nums'>
          {item.cents ? usd(item.cents) : 'FREE'}
        </span>
        <button
          type='button'
          aria-label={`Remove ${item.title}`}
          onClick={() => removeProduct(item.id)}
          className={cn(focus, 'rounded p-1 text-(--faint) hover:text-(--red)')}
        >
          <Trash2 size={18} />
        </button>
      </div>
      {item.renewalCents !== undefined && (
        <span className='mt-4 flex items-center gap-3 text-sm text-(--muted)'>
          <Switch
            label={`Auto-renew ${item.title}`}
            on={item.autoRenew}
            onChange={(autoRenew) => changeProduct(item.id, { autoRenew })}
          />
          Auto-renew at {usd(item.renewalCents)} per{' '}
          {/trial/.test(item.period) ? 'year after the trial' : item.period.replace(/^1 /, '')}
        </span>
      )}
    </li>
  );
}

/** After the order: what the server is doing, and the way into it. */
export function Welcome({ orderId, go }: { orderId: Id; go: Go }): React.JSX.Element | null {
  const now = useNow(1000);
  const mine = useHostingAccounts().filter((a) => a.orderId === orderId);
  const mail = useServices().filter((s) => s.orderId === orderId);
  if (!mine.length && !mail.length) return null;
  return (
    <div className='mt-6 grid gap-3'>
      {mine.map((account) => (
        <Notice key={account.id} kind={now < account.readyAt ? 'info' : 'good'}>
          {now < account.readyAt ? (
            <>
              Setting up the server for <b>{account.domain}</b>. This takes under a minute.
            </>
          ) : (
            <span className='flex flex-wrap items-center gap-3'>
              <span className='min-w-0 flex-1 basis-56'>
                The hosting for <b>{account.domain}</b> is ready. The login is in your inbox.
              </span>
              <Button look='orange' onClick={() => openCpanel(account, go)}>
                Go to cPanel
              </Button>
              <Button onClick={() => go(`${PANEL}/ProductList/HostingSubscriptions`)}>Hosting list</Button>
            </span>
          )}
        </Notice>
      ))}
      {mail.map(({ id, domain }) => (
        <Notice key={id} kind='good'>
          <span className='flex flex-wrap items-center gap-3'>
            <span className='min-w-0 flex-1 basis-56'>
              Private Email for <b>{domain}</b> is ready. Create your first mailbox.
            </span>
            <Button look='orange' onClick={() => go(`${PANEL}/ProductList/PrivateEmail`)}>
              Create mailbox
            </Button>
          </span>
        </Notice>
      ))}
    </div>
  );
}
