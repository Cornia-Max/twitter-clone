import { useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  EllipsisVertical,
  LogOut,
  Maximize2,
  Menu as MenuIcon,
  Minimize2,
  Minus,
  Grip,
  Paperclip,
  Pencil,
  Search,
  SendHorizontal,
  Settings,
  SlidersHorizontal,
  Triangle,
  UserRoundPlus,
  WalletMinimal,
  X
} from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { getApp, isInstalled, onBack, openApp, openUrl } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import { Dialog } from '@/ui/dialog';
import { useSize } from '@/ui/gestures';
import { Menu } from '@/ui/menu';
import { Popover } from '@/ui/popover';
import { switchAccount } from '@/world/accounts';
import { roleOf } from '@/world/inname';
import { signOutOfGoogle } from '../account/engine';
import { parseAddresses } from '../engine/addresses';
import { attach, clearEmptyDrafts, createDraft, driveLink, getMail, saveDraft } from '../engine/compose';
import { gmail, useGoogle, useGoogleAccounts } from '../engine/state';
import { Composer } from './composer';
import { Mailbox } from './mailbox';
import { Nav } from './nav';
import { AdvancedSearch, FilterChips, rememberSearch, SearchPage, Suggestions } from './search';
import { SettingsPages } from './settings';
import {
  boxOf,
  closeSnack,
  HOVER,
  IconButton,
  INK,
  LINE,
  LINK,
  MENU,
  MENU_ITEM,
  parseRoute,
  Pill,
  QUIET,
  searchPath,
  snack,
  Snackbar,
  snacks,
  useMailSource
} from './shared';
import { useDraft } from './use-draft';
import { ThreadView } from './thread-view';
import type { SurfaceProps } from '@/contracts/module';
import type { SimAccount } from '@/contracts/identity';
import type { Id } from '@/contracts/common';
import type { ComposerHandle } from './composer';
import type { Thread } from '../engine/threads';

/** Wide enough for Gmail's web layout: a tablet, the unfolded phone or a browser window. */
const WIDE = 840;
const GOOGLE_APPS = [
  'google',
  'gmail',
  'drive',
  'chrome',
  'play',
  'maps',
  'photos',
  'calendar',
  'contacts',
  'notes',
  'wallet'
];

function SignedOut({ accounts }: { accounts: number }): React.JSX.Element {
  const go = (path: string): void =>
    openApp('google', `${path}?continue=${encodeURIComponent('app://gmail/')}`);
  return (
    <div
      className={cn(
        'flex h-full flex-col items-center justify-center bg-white p-8 text-center font-google dark:bg-[#131314]',
        INK
      )}
    >
      <BrandLogo brand='gmail' size={72} />
      <h1 className='mt-8 text-[28px] leading-9'>Welcome to Gmail</h1>
      <p className={cn('mt-3 max-w-xs text-[16px] leading-6', QUIET)}>
        {accounts ? 'Sign in to read your mail.' : 'You need a Google Account to send and receive mail.'}
      </p>
      <div className='mt-10 flex flex-col gap-3'>
        <Pill primary className='px-8!' onClick={() => go(accounts ? '/chooser' : '/signup')}>
          {accounts ? 'Choose an account' : 'Create account'}
        </Pill>
        {!accounts && <Pill onClick={() => go('/signin')}>Sign in</Pill>}
      </div>
    </div>
  );
}

function AccountPanel({
  account,
  accounts,
  close
}: {
  account: SimAccount;
  accounts: SimAccount[];
  close: () => void;
}): React.JSX.Element {
  const row = cn('flex min-h-14 w-full items-center gap-4 px-5 text-left text-[14px]', HOVER);
  const others = accounts.filter(({ id }) => id !== account.id);
  const role = roleOf(account);
  return (
    <div className={cn('font-google', INK)}>
      <div className='relative px-4 pt-4 pb-5 text-center'>
        <p className='truncate px-10 text-[14px] font-medium'>{account.email}</p>
        {role && <p className={cn('truncate px-10 text-[12px] leading-4', QUIET)}>Managed by {role.domain}</p>}
        <span className='absolute top-2 right-2'>
          <IconButton label='Close' onClick={close}>
            <X size={20} />
          </IconButton>
        </span>
        <Avatar name={account.displayName} src={account.avatarUrl} size={72} className='mx-auto mt-5' />
        <p className='mt-3 text-[22px]'>Hi, {account.displayName.split(' ')[0]}!</p>
        <button
          type='button'
          className={cn(
            'mt-4 h-10 rounded-full border border-[#747775] px-6 text-[14px] font-medium dark:border-[#8e918f]',
            LINK,
            HOVER
          )}
          onClick={() => {
            close();
            openApp('google', '/');
          }}
        >
          Manage your Google Account
        </button>
      </div>
      <div className='mx-2 mb-2 overflow-hidden rounded-[24px] bg-white dark:bg-[#131314]'>
        {others.map((other) => (
          <button
            key={other.id}
            type='button'
            className={row}
            onClick={() => {
              close();
              if (gmailSignedOut(other))
                openApp('google', `/chooser?continue=${encodeURIComponent('app://gmail/')}`);
              else switchAccount(other.id);
            }}
          >
            <Avatar name={other.displayName} src={other.avatarUrl} size={32} />
            <span className='min-w-0'>
              <span className='block truncate font-medium'>{other.displayName}</span>
              <span className={cn('block truncate text-[12px]', QUIET)}>{other.email}</span>
            </span>
          </button>
        ))}
        <button
          type='button'
          className={row}
          onClick={() => (
            close(),
            openApp('google', `/signin?continue=${encodeURIComponent('app://gmail/')}`)
          )}
        >
          <UserRoundPlus size={20} className='mx-1.5' aria-hidden /> Add another account
        </button>
        <button type='button' className={row} onClick={() => (close(), signOutOfGoogle(account.id))}>
          <LogOut size={20} className='mx-1.5' aria-hidden /> Sign out
        </button>
      </div>
    </div>
  );
}
const gmailSignedOut = (account: SimAccount): boolean =>
  !!account.restriction && account.restriction.kind !== 'limited';

/** A compose window of the wide layout, bottom right: normal, minimised to its title bar, or large. */
function ComposeWindow({
  draftId,
  close,
  reopen,
  view
}: {
  draftId: Id;
  close: () => void;
  reopen: (id: Id) => void;
  view: (threadId: Id) => void;
}): React.JSX.Element | null {
  const [size, setSize] = useState<'normal' | 'small' | 'large'>('normal');
  const composer = useRef<ComposerHandle>(null);
  const draft = useDraft(draftId);
  if (!draft || draft.folder !== 'drafts') return null;
  const title = (
    <div
      className='flex h-10 shrink-0 cursor-pointer items-center rounded-t-lg bg-[#f2f6fc] pr-1 pl-4 dark:bg-[#404447]'
      onClick={() => size === 'small' && setSize('normal')}
    >
      <span className='min-w-0 flex-1 truncate text-[14px] font-medium'>
        {draft.subject || 'New Message'}
      </span>
      <IconButton
        label={size === 'small' ? 'Restore' : 'Minimize'}
        size={28}
        onClick={(event) => (event.stopPropagation(), setSize(size === 'small' ? 'normal' : 'small'))}
      >
        <Minus size={16} />
      </IconButton>
      <IconButton
        label={size === 'large' ? 'Exit full screen' : 'Full screen'}
        size={28}
        onClick={(event) => (event.stopPropagation(), setSize(size === 'large' ? 'normal' : 'large'))}
      >
        {size === 'large' ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
      </IconButton>
      <IconButton
        label='Save & close'
        size={28}
        onClick={(event) => {
          event.stopPropagation();
          composer.current?.leave();
          close();
        }}
      >
        <X size={16} />
      </IconButton>
    </div>
  );
  return (
    <>
      {size === 'large' && (
        <div
          className='pointer-events-auto absolute inset-0 z-20 bg-black/50'
          onClick={() => setSize('normal')}
        />
      )}
      <section
        aria-label={draft.subject || 'New Message'}
        className={cn(
          'pointer-events-auto flex flex-col rounded-t-lg bg-white shadow-[0_8px_10px_1px_rgb(0_0_0/0.14),0_3px_14px_2px_rgb(0_0_0/0.12),0_5px_5px_-3px_rgb(0_0_0/0.2)] dark:bg-[#1e1f20]',
          INK,
          size === 'normal' && 'h-[min(540px,calc(100cqh-90px))] w-[500px] max-w-[60cqw]',
          size === 'small' && 'h-10 w-64 [&>*:not(:first-child)]:hidden',
          size === 'large' && 'absolute inset-x-[10%] top-10 bottom-10 z-30 rounded-b-lg'
        )}
      >
        {title}
        <Composer
          key={draftId}
          ref={composer}
          variant='window'
          draftId={draftId}
          onClose={close}
          reopen={reopen}
          view={view}
        />
      </section>
    </>
  );
}

/** Full-screen compose on the phone. */
function ComposePage({
  draftId,
  back,
  reopen,
  view,
  settings
}: {
  draftId: Id;
  back: () => void;
  reopen: (id: Id) => void;
  view: (threadId: Id) => void;
  settings: () => void;
}): React.JSX.Element {
  const composer = useRef<ComposerHandle>(null);
  const draft = useDraft(draftId);
  const gone = !draft || draft.folder !== 'drafts';
  const leaving = useRef(false);
  const leave = (): void => {
    if (leaving.current) return;
    leaving.current = true;
    composer.current?.leave();
    back();
  };
  const latest = useRef(leave);
  useEffect(() => {
    latest.current = leave;
  });
  // The system's Back saves the draft like the arrow does.
  useEffect(() => onBack(() => (gone ? false : (latest.current(), true))), [gone]);
  return (
    <div className={cn('flex h-full flex-col bg-white dark:bg-[#131314]', INK)}>
      <header className='flex h-14 shrink-0 items-center px-1.5'>
        <IconButton label='Back' onClick={leave} className={INK}>
          <ArrowLeft size={22} />
        </IconButton>
        <h1 className='ml-2 flex-1 text-[20px]'>
          {draft?.draftOf
            ? { reply: 'Reply', replyAll: 'Reply all', forward: 'Forward' }[draft.draftOf.kind]
            : 'Compose'}
        </h1>
        {!gone && (
          <>
            <Menu
              className={MENU}
              itemClassName={MENU_ITEM}
              items={[
                {
                  label: 'Attach file',
                  icon: <Paperclip size={20} />,
                  onSelect: () => composer.current?.attach()
                },
                {
                  label: 'Insert from Drive',
                  icon: <Triangle size={20} />,
                  onSelect: () => composer.current?.attachFromDrive()
                },
                {
                  label: 'Share wallet',
                  icon: <WalletMinimal size={20} />,
                  onSelect: () => composer.current?.shareWallet()
                }
              ]}
              trigger={
                <IconButton label='Attach files'>
                  <Paperclip size={21} />
                </IconButton>
              }
            />
            <IconButton label='Send' className={LINK} onClick={() => composer.current?.send()}>
              <SendHorizontal size={22} />
            </IconButton>
            <Menu
              className={MENU}
              itemClassName={MENU_ITEM}
              items={[
                { label: 'Schedule send', onSelect: () => composer.current?.schedule() },
                { label: 'Save draft', onSelect: leave },
                { label: 'Discard', onSelect: () => composer.current?.discard() },
                { label: 'Settings', onSelect: settings }
              ]}
              trigger={
                <IconButton label='More options'>
                  <EllipsisVertical size={21} />
                </IconButton>
              }
            />
          </>
        )}
      </header>
      {gone ? (
        <div className={cn('grid flex-1 place-items-center p-8 text-center text-[14px]', QUIET)}>
          This draft was sent or deleted.
        </div>
      ) : (
        <Composer
          key={draftId}
          ref={composer}
          variant='page'
          draftId={draftId}
          onClose={() => ((leaving.current = true), back())}
          reopen={reopen}
          view={view}
        />
      )}
    </div>
  );
}

/** Turns /compose?to=&cc=&bcc=&subject=&body=&attach= into a draft. */
function draftFrom(params: URLSearchParams, account: SimAccount): Id | null {
  const known = params.get('draft');
  if (known) return known;
  const people = (key: string): ReturnType<typeof parseAddresses>['valid'] =>
    parseAddresses(params.getAll(key).join(',')).valid;
  const draft = createDraft(
    {
      to: people('to'),
      cc: people('cc'),
      bcc: people('bcc'),
      subject: params.get('subject') ?? params.get('su') ?? '',
      text: params.get('body') ?? undefined
    },
    account
  );
  if (!draft) return null;
  const files = params
    .getAll('attach')
    .flatMap((list) => list.split(/,(?=vfs:|https?:|data:)/))
    .filter(Boolean);
  if (files.length)
    void attach(files.map((url) => ({ url }))).then(({ attachments, shared, problem }) => {
      if (shared.length)
        saveDraft(draft.id, { html: `${getMail(draft.id)?.html ?? ''}${shared.map(driveLink).join('')}` });
      if (attachments.length)
        saveDraft(draft.id, { attachments: [...(getMail(draft.id)?.attachments ?? []), ...attachments] });
      if (problem) snack(problem);
    });
  return draft.id;
}

function SignedIn({
  account,
  accounts,
  path,
  navigate,
  back
}: { account: SimAccount; accounts: SimAccount[] } & Pick<
  SurfaceProps,
  'path' | 'navigate' | 'back'
>): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const { width } = useSize(root);
  const wide = width >= WIDE;
  const box = boxOf(account);
  const boxes = accounts.map(boxOf);
  const route = useMemo(() => parseRoute(path), [path]);
  const source = useMailSource();
  const lifted = snacks.use((s) => !!s.now);
  const [drawer, setDrawer] = useState(false);
  const [folded, setFolded] = useState(false);
  const [who, setWho] = useState<Element | null>(null);
  const [windows, setWindows] = useState<Id[]>([]);
  const [listPath, setListPath] = useState('/');
  const [siblings, setSiblings] = useState<Id[]>([]);
  const [field, setField] = useState<HTMLElement | null>(null);
  const [text, setText] = useState('');
  const [advanced, setAdvanced] = useState<Element | null>(null);
  const [filterQuery, setFilterQuery] = useState<string>();
  const searchField = useRef<HTMLFormElement>(null);

  const go = (to: string): void => {
    setDrawer(false);
    navigate(to);
  };
  const place = route.kind === 'list' ? route.path : route.kind === 'search' ? path : null;
  if (place !== null && place !== listPath) setListPath(place);
  const query = route.kind === 'search' ? route.query : '';
  const [shownQuery, setShownQuery] = useState(query);
  if (query !== shownQuery) {
    setShownQuery(query);
    setText(query);
  }

  const openDraft = (id: Id): void => {
    if (wide) setWindows((list) => [...list.filter((other) => other !== id), id].slice(-3));
    else navigate(`/compose?draft=${id}`);
  };
  const compose = (input: Parameters<typeof createDraft>[0] = {}): void => {
    const draft = createDraft(input, account);
    if (draft) openDraft(draft.id);
  };
  const composeTo = (address: string): void => compose({ to: [{ name: '', email: address }] });
  const openThread = (id: Id): void => navigate(`/thread/${id}`);
  const search = (next: string): void => {
    const trimmed = next.trim();
    if (!trimmed) return;
    rememberSearch(trimmed);
    navigate(searchPath(trimmed), { replace: route.kind === 'search' });
  };
  const openFrom = (thread: Thread, list: Id[]): void => {
    setSiblings(list);
    const [draft] = thread.drafts;
    if (!thread.messages.length && draft) openDraft(draft.id);
    else openThread(thread.id);
  };

  // A compose link becomes a draft once; the address then names the draft, so a reload does not start another one.
  const handled = useRef('');
  useEffect(() => {
    // The same link may be followed again later.
    if (path !== handled.current) handled.current = '';
    if (route.kind !== 'compose' || !width) return;
    const known = route.params.get('draft');
    if (handled.current === path || (known && !wide)) return;
    handled.current = path;
    const id = draftFrom(route.params, account);
    if (!id) return;
    if (wide) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- creating the draft is the effect; the window follows from it
      setWindows((list) => [...list.filter((other) => other !== id), id].slice(-3));
      navigate(listPath, { replace: true });
    } else navigate(`/compose?draft=${id}`, { replace: true });
  }, [route, path, width, wide, account, navigate, listPath]);
  useEffect(() => () => closeSnack(), []);
  useEffect(() => {
    if (width && !wide && route.kind !== 'compose') clearEmptyDrafts(account.id);
  }, [route.kind, width, wide, account.id]);
  useEffect(() => {
    if (drawer) return onBack(() => (setDrawer(false), true));
  }, [drawer]);

  const listRoute = route.kind === 'list' ? route : parseRoute(listPath);
  const active = route.kind === 'settings' ? '' : listPath;
  const filterLike = (q: string): void => {
    setFilterQuery(q);
    navigate('/settings/filters');
  };
  const mailbox = (
    view: Parameters<typeof Mailbox>[0]['view'],
    key: string,
    above?: React.ReactNode
  ): React.JSX.Element => (
    <Mailbox
      key={`${account.id}${key}`}
      view={view}
      path={key}
      account={account}
      accounts={accounts}
      box={box}
      boxes={boxes}
      wide={wide}
      go={go}
      open={openFrom}
      above={above}
    />
  );
  const avatarButton = (
    <button
      type='button'
      aria-label={`Google Account: ${account.displayName} (${account.email})`}
      onClick={(event) => setWho(event.currentTarget)}
      className={cn('shrink-0 rounded-full p-1', HOVER)}
    >
      <Avatar name={account.displayName} src={account.avatarUrl} size={32} />
    </button>
  );
  const settings = (
    <SettingsPages
      key={filterQuery}
      page={route.kind === 'settings' ? route.page : ''}
      query={filterQuery}
      account={account}
      accounts={accounts}
      box={box}
      wide={wide}
      go={(to) => (setFilterQuery(undefined), navigate(to))}
      back={back}
    />
  );
  const threadView = (id: Id, position?: React.ReactNode): React.JSX.Element => (
    <ThreadView
      key={id}
      id={id}
      account={account}
      box={box}
      wide={wide}
      back={wide ? () => navigate(listPath) : back}
      position={position}
      compose={openDraft}
      composeTo={composeTo}
      openThread={openThread}
      filterLike={filterLike}
    />
  );

  if (!width) return <div ref={root} className='h-full bg-[#f6f8fc] dark:bg-[#131314]' />;

  if (!wide) {
    let page: React.JSX.Element;
    if (route.kind === 'thread') page = threadView(route.id);
    else if (route.kind === 'compose') {
      const id = route.params.get('draft');
      page = id ? (
        <ComposePage
          key={id}
          draftId={id}
          back={back}
          reopen={openDraft}
          view={openThread}
          settings={() => navigate('/settings')}
        />
      ) : (
        <div className='h-full bg-white dark:bg-[#131314]' />
      );
    } else if (route.kind === 'settings') page = settings;
    else if (route.kind === 'search')
      page = (
        <SearchPage
          query={route.query}
          search={search}
          back={back}
          results={
            route.query
              ? mailbox(
                  { kind: 'search', query: route.query },
                  route.query,
                  <FilterChips query={route.query} search={search} />
                )
              : null
          }
        />
      );
    else
      page = (
        <div className={cn('flex h-full flex-col bg-[#f0f4f9] dark:bg-[#131314]', INK)}>
          <header className='flex shrink-0 items-center gap-1 px-2 pt-2 pb-1'>
            <IconButton
              label='Open navigation drawer'
              size={48}
              onClick={() => setDrawer(true)}
              className={INK}
            >
              <MenuIcon size={24} />
            </IconButton>
            <button
              type='button'
              onClick={() => navigate('/search')}
              className='h-[52px] min-w-0 flex-1 truncate rounded-full bg-white px-5 text-center text-[16px] text-[#444746] dark:bg-[#282a2c] dark:text-[#c4c7c5]'
            >
              Search in mail
            </button>
            {avatarButton}
          </header>
          {mailbox(route.view, route.path)}
          <button
            type='button'
            onClick={() => compose()}
            style={{ bottom: lifted ? 72 : 20 }}
            className='absolute right-4 z-20 flex h-14 transition-[bottom] duration-200 items-center gap-3 rounded-2xl bg-[#c2e7ff] pr-5 pl-4 text-[14px] font-medium text-[#001d35] shadow-[0_4px_8px_3px_rgb(0_0_0/0.15),0_1px_3px_rgb(0_0_0/0.3)] dark:bg-[#004a77] dark:text-[#c2e7ff]'
          >
            <Pencil size={22} aria-hidden /> Compose
          </button>
        </div>
      );
    return (
      <div ref={root} className='relative h-full overflow-hidden font-google'>
        {page}
        <Snackbar wide={false} />
        <Dialog
          open={drawer}
          onClose={() => setDrawer(false)}
          label='Navigation'
          placement='left'
          className='h-full w-[320px] max-w-[85%] rounded-r-[28px] bg-[#f0f4f9] font-google dark:bg-[#1e1f20]'
        >
          <Nav
            account={account}
            accounts={accounts}
            box={box}
            active={active}
            go={go}
            compose={() => compose()}
            wide={false}
          />
        </Dialog>
        <Dialog
          open={!!who}
          onClose={() => setWho(null)}
          label='Google Account'
          placement='top'
          className='w-[380px] rounded-[28px] bg-[#e9eef6] dark:bg-[#282a2c]'
        >
          <AccountPanel account={account} accounts={accounts} close={() => setWho(null)} />
        </Dialog>
      </div>
    );
  }

  /* -------------------------------------------------- wide layout ------------------------------------------------- */
  const at = route.kind === 'thread' ? siblings.indexOf(route.id) : -1;
  const position = at >= 0 && (
    <span className={cn('flex items-center text-[12px]', QUIET)}>
      <span className='mr-2'>
        {at + 1} of {siblings.length}
      </span>
      <IconButton
        label='Newer'
        size={36}
        disabled={at === 0}
        onClick={() => navigate(`/thread/${siblings[at - 1]}`, { replace: true })}
      >
        <ChevronLeft size={20} />
      </IconButton>
      <IconButton
        label='Older'
        size={36}
        disabled={at === siblings.length - 1}
        onClick={() => navigate(`/thread/${siblings[at + 1]}`, { replace: true })}
      >
        <ChevronRight size={20} />
      </IconButton>
    </span>
  );
  const rail = ['calendar', 'notes', 'contacts'].filter(isInstalled);
  const openDrafts = windows.filter((id) => source.items.some((m) => m.id === id && m.folder === 'drafts'));
  return (
    <div
      ref={root}
      tabIndex={-1}
      className={cn(
        '@container relative flex h-full flex-col overflow-hidden bg-[#f6f8fc] font-google outline-none dark:bg-[#1b1b1b]',
        INK
      )}
      onKeyDown={(event) => {
        if (
          event.target instanceof HTMLElement &&
          event.target.closest('input,textarea,select,[contenteditable=true],[role=dialog]')
        )
          return;
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        if (event.key === 'c') {
          event.preventDefault();
          compose();
        } else if (event.key === '/') {
          event.preventDefault();
          searchField.current?.querySelector('input')?.focus();
        }
      }}
    >
      <header className='flex h-16 shrink-0 items-center gap-2 px-3'>
        <IconButton label='Main menu' size={48} onClick={() => setFolded(!folded)}>
          <MenuIcon size={22} />
        </IconButton>
        <button
          type='button'
          onClick={() => go('/')}
          aria-label='Gmail'
          className={cn('mr-2 flex items-center gap-2.5 pr-4 text-[22px]', !folded && 'w-[170px]', QUIET)}
        >
          <BrandLogo brand='gmail' size={30} />
          Gmail
        </button>
        <form
          ref={searchField}
          role='search'
          className='flex h-12 max-w-[720px] min-w-0 flex-1 items-center rounded-full bg-[#eaf1fb] px-1 focus-within:bg-white focus-within:shadow-[0_1px_1px_rgb(65_69_73/0.3),0_1px_3px_1px_rgb(65_69_73/0.15)] dark:bg-[#282a2c] dark:focus-within:bg-[#37393b]'
          onSubmit={(event) => {
            event.preventDefault();
            if (!text.trim()) return searchField.current?.querySelector('input')?.focus();
            (document.activeElement as HTMLElement | null)?.blur();
            setField(null);
            search(text);
          }}
        >
          <IconButton label='Search' type='submit'>
            <Search size={20} />
          </IconButton>
          <input
            value={text}
            autoComplete='off'
            onChange={(event) => (setText(event.target.value), setField(searchField.current))}
            onClick={() => setField(searchField.current)}
            onBlur={() => setField(null)}
            aria-label='Search in mail'
            placeholder='Search in mail'
            className='h-full min-w-0 flex-1 bg-transparent px-2 text-[16px] outline-none placeholder:text-[#444746] dark:placeholder:text-[#c4c7c5]'
          />
          {text && (
            <IconButton
              label='Clear search'
              onClick={() => {
                setText('');
                if (route.kind === 'search') navigate('/');
              }}
            >
              <X size={20} />
            </IconButton>
          )}
          <IconButton label='Show search options' onClick={() => setAdvanced(searchField.current)}>
            <SlidersHorizontal size={19} />
          </IconButton>
        </form>
        <Popover
          open={!!field && !advanced}
          anchor={field}
          onClose={() => setField(null)}
          matchWidth
          gap={2}
          takeFocus={false}
          role='listbox'
          label='Suggestions'
          className='rounded-2xl bg-white py-2 font-google shadow-lg empty:hidden dark:bg-[#282a2c]'
        >
          <Suggestions
            text={text}
            pick={(next) => {
              setField(null);
              (document.activeElement as HTMLElement | null)?.blur();
              search(next);
            }}
          />
        </Popover>
        <Popover
          open={!!advanced}
          anchor={advanced}
          onClose={() => setAdvanced(null)}
          matchWidth
          gap={2}
          label='Search options'
          className='rounded-2xl bg-white font-google shadow-lg dark:bg-[#282a2c]'
        >
          <AdvancedSearch query={text} search={search} filter={filterLike} close={() => setAdvanced(null)} />
        </Popover>
        <div className='ml-auto flex items-center'>
          <IconButton label='Support' onClick={() => openUrl('https://support.google.com/mail')}>
            <CircleHelp size={22} strokeWidth={1.8} />
          </IconButton>
          <IconButton
            label='Settings'
            onClick={() => (setFilterQuery(undefined), navigate('/settings/general'))}
          >
            <Settings size={22} strokeWidth={1.8} />
          </IconButton>
          <Menu
            align='end'
            label='Google apps'
            className='rounded-[28px]! bg-[#e9eef6] p-2! font-google dark:bg-[#282a2c]'
            trigger={
              <IconButton label='Google apps'>
                <Grip size={22} strokeWidth={2.6} />
              </IconButton>
            }
          >
            {(close) => (
              <div className={cn('grid grid-cols-3 rounded-[24px] bg-white p-3 dark:bg-[#1b1b1b]', INK)}>
                {GOOGLE_APPS.filter(isInstalled).map((id) => (
                  <button
                    key={id}
                    type='button'
                    role='menuitem'
                    onClick={() => (close(), openApp(id))}
                    className={cn('flex h-24 w-24 flex-col items-center gap-2 rounded-2xl pt-4', HOVER)}
                  >
                    <BrandLogo brand={getApp(id)!.brand} size={36} />
                    <span className='w-full truncate px-1 text-center text-[13px]'>
                      {id === 'google' ? 'Account' : getApp(id)!.name}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </Menu>
          {avatarButton}
        </div>
        <Popover
          open={!!who}
          anchor={who}
          onClose={() => setWho(null)}
          align='end'
          label='Google Account'
          className='w-[380px] rounded-[28px] bg-[#e9eef6] shadow-xl dark:bg-[#282a2c]'
        >
          <AccountPanel account={account} accounts={accounts} close={() => setWho(null)} />
        </Popover>
      </header>
      <div className='flex min-h-0 flex-1'>
        {!folded && (
          <Nav
            account={account}
            accounts={accounts}
            box={box}
            active={active}
            go={go}
            compose={() => compose()}
            wide
          />
        )}
        <main
          className={cn(
            'mb-4 min-w-0 flex-1 overflow-hidden rounded-2xl bg-white dark:bg-[#131314]',
            folded && 'ml-4',
            !rail.length && 'mr-4'
          )}
        >
          {route.kind === 'thread'
            ? threadView(route.id, position)
            : route.kind === 'settings'
              ? settings
              : route.kind === 'search'
                ? mailbox(
                    { kind: 'search', query: route.query },
                    route.query,
                    <FilterChips query={route.query} search={search} />
                  )
                : listRoute.kind === 'list' && mailbox(listRoute.view, listRoute.path)}
        </main>
        {rail.length > 0 && (
          <aside aria-label='Side panel' className='flex w-14 shrink-0 flex-col items-center gap-3 pt-2'>
            {rail.map((id) => (
              <IconButton key={id} label={getApp(id)!.name} onClick={() => openApp(id)}>
                <BrandLogo brand={getApp(id)!.brand} size={22} />
              </IconButton>
            ))}
          </aside>
        )}
      </div>
      <Snackbar wide />
      <div className='pointer-events-none absolute inset-0 z-30 flex items-end justify-end gap-3 pr-16 pl-4'>
        {openDrafts.slice(width > 1240 ? -2 : -1).map((id) => (
          <ComposeWindow
            key={id}
            draftId={id}
            close={() => setWindows((list) => list.filter((other) => other !== id))}
            reopen={openDraft}
            view={openThread}
          />
        ))}
      </div>
    </div>
  );
}

export default function Gmail({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const account = useGoogle();
  const accounts = useGoogleAccounts();
  const waiting = gmail.use(
    (s) => Object.values(s.workspaces).find((w) => w.accountId === account?.id && !w.gmailActiveAt)?.domain
  );
  if (!account) return <SignedOut accounts={accounts.length} />;
  if (gmailSignedOut(account) || waiting)
    return (
      <div
        className={cn(
          'flex h-full flex-col items-center justify-center bg-white p-8 text-center font-google dark:bg-[#131314]',
          INK
        )}
      >
        <BrandLogo brand='gmail' size={56} />
        <h1 className='mt-6 text-[24px]'>
          {waiting ? `Gmail isn\u2019t active for ${waiting} yet` : 'Your account has been disabled'}
        </h1>
        <p className={cn('mt-3 max-w-sm text-[14px] leading-5', QUIET)}>
          {waiting
            ? 'Add the MX record from the Admin console to your domain, then activate Gmail there.'
            : account.restriction?.reason}
        </p>
        <div className={cn('mt-8 flex flex-wrap justify-center gap-2 border-t pt-6', LINE)}>
          <Pill
            primary
            onClick={() => (waiting ? openUrl('https://admin.google.com/') : openApp('google', '/'))}
          >
            {waiting ? 'Open Admin console' : 'See details'}
          </Pill>
          <Pill onClick={() => openApp('google', `/chooser?continue=${encodeURIComponent('app://gmail/')}`)}>
            Use another account
          </Pill>
        </div>
      </div>
    );
  const app = (
    <SignedIn
      key={account.id}
      account={account}
      accounts={accounts}
      path={path}
      navigate={navigate}
      back={back}
    />
  );
  return account.data?.provider ? <OtherProvider account={account}>{app}</OtherProvider> : app;
}

/** A mailbox that is not Google's: says so when its server cannot be used. */
function OtherProvider({
  account,
  children
}: {
  account: SimAccount;
  children: React.ReactNode;
}): React.JSX.Element {
  useNow(5000);
  const trouble = tryService('web')?.mailTrouble?.(account.email ?? '');
  return (
    <div className='flex h-full flex-col'>
      {trouble && (
        <div
          role='alert'
          className='flex shrink-0 items-center gap-3 bg-[#f9dedc] px-4 py-2.5 text-[#410e0b]'
        >
          <p className='min-w-0 flex-1 text-[13px] leading-5'>{trouble}</p>
          <button
            type='button'
            className='h-10 shrink-0 rounded-full px-3 text-[14px] font-medium text-[#8c1d18]'
            onClick={() => openUrl('https://ap.www.namecheap.com/ProductList/PrivateEmail')}
          >
            Fix
          </button>
        </div>
      )}
      <div className='min-h-0 flex-1'>{children}</div>
    </div>
  );
}
