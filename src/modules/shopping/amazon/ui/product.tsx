import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ChevronDown, Lock, MapPin, Share as ShareIcon, Undo2 } from 'lucide-react';
import { BrainError } from '@/brain';
import { MINUTE, useNow } from '@/kernel/clock';
import { share, toast } from '@/os/api';
import { Menu } from '@/ui/menu';
import { SimMark } from '@/ui/sim-mark';
import { Spinner } from '@/ui/spinner';
import {
  addToCart,
  currentAddress,
  MOST_PER_LINE,
  placeText,
  rememberSeen,
  useAddress
} from '../engine/cart';
import { beginCheckout, buyNow } from '../engine/checkout';
import { loadDetails } from '../engine/details';
import { newList, toggleListed } from '../engine/lists';
import { findPhotos } from '../engine/pictures';
import { priceOf, stockOf } from '../engine/pricing';
import { usePrime } from '../engine/prime';
import { optionText, shortTitle, useOpinion, useProduct } from '../engine/products';
import { goesWith, similarTo } from '../engine/recommend';
import { quote } from '../engine/quote';
import { amazon, shelves } from '../engine/state';
import { hasWarehouses } from '../engine/shipping';
import css from './amazon.module.css';
import { AddressDialog } from './addresses';
import { Gallery } from './gallery';
import {
  Button,
  Crumbs,
  DealBadge,
  Go,
  Money,
  Note,
  Page,
  Picture,
  plain,
  PriceLine,
  Rule,
  Select,
  Stars,
  TextButton,
  useDrawings
} from './kit';
import { DeliveryText, HeartButton, Shelf, StockText } from './pieces';
import { ReviewSection } from './reviews';
import { searchPath, signInPath, useMe, useShop } from './shop';
import type { Address, Details, Product } from '../engine/types';

/** Bold up to the colon, like sellers write it. */
const Point = ({ text }: { text: string }): React.JSX.Element => {
  const at = text.indexOf(':');
  return at > 2 && at < 60 ? (
    <>
      <b>{text.slice(0, at + 1)}</b>
      {text.slice(at + 1)}
    </>
  ) : (
    <>{text}</>
  );
};

function Options({
  product,
  choice,
  onChange
}: {
  product: Product;
  choice: number[];
  onChange: (choice: number[]) => void;
}): React.JSX.Element | null {
  const now = useNow(5 * MINUTE);
  if (!product.options?.length) return null;
  return (
    <div className='space-y-3'>
      {product.options.map(({ name, values }, i) => (
        <div key={name}>
          <p className='mb-1.5'>
            {name}: <b>{values[choice[i] ?? 0]?.label}</b>
          </p>
          <div className='flex flex-wrap gap-2' role='radiogroup' aria-label={name}>
            {values.map(({ label }, j) => {
              const on = (choice[i] ?? 0) === j;
              const next = product.options!.map((_, k) => (k === i ? j : (choice[k] ?? 0)));
              return (
                <button
                  key={label}
                  type='button'
                  role='radio'
                  aria-checked={on}
                  onClick={() => onChange(next)}
                  className={cn(
                    'rounded-lg border px-3 py-1.5 text-left',
                    on
                      ? 'border-[#2162a1] bg-[#edf8ff] shadow-[0_0_0_1px_#2162a1]'
                      : 'border-[#888c8c] hover:bg-[#f7fafa]'
                  )}
                >
                  <span className='block'>{label}</span>
                  <span className='block text-[13px] text-[#565959]'>
                    {plain(priceOf(product, now, next).cents)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function ListButton({ product }: { product: Product }): React.JSX.Element {
  const lists = amazon.use((s) => s.lists);
  const { go } = useShop();
  const put = (id?: string): void => {
    const name = lists.find((list) => list.id === id)?.name ?? lists[0]?.name ?? 'Wish List';
    toast(toggleListed(product, id) ? `Added to ${name}` : `Removed from ${name}`, {
      label: 'View list',
      run: () => go('/lists')
    });
  };
  if (!lists.length)
    return (
      <Button tone='white' small className='w-full' onClick={() => put()}>
        Add to List
      </Button>
    );
  return (
    <Menu
      align='start'
      className={cn(css.root, 'w-[230px]')}
      items={[
        ...lists.map((list) => ({
          label: list.name,
          checked: list.items.some(({ productId }) => productId === product.id),
          onSelect: () => put(list.id)
        })),
        { label: 'Create another list', onSelect: () => put(newList(`List ${lists.length + 1}`)) }
      ]}
      trigger={
        <button
          type='button'
          className='flex min-h-[30px] w-full items-center justify-center gap-1 rounded-full border border-[#888c8c] text-[13px] hover:bg-[#f7fafa]'
        >
          Add to List <ChevronDown size={13} />
        </button>
      }
    />
  );
}

function BuyBox({
  product,
  choice,
  wide
}: {
  product: Product;
  choice: number[];
  wide: boolean;
}): React.JSX.Element {
  const now = useNow(MINUTE);
  const { go, path } = useShop();
  const me = useMe();
  const address = useAddress();
  const prime = usePrime().active;
  const [quantity, setQuantity] = useState(1);
  const [gift, setGift] = useState(false);
  const [places, setPlaces] = useState(false);
  const inCart = amazon.use(
    (s) =>
      s.cart.find((l) => l.productId === product.id && l.choice.join() === choice.join() && !l.saved)
        ?.quantity ?? 0
  );
  const price = priceOf(product, now, choice);
  const { left } = stockOf(product, now);
  const most = Math.min(30, left, MOST_PER_LINE);
  const count = Math.min(quantity, Math.max(1, most));
  const start = (): void => {
    buyNow(product, choice, count);
    go(me ? '/checkout' : signInPath('/checkout'));
  };
  const add = (): void => {
    addToCart(product, { quantity: count, choice, gift });
    go(`/added/${product.id}`);
  };
  return (
    <div
      className={cn(
        wide ? 'w-[245px] shrink-0 self-start rounded-lg border border-[#d5d9d9] p-4' : 'px-4 pt-1 pb-4'
      )}
    >
      {wide && <PriceLine price={{ ...price, off: undefined }} size='m' member={prime} />}
      <div className='mt-1.5'>
        <DeliveryText product={product} />
      </div>
      <button
        type='button'
        onClick={() => setPlaces(true)}
        className={cn(css.link, 'mt-2 flex items-center gap-1 text-left text-[13px] leading-[18px]')}
      >
        <MapPin size={15} color='#0f1111' className='shrink-0' />
        {address
          ? `Deliver to ${address.name.split(' ')[0]} - ${placeText(address)}`
          : 'Select delivery location'}
      </button>
      <div className='my-2.5'>
        {left > 20 ? (
          <p className='text-[18px] leading-6 text-[#0b7b3c]'>In Stock</p>
        ) : (
          <StockText product={product} className='!text-[17px] !leading-6' />
        )}
      </div>
      {left > 0 && (
        <div className='space-y-2'>
          <Select
            label='Quantity:'
            value={count}
            onChange={(event) => setQuantity(Number(event.target.value))}
            className='w-full !bg-[#f0f2f2]'
          >
            {Array.from({ length: most }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </Select>
          <Button className='w-full' onClick={add}>
            Add to cart
          </Button>
          <Button tone='orange' className='w-full' onClick={start}>
            Buy Now
          </Button>
          {inCart > 0 && (
            <p className='text-center text-[13px]'>
              {inCart} already in your cart. <Go to='/cart'>View cart</Go>
            </p>
          )}
        </div>
      )}
      <dl className='mt-3 grid grid-cols-[84px_minmax(0,1fr)] gap-x-2 gap-y-1 text-[12px] leading-4'>
        {[
          ['Ships from', product.fulfilled ? 'Amazon' : product.seller],
          ['Sold by', product.seller],
          ['Returns', returnsText(product, address, true)]
        ].map(([name, value]) => (
          <div key={name} className='contents'>
            <dt className='text-[#565959]'>{name}</dt>
            <dd className='break-words'>{value}</dd>
          </div>
        ))}
        <dt className='text-[#565959]'>Payment</dt>
        <dd className='flex items-center gap-1'>
          <Lock size={11} /> Secure transaction
        </dd>
      </dl>
      {left > 0 && (
        <label className='my-3 flex items-center gap-2 text-[13px]'>
          <input
            type='checkbox'
            checked={gift}
            onChange={(event) => setGift(event.target.checked)}
            className='size-[15px] accent-[#2162a1]'
          />
          Add a gift receipt for easy returns
        </label>
      )}
      <Rule className='my-3' />
      <ListButton product={product} />
      <p className='mt-3 text-[12px] leading-4 text-[#565959]'>
        <Go to={`/alexa?p=${path.split('/').pop()?.split('?')[0]}`}>Ask Alexa about this item</Go>
      </p>
      <AddressDialog open={places} onClose={() => setPlaces(false)} />
    </div>
  );
}

function Together({ product }: { product: Product }): React.JSX.Element | null {
  const now = useNow(5 * MINUTE);
  const { go } = useShop();
  const others = goesWith(product);
  const [off, setOff] = useState<string[]>([]);
  if (others.length < 2 || !stockOf(product, now).left) return null;
  const items = [product, ...others];
  const chosen = items.filter(({ id }) => !off.includes(id));
  const total = chosen.reduce((sum, item) => sum + priceOf(item, now).cents, 0);
  return (
    <section className='px-4 @3xl:px-0'>
      <h2 className='mb-3 text-[20px] leading-7 font-bold'>Frequently bought together</h2>
      <div className='flex flex-wrap items-center gap-x-3 gap-y-4'>
        {items.map((item, i) => (
          <div key={item.id} className='flex items-center gap-3'>
            {i > 0 && <span className='text-[26px] text-[#565959]'>+</span>}
            <div className='w-[92px] @lg:w-[150px]'>
              <div className='relative'>
                <Go to={`/dp/${item.id}`} plain label={item.title}>
                  <Picture product={item} className='aspect-square w-full' />
                </Go>
                <input
                  type='checkbox'
                  aria-label={`Include ${shortTitle(item.title)}`}
                  checked={!off.includes(item.id)}
                  onChange={() =>
                    setOff(off.includes(item.id) ? off.filter((id) => id !== item.id) : [...off, item.id])
                  }
                  className='absolute top-1.5 right-1.5 size-4 accent-[#2162a1]'
                />
              </div>
              <Go to={`/dp/${item.id}`} className='mt-1 line-clamp-2 text-[12px] leading-4'>
                {item.title}
              </Go>
              <b className='text-[13px]'>{plain(priceOf(item, now).cents)}</b>
            </div>
          </div>
        ))}
        <div className='w-full @3xl:w-auto @3xl:pl-4'>
          <p className='mb-2'>
            Total price: <b className='text-[17px]'>{plain(total)}</b>
          </p>
          <Button
            disabled={!chosen.length}
            onClick={() => {
              for (const item of chosen) addToCart(item);
              go('/cart');
            }}
          >
            {chosen.length === items.length ? 'Add all 3 to Cart' : `Add ${chosen.length} to Cart`}
          </Button>
        </div>
      </div>
    </section>
  );
}

function SpecTable({ rows }: { rows: [string, string][] }): React.JSX.Element {
  return (
    <table className='w-full border-t border-[#d5d9d9] text-[13px] leading-[18px]'>
      <tbody>
        {rows.map(([name, value]) => (
          <tr key={name} className='border-b border-[#d5d9d9]'>
            <th scope='row' className='w-[42%] bg-[#f0f2f2] px-3 py-2 text-left align-top font-bold'>
              {name}
            </th>
            <td className='px-3 py-2 break-words'>{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function About({
  product,
  details,
  busy,
  problem,
  retry
}: {
  product: Product;
  details?: Details;
  busy: boolean;
  problem: string | null;
  retry: () => void;
}): React.JSX.Element {
  const points = product.about.length ? product.about : (details?.about ?? []);
  return (
    <div>
      <h2 className='mb-1 text-[16px] leading-6 font-bold'>About this item</h2>
      {points.length ? (
        <ul className='list-disc space-y-1 pl-5'>
          {points.map((text) => (
            <li key={text}>
              <Point text={text} />
            </li>
          ))}
        </ul>
      ) : busy ? (
        <div className='space-y-2'>
          {[92, 80, 88, 70].map((width) => (
            <div key={width} className={cn('h-4 rounded', css.shimmer)} style={{ width: `${width}%` }} />
          ))}
        </div>
      ) : (
        problem && (
          <p className='text-[#565959]'>
            The description isn’t available right now. {problem}{' '}
            <TextButton onClick={retry}>Try again</TextButton>
          </p>
        )
      )}
    </div>
  );
}

function Questions({ product, details }: { product: Product; details?: Details }): React.JSX.Element {
  const { go } = useShop();
  const [text, setText] = useState('');
  const ask = (question: string): void => go(`/alexa?p=${product.id}&q=${encodeURIComponent(question)}`);
  return (
    <section className='px-4 @3xl:px-0'>
      <h2 className='mb-2 text-[20px] leading-7 font-bold'>Looking for specific info?</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim()) ask(text.trim());
        }}
        className='flex max-w-[640px] items-center gap-2'
      >
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label='Ask a question about this item'
          placeholder='Ask Alexa a question about this item'
          className='h-10 min-w-0 flex-1 rounded-full border border-[#888c8c] px-4 outline-none focus:shadow-[0_0_0_3px_#c8f3fa]'
        />
        <Button type='submit' tone='white' disabled={!text.trim()}>
          Ask
        </Button>
      </form>
      {details && details.questions.length > 0 && (
        <dl className='mt-4 max-w-[760px] space-y-4'>
          {details.questions.map(({ question, answer }) => (
            <div key={question} className='grid grid-cols-[74px_minmax(0,1fr)] gap-x-2 gap-y-1'>
              <dt className='font-bold'>Question:</dt>
              <dd className='text-[#2162a1]'>{question}</dd>
              <dt className='font-bold'>Answer:</dt>
              <dd>{answer}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

export function ProductPage({ id }: { id: string }): React.JSX.Element {
  const product = useProduct(id);
  if (!product)
    return (
      <Page>
        <h1 className='text-[20px] font-bold'>Looking for something?</h1>
        <p className='my-2'>
          We’re sorry. The Web address you entered is not a functioning page on our site.
        </p>
        <Go to='/'>Go to Amazon’s Home Page</Go>
      </Page>
    );
  return <Loaded key={product.id} product={product} />;
}

/** Sending something back is free only where the shop has warehouses. */
const returnsText = (product: Product, address: Address | null, long?: boolean): string =>
  product.freight
    ? '30-day return, pickup fee applies'
    : address && !hasWarehouses(address.countryCode)
      ? '30-day return, you pay return shipping'
      : long
        ? 'FREE 30-day refund/replacement'
        : 'FREE Returns';

const TABS = ['Top', 'Details', 'Related', 'Reviews'] as const;

function Loaded({ product }: { product: Product }): React.JSX.Element {
  const { wide, layout, go } = useShop();
  const now = useNow(MINUTE);
  const prime = usePrime().active;
  const details = shelves.use((s) => s.details[product.id]);
  const opinion = useOpinion(product.id);
  const bought = amazon.use((s) =>
    s.orders.find(({ lines }) => lines.some((l) => l.productId === product.id))
  );
  const [choice, setChoice] = useState<number[]>(() => (product.options ?? []).map(() => 0));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]>('Top');
  const root = useRef<HTMLDivElement>(null);
  const price = priceOf(product, now, choice);
  useDrawings([product]);

  const load = (): void => {
    if (shelves.get().details[product.id]) return;
    setBusy(true);
    setProblem(null);
    loadDetails(product)
      .catch((error: unknown) => {
        if (!(error instanceof BrainError)) throw error;
        setProblem(error.message);
      })
      .finally(() => setBusy(false));
  };
  useEffect(() => {
    rememberSeen(product.id);
    load();
    void findPhotos(product).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per product
  }, [product.id]);

  const jump = (to: (typeof TABS)[number]): void => {
    setTab(to);
    root.current
      ?.querySelector(`[data-part="${to}"]`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  // The tab follows the reader.
  useEffect(() => {
    const box = root.current?.closest('main');
    if (layout !== 'app' || !box) return;
    const read = (): void => {
      const line = box.getBoundingClientRect().top + 90;
      const parts = [...(root.current?.querySelectorAll<HTMLElement>('[data-part]') ?? [])];
      const here = parts.findLast((part) => part.getBoundingClientRect().top <= line);
      setTab((here?.dataset.part as (typeof TABS)[number] | undefined) ?? 'Top');
    };
    box.addEventListener('scroll', read, { passive: true });
    return () => box.removeEventListener('scroll', read);
  }, [layout, product.id]);
  const similar = similarTo(product);
  const store = (
    <Go to={searchPath(product.brand)} className='text-[14px]'>
      {product.dept === 'Books' ? `by ${product.brand}` : `Visit the ${product.brand} Store`}
    </Go>
  );
  const rating = opinion ? (
    <button
      type='button'
      onClick={() => jump('Reviews')}
      className='flex items-center gap-1 text-[14px] whitespace-nowrap'
    >
      {opinion.stars.toFixed(1)} <Stars value={opinion.stars} size={16} />
      <span className={css.link}>({opinion.count.toLocaleString('en-US')})</span>
    </button>
  ) : (
    details && <span className='text-[14px] text-[#565959]'>No reviews yet</span>
  );
  const priceBlock = (
    <div>
      {price.deal && <DealBadge price={price} />}
      <div className='mt-1'>
        <PriceLine price={price} size='l' member={prime} />
      </div>
      {price.primeOnly && !prime && (
        <p className='mt-1 text-[13px]'>
          <Money cents={price.cents} /> with a Prime membership. <Go to='/prime'>Join Prime</Go>
        </p>
      )}
      {price.scalped && (
        <p className='mt-1 rounded border border-[#de7921] bg-[#fff8ef] p-2 text-[13px] leading-[18px]'>
          This card is in short supply. Third-party sellers currently ask more than the usual{' '}
          {plain(product.cents)}.
        </p>
      )}
      <p className='mt-1 flex items-center gap-1 text-[13px] text-[#565959]'>
        <Undo2 size={14} /> {returnsText(product, currentAddress())}
      </p>
    </div>
  );
  const heading = (
    <h1 className={cn(wide ? 'text-[24px] leading-8' : 'text-[15px] leading-[21px]')}>{product.title}</h1>
  );
  const shareIt = (
    <button
      type='button'
      aria-label='Share'
      onClick={() =>
        void share({
          text: product.title,
          url: `https://www.amazon.com/dp/${product.id}`,
          title: 'Share this product'
        })
      }
      className='grid size-9 place-items-center rounded-full bg-white/90 shadow-[0_1px_4px_rgba(15,17,17,.18)]'
    >
      <ShareIcon size={17} />
    </button>
  );
  const about = <About product={product} details={details} busy={busy} problem={problem} retry={load} />;
  const specs = product.specs.length ? product.specs : (details?.specs ?? []);
  const again = bought && (
    <Note className='mb-3'>
      Last purchased{' '}
      {new Date(bought.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}.{' '}
      <Go to={`/orders/${bought.id}`}>View order</Go>
    </Note>
  );

  return (
    <div ref={root} className='bg-white pb-10'>
      {layout === 'app' && (
        <div className='sticky top-0 z-20 flex border-b border-[#d5d9d9] bg-white'>
          {TABS.map((name) => (
            <button
              key={name}
              type='button'
              aria-current={tab === name}
              onClick={() => jump(name)}
              className={cn(
                'flex-1 border-b-[3px] py-2.5 text-[14px]',
                tab === name ? 'border-[#2162a1] font-bold text-[#2162a1]' : 'border-transparent'
              )}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      <div data-part='Top' className={cn(wide && 'mx-auto max-w-[1500px] px-5 pt-3')}>
        {wide ? (
          <>
            <Crumbs
              items={[
                { label: product.dept, to: `/s?i=${encodeURIComponent(product.dept)}` },
                ...product.crumbs.map((label) => ({ label, to: searchPath(label.toLowerCase()) }))
              ]}
            />
            {again}
            <div className='flex gap-6'>
              <div className='sticky top-3 w-[38%] max-w-[560px] shrink-0 self-start'>
                <Gallery product={product} wide />
                <span className='absolute top-1 right-1 flex gap-2'>{shareIt}</span>
              </div>
              <div className='min-w-0 flex-1 space-y-2'>
                {heading}
                {store}
                <div>{rating}</div>
                <Rule />
                {priceBlock}
                <Options product={product} choice={choice} onChange={setChoice} />
                {specs.length > 0 && (
                  <table className='my-2 text-[14px] leading-5'>
                    <tbody>
                      {specs.slice(0, 5).map(([name, value]) => (
                        <tr key={name}>
                          <th scope='row' className='py-1 pr-6 text-left align-top font-bold'>
                            {name}
                          </th>
                          <td className='py-1'>{value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <Rule />
                {about}
              </div>
              <BuyBox product={product} choice={choice} wide />
            </div>
          </>
        ) : (
          <>
            <div className='px-4 pt-3'>
              {again}
              <div className='flex items-start justify-between gap-3'>
                {store}
                {rating}
              </div>
              <div className='mt-1'>{heading}</div>
            </div>
            <div className='relative mt-2'>
              <Gallery product={product} wide={false} />
              <span className='absolute top-2 right-3 flex flex-col gap-2.5'>
                {shareIt}
                <HeartButton product={product} />
              </span>
            </div>
            <div className='mt-3 space-y-3 border-t-[6px] border-[#f0f2f2] px-4 pt-3'>
              <Options product={product} choice={choice} onChange={setChoice} />
              {priceBlock}
            </div>
            <BuyBox product={product} choice={choice} wide={false} />
          </>
        )}
      </div>
      <div
        className={cn(
          'space-y-8',
          wide ? 'mx-auto mt-8 max-w-[1500px] px-5' : 'border-t-[6px] border-[#f0f2f2] pt-4'
        )}
      >
        <div data-part='Details' className={cn('scroll-mt-14', !wide && 'space-y-5 px-4')}>
          {!wide && about}
          {specs.length > 0 && (
            <div className={cn(wide && 'max-w-[760px]')}>
              <h2 className='mb-3 text-[20px] leading-7 font-bold'>
                {product.dept === 'Books' ? 'Product details' : 'Product information'}
              </h2>
              <SpecTable rows={[...specs, ['ASIN', product.id]]} />
            </div>
          )}
          {!wide && product.options && (
            <p className='text-[13px] text-[#565959]'>{optionText(product, choice)}</p>
          )}
        </div>
        <Together product={product} />
        <div data-part='Related' className='scroll-mt-14'>
          <Shelf title='Products related to this item' products={similar} />
        </div>
        <Questions product={product} details={details} />
        <Rule />
        <div data-part='Reviews' className='scroll-mt-14'>
          <ReviewSection product={product} details={details} wide={wide} />
          {busy && !details && (
            <p className='flex items-center gap-2 px-4 py-6 text-[#565959] @3xl:px-0'>
              <Spinner size={16} color='#ff9900' /> Loading reviews…
            </p>
          )}
          {problem && !details && (
            <p className='px-4 py-4 text-[#565959] @3xl:px-0'>
              Reviews can’t be shown right now. {problem} <TextButton onClick={load}>Try again</TextButton>
            </p>
          )}
          {product.origin === 'invented' && (
            <p className='mt-4 flex items-center gap-2 px-4 text-[12px] text-[#565959] @3xl:px-0'>
              <SimMark provenance='simulated' /> This listing exists only in this world.
            </p>
          )}
        </div>
        {layout !== 'app' && (
          <button type='button' onClick={() => go('/history')} className={cn(css.link, 'px-4 @3xl:px-0')}>
            View your browsing history
          </button>
        )}
      </div>
    </div>
  );
}

/** "Added to cart", with a way on and things that fit. */
export function Added({ id }: { id: string }): React.JSX.Element {
  const product = useProduct(id);
  const { go } = useShop();
  const me = useMe();
  const cart = amazon.use((s) => s.cart);
  const address = useAddress();
  const lines = cart.filter((line) => !line.saved);
  const { itemsCents } = quote(lines, address ?? { countryCode: 'US', region: '' });
  const count = lines.reduce((sum, { quantity }) => sum + quantity, 0);
  return (
    <div className='min-h-full bg-white pb-10'>
      <Page width='max-w-[1100px]'>
        <div className='flex flex-wrap items-center gap-4 rounded-lg border border-[#d5d9d9] p-4'>
          {product && <Picture product={product} className='size-20 shrink-0' />}
          <div className='min-w-[160px] flex-1'>
            <p className='text-[18px] leading-6 font-bold text-[#0b7b3c]'>✓ Added to cart</p>
            {product && <p className='line-clamp-1 text-[#565959]'>{product.title}</p>}
          </div>
          <div className='w-full @2xl:w-[260px]'>
            <p className='mb-2 text-[16px]'>
              Cart subtotal: <b>{plain(itemsCents)}</b>
            </p>
            <Button
              className='mb-2 w-full'
              onClick={() => {
                beginCheckout();
                go(me ? '/checkout' : signInPath('/checkout'));
              }}
            >
              Proceed to checkout ({count} item{count === 1 ? '' : 's'})
            </Button>
            <Button tone='white' className='w-full' onClick={() => go('/cart')}>
              Go to Cart
            </Button>
          </div>
        </div>
      </Page>
      {product && (
        <div className='mx-auto max-w-[1100px] space-y-6 @3xl:px-5'>
          <Shelf title='Goes well with it' products={goesWith(product, 8)} />
          <Shelf title='Customers also looked at' products={similarTo(product)} />
        </div>
      )}
    </div>
  );
}
