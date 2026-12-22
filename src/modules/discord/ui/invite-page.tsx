import { useEffect, useRef, useState } from 'react';
import { MINUTE, useNow } from '@/kernel/clock';
import { count } from '@/ui/format';
import { SimMark } from '@/ui/sim-mark';
import { Spinner } from '@/ui/spinner';
import { membersNow, onlineCount, onlineNow, serverIcon } from '../engine/catalogue';
import { memberCount } from '../engine/servers';
import { isAround } from '../engine/people';
import { Backdrop, Card } from './auth';
import { acceptInvite, REFUSALS, useInvite } from './invites';
import { Button } from './kit';
import { ServerBadge, ServerIcon } from './user-bits';
import type { Refusal } from './invites';

/** discord.com/invite/<code>: any server there is, of this world or of the real Discord. */
export function InvitePage({
  code,
  accepted,
  signedIn,
  go,
  enter: leaveFor
}: {
  code: string;
  /** They tapped Accept before they had an account: with one they go straight in. */
  accepted?: boolean;
  signedIn: boolean;
  go: (path: string, options?: { replace?: boolean }) => void;
  /** Into the server: the invite is done with. */
  enter: (path: string) => void;
}): React.JSX.Element {
  const now = useNow(MINUTE);
  const [refused, setRefused] = useState<Refusal | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const invited = useInvite(code, { soon: true, attempt });
  const { server, entry, real } = invited;
  const state = refused ?? invited.state;

  const enter = async (): Promise<void> => {
    if (!signedIn) return go(`/register?next=${encodeURIComponent(`/invite/${code}?accept=1`)}`);
    setBusy(true);
    const result = await acceptInvite(code);
    setBusy(false);
    if (result.ok) leaveFor(result.path);
    else setRefused(result.why);
  };
  const entered = useRef(false);
  useEffect(() => {
    if (!accepted || !signedIn || entered.current) return;
    entered.current = true;
    void enter();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as soon as there is an account
  }, [accepted, signedIn]);

  const name = real?.name ?? server?.name ?? entry?.name;
  if (state === 'loading' || !name)
    return (
      <Backdrop>
        <Card className='text-center @min-[34rem]:max-w-[440px]'>
          {state === 'loading' || state === 'ready' ? (
            <div
              className='grid h-40 place-items-center text-(--d-muted)'
              role='status'
              aria-label='Resolving invite'
            >
              <Spinner size={30} />
            </div>
          ) : (
            <Closed
              why={state}
              onRetry={() => (setRefused(null), setAttempt(attempt + 1))}
              onLeave={() => go(signedIn ? '/channels/@me' : '/login')}
            />
          )}
        </Card>
      </Backdrop>
    );
  const description = real?.description ?? server?.description ?? entry?.description;
  const members = real?.members ?? (server ? memberCount(server) : entry ? membersNow(entry, now) : 0);
  const online =
    real?.online ??
    (server
      ? onlineCount(server, Object.keys(server.members).filter((id) => isAround(id, now)).length, now)
      : entry && onlineNow(entry, now));
  return (
    <Backdrop art={real?.splash?.replace(/size=\d+/, 'size=2048')}>
      <Card className='text-center @min-[34rem]:max-w-[440px]'>
        <ServerIcon
          server={{ name, iconUrl: real?.icon ?? server?.iconUrl ?? (entry && serverIcon(entry)) }}
          size={64}
          className='mx-auto rounded-2xl'
        />
        <p className='mt-4 text-(--d-subtle)'>You&apos;ve been invited to join</p>
        <h1 className='mt-1 flex items-center justify-center gap-2 text-[24px] leading-[30px] font-bold text-(--d-strong)'>
          <ServerBadge of={real} size={22} />
          <span className='min-w-0 break-words'>{name}</span>
        </h1>
        {description && <p className='mt-2 text-[14px] text-(--d-subtle)'>{description}</p>}
        <Numbers online={online} members={members} />
        {state === 'ready' ? (
          <Button size='lg' className='mt-6 w-full' busy={busy} onClick={() => void enter()}>
            Accept Invite
          </Button>
        ) : (
          <p role='alert' className='mt-6 text-(--d-critical)'>
            {REFUSALS[state]}
          </p>
        )}
        {real && (
          <p className='mt-4 text-[12px] leading-4 text-(--d-muted)'>
            <SimMark provenance='simulated' className='mr-1.5' />
            Name, picture and numbers are Discord&apos;s. Everybody you meet inside is played by AI.
          </p>
        )}
      </Card>
    </Backdrop>
  );
}

function Closed({
  why,
  onRetry,
  onLeave
}: {
  why: Refusal;
  onRetry: () => void;
  onLeave: () => void;
}): React.JSX.Element {
  const title = {
    invalid: 'Invite Invalid',
    adult: 'Age-Restricted Server',
    offline: 'No Connection',
    banned: 'Unable to Accept Invite'
  }[why];
  const text = {
    invalid: 'This invite may be expired, or you might not have permission to join.',
    adult: REFUSALS.adult,
    offline: REFUSALS.offline,
    banned: REFUSALS.banned
  }[why];
  return (
    <>
      <h1 className='text-[24px] font-bold text-(--d-strong)'>{title}</h1>
      <p className='mt-2 text-(--d-subtle)'>{text}</p>
      {why === 'offline' && (
        <Button size='lg' className='mt-6 w-full' onClick={onRetry}>
          Try Again
        </Button>
      )}
      <Button
        size='lg'
        look={why === 'offline' ? 'plain' : undefined}
        className='mt-3 w-full'
        onClick={onLeave}
      >
        Continue to Discord
      </Button>
    </>
  );
}

const Numbers = ({ online, members }: { online?: number; members: number }): React.JSX.Element => (
  <p className='mt-3 flex items-center justify-center gap-4 text-[14px] text-(--d-subtle)'>
    {online !== undefined && (
      <span className='flex items-center gap-1.5'>
        <span className='size-2 rounded-full bg-(--d-online)' /> {count(online)} Online
      </span>
    )}
    <span className='flex items-center gap-1.5'>
      <span className='size-2 rounded-full bg-(--d-muted)' /> {count(members)} Members
    </span>
  </p>
);
