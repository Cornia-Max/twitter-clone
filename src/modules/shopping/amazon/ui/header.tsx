import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import {
  ArrowLeft,
  ChevronDown,
  Clock3,
  MapPin,
  Menu as MenuIcon,
  Mic,
  Search,
  UserRound,
  X
} from 'lucide-react';
import { clock, HOUR, useNow } from '@/kernel/clock';
import { signOut } from '@/world/accounts';
import { Popover } from '@/ui/popover';
import { placeText, rememberSearch, useAddress, useCartCount } from '../engine/cart';
import { isChristmasSeason, saleAt } from '../engine/sales';
import { suggest } from '../engine/search';
import { amazon } from '../engine/state';
import { DEPARTMENTS } from '../engine/types';
import css from './amazon.module.css';
import { AddressDialog } from './addresses';
import { Button, Go } from './kit';
import { AlexaMark, CartIcon, HomeIcon, LensIcon } from './icons';
import { findByPicture } from './lens';
import { AmazonLogo } from './logos';
import { searchPath, signInPath, useMe, useShop } from './shop';

/** The field, what people typed before and what others search for. */
function SearchField({ look, dept }: { look: 'app' | 'desk' | 'mobile'; dept?: string }): React.JSX.Element {
  const { params, go, path } = useShop();
  const query = params.get('k') ?? '';
  const [text, setText] = useState(query);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const history = amazon.use((s) => s.searches);
  useEffect(() => {
    setText(query);
    setOpen(false);
  }, [query, path]);
  const ideas = open
    ? suggest(
        text,
        history.map((entry) => entry.text)
      )
    : [];
  const search = (wanted: string): void => {
    const clean = wanted.trim();
    if (!clean) return;
    rememberSearch(clean);
    setOpen(false);
    input.current?.blur();
    go(searchPath(clean, dept ? { i: dept } : {}));
  };
  const phone = look !== 'desk';
  return (
    <form
      role='search'
      className='relative min-w-0 flex-1'
      onSubmit={(event) => {
        event.preventDefault();
        search(at >= 0 && ideas[at] ? ideas[at].text : text);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <div
        className={cn(
          'flex items-center bg-white text-[#0f1111]',
          look === 'app' && 'h-[46px] rounded-full pr-2 pl-3.5 shadow-[0_1px_4px_rgba(15,17,17,.18)]',
          look === 'mobile' && 'h-[44px] rounded-lg pl-3',
          look === 'desk' && 'h-10 pl-2.5'
        )}
      >
        {look === 'app' && <Search size={21} strokeWidth={2.2} className='mr-2.5 shrink-0' />}
        <input
          ref={input}
          value={text}
          enterKeyHint='search'
          autoComplete='off'
          aria-label='Search Amazon'
          placeholder={look === 'app' ? 'Search or ask a question' : 'Search Amazon'}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setText(event.target.value);
            setAt(-1);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              setAt((i) =>
                Math.max(-1, Math.min(ideas.length - 1, i + (event.key === 'ArrowDown' ? 1 : -1)))
              );
            } else if (event.key === 'Escape') setOpen(false);
          }}
          className='h-full min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-[#565959] @3xl:text-[15px]'
        />
        {text && (
          <button
            type='button'
            aria-label='Clear'
            onClick={() => {
              setText('');
              input.current?.focus();
            }}
            className='grid size-9 place-items-center'
          >
            <X size={18} />
          </button>
        )}
        {look === 'app' && !text && (
          <>
            <button
              type='button'
              aria-label='Search with a picture'
              onClick={() => void findByPicture(go)}
              className='grid size-9 place-items-center'
            >
              <LensIcon size={23} />
            </button>
            <button
              type='button'
              aria-label='Ask Alexa'
              onClick={() => go('/alexa')}
              className='grid size-9 place-items-center'
            >
              <Mic size={21} />
            </button>
          </>
        )}
        {look !== 'app' && (
          <button
            type='submit'
            aria-label='Go'
            className={cn(
              'grid h-full w-[45px] shrink-0 place-items-center text-[#0f1111]',
              look === 'desk' ? 'rounded-r-[4px]' : 'rounded-r-lg',
              isChristmasSeason(clock.now()) && look === 'desk'
                ? 'bg-[#a9176f] text-white hover:bg-[#8f0f5c]'
                : 'bg-[#febd69] hover:bg-[#f3a847]'
            )}
          >
            <Search size={24} strokeWidth={2.4} />
          </button>
        )}
      </div>
      {open && ideas.length > 0 && (
        <ul
          className={cn(
            'absolute inset-x-0 top-full z-40 max-h-[60cqh] overflow-y-auto bg-white py-1 text-[#0f1111] shadow-[0_8px_16px_rgba(15,17,17,.25)]',
            phone ? 'mt-1.5 rounded-xl' : 'mt-px'
          )}
        >
          {ideas.map((idea, i) => (
            <li key={idea.text} className={cn('flex items-center', i === at && 'bg-[#f0f2f2]')}>
              <button
                type='button'
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => search(idea.text)}
                className='flex min-w-0 flex-1 items-center gap-3 px-3.5 py-2.5 text-left text-[15px] hover:bg-[#f0f2f2] @3xl:py-1.5'
              >
                {idea.mine ? (
                  <Clock3 size={16} className='shrink-0 text-[#565959]' />
                ) : (
                  <Search size={16} className='shrink-0 text-[#565959]' />
                )}
                <span className={cn('truncate', idea.mine && 'font-bold text-[#6b2fa0]')}>{idea.text}</span>
              </button>
              {idea.mine && (
                <button
                  type='button'
                  aria-label={`Delete ${idea.text}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() =>
                    amazon.set(
                      (s) => void (s.searches = s.searches.filter((entry) => entry.text !== idea.text))
                    )
                  }
                  className='grid size-9 place-items-center text-[#565959]'
                >
                  <X size={15} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

const HOVER = 'rounded-[2px] border border-transparent px-1.5 hover:border-white';

export function DeskHeader(): React.JSX.Element {
  const { path, go, params } = useShop();
  const me = useMe();
  const address = useAddress();
  const count = useCartCount();
  const now = useNow(HOUR);
  const [dept, setDept] = useState(params.get('i') ?? '');
  const [places, setPlaces] = useState(false);
  const [account, setAccount] = useState<Element | null>(null);
  const christmas = isChristmasSeason(now);
  const sale = saleAt(now);
  return (
    <header className='relative z-30 shrink-0 text-white'>
      <div
        className='flex h-[60px] items-center gap-1 px-2.5'
        style={{ background: christmas ? 'linear-gradient(90deg,#004b3d,#00704e)' : '#131921' }}
      >
        <button
          type='button'
          aria-label='Amazon home'
          onClick={() => go('/')}
          className={cn('h-[50px]', HOVER)}
        >
          <AmazonLogo className='mt-1.5 h-[30px]' smile={christmas ? '#fff' : '#ff9900'} />
        </button>
        <button
          type='button'
          onClick={() => setPlaces(true)}
          className={cn('flex h-[50px] items-end gap-0.5 pb-[7px] text-left', HOVER)}
        >
          <MapPin size={17} className='mb-0.5 shrink-0' />
          <span className='max-w-[170px]'>
            <span className='block truncate text-[12px] leading-[14px] text-[#ccc]'>
              {me
                ? `Deliver to ${me.displayName.split(' ')[0]}`
                : address
                  ? `Delivering to ${placeText(address)}`
                  : 'Hello'}
            </span>
            <b className='block truncate text-[14px] leading-[15px]'>
              {me && address ? placeText(address) : address ? 'Update location' : 'Select your address'}
            </b>
          </span>
        </button>
        <div className='mx-2 flex min-w-0 flex-1 rounded-[4px] focus-within:shadow-[0_0_0_3px_#f90]'>
          <label className='relative flex h-10 max-w-[140px] shrink-0 items-center rounded-l-[4px] border-r border-[#cdcdcd] bg-[#e6e6e6] text-[12px] text-[#555] hover:bg-[#d4d4d4]'>
            <select
              aria-label='Search in'
              value={dept}
              onChange={(event) => setDept(event.target.value)}
              className={cn(
                'h-full cursor-pointer appearance-none truncate bg-transparent pr-6 pl-2.5 outline-none',
                !dept && 'w-[52px]'
              )}
            >
              <option value=''>All</option>
              {DEPARTMENTS.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <ChevronDown size={13} className='pointer-events-none absolute right-1.5' />
          </label>
          <SearchField look='desk' dept={dept} />
        </div>
        <button
          type='button'
          onClick={(event) => setAccount(event.currentTarget)}
          className={cn('h-[50px] text-left', HOVER)}
        >
          <span className='block text-[12px] leading-[14px]'>
            Hello, {me ? me.displayName.split(' ')[0] : 'sign in'}
          </span>
          <b className='flex items-center gap-1 text-[14px] leading-[15px] whitespace-nowrap'>
            Account & Lists <ChevronDown size={12} />
          </b>
        </button>
        <Go to='/orders' plain className={cn('flex h-[50px] flex-col justify-center', HOVER)}>
          <span className='text-[12px] leading-[14px]'>Returns</span>
          <b className='text-[14px] leading-[15px] whitespace-nowrap'>& Orders</b>
        </Go>
        <Go
          to='/cart'
          plain
          label={`${count} items in cart`}
          className={cn('flex h-[50px] items-end pb-2', HOVER)}
        >
          <CartIcon count={count} size={38} colour='#fff' />
          <b className='text-[14px] leading-[15px]'>Cart</b>
        </Go>
      </div>
      <nav
        className={cn(
          'flex h-[39px] items-center gap-1 overflow-x-auto px-2.5 text-[14px] whitespace-nowrap',
          css.row
        )}
        style={{ background: christmas ? '#085749' : '#232f3e' }}
      >
        <Go to='/menu' plain className={cn('flex h-[33px] items-center gap-1 font-bold', HOVER)}>
          <MenuIcon size={20} /> All
        </Go>
        {[
          [sale.name === "Today's Deals" ? "Today's Deals" : sale.name, '/deals'],
          ['Buy Again', '/buy-again'],
          ['Prime', '/prime'],
          ['Gift Cards', '/gift-cards'],
          ['Computers', '/s?i=Computers'],
          ['Books', '/s?i=Books'],
          ['Electronics', '/s?i=Electronics'],
          ['Best Sellers', '/best-sellers'],
          ['Browsing History', '/history'],
          ['Alexa for Shopping', '/alexa'],
          ['Customer Service', '/chat'],
          ['Amazon Business', '/business']
        ].map(([label, to]) => (
          <Go
            key={label}
            to={to}
            plain
            className={cn('flex h-[33px] items-center', HOVER, path === to && 'font-bold')}
          >
            {label}
          </Go>
        ))}
      </nav>
      <Popover
        open={!!account}
        onClose={() => setAccount(null)}
        anchor={account}
        align='end'
        label='Account and lists'
      >
        <div
          className={cn(
            css.root,
            'w-[420px] rounded-[3px] border border-[#d5d9d9] p-5 text-[13px] shadow-[0_4px_14px_rgba(15,17,17,.25)]'
          )}
        >
          {!me && (
            <div className='mb-4 border-b border-[#eee] pb-4 text-center'>
              <Button
                className='w-[220px]'
                onClick={() => {
                  setAccount(null);
                  go(signInPath(path));
                }}
              >
                Sign in
              </Button>
              <p className='mt-1.5 text-[11px]'>
                New customer?{' '}
                <button
                  type='button'
                  className={css.link}
                  onClick={() => {
                    setAccount(null);
                    go('/register');
                  }}
                >
                  Start here.
                </button>
              </p>
            </div>
          )}
          <div className='grid grid-cols-2 gap-6'>
            {[
              [
                'Your Lists',
                [
                  ['Your lists', '/lists'],
                  ['Browsing history', '/history'],
                  ['Gift cards', '/gift-cards']
                ]
              ],
              [
                'Your Account',
                [
                  ['Account', '/account'],
                  ['Orders', '/orders'],
                  ['Your stuff', '/stuff'],
                  ['Buy again', '/buy-again'],
                  ['Prime membership', '/prime'],
                  ['Business account', '/business'],
                  ['Customer service', '/chat']
                ]
              ]
            ].map(([title, links]) => (
              <div key={title as string}>
                <b className='mb-1.5 block text-[16px]'>{title as string}</b>
                <ul className='space-y-1.5'>
                  {(links as string[][]).map(([label, to]) => (
                    <li key={to}>
                      <button
                        type='button'
                        className='hover:text-[#c45500] hover:underline'
                        onClick={() => {
                          setAccount(null);
                          go(to);
                        }}
                      >
                        {label}
                      </button>
                    </li>
                  ))}
                  {me && title === 'Your Account' && (
                    <li>
                      <button
                        type='button'
                        className='hover:text-[#c45500] hover:underline'
                        onClick={() => {
                          setAccount(null);
                          signOut('amazon');
                          go('/');
                        }}
                      >
                        Sign Out
                      </button>
                    </li>
                  )}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </Popover>
      <AddressDialog open={places} onClose={() => setPlaces(false)} />
    </header>
  );
}

const HOME_LOOK = 'linear-gradient(180deg,#ff6a0d 0%,#ff7a24 100%)';
const TAN = '#e8b877';

export function AppHeader(): React.JSX.Element {
  const { path, parts, back, go } = useShop();
  const address = useAddress();
  const [places, setPlaces] = useState(false);
  const home = path === '/' || path === '';
  const tabs = home || ['you', 'menu', 'cart'].includes(parts[0]);
  return (
    <header
      className='relative z-30 shrink-0 px-3 pt-2 pb-2.5'
      style={{ background: home ? HOME_LOOK : TAN }}
    >
      <div className='flex items-center gap-2'>
        {!tabs && (
          <button
            type='button'
            aria-label='Back'
            onClick={back}
            className='-ml-1 grid size-9 shrink-0 place-items-center'
          >
            <ArrowLeft size={23} />
          </button>
        )}
        <SearchField look='app' />
      </div>
      {home && (
        <div className={cn('-mx-3 mt-2.5 flex gap-2 overflow-x-auto px-3', css.row)}>
          <button
            type='button'
            onClick={() => setPlaces(true)}
            className='flex h-9 shrink-0 items-center gap-1 rounded-full bg-[#ffd9bf] px-3 text-[14px]'
          >
            <MapPin size={16} /> {address ? address.zip || address.city : 'Add address'}{' '}
            <ChevronDown size={13} />
          </button>
          {[
            ['Same-Day', '/same-day'],
            ['Deals', '/deals'],
            ['Computers', '/s?i=Computers'],
            ['Books', '/s?i=Books'],
            ['Buy Again', '/buy-again'],
            ['Prime', '/prime'],
            ['Gift Cards', '/gift-cards']
          ].map(([label, to]) => (
            <button
              key={to}
              type='button'
              onClick={() => go(to)}
              className='h-9 shrink-0 rounded-full bg-[#ffd9bf] px-3.5 text-[14px]'
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <AddressDialog open={places} onClose={() => setPlaces(false)} />
    </header>
  );
}

export function MobileHeader(): React.JSX.Element {
  const { go, path } = useShop();
  const me = useMe();
  const count = useCartCount();
  const address = useAddress();
  const [places, setPlaces] = useState(false);
  return (
    <header className='relative z-30 shrink-0 bg-[#131921] text-white'>
      <div className='flex h-12 items-center gap-1 px-2'>
        <button
          type='button'
          aria-label='Menu'
          onClick={() => go('/menu')}
          className='grid size-10 place-items-center'
        >
          <MenuIcon size={25} />
        </button>
        <button type='button' aria-label='Amazon home' onClick={() => go('/')}>
          <AmazonLogo className='mt-1.5 h-[25px]' />
        </button>
        <button
          type='button'
          onClick={() => go(me ? '/you' : signInPath(path))}
          className='ml-auto flex items-center gap-0.5 text-[14px]'
        >
          {me ? me.displayName.split(' ')[0] : 'Sign in'} ›
          <UserRound size={23} />
        </button>
        <button
          type='button'
          aria-label={`Cart, ${count} items`}
          onClick={() => go('/cart')}
          className='px-1'
        >
          <CartIcon count={count} size={34} colour='#fff' />
        </button>
      </div>
      <div className='px-2 pb-2'>
        <SearchField look='mobile' />
      </div>
      <button
        type='button'
        onClick={() => setPlaces(true)}
        className='flex h-10 w-full items-center gap-1.5 bg-[#37475a] px-3 text-[14px]'
      >
        <MapPin size={17} />{' '}
        {address
          ? `Deliver to ${address.name.split(' ')[0]} - ${placeText(address)}`
          : 'Select a location to see product availability'}
      </button>
      <AddressDialog open={places} onClose={() => setPlaces(false)} />
    </header>
  );
}

export function BottomBar(): React.JSX.Element {
  const { parts, go } = useShop();
  const count = useCartCount();
  const here = parts[0] ?? '';
  const tabs: [string, string, React.ReactNode][] = [
    ['Home', '/', <HomeIcon key='h' size={25} />],
    ['You', '/you', <UserRound key='y' size={24} strokeWidth={1.9} />],
    ['Cart', '/cart', <CartIcon key='c' count={count} size={31} colour='#0f1111' />],
    ['Menu', '/menu', <MenuIcon key='m' size={25} strokeWidth={1.9} />],
    ['Alexa', '/alexa', <AlexaMark key='a' size={27} />]
  ];
  const active = [
    'you',
    'orders',
    'account',
    'lists',
    'track',
    'returns',
    'stuff',
    'history',
    'buy-again'
  ].includes(here)
    ? '/you'
    : ['cart', 'menu', 'alexa'].includes(here)
      ? `/${here}`
      : '/';
  return (
    <nav className='relative z-20 flex h-[54px] shrink-0 border-t border-[#d5d9d9] bg-white'>
      {tabs.map(([label, to, icon]) => (
        <button
          key={to}
          type='button'
          aria-label={label}
          aria-current={active === to ? 'page' : undefined}
          onClick={() => go(to)}
          className='relative grid flex-1 place-items-center'
        >
          {active === to && <span className='absolute -top-px h-1 w-10 rounded-b bg-[#0f1111]' />}
          {icon}
        </button>
      ))}
    </nav>
  );
}
