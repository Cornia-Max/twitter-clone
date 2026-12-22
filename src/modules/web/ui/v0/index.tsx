import { useEffect } from 'react';
import { MessagesSquare } from 'lucide-react';
import { useAccount } from '@/world/accounts';
import { readRoute, safeNext } from '../shared/route';
import { Login } from '../vercel/auth';
import { SERVICE } from '../vercel/engine/state';
import { Button } from '../vercel/kit/controls';
import { Empty } from '../vercel/kit/surface';
import { useTheme } from '../vercel/kit/theme';
import { ChatPage } from './chat';
import { StartPage, TopBar } from './start';
import { useChat } from './use';
import type { SurfaceProps } from '@/contracts/module';
import type { Go } from './start';

function Redirect({ to, go }: { to: string; go: Go }): null {
  useEffect(() => go(to, { replace: true }));
  return null;
}

/** v0 by Vercel: say what you need, and an AI writes it, connects what it needs and puts it online. */
export default function V0({ path, surface, navigate }: SurfaceProps): React.JSX.Element {
  const theme = useTheme();
  const account = useAccount(SERVICE);
  const { segments, query } = readRoute(path);
  const [first = '', second = ''] = segments;
  const chat = useChat(first === 'chat' ? second : '');
  const go: Go = (to, options) => navigate(to, options);

  if (!account || first === 'login' || first === 'signup') {
    const next = safeNext(query.get('next'), first === 'login' || first === 'signup' ? '/' : path);
    if (account) return <Redirect to={next} go={go} />;
    return (
      <Login
        mode={first === 'signup' ? 'signup' : 'login'}
        client='v0'
        inApp={surface === 'app'}
        next={next}
        arrived={query.get('with') === 'github'}
        go={(to) =>
          go(/^\/(login|signup)$/.test(to) ? `${to}?next=${encodeURIComponent(next)}` : '/', {
            replace: true
          })
        }
        onDone={() => go(next, { replace: true })}
      />
    );
  }
  return (
    <div className={`${theme} @container h-full bg-(--page) text-(--ink)`}>
      {chat && chat.accountId === account.id ? (
        <ChatPage key={chat.id} chat={chat} go={go} />
      ) : (
        <div className='flex h-full flex-col'>
          <TopBar go={go} />
          <div className='min-h-0 flex-1 overflow-y-auto'>
            {first === 'chat' ? (
              <div className='p-5'>
                <Empty
                  icon={<MessagesSquare size={24} />}
                  title='This chat is not here'
                  action={<Button onClick={() => go('/')}>Start a new chat</Button>}
                >
                  It was deleted, or it belongs to another account.
                </Empty>
              </div>
            ) : (
              <StartPage wish={query.get('q') ?? ''} accountId={account.id} go={go} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
