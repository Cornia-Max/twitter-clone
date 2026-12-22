import { useState, type SyntheticEvent } from 'react';
import cn from 'clsx';
import { useMediaUrl } from '@/ui/media';
import { SimMark } from '@/ui/sim-mark';
import { VerifiedBadge } from '../core/icons';
import { to } from '../core/routes';
import { useNav } from '../core/nav';
import { XLink } from './link';
import type { Provenance } from '@/contracts/common';
import type { XAccount } from '../../engine';

/** Business accounts are square, everybody else is round. */
const shapeOf = (account: Pick<XAccount, 'verified'>): string =>
  account.verified === 'gold' ? 'rounded-[12.5%]' : 'rounded-full';

/** Profile pictures come in a few sizes; 400 px is only needed on the profile itself. */
export const avatarSource = (url: string, size: number): string =>
  url.replace(
    /_(?:400x400|normal|bigger|200x200)(\.\w+)$/,
    size <= 40 ? '_bigger$1' : size <= 100 ? '_200x200$1' : '_400x400$1'
  );

/** X's silhouette for people without a picture. */
function Silhouette(): React.JSX.Element {
  return (
    <svg viewBox='0 0 40 40' className='size-full bg-[#cfd9de]' aria-hidden>
      <path
        fill='#829aab'
        d='M8 40c0-9 4.6-14.3 12-14.3S32 31 32 40H8zm12-17.4a7.2 7.2 0 1 1 0-14.4 7.2 7.2 0 0 1 0 14.4z'
      />
    </svg>
  );
}

export function AvatarImage({
  account,
  size = 40,
  className
}: {
  account: Pick<XAccount, 'avatarUrl' | 'verified'> | undefined;
  size?: number;
  className?: string;
}): React.JSX.Element {
  const url = useMediaUrl(account?.avatarUrl ? avatarSource(account.avatarUrl, size) : undefined);
  const [failed, setFailed] = useState<string>();
  return (
    <span
      className={cn(
        'block shrink-0 overflow-hidden bg-(--x-field)',
        account && shapeOf(account),
        !account && 'rounded-full',
        className
      )}
      style={{ width: size, height: size }}
    >
      {url && failed !== url ? (
        <img
          src={url}
          alt=''
          width={size}
          height={size}
          loading='lazy'
          decoding='async'
          draggable={false}
          referrerPolicy='no-referrer'
          className='size-full object-cover'
          onError={() => setFailed(url)}
        />
      ) : (
        url !== undefined && <Silhouette />
      )}
    </span>
  );
}

/** A profile picture that leads to the profile. */
export function XAvatar({
  account,
  size = 40,
  className
}: {
  account: XAccount;
  size?: number;
  className?: string;
}): React.JSX.Element {
  return (
    <XLink
      path={to.profile(account.handle)}
      tabIndex={-1}
      aria-label={account.name}
      className={cn('block shrink-0 transition-[filter] hover:brightness-90', shapeOf(account), className)}
    >
      <AvatarImage account={account} size={size} />
    </XLink>
  );
}

/** The marks after a name: verified, affiliated organisation, and whether Claude is speaking for somebody real. */
export function NameBadges({
  account,
  provenance,
  size = 18
}: {
  account: XAccount;
  /** Of the words next to the name; defaults to the account's own. */
  provenance?: Provenance;
  size?: number;
}): React.JSX.Element {
  const { affiliation } = account;
  const logo = affiliation?.avatarUrl;
  return (
    <>
      {account.protected && (
        <svg
          viewBox='0 0 24 24'
          width={size}
          height={size}
          fill='currentColor'
          role='img'
          aria-label='Protected account'
          className='shrink-0'
        >
          <path d='M17.5 7H17v-.25c0-2.76-2.24-5-5-5s-5 2.24-5 5V7h-.5C5.12 7 4 8.12 4 9.5v9C4 19.88 5.12 21 6.5 21h11c1.39 0 2.5-1.12 2.5-2.5v-9C20 8.12 18.89 7 17.5 7zM13 14.73V17h-2v-2.27c-.59-.34-1-.99-1-1.73 0-1.1.9-2 2-2 1.11 0 2 .9 2 2 0 .74-.4 1.39-1 1.73zM15 7H9v-.25c0-1.66 1.35-3 3-3 1.66 0 3 1.34 3 3V7z' />
        </svg>
      )}
      <VerifiedBadge kind={account.verified} size={size} />
      {affiliation && logo && (
        <AffiliationBadge name={affiliation.name} logo={logo} handle={affiliation.handle} size={size - 2} />
      )}
      <SimMark provenance={provenance ?? account.provenance} />
    </>
  );
}

function AffiliationBadge({
  name,
  logo,
  handle,
  size
}: {
  name: string;
  logo: string;
  handle?: string;
  size: number;
}): React.JSX.Element {
  const { navigate } = useNav();
  const image = (
    <img
      src={logo}
      alt={name}
      title={name}
      width={size}
      height={size}
      referrerPolicy='no-referrer'
      className='rounded-[2px] border border-(--x-line-strong) object-cover'
      style={{ width: size, height: size }}
    />
  );
  const open = (event: SyntheticEvent): void => {
    event.stopPropagation();
    event.preventDefault();
    if (handle) navigate(to.profile(handle));
  };
  // Names are often buttons themselves, and a button cannot hold another one.
  return handle ? (
    <span
      role='link'
      tabIndex={0}
      className='shrink-0 cursor-pointer'
      onClick={open}
      onKeyDown={(event) => event.key === 'Enter' && open(event)}
    >
      {image}
    </span>
  ) : (
    <span className='shrink-0'>{image}</span>
  );
}
