import { useEffect, useState } from 'react';
import cn from 'clsx';
import {
  Activity,
  BookOpen,
  ChartNoAxesColumn,
  ChevronsUpDown,
  CreditCard,
  FolderKanban,
  Gauge,
  House,
  KeyRound,
  Menu as MenuIcon,
  ScrollText,
  Settings2,
  SquareTerminal
} from 'lucide-react';
import { openApp, openUrl, os } from '@/os/api';
import { signOut, useAccount } from '@/world/accounts';
import { Avatar } from '@/ui/avatar';
import { fullDate } from '@/ui/format';
import { LivePage } from '@/ui/live-page';
import { openOrg, useOrg, VENDORS } from '../../engine/dev/orgs';
import { ClaudeMark, GeminiMark, OpenAiMark } from '../marks';
import { IconButton, Main, Outline, RING, TextLink } from '../chat/kit';
import { LoginForm } from '../login-form';
import { StatusBoard } from '../status/board';
import { Billing } from './billing';
import { Home } from './home';
import { Keys } from './keys';
import { ConsoleMenu, Context, PageBody, useTheme } from './kit';
import { Limits } from './limits';
import { Logs } from './logs';
import { Playground } from './playground';
import { Projects } from './projects';
import { Settings } from './settings';
import { Usage } from './usage';
import { DOCS, GROUPS, HELP, NAMES, pageOf, pathTo, STATUS } from './vendor';
import type { LucideIcon } from 'lucide-react';
import type { SurfaceProps } from '@/contracts/module';
import type { SimAccount } from '@/contracts/identity';
import type { Vendor } from '../../engine/dev/orgs';
import type { ConsoleContext } from './kit';
import type { Page } from './vendor';

const ICONS: Record<Page, LucideIcon> = {
  home: House,
  playground: SquareTerminal,
  logs: ScrollText,
  keys: KeyRound,
  projects: FolderKanban,
  usage: ChartNoAxesColumn,
  billing: CreditCard,
  limits: Gauge,
  settings: Settings2,
  status: Activity
};
const LEGAL: Record<Vendor, [string, string]> = {
  anthropic: ['https://www.anthropic.com/legal/commercial-terms', 'https://www.anthropic.com/legal/privacy'],
  openai: ['https://openai.com/policies/services-agreement', 'https://openai.com/policies/privacy-policy'],
  google: ['https://ai.google.dev/gemini-api/terms', 'https://policies.google.com/privacy']
};

const Wordmark = ({ vendor }: { vendor: Vendor }): React.JSX.Element =>
  vendor === 'anthropic' ? (
    <span className="font-['ai-serif',Georgia,serif] text-[19px] leading-7 font-medium tracking-[-0.01em]">
      Claude Console
    </span>
  ) : (
    <span className='inline-flex items-center gap-2 text-[16px] leading-7 font-semibold'>
      {vendor === 'openai' ? <OpenAiMark size={20} /> : <GeminiMark size={19} />}
      {vendor === 'openai' ? 'OpenAI Platform' : 'Google AI Studio'}
    </span>
  );

function Side({
  vendor,
  page,
  context
}: {
  vendor: Vendor;
  page: Page;
  context: ConsoleContext;
}): React.JSX.Element {
  const { account, org, info, go } = context;
  return (
    <div className='flex h-full flex-col bg-(--side) p-3'>
      <div className='px-2 pt-1 pb-3'>
        <Wordmark vendor={vendor} />
      </div>
      <nav aria-label={info.name} className='thin-scrollbar min-h-0 flex-1 overflow-y-auto'>
        {GROUPS[vendor].map(([title, pages]) => (
          <div key={title} className='mb-3'>
            {title && <h2 className='px-2 pt-1 pb-1 text-[13px] text-(--faint)'>{title}</h2>}
            {pages.map((entry) => {
              const Icon = ICONS[entry];
              return (
                <button
                  key={entry}
                  type='button'
                  aria-current={entry === page ? 'page' : undefined}
                  onClick={() => go(entry)}
                  className={cn(
                    'flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 text-left text-[14px]',
                    RING,
                    entry === page
                      ? 'bg-(--select) font-medium'
                      : 'text-(--soft) hover:bg-(--hover) hover:text-(--ink)'
                  )}
                >
                  <Icon size={17} strokeWidth={1.6} /> {NAMES[vendor][entry]}
                </button>
              );
            })}
          </div>
        ))}
        <button
          type='button'
          onClick={() => openUrl(DOCS[vendor].home)}
          className={cn(
            'flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 text-left text-(--soft) hover:bg-(--hover) hover:text-(--ink)',
            RING
          )}
        >
          <BookOpen size={17} strokeWidth={1.6} /> Documentation
        </button>
      </nav>
      <ConsoleMenu
        label='Account'
        side='top'
        trigger={
          <button
            type='button'
            className={cn(
              'flex w-full cursor-pointer items-center gap-2.5 rounded-lg p-2 text-left hover:bg-(--hover)',
              RING
            )}
          >
            <Avatar name={account.displayName} src={account.avatarUrl} size={32} />
            <span className='min-w-0 flex-1'>
              <span className='block truncate text-[14px] font-medium'>{org.name}</span>
              <span className='block truncate text-xs text-(--soft)'>{account.email}</span>
            </span>
            <ChevronsUpDown size={15} className='text-(--faint)' />
          </button>
        }
        items={[
          { label: 'Organization settings', onSelect: () => go('settings') },
          { label: 'Billing', onSelect: () => go('billing') },
          'divider',
          { label: 'Developer docs', onSelect: () => openUrl(DOCS[vendor].home) },
          {
            label: 'Service status',
            onSelect: () => (vendor === 'google' ? go('status') : openUrl(STATUS[vendor]))
          },
          { label: 'Terms & policies', onSelect: () => openUrl(LEGAL[vendor][0]) },
          {
            label: 'Help',
            onSelect: () => openApp('gmail', `/compose?to=${encodeURIComponent(HELP[vendor])}`)
          },
          'divider',
          { label: 'Log out', onSelect: () => signOut(info.service) }
        ]}
      />
    </div>
  );
}

const button = `flex h-11 w-full cursor-pointer items-center justify-center gap-2.5 rounded-lg text-[15px] font-medium disabled:cursor-default disabled:opacity-50 ${RING}`;
function Login({ vendor }: { vendor: Vendor }): React.JSX.Element {
  const { service, name } = VENDORS[vendor];
  const [terms, privacy] = LEGAL[vendor];
  return (
    <div className='thin-scrollbar h-full overflow-y-auto bg-(--page)'>
      <div className='mx-auto grid min-h-full max-w-[400px] content-center gap-6 px-5 py-12 text-center'>
        <div className='grid justify-items-center gap-4'>
          {vendor === 'anthropic' ? (
            <ClaudeMark size={38} />
          ) : vendor === 'openai' ? (
            <OpenAiMark size={38} />
          ) : (
            <GeminiMark size={38} />
          )}
          <h1
            className={
              vendor === 'anthropic'
                ? "font-['ai-serif',Georgia,serif] text-[34px] leading-10 tracking-[-0.02em]"
                : 'text-[28px] leading-9 font-semibold'
            }
          >
            {vendor === 'anthropic'
              ? 'Build on the Claude Platform'
              : vendor === 'openai'
                ? 'Welcome back'
                : 'Google AI Studio'}
          </h1>
          <p className='text-[15px] text-(--soft)'>
            {vendor === 'anthropic'
              ? 'Sign in or create a developer account'
              : vendor === 'openai'
                ? 'Log in to the OpenAI Platform with your ChatGPT account'
                : 'The fastest way to start building with Gemini'}
          </p>
        </div>
        <LoginForm
          service={service}
          appName={name}
          googleOnly={vendor === 'google'}
          onDone={() => openOrg(vendor)}
          look={{
            google: `${button} border border-(--box-line) bg-(--box) hover:bg-(--hover)`,
            button: `${button} bg-(--button) text-(--button-ink) hover:opacity-90`,
            input:
              'h-11 w-full rounded-lg border border-(--box-line) bg-(--box) px-4 text-[15px] outline-none placeholder:text-(--faint) focus:border-(--link)',
            quiet: 'text-(--soft)'
          }}
        />
        <p className='text-xs leading-5 text-(--faint)'>
          By continuing, you agree to the <TextLink onClick={() => openUrl(terms)}>Terms</TextLink> and{' '}
          <TextLink onClick={() => openUrl(privacy)}>Privacy Policy</TextLink>.
        </p>
      </div>
    </div>
  );
}

function Blocked({ vendor, account }: { vendor: Vendor; account: SimAccount }): React.JSX.Element {
  const { restriction } = account;
  const contact = HELP[vendor];
  return (
    <div className='grid h-full place-items-center bg-(--page) p-6'>
      <div className='grid max-w-md justify-items-center gap-4 text-center'>
        <h1 className='text-2xl leading-8 font-semibold'>
          {restriction?.until ? 'This organization is suspended' : 'This organization has been disabled'}
        </h1>
        <p className='text-[15px] leading-6 text-(--soft)'>{restriction?.reason}</p>
        {restriction?.until && <p>You can use it again on {fullDate(restriction.until)}.</p>}
        <div className='flex gap-2'>
          <Main
            onClick={() =>
              openApp(
                'gmail',
                `/compose?to=${encodeURIComponent(contact)}&subject=${encodeURIComponent(`Appeal: ${VENDORS[vendor].name} account ${account.email ?? ''}`)}`
              )
            }
          >
            Appeal
          </Main>
          <Outline onClick={() => signOut(VENDORS[vendor].service)}>Log out</Outline>
        </div>
      </div>
    </div>
  );
}

/** The documentation lives on the same host as the console, and that is the real one. */
function docsAt(vendor: Vendor, path: string): string | null {
  if (!path.startsWith('/docs')) return null;
  return vendor === 'anthropic' ? `https://platform.claude.com${path}` : DOCS[vendor].home;
}

export function Console(props: SurfaceProps & { vendor: Vendor }): React.JSX.Element {
  const dark = os.use((s) => s.theme === 'dark');
  const docs = docsAt(props.vendor, props.path);
  if (docs) return <LivePage url={docs} theme={dark ? 'dark' : 'light'} className='h-full' />;
  return <Dashboard {...props} />;
}

function Dashboard({ vendor, path, navigate }: SurfaceProps & { vendor: Vendor }): React.JSX.Element {
  const theme = useTheme(vendor);
  const info = VENDORS[vendor];
  const account = useAccount(info.service);
  const org = useOrg(vendor);
  const page = pageOf(vendor, path || '/');
  const [drawer, setDrawer] = useState(false);
  const accountId = account?.id;
  useEffect(() => {
    if (accountId) openOrg(vendor);
  }, [vendor, accountId]);
  const go = (to: Page): void => {
    setDrawer(false);
    navigate(pathTo(vendor, to));
  };
  const context = account && org ? { vendor, info, org, account, go } : null;
  const Screen = {
    home: Home,
    playground: Playground,
    keys: Keys,
    projects: Projects,
    logs: Logs,
    usage: Usage,
    billing: Billing,
    limits: Limits,
    settings: Settings,
    status: GoogleStatus
  }[page];
  return (
    <div className='@container/app h-full'>
      <div className={cn(theme, 'relative flex h-full overflow-hidden bg-(--page) text-[14px] leading-5')}>
        {page === 'status' && !context ? (
          <div className='thin-scrollbar flex-1 overflow-y-auto px-4 py-8'>
            <div className='mx-auto max-w-[860px]'>
              <h1 className='mb-5 text-[22px] font-medium'>Google AI Studio and Gemini API status</h1>
              <StatusBoard host='aistudio.google.com/status' />
            </div>
          </div>
        ) : account?.restriction ? (
          <div className='flex-1'>
            <Blocked vendor={vendor} account={account} />
          </div>
        ) : !context ? (
          <div className='flex-1'>{!account && <Login vendor={vendor} />}</div>
        ) : (
          <Context value={context}>
            <aside className='hidden w-64 shrink-0 border-r border-(--line) @3xl/app:block'>
              <Side vendor={vendor} page={page} context={context} />
            </aside>
            {drawer && (
              <div className='absolute inset-0 z-30 @3xl/app:hidden'>
                <button
                  type='button'
                  aria-label='Close menu'
                  className='absolute inset-0 bg-black/40'
                  onClick={() => setDrawer(false)}
                />
                <div role='dialog' aria-label='Menu' className='absolute inset-y-0 left-0 w-72 shadow-2xl'>
                  <Side vendor={vendor} page={page} context={context} />
                </div>
              </div>
            )}
            <main className='flex min-w-0 flex-1 flex-col'>
              <div className='flex h-13 shrink-0 items-center gap-2 border-b border-(--line) bg-(--side) px-2.5 @3xl/app:hidden'>
                <IconButton label='Open menu' onClick={() => setDrawer(true)}>
                  <MenuIcon size={19} />
                </IconButton>
                <Wordmark vendor={vendor} />
              </div>
              <Screen />
            </main>
          </Context>
        )}
      </div>
    </div>
  );
}

const GoogleStatus = (): React.JSX.Element => (
  <PageBody title='Status'>
    <StatusBoard host='aistudio.google.com/status' />
  </PageBody>
);
