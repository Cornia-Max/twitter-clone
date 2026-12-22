import { createContext, useContext, useMemo, useState } from 'react';
import cn from 'clsx';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  CreditCard,
  Gift,
  Nfc,
  Plus,
  Search,
  Star,
  Tag,
  Ticket,
  Trash2
} from 'lucide-react';
import { mirror } from '@/mirror';
import { newId } from '@/kernel/ids';
import { clock } from '@/kernel/clock';
import { openApp, openUrl, toast } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { Avatar } from '@/ui/avatar';
import { shortDate } from '@/ui/format';
import { useAccount } from '@/world/accounts';
import { usd } from '@/world/money';
import { usePlayer } from '@/world/player';
import { code128 } from '../../engine/barcode';
import { bank } from '../../engine/state';
import { CardArt } from '../kit/card-art';
import { CashPage, CashTile, SharedPage } from './cash';
import { useMoney } from '../kit/hooks';
import { MerchantIcon } from '../kit/merchant-icon';
import { confirmPin } from '../kit/pin';
import type { ReactNode } from 'react';
import type { SurfaceProps } from '@/contracts/module';
import type { PaymentCard, Txn } from '@/contracts/money';
import type { Pass } from '../../engine/types';

const Nav = createContext<SurfaceProps>({
  path: '/',
  host: '',
  surface: 'app',
  navigate: () => undefined,
  back: () => undefined
});
const useNav = (): SurfaceProps => useContext(Nav);

/** Loyalty programs people carry: name, shop, colour of the card and where its logo comes from. */
const PROGRAMS = [
  ['Starbucks Rewards', 'Starbucks', '#00653f', 'starbucks.com'],
  ['ExtraCare', 'CVS', '#c8102e', 'cvs.com'],
  ['myWalgreens', 'Walgreens', '#b3122b', 'walgreens.com'],
  ['Target Circle', 'Target', '#b80000', 'target.com'],
  ['My Best Buy', 'Best Buy', '#0046be', 'bestbuy.com'],
  ['Costco Membership', 'Costco', '#005daa', 'costco.com'],
  ['SkyMiles', 'Delta Air Lines', '#0b1f66', 'delta.com'],
  ['MileagePlus', 'United Airlines', '#1414d2', 'united.com'],
  ['REI Co-op', 'REI', '#3b4f2a', 'rei.com'],
  ['Beauty Insider', 'Sephora', '#1a1a1a', 'sephora.com']
] as const;
const domainOf = (issuer: string): string | undefined =>
  PROGRAMS.find((p) => p[1].toLowerCase() === issuer.toLowerCase())?.[3];
const COLOURS = ['#1a5fd0', '#00704a', '#a31545', '#6b3fa0', '#8a4b08', '#24303f'];
const NETWORK = { visa: 'Visa', mastercard: 'Mastercard', amex: 'Amex' } as const;

const isWalletCard = (card: PaymentCard): boolean => !card.label.endsWith('(replaced)');
function useCards(): PaymentCard[] {
  const first = bank.use((s) => s.walletDefault);
  return useMoney((s) =>
    Object.values(s.cards)
      .filter((c) => isWalletCard(c) && s.accounts[c.accountId]?.status !== 'closed')
      .sort((a, b) => Number(b.id === first) - Number(a.id === first))
  );
}
const useCardTxns = (cardId?: string): Txn[] =>
  useMoney((s) =>
    s.txns.filter((t) => t.cardId && (!cardId || t.cardId === cardId)).sort((a, b) => b.at - a.at)
  );

const WalletMark = (): React.JSX.Element => (
  <svg viewBox='0 0 34 30' width='34' height='30' role='img' aria-label='Google Wallet'>
    <defs>
      <clipPath id='wallet-mark'>
        <rect width='34' height='30' rx='6' />
      </clipPath>
    </defs>
    <g clipPath='url(#wallet-mark)'>
      <rect width='34' height='30' fill='#34a853' />
      <rect y='5' width='34' height='25' rx='4' fill='#fbbc04' />
      <rect y='10' width='34' height='20' rx='4' fill='#ea4335' />
      <path
        d='M0 14.500c4 0 6 .4 9 1.600l8.500 3.500c3 1.200 5.400.7 7.700-1.100L34 13v17H0Z'
        fill='#4285f4'
      />
    </g>
  </svg>
);

const round =
  'flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-black/8 dark:hover:bg-white/10';

function Bar({ title, children }: { title?: string; children?: ReactNode }): React.JSX.Element {
  const { back } = useNav();
  return (
    <div className='flex h-16 shrink-0 items-center gap-2 px-2'>
      <button type='button' aria-label='Back' onClick={back} className={round}>
        <ArrowLeft className='size-6' />
      </button>
      <h1 className='min-w-0 flex-1 truncate text-[20px]'>{title}</h1>
      {children}
    </div>
  );
}
const Column = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <div className='h-full overflow-y-auto'>
    <div className='mx-auto w-full max-w-xl pb-10'>{children}</div>
  </div>
);
const Group = ({ children, title }: { children: ReactNode; title?: string }): React.JSX.Element => (
  <section className='px-4 pb-6'>
    {title && <h2 className='px-2 pb-2 text-[14px] font-medium text-(--muted)'>{title}</h2>}
    <div className='flex flex-col gap-0.5 overflow-hidden rounded-[20px]'>{children}</div>
  </section>
);
const rowLook = 'flex min-h-16 w-full items-center gap-4 rounded-[3px] bg-(--tile) px-4 py-3 text-left';

function PassLogo({ pass, size }: { pass: Pass; size: number }): React.JSX.Element {
  const domain = domainOf(pass.issuer);
  const [broken, setBroken] = useState(false);
  return (
    <span
      className='flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-white font-medium text-[#1f1f1f]'
      style={{ width: size, height: size, fontSize: size * 0.42 }}
    >
      {domain && !broken ? (
        <img
          src={mirror.faviconUrl(domain, 128)}
          alt=''
          className='size-[62%] object-contain'
          onError={() => setBroken(true)}
        />
      ) : (
        (pass.issuer[0] ?? '?').toUpperCase()
      )}
    </span>
  );
}

/** Second line of a pass: its money, or what it is. */
const lineOf = (pass: Pass): string =>
  pass.balanceCents === undefined ? pass.title : usd(pass.balanceCents);

const toggleStar = (id: string): void =>
  bank.set((s) => {
    const pass = s.passes.find((p) => p.id === id);
    if (pass) pass.starred = !pass.starred;
  });

function Home(): React.JSX.Element {
  const { navigate, surface } = useNav();
  const cards = useCards();
  const passes = bank.use((s) => s.passes).filter((p) => p.starred && !p.archived);
  const google = useAccount('google');
  const me = usePlayer();
  const name = google?.displayName ?? me?.firstName ?? '';
  return (
    <div className='relative h-full'>
      <div className='h-full overflow-y-auto pb-28'>
        <header
          className={cn(
            'flex items-center px-6 pt-4 pb-5',
            surface === 'web' && 'border-b border-black/10 pb-4 dark:border-white/10'
          )}
        >
          <WalletMark />
          {surface === 'web' && <span className='pl-3 text-[21px] text-(--muted)'>Google Wallet</span>}
          <button
            type='button'
            aria-label='Google Account'
            onClick={() => openUrl('https://myaccount.google.com/')}
            className='ml-auto rounded-full p-[2.5px]'
            style={{
              background:
                'conic-gradient(from -45deg, #ea4335 0 25%, #4285f4 0 50%, #34a853 0 75%, #fbbc04 0)'
            }}
          >
            <span className='block rounded-full bg-(--page) p-0.5'>
              <Avatar src={google?.avatarUrl} name={name} size={32} />
            </span>
          </button>
        </header>
        <div className='mx-auto max-w-5xl'>
          <CashTile onOpen={() => navigate('/cash')} />
          {cards.length > 0 ? (
            <div
              className={cn(
                'flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth pt-1 pb-3 [scrollbar-width:none]',
                surface === 'web' ? 'px-6 pt-6' : 'px-[calc(50%-166px)]'
              )}
            >
              {cards.map((card) => (
                <button
                  key={card.id}
                  type='button'
                  aria-label={`${card.label}, ${NETWORK[card.network]} ending in ${card.last4}`}
                  onClick={() => navigate(`/card/${card.id}`)}
                  className='w-[332px] shrink-0 snap-center'
                >
                  <CardArt card={card} />
                </button>
              ))}
            </div>
          ) : (
            <button
              type='button'
              onClick={() => navigate('/add')}
              className='mx-auto flex h-[208px] w-[332px] flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-(--muted)/50 text-(--muted)'
            >
              <CreditCard className='size-8' strokeWidth={1.5} />
              Add a card to pay with your phone
            </button>
          )}
          {cards.length > 0 && surface === 'app' && (
            <p className='flex items-center justify-center gap-2 pt-1 pb-6 text-[14px] font-medium'>
              <span className='flex size-7 items-center justify-center rounded-full bg-(--ink) text-(--page)'>
                <Nfc className='size-4' strokeWidth={2.4} />
              </span>
              Hold to reader
            </p>
          )}
          <div
            className={cn(
              'grid grid-cols-2 gap-2 px-4 @2xl:grid-cols-3 @4xl:grid-cols-4',
              surface === 'web' && 'px-6 pt-4'
            )}
          >
            {passes.map((pass) => (
              <button
                key={pass.id}
                type='button'
                onClick={() => navigate(`/pass/${pass.id}`)}
                className='flex h-[116px] items-center gap-3 overflow-hidden rounded-[20px] p-4 text-left text-white'
                style={{
                  background: `radial-gradient(130px 130px at 18% 40%, rgb(255 255 255 / 0.22), transparent), ${pass.colour}`
                }}
              >
                <PassLogo pass={pass} size={48} />
                <span className='min-w-0'>
                  <span className='line-clamp-2 text-[14px] leading-tight font-medium'>{pass.issuer}</span>
                  <span className='block truncate pt-0.5 text-[12px]'>{lineOf(pass)}</span>
                </span>
              </button>
            ))}
          </div>
          {!passes.length && (
            <p className='mx-auto max-w-72 px-4 pt-4 text-center text-[14px] text-(--muted)'>
              Loyalty cards, gift cards and tickets you add show up here, next to your payment cards.
            </p>
          )}
        </div>
      </div>
      <div className='pointer-events-none absolute inset-x-0 bottom-0 flex justify-center gap-0.5 bg-linear-to-t from-(--page) from-30% to-transparent pt-10 pb-6 text-[15px] font-medium text-(--accent)'>
        <button
          type='button'
          onClick={() => navigate('/more')}
          className='pointer-events-auto h-14 rounded-l-full rounded-r-[4px] bg-(--button) pr-6 pl-7 shadow-md hover:brightness-95 dark:hover:brightness-125'
        >
          View more
        </button>
        <button
          type='button'
          aria-label='Add to Wallet'
          onClick={() => navigate('/add')}
          className='pointer-events-auto flex h-14 w-14 items-center justify-center rounded-l-[4px] rounded-r-full bg-(--button) shadow-md hover:brightness-95 dark:hover:brightness-125'
        >
          <Plus className='size-6' />
        </button>
      </div>
    </div>
  );
}

function PayRow({ txn }: { txn: Txn }): React.JSX.Element {
  const card = useMoney((s) => s.cards[txn.cardId ?? '']);
  return (
    <div className={rowLook}>
      <MerchantIcon txn={txn} size={40} />
      <span className='min-w-0 flex-1'>
        <span className='block truncate text-[16px]'>{txn.merchant}</span>
        <span className='block text-[14px] text-(--muted)'>
          {shortDate(txn.at)}
          {card && ` · ${NETWORK[card.network]} ••${card.last4}`}
          {txn.status === 'declined' && ' · Declined'}
          {txn.status === 'pending' && ' · Pending'}
        </span>
      </span>
      <span className={cn('text-[16px]', txn.status === 'declined' && 'text-(--muted) line-through')}>
        {usd(txn.amountCents < 0 ? -txn.amountCents : txn.amountCents, { sign: txn.amountCents > 0 })}
      </span>
    </div>
  );
}

function PassRow({ pass }: { pass: Pass }): React.JSX.Element {
  const { navigate } = useNav();
  return (
    <div className={cn(rowLook, 'min-h-[84px] pr-2')}>
      <button
        type='button'
        onClick={() => navigate(`/pass/${pass.id}`)}
        className='flex min-w-0 flex-1 items-center gap-4 text-left'
      >
        <span className='rounded-full border border-black/10'>
          <PassLogo pass={pass} size={46} />
        </span>
        <span className='min-w-0'>
          <span className='block truncate text-[16px]'>{pass.issuer}</span>
          <span className='block truncate text-[14px] text-(--muted)'>{lineOf(pass)}</span>
        </span>
      </button>
      <button
        type='button'
        aria-label={pass.starred ? 'Remove from home' : 'Show on home'}
        aria-pressed={pass.starred}
        onClick={() => toggleStar(pass.id)}
        className={cn(round, 'text-(--accent)')}
      >
        <Star className={cn('size-6', pass.starred && 'fill-current')} strokeWidth={1.7} />
      </button>
    </div>
  );
}

function More(): React.JSX.Element {
  const { navigate, back } = useNav();
  const [text, setText] = useState('');
  const [all, setAll] = useState(false);
  const cards = useCards();
  const txns = useCardTxns();
  const passes = bank.use((s) => s.passes);
  const wanted = text.trim().toLowerCase();
  const has = (...values: string[]): boolean => values.join(' ').toLowerCase().includes(wanted);
  const foundTxns = txns.filter((t) => has(t.merchant, usd(Math.abs(t.amountCents))));
  const foundPasses = passes.filter((p) => !p.archived && has(p.issuer, p.title, p.number));
  const foundCards = wanted ? cards.filter((c) => has(c.label, NETWORK[c.network], c.last4)) : [];
  const archived = passes.filter((p) => p.archived && has(p.issuer, p.title));
  const more = all || !!wanted ? 60 : 4;
  return (
    <Column>
      <label className='mx-4 mt-4 mb-6 flex h-14 items-center rounded-full bg-(--search) pr-5 pl-1.5'>
        <button type='button' aria-label='Back' onClick={back} className={round}>
          <ArrowLeft className='size-6' />
        </button>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder='Search your Wallet'
          aria-label='Search your Wallet'
          className='min-w-0 flex-1 bg-transparent px-2 text-[16px] outline-none placeholder:text-(--muted)'
        />
        {!text && <Search className='size-5 text-(--muted)' />}
      </label>
      {foundCards.length > 0 && (
        <Group title='Payment methods'>
          {foundCards.map((c) => (
            <CardRow key={c.id} card={c} />
          ))}
        </Group>
      )}
      {foundTxns.length > 0 && (
        <Group title='Transactions'>
          {foundTxns.slice(0, more).map((t) => (
            <PayRow key={t.id} txn={t} />
          ))}
          {foundTxns.length > more && !all && !wanted && (
            <button
              type='button'
              onClick={() => setAll(true)}
              className={cn(rowLook, 'min-h-14 justify-center text-[15px] font-medium text-(--accent)')}
            >
              View more transactions
            </button>
          )}
        </Group>
      )}
      {foundPasses.length > 0 && (
        <Group title='Passes'>
          {foundPasses.map((p) => (
            <PassRow key={p.id} pass={p} />
          ))}
        </Group>
      )}
      {archived.length > 0 && (
        <Group title='Archived passes'>
          {archived.map((p) => (
            <PassRow key={p.id} pass={p} />
          ))}
        </Group>
      )}
      {wanted && !foundTxns.length && !foundPasses.length && !foundCards.length && !archived.length && (
        <p className='px-6 pb-8 text-center text-[15px] text-(--muted)'>
          Nothing in your Wallet matches &ldquo;{text.trim()}&rdquo;.
        </p>
      )}
      {!wanted && (
        <Group>
          <button type='button' onClick={() => navigate('/methods')} className={cn(rowLook, 'text-[16px]')}>
            <CreditCard className='size-6 text-(--accent)' strokeWidth={1.6} />
            <span className='flex-1'>Manage payment methods</span>
            <ChevronRight className='size-5 text-(--muted)' />
          </button>
        </Group>
      )}
    </Column>
  );
}

function CardRow({ card }: { card: PaymentCard }): React.JSX.Element {
  const { navigate } = useNav();
  const first = bank.use((s) => s.walletDefault);
  return (
    <button type='button' onClick={() => navigate(`/card/${card.id}`)} className={rowLook}>
      <span className='w-16 shrink-0'>
        <CardArt card={card} />
      </span>
      <span className='min-w-0 flex-1'>
        <span className='block truncate text-[16px]'>{card.label}</span>
        <span className='block text-[14px] text-(--muted)'>
          {NETWORK[card.network]} ••{card.last4}
          {card.id === first && ' · Default for tap to pay'}
          {card.frozen && ' · Locked'}
        </span>
      </span>
    </button>
  );
}

function CardDetail({ id }: { id: string }): React.JSX.Element {
  const { navigate } = useNav();
  const cards = useCards();
  const card = cards.find((c) => c.id === id);
  const chase = useMoney((s) => (card ? s.accounts[card.accountId]?.institution === 'chase' : false));
  const isFirst = cards[0]?.id === id;
  const txns = useCardTxns(id);
  const [shown, setShown] = useState(false);
  if (!card)
    return (
      <Column>
        <Bar title='Card' />
        <p className='px-6 text-[15px] text-(--muted)'>This card is no longer in your Wallet.</p>
      </Column>
    );
  const show = async (): Promise<void> => {
    if (shown) return setShown(false);
    if (await confirmPin('Show card number')) setShown(true);
  };
  const facts: [string, string][] = [
    ['Card number', card.pan],
    ['Expiration date', `${String(card.expMonth).padStart(2, '0')}/${String(card.expYear).slice(-2)}`],
    ['Security code', card.cvc],
    ['Name on card', card.holder],
    ['ZIP code', card.zip]
  ];
  return (
    <Column>
      <Bar title={card.label} />
      <div className='mx-auto w-[332px] max-w-full pt-2 pb-5'>
        <CardArt card={card} reveal={shown} />
      </div>
      {card.frozen ? (
        <p className='px-6 pb-5 text-center text-[14px] text-(--muted)'>
          This card is locked by the bank app. Payments with it are declined.
        </p>
      ) : (
        <p className='flex items-center justify-center gap-2 pb-5 text-[14px] font-medium'>
          <Nfc className='size-5' strokeWidth={2.2} />{' '}
          {isFirst ? 'Used when you tap to pay' : `${NETWORK[card.network]} ••${card.last4}`}
        </p>
      )}
      <Group>
        <button
          type='button'
          onClick={() => void show()}
          className={cn(rowLook, 'text-[16px] font-medium text-(--accent)')}
        >
          {shown ? 'Hide card number' : 'Show card number'}
        </button>
        {shown &&
          facts.map(([label, value]) => (
            <button
              key={label}
              type='button'
              aria-label={`Copy ${label.toLowerCase()}`}
              className={rowLook}
              onClick={() => {
                void navigator.clipboard.writeText(value).then(
                  () => toast(`${label} copied`),
                  () => toast('Your browser did not allow copying.')
                );
              }}
            >
              <span className='flex-1'>
                <span className='block text-[13px] text-(--muted)'>{label}</span>
                <span className='text-[17px] tabular-nums'>
                  {label === 'Card number' ? value.replace(/(\d{4})(?=\d)/g, '$1 ') : value}
                </span>
              </span>
              <Copy className='size-5 text-(--muted)' strokeWidth={1.7} />
            </button>
          ))}
        {!isFirst && !card.frozen && (
          <button
            type='button'
            className={cn(rowLook, 'text-[16px]')}
            onClick={() => (
              bank.set((s) => void (s.walletDefault = id)),
              toast(`${card.label} is your default for tap to pay.`)
            )}
          >
            <Check className='size-5 text-(--accent)' /> Make default for tap to pay
          </button>
        )}
        {chase && (
          <button
            type='button'
            className={cn(rowLook, 'text-[16px]')}
            onClick={() => openApp('bank', '/cards')}
          >
            <BrandLogo brand='chase' size={22} /> <span className='flex-1'>Lock or replace in Chase</span>
            <ChevronRight className='size-5 text-(--muted)' />
          </button>
        )}
      </Group>
      {txns.length > 0 ? (
        <Group title='Recent transactions'>
          {txns.slice(0, 12).map((t) => (
            <PayRow key={t.id} txn={t} />
          ))}
        </Group>
      ) : (
        <p className='px-6 text-center text-[14px] text-(--muted)'>No payments with this card yet.</p>
      )}
      {cards.length > 1 && (
        <button
          type='button'
          onClick={() => navigate('/methods')}
          className='mx-auto block h-11 px-6 text-[14px] font-medium text-(--accent)'
        >
          All payment methods
        </button>
      )}
    </Column>
  );
}

function Barcode({ text }: { text: string }): React.JSX.Element {
  const { bars, width } = useMemo(() => code128(text), [text]);
  return (
    <svg
      viewBox={`0 0 ${width} 40`}
      preserveAspectRatio='none'
      className='h-24 w-full'
      role='img'
      aria-label={`Barcode ${text}`}
      shapeRendering='crispEdges'
    >
      {bars.map(([x, w]) => (
        <rect key={x} x={x} width={w} height='40' fill='#000' />
      ))}
    </svg>
  );
}

function PassDetail({ id }: { id: string }): React.JSX.Element {
  const { back } = useNav();
  const pass = bank.use((s) => s.passes.find((p) => p.id === id));
  if (!pass)
    return (
      <Column>
        <Bar title='Pass' />
        <p className='px-6 text-[15px] text-(--muted)'>This pass is no longer in your Wallet.</p>
      </Column>
    );
  const light = 'flex size-11 items-center justify-center rounded-full hover:bg-white/15';
  const archive = (): void => {
    bank.set((s) => {
      const target = s.passes.find((p) => p.id === id);
      if (target) target.archived = !target.archived;
    });
    toast(pass.archived ? 'Back in your passes.' : 'Archived.');
  };
  const remove = (): void => {
    bank.set((s) => void (s.passes = s.passes.filter((p) => p.id !== id)));
    toast('Pass removed.', { label: 'Undo', run: () => bank.set((s) => void s.passes.push({ ...pass })) });
    back();
  };
  return (
    <div
      className='h-full overflow-y-auto text-white'
      style={{ background: `linear-gradient(rgb(255 255 255 / 0.1), transparent 45%), ${pass.colour}` }}
    >
      <div className='mx-auto flex min-h-full max-w-xl flex-col'>
        <div className='flex h-16 items-center px-2'>
          <button type='button' aria-label='Back' onClick={back} className={light}>
            <ArrowLeft className='size-6' />
          </button>
          <span className='flex-1' />
          <button
            type='button'
            aria-label={pass.starred ? 'Remove from home' : 'Show on home'}
            aria-pressed={pass.starred}
            onClick={() => toggleStar(id)}
            className={light}
          >
            <Star className={cn('size-6', pass.starred && 'fill-current')} strokeWidth={1.7} />
          </button>
          <button
            type='button'
            aria-label={pass.archived ? 'Take out of the archive' : 'Archive'}
            onClick={archive}
            className={light}
          >
            {pass.archived ? (
              <ArchiveRestore className='size-5.5' strokeWidth={1.7} />
            ) : (
              <Archive className='size-5.5' strokeWidth={1.7} />
            )}
          </button>
          <button type='button' aria-label='Remove pass' onClick={remove} className={light}>
            <Trash2 className='size-5.5' strokeWidth={1.7} />
          </button>
        </div>
        <div className='flex flex-col items-center px-8 pt-4 text-center'>
          <PassLogo pass={pass} size={64} />
          <p className='pt-4 text-[15px]'>{pass.issuer}</p>
          <h1 className='pt-1 text-[28px] leading-tight font-bold'>{pass.title}</h1>
          {pass.format === 'barcode' && (
            <div className='mt-7 w-full max-w-80 rounded-2xl bg-white px-5 pt-5 pb-3 text-[#1f1f1f]'>
              <Barcode text={pass.number} />
              <p className='pt-2 text-[14px] font-medium tracking-wide break-all'>{pass.number}</p>
            </div>
          )}
        </div>
        <dl className='mx-auto grid w-full max-w-80 grid-cols-2 gap-x-6 gap-y-5 pt-8 pb-10 text-[15px]'>
          {[
            pass.balanceCents !== undefined && ['Balance', usd(pass.balanceCents)],
            pass.format === 'none' && pass.number && ['Number', pass.number],
            ['Added', shortDate(pass.addedAt)],
            pass.notes && ['Notes', pass.notes]
          ].map(
            (row) =>
              row && (
                <div key={row[0]} className={cn('min-w-0', row[0] === 'Notes' && 'col-span-2')}>
                  <dt className='text-[12px]'>{row[0]}</dt>
                  <dd className='font-medium break-words'>{row[1]}</dd>
                </div>
              )
          )}
        </dl>
      </div>
    </div>
  );
}

function Methods(): React.JSX.Element {
  const cards = useCards();
  return (
    <Column>
      <Bar title='Payment methods' />
      {cards.length > 0 && (
        <Group>
          {cards.map((c) => (
            <CardRow key={c.id} card={c} />
          ))}
        </Group>
      )}
      <Group>
        <button type='button' onClick={() => openApp('bank', '/open')} className={cn(rowLook, 'text-[16px]')}>
          <Plus className='size-6 text-(--accent)' />
          <span className='flex-1'>
            Get a new card
            <span className='block text-[14px] text-(--muted)'>
              Cards you get from Chase are added here by themselves
            </span>
          </span>
        </button>
      </Group>
    </Column>
  );
}

function Add(): React.JSX.Element {
  const { navigate } = useNav();
  const [text, setText] = useState('');
  const list = PROGRAMS.filter((p) => `${p[0]} ${p[1]}`.toLowerCase().includes(text.trim().toLowerCase()));
  const kinds = [
    { label: 'Payment card', detail: 'Debit, credit and virtual cards', icon: CreditCard, to: '/methods' },
    { label: 'Gift card', detail: 'Number and what is left on it', icon: Gift, to: '/add/gift' },
    { label: 'Ticket', detail: 'Events, trains and more', icon: Ticket, to: '/add/ticket' },
    { label: 'Something else', detail: 'Anything with a number or barcode', icon: Tag, to: '/add/other' }
  ];
  return (
    <Column>
      <Bar title='Add to Wallet' />
      <Group>
        {kinds.map(({ label, detail, icon: Icon, to }) => (
          <button key={to} type='button' onClick={() => navigate(to)} className={rowLook}>
            <Icon className='size-6 text-(--accent)' strokeWidth={1.6} />
            <span>
              <span className='block text-[16px]'>{label}</span>
              <span className='block text-[14px] text-(--muted)'>{detail}</span>
            </span>
          </button>
        ))}
      </Group>
      <Group title='Loyalty cards'>
        <label className={rowLook}>
          <Search className='size-5 text-(--muted)' />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder='Search programs'
            aria-label='Search programs'
            className='min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-(--muted)'
          />
        </label>
        {list.map(([title, issuer, , domain]) => (
          <button
            key={title}
            type='button'
            onClick={() => navigate(`/add/loyalty?program=${encodeURIComponent(title)}`)}
            className={rowLook}
          >
            <span className='flex size-10 items-center justify-center rounded-full bg-white ring-1 ring-black/10'>
              <img src={mirror.faviconUrl(domain, 128)} alt='' className='size-6 object-contain' />
            </span>
            <span>
              <span className='block text-[16px]'>{issuer}</span>
              <span className='block text-[14px] text-(--muted)'>{title}</span>
            </span>
          </button>
        ))}
        <button
          type='button'
          onClick={() => navigate('/add/loyalty')}
          className={cn(rowLook, 'text-[16px] font-medium text-(--accent)')}
        >
          Another program
        </button>
      </Group>
    </Column>
  );
}

const WalletInput = ({
  label,
  value,
  onChange,
  inputMode,
  maxLength = 80
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  inputMode?: 'decimal';
  maxLength?: number;
}): React.JSX.Element => (
  <label className='block rounded-[3px] bg-(--tile) px-4 py-3'>
    <span className='block text-[13px] text-(--muted)'>{label}</span>
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      inputMode={inputMode}
      maxLength={maxLength}
      autoComplete='off'
      className='h-8 w-full bg-transparent text-[17px] outline-none'
    />
  </label>
);

function AddPass({ kind, program }: { kind: Pass['kind']; program?: string }): React.JSX.Element {
  const { navigate } = useNav();
  const known = PROGRAMS.find((p) => p[0] === program);
  const [issuer, setIssuer] = useState<string>(known?.[1] ?? '');
  const [title, setTitle] = useState<string>(known?.[0] ?? (kind === 'gift' ? 'Gift card' : ''));
  const [number, setNumber] = useState('');
  const [balance, setBalance] = useState('');
  const [notes, setNotes] = useState('');
  const [barcode, setBarcode] = useState(true);
  const [colour, setColour] = useState<string>(known?.[2] ?? COLOURS[0]);
  // The barcode holds plain characters only.
  const printable = /^[\x20-\x7e]*$/.test(number) && number.length <= 32;
  const ready = issuer.trim() && (kind === 'loyalty' || kind === 'gift' ? number.trim() : title.trim());
  const save = (): void => {
    const pass: Pass = {
      id: newId('pass'),
      kind,
      issuer: issuer.trim(),
      title:
        title.trim() || { loyalty: 'Loyalty card', gift: 'Gift card', ticket: 'Ticket', other: 'Pass' }[kind],
      number: number.trim(),
      format: barcode && printable && number.trim() ? 'barcode' : 'none',
      balanceCents: kind === 'gift' && balance ? Math.round(Number(balance) * 100) || 0 : undefined,
      colour,
      notes: notes.trim() || undefined,
      addedAt: clock.now(),
      starred: true
    };
    bank.set((s) => void s.passes.unshift(pass));
    toast(`${pass.issuer} is in your Wallet.`);
    navigate(`/pass/${pass.id}`, { replace: true });
  };
  return (
    <Column>
      <Bar
        title={{ loyalty: 'Loyalty card', gift: 'Gift card', ticket: 'Ticket', other: 'New pass' }[kind]}
      />
      <Group>
        <WalletInput
          label={kind === 'ticket' ? 'Organizer or place' : 'Shop or company'}
          value={issuer}
          onChange={setIssuer}
        />
        <WalletInput
          label={kind === 'ticket' ? 'Event' : kind === 'other' ? 'Name' : 'Name of the card (optional)'}
          value={title}
          onChange={setTitle}
        />
        <WalletInput
          label={kind === 'ticket' ? 'Ticket number' : 'Card number'}
          value={number}
          onChange={setNumber}
          maxLength={48}
        />
        {kind === 'gift' && (
          <WalletInput
            label='What is left on it, in dollars'
            value={balance}
            onChange={(v) => setBalance(v.replace(/[^\d.]/g, ''))}
            inputMode='decimal'
            maxLength={9}
          />
        )}
        <WalletInput label='Notes' value={notes} onChange={setNotes} maxLength={200} />
        <label className={cn(rowLook, 'cursor-pointer text-[16px]')}>
          <span className='flex-1'>
            Show as barcode
            {!printable && (
              <span className='block text-[13px] text-(--muted)'>Not possible with this number</span>
            )}
          </span>
          <input
            type='checkbox'
            checked={barcode && printable}
            disabled={!printable}
            onChange={(e) => setBarcode(e.target.checked)}
            className='size-5 accent-(--accent)'
          />
        </label>
      </Group>
      {!known && (
        <div className='flex justify-center gap-3 pb-6' role='radiogroup' aria-label='Color'>
          {COLOURS.map((c, i) => (
            <button
              key={c}
              type='button'
              role='radio'
              aria-checked={c === colour}
              aria-label={`Color ${i + 1}`}
              onClick={() => setColour(c)}
              className='flex size-10 items-center justify-center rounded-full text-white'
              style={{ background: c }}
            >
              {c === colour && <Check className='size-5' />}
            </button>
          ))}
        </div>
      )}
      <div className='px-4'>
        <button
          type='button'
          disabled={!ready}
          onClick={save}
          className='h-13 w-full rounded-full bg-(--accent) text-[16px] font-medium text-(--on-accent) disabled:opacity-40'
        >
          Add to Wallet
        </button>
      </div>
    </Column>
  );
}

export default function Wallet(props: SurfaceProps): React.JSX.Element {
  const [, first, second] = props.path
    .split('?')[0]
    .split('/')
    .map((part) => decodeURIComponent(part));
  const program = new URLSearchParams(props.path.split('?')[1]).get('program') ?? undefined;
  const kind = (['loyalty', 'gift', 'ticket', 'other'] as const).find((k) => k === second);
  return (
    <Nav.Provider value={props}>
      <div
        className={cn(
          '@container h-full bg-(--page) font-google text-(--ink)',
          '[--page:#eeeff3] [--tile:#fcfcff] [--button:#ffffff] [--search:#dde3ee] [--ink:#1b1c1f] [--muted:#53565c] [--accent:#0b57d0] [--on-accent:#ffffff]',
          'dark:[--page:#00142c] dark:[--tile:#002b4b] dark:[--button:#0a3a5e] dark:[--search:#00243e] dark:[--ink:#e0eaf8] dark:[--muted:#9fb6cf] dark:[--accent:#93cbff] dark:[--on-accent:#00243e]'
        )}
      >
        {first === 'share' ? (
          <SharedPage slug={second ?? ''} />
        ) : first === 'cash' ? (
          <CashPage back={props.back} />
        ) : first === 'more' || first === 'transactions' ? (
          <More />
        ) : first === 'methods' ? (
          <Methods />
        ) : first === 'card' ? (
          <CardDetail key={second} id={second} />
        ) : first === 'pass' ? (
          <PassDetail key={second} id={second} />
        ) : first === 'add' ? (
          kind ? (
            <AddPass key={props.path} kind={kind} program={program} />
          ) : (
            <Add />
          )
        ) : (
          <Home />
        )}
      </div>
    </Nav.Provider>
  );
}
