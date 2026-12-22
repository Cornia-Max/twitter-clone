import { useCallback, useEffect, useState } from 'react';
import cn from 'clsx';
import { CircleSlash2, MessageCircle } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { restrictionOf, signOut } from '@/world/accounts';
import { SERVICE, team, useMe } from '../engine/account';
import { support, unread } from '../engine/support';
import { NameTeam, SignIn, Stage } from './auth';
import { Billing } from './billing/page';
import { Business } from './business/page';
import { Chat } from './chat';
import { Catalogue } from './deploy/catalogue';
import { Wizard } from './deploy/wizard';
import { Instances } from './instances/list';
import { Empty, LinkButton, Outline, Primary } from './kit/controls';
import { useTheme } from './kit/theme';
import { cash, moment } from './labels';
import { Settings } from './settings/page';
import { Shell } from './shell';
import { Team } from './team';
import { Volumes } from './volumes';
import type { SurfaceProps } from '@/contracts/module';

/** A decided account is closed to everything but the chat with the people who decided it. */
function Suspended({ onChat }: { onChat: () => void }): React.JSX.Element {
  useNow(MINUTE);
  const restriction = restrictionOf(SERVICE);
  const waiting = support.use(unread);
  const balance = tryService('cloud')?.balanceCents(SERVICE) ?? 0;
  return (
    <Stage>
      <CircleSlash2 aria-hidden size={22} className='text-(--bad)' />
      <h1 className='mt-4 font-mono text-xl font-bold'>
        Account {restriction?.kind === 'banned' ? 'closed' : 'suspended'}
      </h1>
      <p className='mt-3 text-[14px] leading-6 text-(--soft)'>{restriction?.reason}</p>
      <dl className='mt-5 grid gap-2 border-y border-(--hair) py-3 text-xs'>
        <div className='flex justify-between'>
          <dt className='text-(--muted)'>Since</dt>
          <dd>{restriction && moment(restriction.since)}</dd>
        </div>
        {restriction?.until && (
          <div className='flex justify-between'>
            <dt className='text-(--muted)'>Until</dt>
            <dd>{moment(restriction.until)}</dd>
          </div>
        )}
        <div className='flex justify-between'>
          <dt className='text-(--muted)'>Balance</dt>
          <dd className='font-mono'>{cash(balance)}</dd>
        </div>
      </dl>
      <p className='mt-4 text-xs leading-5 text-(--muted)'>
        You cannot deploy or start instances. If you think this is wrong, talk to our team.
      </p>
      <div className='mt-5 flex flex-wrap gap-2.5'>
        <Primary icon={<MessageCircle size={14} />} onClick={onChat}>
          Contact support{waiting ? ` (${waiting})` : ''}
        </Primary>
        <Outline className='h-9' onClick={() => signOut(SERVICE)}>
          Sign out
        </Outline>
      </div>
    </Stage>
  );
}

export default function Console({ path, navigate, host }: SurfaceProps): React.JSX.Element {
  const theme = useTheme();
  const account = useMe();
  const { accountId } = team.use((s) => s);
  const url = new URL(path || '/', 'https://app.spheron.ai');
  const chatting = url.pathname === '/support';
  // The chat opens over the page it was called from, so both the button and a notification lead to the same place.
  const [behind, setBehind] = useState('/deploy');
  if (!chatting && behind !== path) setBehind(path);
  const go = useCallback(
    (to: string, options?: { replace?: boolean }): void => navigate(to, options),
    [navigate]
  );
  const openChat = (): void => navigate('/support');
  const closeChat = (): void => navigate(behind, { replace: true });

  const moved = ['/', '/login', '/signin', '/dashboard'].includes(url.pathname);
  const inside = !!account && accountId === account.id;
  useEffect(() => {
    if (inside && moved) navigate('/deploy', { replace: true });
  }, [inside, moved, navigate]);

  if (!account) return <SignIn />;
  if (accountId !== account.id) return <NameTeam />;
  const chat = chatting && <Chat onClose={closeChat} />;
  if (account.restriction)
    return (
      <>
        <Suspended onChat={openChat} />
        {chat}
      </>
    );
  if (!tryService('cloud') || !tryService('compute'))
    return (
      <div className={cn(theme, 'grid h-full place-items-center bg-(--page) p-6 font-sans')}>
        <Empty icon={<CircleSlash2 size={18} />} title='The console is not available right now'>
          Nothing you run is affected. Please try again in a moment. ({host})
        </Empty>
      </div>
    );

  const shown = new URL(chatting ? behind : path || '/', 'https://app.spheron.ai');
  const query = shown.searchParams;
  const [page, ...rest] = shown.pathname.split('/').filter(Boolean).map(decode);
  const view = (): React.JSX.Element => {
    switch (page) {
      case undefined:
      case 'deploy':
      case 'dashboard':
      case 'login':
      case 'signin':
        return rest.length ? (
          <Wizard offerId={rest.join('/')} query={query} go={go} />
        ) : (
          <Catalogue query={query} go={go} />
        );
      case 'instances':
        return <Instances openId={rest[0] ?? null} query={query} go={go} />;
      case 'volumes':
        return <Volumes creating={rest[0] === 'new'} query={query} go={go} />;
      case 'billing':
        return <Billing query={query} go={go} />;
      case 'settings':
        return <Settings tab={rest[0] ?? 'profile'} query={query} go={go} />;
      case 'verification':
      case 'business':
        return <Business go={go} />;
      case 'team':
        return <Team />;
      default:
        return (
          <Empty icon='404' title='This page does not exist'>
            <LinkButton onClick={() => go('/deploy')}>Go to Deploy GPUs</LinkButton>
          </Empty>
        );
    }
  };
  return (
    <>
      <Shell path={shown.pathname} go={go} onChat={chatting ? undefined : openChat}>
        {view()}
      </Shell>
      {chat}
    </>
  );
}

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}
