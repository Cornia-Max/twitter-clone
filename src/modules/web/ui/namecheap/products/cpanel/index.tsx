import { Suspense, useEffect, useState } from 'react';
import cn from 'clsx';
import {
  Bell,
  ChevronDown,
  ChevronUp,
  Lock,
  LockOpen,
  LogOut,
  Menu as MenuIcon,
  Search,
  Settings,
  UserRound,
  Wrench
} from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { hashPassword } from '@/world/accounts';
import { Spinner } from '@/ui/spinner';
import { planOf } from '../../../../engine/hosted/plans';
import { accounts, certificateOf, editAccount, hosted, stageOf } from '../../../../engine/hosted/state';
import { clock } from '@/kernel/clock';
import { readRoute } from '../../../shared/route';
import { PANEL } from '../../kit';
import { Alert, Button, bytes, card, Input, link, NAVY, ring, ToolIcon } from './kit';
import { useUsage } from './usage';
import { GROUPS, toolAt, TOOLS } from './tools';
import type { SurfaceProps } from '@/contracts/module';
import type { PageProps } from './kit';

/** The word mark in slanted heavy letters. */
const Logo = ({ height = 24, color = '#fff' }: { height?: number; color?: string }): React.JSX.Element => (
  <svg height={height} viewBox='0 0 132 30' role='img' aria-label='cPanel' fill={color}>
    <text
      x='0'
      y='25'
      textLength='130'
      lengthAdjust='spacingAndGlyphs'
      fontFamily='Montserrat, Poppins, "Open Sans", sans-serif'
      fontSize='31'
      fontWeight='800'
      fontStyle='italic'
    >
      cPanel
    </text>
  </svg>
);

function Login({ server, webmail }: { server: string; webmail?: boolean }): React.JSX.Element {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const enter = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    const account = accounts().find((a) => a.server === server && a.username === name.trim().toLowerCase());
    const right = account && (await hashPassword(password, account.id)) === account.passwordHash;
    setBusy(false);
    if (!account || !right) return setError('The login is invalid.');
    if (stageOf(account) === 'suspended' || stageOf(account) === 'expired')
      return setError('This account is suspended. Please contact your hosting provider.');
    editAccount(account.id, (a) => void (a.lastLogin = { at: clock.now() }));
    hosted.set((s) => void (s.session = account.id));
  };
  return (
    <div className='grid min-h-full place-items-start justify-items-center bg-white px-4 pt-[12vh] pb-10 text-[#293a4a]'>
      <form
        className='w-full max-w-[340px]'
        onSubmit={(event) => {
          event.preventDefault();
          void enter();
        }}
      >
        <div className='mb-7 flex justify-center'>
          <Logo height={44} color='#ff6c2c' />
        </div>
        {error && (
          <div className='mb-4'>
            <Alert kind='error'>{error}</Alert>
          </div>
        )}
        <label className='mb-4 block text-sm'>
          <span className='mb-1.5 block'>{webmail ? 'Email Address' : 'Username'}</span>
          <Input
            value={name}
            autoCapitalize='off'
            autoCorrect='off'
            spellCheck={false}
            autoComplete='off'
            placeholder={webmail ? 'Enter your email address.' : 'Enter your username.'}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className='mb-2 block text-sm'>
          <span className='mb-1.5 block'>Password</span>
          <Input
            type='password'
            value={password}
            autoComplete='off'
            placeholder='Enter your account password.'
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <p className='mb-5 text-xs leading-5 text-[#667085]'>
          Simulated sign-in. Don&apos;t use a real password. The one for this server is in the welcome email.
        </p>
        <Button type='submit' className='w-full' busy={busy} disabled={!name.trim() || !password}>
          Log in
        </Button>
        <button
          type='button'
          className={cn(link, 'mt-5 block w-full text-center text-sm')}
          onClick={() => openUrl(`${PANEL}/ProductList/HostingSubscriptions`)}
        >
          Open it from your Namecheap account
        </button>
      </form>
    </div>
  );
}

function Tools({ account, open }: Omit<PageProps, 'query'>): React.JSX.Element {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const now = useNow(5000);
  const plan = planOf(account.plan);
  const { disk, files } = useUsage(account.volume);
  const secure = certificateOf(account, account.domain, now).kind === 'valid';
  const row = 'border-t border-[#dfe3ec] px-5 py-3.5 first:border-0';
  const name = 'text-[13px] font-semibold text-[#556074]';
  const limits: [string, string, number | null][] = [
    [
      'Disk Usage',
      `${bytes(disk)} / ${plan.diskGb ? `${plan.diskGb} GB` : '∞'}`,
      plan.diskGb ? disk / (plan.diskGb * 1e9) : null
    ],
    [
      'File Usage',
      `${files.toLocaleString('en-US')} / ${plan.inodes.toLocaleString('en-US')}`,
      files / plan.inodes
    ],
    [
      'Addon Domains',
      `${account.domains.filter((d) => d.kind === 'addon').length} / ${plan.websites ? plan.websites - 1 : '∞'}`,
      plan.websites ? account.domains.filter((d) => d.kind === 'addon').length / (plan.websites - 1) : null
    ],
    ['Subdomains', `${account.domains.filter((d) => d.kind === 'sub').length} / ∞`, null]
  ];
  return (
    <div className='mx-auto grid max-w-[1280px] gap-5 @4xl:grid-cols-[minmax(0,1fr)_300px]'>
      <div className='min-w-0'>
        <h1 className='mb-6 text-[32px] leading-10 font-light'>Tools</h1>
        <div className='grid gap-4'>
          {GROUPS.map(({ name: title, icon: Icon, tools }) => {
            const shut = closed.has(title);
            return (
              <section key={title} className={card}>
                <button
                  type='button'
                  aria-expanded={!shut}
                  className={cn(
                    ring,
                    'flex w-full items-center gap-4 border-b border-[#e3e7ef] px-4 py-4 text-left'
                  )}
                  onClick={() => {
                    const next = new Set(closed);
                    if (shut) next.delete(title);
                    else next.add(title);
                    setClosed(next);
                  }}
                >
                  <Icon size={27} strokeWidth={1.3} fill='#ff6c2c' className='text-black' />
                  <span className='flex-1 text-[15px]'>{title}</span>
                  {shut ? (
                    <ChevronDown size={18} className='text-[#8d95a7]' />
                  ) : (
                    <ChevronUp size={18} className='text-[#8d95a7]' />
                  )}
                </button>
                {!shut && (
                  <div className='grid gap-x-3 px-3 py-3 @lg:grid-cols-2 @3xl:grid-cols-3'>
                    {tools.map((tool) => (
                      <button
                        key={tool.at}
                        type='button'
                        onClick={() => open(`${tool.at}/index.html`)}
                        className={cn(
                          ring,
                          'flex min-h-[58px] items-center gap-3.5 rounded px-1.5 text-left text-[15px] text-[#2c56a3] hover:underline'
                        )}
                      >
                        <ToolIcon icon={tool.icon} badge={tool.badge} /> {tool.name}
                      </button>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>
      <div className='grid content-start gap-5 @4xl:pt-16'>
        <section className={card}>
          <h2 className='px-5 pt-5 pb-1 text-[15px] font-semibold'>General Information</h2>
          <div className={row}>
            <p className={name}>Current User</p>
            <p className='mt-1 select-text'>{account.username}</p>
          </div>
          <div className={row}>
            <p className={name}>Primary Domain</p>
            <button
              type='button'
              className={cn(link, 'mt-1.5 flex items-center gap-1.5 break-all')}
              onClick={() => openUrl(`https://${account.domain}/`)}
            >
              {secure ? (
                <Lock size={14} className='text-[#138a50]' />
              ) : (
                <LockOpen size={14} className='text-[#a56a00]' />
              )}
              {account.domain}
            </button>
            <Button
              look='plain'
              className='mt-3 w-full'
              onClick={() => open('security/tls_status/index.html')}
            >
              SSL/TLS Status
            </Button>
          </div>
          {[
            ['Shared IP Address', account.ip],
            ['Home Directory', `/home/${account.username}`],
            ['Server Name', account.server],
            ['Theme', 'jupiter']
          ].map(([label, value]) => (
            <div key={label} className={row}>
              <p className={name}>{label}</p>
              <p className='mt-1 break-all select-text'>{value}</p>
            </div>
          ))}
        </section>
        <section className={card}>
          <h2 className='px-5 pt-5 pb-1 text-[15px] font-semibold'>Statistics</h2>
          {limits.map(([label, value, part]) => (
            <div key={label} className={row}>
              <p className={name}>{label}</p>
              <p className='mt-1'>{value}</p>
              {part !== null && (
                <span className='mt-2 block h-1.5 overflow-hidden rounded-full bg-[#e3e7ef]'>
                  <span
                    className={cn('block h-full rounded-full', part > 0.9 ? 'bg-[#c4342c]' : 'bg-[#138a50]')}
                    style={{ width: `${Math.min(100, Math.max(0.5, part * 100))}%` }}
                  />
                </span>
              )}
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}

function SearchTools({ open }: Pick<PageProps, 'open'>): React.JSX.Element {
  const [text, setText] = useState('');
  const found = text.trim()
    ? TOOLS.filter(({ name }) => name.toLowerCase().includes(text.trim().toLowerCase()))
    : [];
  const enter = (at: string): void => {
    setText('');
    open(`${at}/index.html`);
  };
  return (
    <form
      role='search'
      className='relative min-w-0 flex-1 @3xl:max-w-sm'
      onSubmit={(event) => {
        event.preventDefault();
        if (found[0]) enter(found[0].at);
      }}
    >
      <input
        value={text}
        aria-label='Search Tools'
        placeholder='Search Tools (/)'
        onChange={(e) => setText(e.target.value)}
        className={cn(
          ring,
          'h-10 w-full rounded-[4px] border border-[#202654] pr-9 pl-3 text-base @md:text-[15px]'
        )}
      />
      <Search size={18} className='pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2' />
      {text.trim() && (
        <ul className='absolute top-11 right-0 left-0 z-20 rounded-[4px] border border-[#c8ccd8] bg-white py-1 shadow-lg'>
          {found.map((tool) => (
            <li key={tool.at}>
              <button
                type='button'
                className='w-full px-3 py-2.5 text-left text-sm hover:bg-[#eef2fa]'
                onClick={() => enter(tool.at)}
              >
                {tool.name}
              </button>
            </li>
          ))}
          {!found.length && (
            <li className='px-3 py-2.5 text-sm text-[#667085]'>No tools match your search.</li>
          )}
        </ul>
      )}
    </form>
  );
}

export default function Cpanel({ path, host, navigate }: SurfaceProps): React.JSX.Element {
  const server = host.replace(/:\d+$/, '');
  const { account } = hosted.use((s) => ({ account: s.session ? s.accounts[s.session] : undefined }));
  const [menu, setMenu] = useState(false);
  const { segments, query } = readRoute(path);
  const inside = segments
    .slice(2)
    .join('/')
    .replace(/\/?index\.html$/, '');
  const at = inside === 'index.html' ? '' : inside;
  const mine = account && account.server === server && !account.closedAt ? account : undefined;
  const open = (to: string): void => {
    setMenu(false);
    if (/^https?:/.test(to)) openUrl(to);
    else navigate(`/frontend/jupiter/${to}`);
  };
  const tool = toolAt(at);
  useEffect(() => {
    if (mine && !path.startsWith('/frontend/')) navigate('/frontend/jupiter/index.html', { replace: true });
  }, [mine, path, navigate]);

  if (!mine)
    return (
      <div
        data-page-title='cPanel Login'
        className='@container h-full overflow-y-auto bg-white font-[Open_Sans,system-ui,sans-serif]'
      >
        <Login server={server} />
      </div>
    );
  const stage = stageOf(mine);
  const Tool = tool?.page;
  const item = 'flex w-full items-center gap-3 px-4 py-3 text-left text-[15px] text-white hover:bg-white/10';
  // The File Manager is a window of its own without the frame around it.
  const bare = tool?.at === 'filemanager';
  return (
    <div
      data-page-title={`cPanel - ${tool?.name ?? 'Tools'}`}
      className='@container flex h-full flex-col bg-[#f9f9fb] font-[Open_Sans,system-ui,sans-serif] text-[15px] text-[#293a4a]'
    >
      {bare ? null : (
        <header className='z-10 flex h-14 shrink-0 items-center gap-2 bg-white px-3 shadow-[0_1px_4px_rgba(32,38,84,0.2)]'>
          <button
            type='button'
            aria-label='Menu'
            aria-expanded={menu}
            className={cn(ring, 'rounded p-2 @3xl:hidden')}
            onClick={() => setMenu(!menu)}
          >
            <MenuIcon size={22} />
          </button>
          <span className='hidden flex-1 @3xl:block' />
          <SearchTools open={open} />
          <button
            type='button'
            aria-label='Errors'
            title='Errors'
            className={cn(
              ring,
              'grid size-9 shrink-0 place-items-center rounded-full border border-[#202654]'
            )}
            onClick={() => open('errors/index.html')}
          >
            <Bell size={17} />
          </button>
          <button
            type='button'
            aria-label='Log out'
            title={`Log out ${mine.username}`}
            className={cn(
              ring,
              'grid size-9 shrink-0 place-items-center rounded-full border border-[#202654]'
            )}
            onClick={() => {
              hosted.set((s) => void (s.session = null));
              navigate('/');
            }}
          >
            <LogOut size={16} />
          </button>
        </header>
      )}
      <div className='flex min-h-0 flex-1'>
        {!bare && (
          <nav
            aria-label='cPanel'
            className={cn('w-[210px] shrink-0 overflow-y-auto py-5', menu ? 'block' : 'hidden @3xl:block')}
            style={{ background: NAVY }}
          >
            <button
              type='button'
              aria-label='cPanel'
              className={cn(ring, 'mb-5 px-4')}
              onClick={() => open('index.html')}
            >
              <Logo height={26} />
            </button>
            <button type='button' className={item} onClick={() => open('index.html')}>
              <Wrench size={19} strokeWidth={1.4} /> Tools
            </button>
            {TOOLS.filter(({ at: a }) => a === 'filemanager' || a === 'domains').map((t) => (
              <button key={t.at} type='button' className={item} onClick={() => open(`${t.at}/index.html`)}>
                <t.icon size={19} strokeWidth={1.4} /> {t.name}
              </button>
            ))}
            <button
              type='button'
              className={item}
              onClick={() => open(`${PANEL}/ProductList/HostingSubscriptions`)}
            >
              <Settings size={19} strokeWidth={1.4} /> Namecheap account
            </button>
            <p className='mt-6 flex items-center gap-2 px-4 text-xs text-white/60'>
              <UserRound size={14} /> {mine.username}
            </p>
          </nav>
        )}
        <main className={cn('min-w-0 flex-1', bare ? '' : 'overflow-y-auto px-3.5 py-6 @3xl:px-8')}>
          {stage === 'suspended' || stage === 'expired' ? (
            <Alert kind='error'>
              This account is {stage}. {mine.suspended?.reason ?? 'Renew the hosting to go on.'}
            </Alert>
          ) : Tool ? (
            <Suspense
              fallback={
                <div className='grid h-40 place-items-center'>
                  <Spinner size={26} />
                </div>
              }
            >
              <Tool account={mine} query={query} open={open} />
            </Suspense>
          ) : (
            <Tools account={mine} open={open} />
          )}
        </main>
      </div>
    </div>
  );
}
