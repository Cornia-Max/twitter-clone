import { useState } from 'react';
import { hash } from '@/kernel/rng';
import { clock, DAY } from '@/kernel/clock';
import { fullDate } from '@/ui/format';
import { SimMark } from '@/ui/sim-mark';
import { accountsOf } from '@/world/accounts';
import { heldUp } from '@/world/levers';
import { google } from '../engine/state';
import { AccountChip, Card, InlineLink, QUIET } from './parts';
import type { ReactNode } from 'react';
import type { SimAccount } from '@/contracts/identity';
import type { Hold } from '@/world/levers';

/** Whether "Continue with Google" is held up for this person at this service: new people first, everybody at the hardest. */
export function blockedAt(service: string, account: SimAccount): Hold | undefined {
  // The phone and Google's own services are never cut off from Google.
  if (service === 'android' || service === 'google') return undefined;
  const hold = heldUp('sign_in', service);
  if (!hold || hold.mode === 'off') return hold;
  const known =
    google.get().grants[account.id]?.some((grant) => grant.service === service) ||
    accountsOf(service).some(({ email }) => email?.toLowerCase() === account.email?.toLowerCase());
  if (known) return undefined;
  // Slowly: some get through each day, and whoever did not may be luckier tomorrow.
  if (hold.mode === 'slow' && hash(`${account.id}:${service}:${Math.floor(clock.now() / DAY)}`) % 5 === 0)
    return undefined;
  return hold;
}

/** Google's own page for it, in Google's own words. What Google says publicly about it stands under the details. */
export function Blocked({
  hold,
  appName,
  account,
  logo,
  onOther,
  onClose
}: {
  hold: Hold;
  appName: string;
  account: SimAccount;
  logo: ReactNode;
  onOther: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const [more, setMore] = useState(false);
  const off = hold.mode === 'off';
  return (
    <Card
      step='blocked'
      logo={logo}
      title={
        off ? 'Access blocked: Authorization Error' : 'Sign in with Google temporarily disabled for this app'
      }
      chip={<AccountChip account={account} onClick={onOther} />}
      next={{ label: 'Close', run: onClose }}
    >
      <div className='space-y-3 text-[14px] leading-5'>
        {off ? (
          <p>The OAuth client was disabled.</p>
        ) : (
          <>
            <p>
              This app has reached its sign-in rate limit for now. Google limits how quickly an app can get
              new users.
            </p>
            <p>
              You can try signing in again later or ask the developer to increase this app&rsquo;s sign-in
              rate limit.
            </p>
          </>
        )}
        <p>
          If you are a developer of {appName}, see{' '}
          <InlineLink onClick={() => setMore(!more)}>error details</InlineLink>.
        </p>
        <p className={QUIET}>{off ? 'Error 401: disabled_client' : 'Error 403: rate_limit_exceeded'}</p>
        {more && (
          <div className='space-y-2 rounded-xl bg-black/5 p-4 dark:bg-white/6'>
            <p>{hold.said}</p>
            <p className={QUIET}>
              In effect until {fullDate(hold.until)}
              {off ? '.' : ', for new accounts only.'} <SimMark provenance='simulated' />
            </p>
          </div>
        )}
      </div>
    </Card>
  );
}
