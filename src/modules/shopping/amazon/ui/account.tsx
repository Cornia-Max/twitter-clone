import { useState } from 'react';
import cn from 'clsx';
import {
  ArrowRight,
  Bell,
  ChevronDown,
  ChevronRight,
  CreditCard,
  Gift,
  Headset,
  Heart,
  History,
  KeyRound,
  MapPin,
  Package,
  Settings,
  Store,
  UserRound,
  Warehouse
} from 'lucide-react';
import { openApp, isInstalled, toast } from '@/os/api';
import {
  setPassword,
  signIn,
  signOut,
  switchAccount,
  accountsOf,
  updateAccount,
  useAccount
} from '@/world/accounts';
import { setMethodOnFile, useMethodOnFile } from '@/world/methods';
import { PayWith } from '@/ui/pay-with';
import { Menu } from '@/ui/menu';
import { SimMark } from '@/ui/sim-mark';
import { boughtBefore } from '../engine/lists';
import { usePrime } from '../engine/prime';
import { seenLately } from '../engine/recommend';
import { amazon } from '../engine/state';
import { DEPARTMENTS } from '../engine/types';
import { drawingOf } from './drawings';
import { CATALOGUE } from '../engine/catalogue';
import css from './amazon.module.css';
import { AddressList } from './addresses';
import { ArrivingCards } from './arriving';
import {
  Button,
  Card,
  Check,
  Crumbs,
  Field,
  Go,
  Page,
  PageTitle,
  plain,
  Rule,
  TextButton,
  Title
} from './kit';
import { PrimeMark } from './logos';
import { NeedsSignIn } from './orders';
import { Shelf } from './pieces';
import { signInPath, useShop } from './shop';
import type { LucideIcon } from 'lucide-react';

/* ------------------------------------------------- the "You" tab ------------------------------------------------- */

export function You(): React.JSX.Element {
  const me = useAccount('amazon');
  const { go } = useShop();
  const { lists, giftCents } = amazon.use((s) => ({
    lists: s.lists,
    giftCents: s.giftCents,
    orders: s.orders
  }));
  const again = boughtBefore(me?.id).map(({ product }) => product);
  const seen = seenLately(12);
  if (!me)
    return (
      <div className='bg-white p-4'>
        <Title className='mb-1'>Sign in for the best experience</Title>
        <p className='mb-4 text-[#565959]'>See your orders, lists and what is on the way.</p>
        <Button className='w-full' onClick={() => go(signInPath('/you'))}>
          Sign in
        </Button>
        <Button tone='white' className='mt-2 w-full' onClick={() => go('/register')}>
          Create account
        </Button>
        {seen.length > 0 && <Shelf title='Keep shopping for' products={seen} className='-mx-4 mt-6' />}
      </div>
    );
  return (
    <div className='bg-white pb-8'>
      <div className='flex items-center gap-1 px-4 pt-3'>
        <Menu
          align='start'
          className={cn(css.root, 'w-[240px]')}
          trigger={
            <button type='button' className='flex items-center gap-2 py-1 text-[15px]'>
              <span className='grid size-7 place-items-center rounded-full bg-[#cfd6da] text-white'>
                <UserRound size={18} />
              </span>
              Hello, {me.displayName.split(' ')[0]} <ChevronDown size={16} />
            </button>
          }
          items={[
            ...accountsOf('amazon').map((account) => ({
              label: account.email ?? account.displayName,
              checked: account.id === me.id,
              onSelect: () => switchAccount(account.id)
            })),
            { label: 'Add account', onSelect: () => go('/register') },
            { label: 'Sign out', onSelect: () => signOut('amazon') }
          ]}
        />
        <button
          type='button'
          aria-label='Settings'
          onClick={() => go('/account')}
          className='ml-auto grid size-9 place-items-center'
        >
          <Settings size={21} />
        </button>
        <button
          type='button'
          aria-label='Notifications'
          onClick={() => go('/messages')}
          className='grid size-9 place-items-center'
        >
          <Bell size={21} />
        </button>
      </div>
      <div className='grid grid-cols-4 gap-2 px-4 py-3 text-[13px]'>
        {[
          ['Orders', '/orders'],
          ['Your Stuff', '/stuff'],
          ['Account', '/account'],
          ['Lists', '/lists']
        ].map(([label, to]) => (
          <button
            key={to}
            type='button'
            onClick={() => go(to)}
            className='h-9 rounded-full border border-[#888c8c] whitespace-nowrap'
          >
            {label}
          </button>
        ))}
      </div>
      <div className='mt-1'>
        <ArrivingCards />
      </div>
      {again.length > 0 && (
        <section className='mb-5'>
          <Go to='/buy-again' plain className='flex items-center justify-between px-4 pb-2'>
            <Title>Buy Again</Title>
            <ArrowRight size={22} />
          </Go>
          <Shelf
            title={<span className='sr-only'>Buy Again</span>}
            products={again}
            small
            className='-mt-7'
          />
        </section>
      )}
      <Shelf title='Keep shopping for' link={{ label: 'Edit', to: '/history' }} products={seen} />
      <section className='mt-6 px-4'>
        <Title className='mb-2'>Your Account</Title>
        <div className='divide-y divide-[#e7e9e9] rounded-lg border border-[#d5d9d9]'>
          {(
            [
              ['Prime membership', '/prime'],
              [`Gift card balance: ${plain(giftCents)}`, '/gift-cards'],
              [`Your lists (${lists.length})`, '/lists'],
              ['Your addresses', '/addresses'],
              ['Your payments', '/payments'],
              ['Business account', '/business'],
              ['Customer Service', '/chat']
            ] as [string, string][]
          ).map(([label, to]) => (
            <button
              key={to}
              type='button'
              onClick={() => go(to)}
              className='flex w-full items-center justify-between px-3.5 py-3 text-left'
            >
              {label} <ChevronRight size={17} className='text-[#565959]' />
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

/* ------------------------------------------------------ menu ------------------------------------------------------ */

const FACES: [string, string, string][] = [
  ['Computers', '/s?i=Computers', 'macbook'],
  ['Graphics cards', '/s?k=graphics+card', 'founders'],
  ['Servers & racks', '/s?k=server', 'server4u'],
  ['Electronics', '/s?i=Electronics', 'headphones'],
  ['Cell phones', '/s?i=Cell+Phones+%26+Accessories', 'phone'],
  ['Books', '/s?i=Books', 'book'],
  ['Office', '/s?i=Office+Products', 'chair'],
  ['Home', '/s?i=Home+%26+Kitchen', 'ac'],
  ['Tools', '/s?i=Tools+%26+Home+Improvement', 'toolkit']
];

export function MenuPage(): React.JSX.Element {
  const { go, layout } = useShop();
  const me = useAccount('amazon');
  const [all, setAll] = useState(false);
  const list: [string, string][] = [
    ['Today’s Deals', '/deals'],
    ['Best Sellers', '/best-sellers'],
    ['Prime', '/prime'],
    ['Gift Cards', '/gift-cards'],
    ['Buy Again', '/buy-again'],
    ['Your Lists', '/lists'],
    ['Amazon Business', '/business'],
    ['Alexa for Shopping', '/alexa'],
    ['Customer Service', '/chat'],
    ['Your Account', '/account']
  ];
  return (
    <div
      className={cn(
        'min-h-full pb-8',
        layout === 'app' ? 'bg-gradient-to-b from-[#f6e3cb] to-white to-40%' : 'bg-white'
      )}
    >
      <Page width='max-w-[1000px]'>
        {layout !== 'app' && <PageTitle className='mb-3'>Browse Amazon</PageTitle>}
        <div className='grid grid-cols-3 gap-2.5 @2xl:grid-cols-5'>
          {FACES.map(([label, to, kind]) => {
            const product = CATALOGUE.find(({ look }) => look?.kind === kind);
            return (
              <button
                key={label}
                type='button'
                onClick={() => go(to)}
                className='flex h-[132px] flex-col items-start overflow-hidden rounded-xl border border-[#e3e6e6] bg-white p-2.5 text-left shadow-[0_1px_4px_rgba(15,17,17,.1)]'
              >
                <span className='text-[14px] leading-[17px]'>{label}</span>
                {product && (
                  <img src={drawingOf(product)} alt='' className='mt-auto h-[78px] w-full object-contain' />
                )}
              </button>
            );
          })}
        </div>
        <div className='mt-4 divide-y divide-[#e7e9e9] rounded-xl border border-[#d5d9d9] bg-white'>
          <button
            type='button'
            aria-expanded={all}
            onClick={() => setAll(!all)}
            className='flex w-full items-center justify-between px-4 py-3.5 text-left font-bold'
          >
            Shop by department{' '}
            <ChevronDown size={18} className={cn('transition-transform', all && 'rotate-180')} />
          </button>
          {all && (
            <div className='grid grid-cols-1 py-2 @2xl:grid-cols-2'>
              {DEPARTMENTS.map((name) => (
                <button
                  key={name}
                  type='button'
                  onClick={() => go(`/s?i=${encodeURIComponent(name)}`)}
                  className='px-6 py-2.5 text-left hover:bg-[#f0f2f2]'
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          {list.map(([label, to]) => (
            <button
              key={to}
              type='button'
              onClick={() => go(to)}
              className='flex w-full items-center justify-between px-4 py-3.5 text-left'
            >
              {label} <ChevronRight size={17} className='text-[#565959]' />
            </button>
          ))}
        </div>
        <Button
          tone='white'
          className='mt-4 w-full'
          onClick={() => {
            if (me) signOut('amazon');
            go(me ? '/' : signInPath('/'));
          }}
        >
          {me ? 'Sign out' : 'Sign in'}
        </Button>
      </Page>
    </div>
  );
}

/* ----------------------------------------------------- account ---------------------------------------------------- */

const TILES: [string, string, string, LucideIcon][] = [
  ['Your Orders', 'Track, return, cancel an order or buy again', '/orders', Package],
  ['Login & security', 'Edit name, email and password', '/security', KeyRound],
  ['Prime', 'Manage your membership, view benefits and payment', '/prime', Heart],
  ['Your Addresses', 'Edit, remove or set default address', '/addresses', MapPin],
  ['Your business account', 'Business prices, quantity discounts and PO numbers', '/business', Store],
  ['Gift cards', 'View balance or redeem a card', '/gift-cards', Gift],
  ['Your Payments', 'Choose how you pay', '/payments', CreditCard],
  ['Your stuff', 'What you own from here, and until when it can go back', '/stuff', Warehouse],
  ['Browsing history', 'What you looked at', '/history', History],
  ['Customer Service', 'Chat about an order or your account', '/chat', Headset]
];

export function Account(): React.JSX.Element {
  const { go } = useShop();
  const photos = amazon.use((s) => s.deliveryPhotos);
  return (
    <Page width='max-w-[1000px]'>
      <PageTitle className='mb-4'>Your Account</PageTitle>
      <div className='grid grid-cols-1 gap-3 @2xl:grid-cols-2 @4xl:grid-cols-3'>
        {TILES.map(([title, text, to, Icon]) => (
          <button
            key={to}
            type='button'
            onClick={() => go(to)}
            className='flex items-center gap-4 rounded-lg border border-[#d5d9d9] bg-white p-4 text-left hover:bg-[#f7fafa]'
          >
            <span className='grid size-12 shrink-0 place-items-center rounded-full bg-[#e6f2f5] text-[#0b6b84]'>
              <Icon size={24} strokeWidth={1.7} />
            </span>
            <span>
              <span className='block text-[17px] leading-6'>{title}</span>
              <span className='block text-[13px] leading-[18px] text-[#565959]'>{text}</span>
            </span>
          </button>
        ))}
      </div>
      <Card className='mt-5'>
        <h2 className='mb-2 text-[17px] font-bold'>Delivery</h2>
        <Check checked={photos} onChange={(on) => amazon.set((s) => void (s.deliveryPhotos = on))}>
          Take a photo when a package is left at my door
        </Check>
      </Card>
    </Page>
  );
}

export const Addresses = (): React.JSX.Element => (
  <Page width='max-w-[640px]'>
    <Crumbs items={[{ label: 'Your Account', to: '/account' }, { label: 'Your Addresses' }]} />
    <PageTitle className='mb-4'>Your Addresses</PageTitle>
    <AddressList />
  </Page>
);

export function Payments(): React.JSX.Element {
  const source = useMethodOnFile('amazon');
  const giftCents = amazon.use((s) => s.giftCents);
  const { go } = useShop();
  return (
    <NeedsSignIn>
      <Page width='max-w-[640px]'>
        <Crumbs items={[{ label: 'Your Account', to: '/account' }, { label: 'Your Payments' }]} />
        <PageTitle className='mb-4'>Your Payments</PageTitle>
        <Card>
          <h2 className='mb-3 text-[17px] font-bold'>Default payment method</h2>
          <PayWith
            value={source}
            onChange={(next) => {
              // Nothing is chosen while a new card is being typed in.
              if (!next) return;
              setMethodOnFile('amazon', next);
              toast('Default payment method saved');
            }}
            showBalance
            appearance={{
              list: 'space-y-2',
              row: 'rounded-lg border border-[#d5d9d9] p-3',
              rowSelected: 'rounded-lg border border-[#fbd8b4] bg-[#fcf5ee] p-3',
              add: 'flex items-center gap-2 text-[#2162a1]'
            }}
          />
        </Card>
        <button
          type='button'
          onClick={() => go('/gift-cards')}
          className='mt-3 flex w-full items-center justify-between rounded-lg border border-[#d5d9d9] p-4'
        >
          <span>Gift Card balance</span>
          <b>{plain(giftCents)}</b>
        </button>
      </Page>
    </NeedsSignIn>
  );
}

export function Security(): React.JSX.Element {
  const me = useAccount('amazon');
  const [editing, setEditing] = useState<'name' | 'password' | null>(null);
  const [name, setName] = useState(me?.displayName ?? '');
  const [old, setOld] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!me) return <NeedsSignIn>{null}</NeedsSignIn>;
  const row = (label: string, value: string, edit?: () => void): React.JSX.Element => (
    <div className='flex items-center justify-between gap-3 py-3'>
      <span className='min-w-0'>
        <b className='block'>{label}</b>
        <span className='block truncate'>{value}</span>
      </span>
      {edit && (
        <Button small tone='white' onClick={edit}>
          Edit
        </Button>
      )}
    </div>
  );
  const close = (): void => {
    setEditing(null);
    setOld('');
    setNext('');
    setError(null);
  };
  return (
    <Page width='max-w-[560px]'>
      <Crumbs items={[{ label: 'Your Account', to: '/account' }, { label: 'Login & Security' }]} />
      <PageTitle className='mb-4'>Login & Security</PageTitle>
      <Card className='divide-y divide-[#e7e9e9] !py-1'>
        {editing === 'name' ? (
          <form
            className='space-y-3 py-3'
            onSubmit={(event) => {
              event.preventDefault();
              if (!name.trim()) return setError('Enter your name');
              updateAccount(me.id, { displayName: name.trim().slice(0, 60) });
              close();
            }}
          >
            <Field
              label='New name'
              value={name}
              error={error}
              onChange={(event) => setName(event.target.value)}
            />
            <Button type='submit'>Save changes</Button> <TextButton onClick={close}>Cancel</TextButton>
          </form>
        ) : (
          row('Name:', me.displayName, () => setEditing('name'))
        )}
        {row('Email:', me.email ?? 'Not added')}
        {row('Primary mobile number:', me.phone ?? 'Not added')}
        {editing === 'password' ? (
          <form
            className='space-y-3 py-3'
            onSubmit={(event) => {
              event.preventDefault();
              if (next.length < 6) return setError('Minimum 6 characters required');
              void (async () => {
                if (me.passwordHash) {
                  const result = await signIn('amazon', me.email ?? me.phone ?? '', old);
                  if (!result.ok) return setError('Your current password is incorrect');
                }
                await setPassword(me.id, next);
                toast('Your password was changed');
                close();
              })();
            }}
          >
            {me.passwordHash && (
              <Field
                label='Current password'
                type='password'
                autoComplete='off'
                value={old}
                onChange={(event) => setOld(event.target.value)}
              />
            )}
            <Field
              label='New password'
              type='password'
              autoComplete='off'
              value={next}
              error={error}
              hint='Simulated sign-in. Don’t use a real password.'
              onChange={(event) => setNext(event.target.value)}
            />
            <Button type='submit'>Save changes</Button> <TextButton onClick={close}>Cancel</TextButton>
          </form>
        ) : (
          row('Password:', me.passwordHash ? '********' : 'You sign in with Google', () =>
            setEditing('password')
          )
        )}
      </Card>
      <Rule className='my-5' />
      <Button tone='white' onClick={() => signOut('amazon')}>
        Sign out
      </Button>
    </Page>
  );
}

/** Mail of the shop, without leaving it. */
export function Messages(): React.JSX.Element {
  const { go } = useShop();
  const prime = usePrime();
  return (
    <Page width='max-w-[640px]'>
      <PageTitle className='mb-3'>Notifications</PageTitle>
      <ArrivingCards title='Deliveries' />
      <Card>
        <p>Order confirmations, delivery updates and refunds are sent to your email.</p>
        {isInstalled('gmail') && (
          <Button small tone='white' className='mt-3' onClick={() => openApp('gmail')}>
            Open Gmail
          </Button>
        )}
      </Card>
      {prime.paused && (
        <Card className='mt-3 border-[#cc0c39]'>
          <p className='font-bold'>
            <PrimeMark className='mr-1 inline-block h-4 align-[-3px]' /> We couldn’t renew your membership
          </p>
          <TextButton onClick={() => go('/prime')}>Update your payment method</TextButton>
        </Card>
      )}
      <p className='mt-4 flex items-center gap-1.5 text-[12px] text-[#565959]'>
        <SimMark provenance='simulated' /> Deliveries in this world are simulated.
      </p>
    </Page>
  );
}
