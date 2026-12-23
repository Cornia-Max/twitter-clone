import { useState } from 'react';
import cn from 'clsx';
import { Globe, Lock, MoreVertical, Share as ShareIcon } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { share, toast } from '@/os/api';
import { Menu } from '@/ui/menu';
import { useAccount } from '@/world/accounts';
import { localText } from '../../shared/zone';
import { addToCart } from '../engine/cart';
import { changeList, newList, removeList } from '../engine/lists';
import { priceOf, stockOf } from '../engine/pricing';
import { productById, shortTitle } from '../engine/products';
import { returnableUntil } from '../engine/returns';
import { amazon } from '../engine/state';
import css from './amazon.module.css';
import {
  Button,
  Field,
  Go,
  Page,
  PageTitle,
  Picture,
  plain,
  PriceLine,
  RatingLine,
  TextButton,
  useDrawings
} from './kit';
import { StockText, Tile } from './pieces';
import { useShop } from './shop';
import type { WishList } from '../engine/state';

function NewList({ onDone }: { onDone: (id: string) => void }): React.JSX.Element {
  const [name, setName] = useState('');
  const [open, setOpen] = useState(false);
  return (
    <form
      className='mb-4 max-w-[380px] space-y-3 rounded-lg border border-[#d5d9d9] p-4'
      onSubmit={(event) => {
        event.preventDefault();
        onDone(newList(name || 'Shopping List', open));
      }}
    >
      <Field
        label='List name (required)'
        value={name}
        placeholder='Shopping List'
        onChange={(event) => setName(event.target.value)}
      />
      <label className='flex gap-2'>
        <input
          type='checkbox'
          checked={open}
          onChange={(event) => setOpen(event.target.checked)}
          className='accent-[#2162a1]'
        />
        Public: friends and fans can find it and send you things
      </label>
      <Button type='submit'>Create List</Button>
    </form>
  );
}

function ListView({ list }: { list: WishList }): React.JSX.Element {
  const now = useNow(MINUTE);
  const { go } = useShop();
  const [name, setName] = useState<string | null>(null);
  const rows = list.items.flatMap((item) => {
    const product = productById(item.productId);
    return product ? [{ item, product }] : [];
  });
  useDrawings(rows.map(({ product }) => product));
  return (
    <section className='min-w-0 flex-1'>
      <div className='mb-1 flex items-center gap-2'>
        {name === null ? (
          <h2 className='min-w-0 flex-1 truncate text-[21px] leading-7 font-bold'>{list.name}</h2>
        ) : (
          <form
            className='flex flex-1 gap-2'
            onSubmit={(event) => {
              event.preventDefault();
              if (name.trim()) changeList(list.id, (l) => void (l.name = name.trim().slice(0, 50)));
              setName(null);
            }}
          >
            <input
              autoFocus
              aria-label='List name'
              value={name}
              onChange={(event) => setName(event.target.value)}
              className='h-9 min-w-0 flex-1 rounded border border-[#888c8c] px-2'
            />
            <Button small type='submit'>
              Save
            </Button>
          </form>
        )}
        <Menu
          align='end'
          className={cn(css.root, 'w-[210px]')}
          items={[
            { label: 'Rename', onSelect: () => setName(list.name) },
            {
              label: list.public ? 'Make private' : 'Make public',
              onSelect: () => changeList(list.id, (l) => void (l.public = !l.public))
            },
            { label: 'Delete list', onSelect: () => removeList(list.id) }
          ]}
          trigger={
            <button
              type='button'
              aria-label='List options'
              className='grid size-9 place-items-center rounded-full hover:bg-[#f0f2f2]'
            >
              <MoreVertical size={19} />
            </button>
          }
        />
      </div>
      <p className='mb-3 flex items-center gap-3 text-[13px] text-[#565959]'>
        <span className='flex items-center gap-1'>
          {list.public ? <Globe size={13} /> : <Lock size={13} />} {list.public ? 'Public' : 'Private'}
        </span>
        {list.public && (
          <button
            type='button'
            className={cn(css.link, 'flex items-center gap-1')}
            onClick={() =>
              void share({
                text: `My Amazon list: ${list.name}`,
                url: `https://www.amazon.com/lists?id=${list.id}`,
                title: 'Share list'
              })
            }
          >
            <ShareIcon size={13} /> Send list to others
          </button>
        )}
      </p>
      {rows.map(({ item, product }) => {
        const price = priceOf(product, now);
        const less = item.cents - price.cents;
        return (
          <article key={product.id} className='flex gap-4 border-t border-[#d5d9d9] py-4'>
            <Go to={`/dp/${product.id}`} plain label={product.title} className='shrink-0'>
              <Picture product={product} className='size-[110px] @2xl:size-[140px]' />
            </Go>
            <div className='min-w-0 flex-1 space-y-0.5'>
              <Go to={`/dp/${product.id}`} className='line-clamp-2'>
                {product.title}
              </Go>
              <RatingLine product={product} />
              <PriceLine price={price} />
              {less >= 100 && (
                <p className='text-[13px]'>
                  <b>Price dropped {Math.round((less / item.cents) * 100)}%</b> (was {plain(item.cents)} when
                  added)
                </p>
              )}
              <StockText product={product} />
              <p className='text-[12px] text-[#565959]'>
                Item added {localText(item.addedAt, { month: 'long', day: 'numeric', year: 'numeric' })}
              </p>
              <span className='flex flex-wrap items-center gap-3 pt-1.5'>
                <Button
                  small
                  disabled={stockOf(product, now).left === 0}
                  onClick={() => {
                    if (product.options?.length) return go(`/dp/${product.id}`);
                    addToCart(product);
                    toast('Added to cart', { label: 'View cart', run: () => go('/cart') });
                  }}
                >
                  {product.options?.length ? 'See options' : 'Add to Cart'}
                </Button>
                <TextButton
                  className='text-[13px]'
                  onClick={() =>
                    changeList(
                      list.id,
                      (l) => void (l.items = l.items.filter((i) => i.productId !== product.id))
                    )
                  }
                >
                  Remove
                </TextButton>
              </span>
            </div>
          </article>
        );
      })}
      {!rows.length && (
        <p className='border-t border-[#d5d9d9] py-8 text-center text-[#565959]'>
          There are no items in this list. Add items you want to shop for.
        </p>
      )}
    </section>
  );
}

export function Lists(): React.JSX.Element {
  const { wide, params } = useShop();
  const lists = amazon.use((s) => s.lists);
  const [id, setId] = useState(params.get('id') ?? lists[0]?.id);
  const [making, setMaking] = useState(false);
  const current = lists.find((list) => list.id === id) ?? lists[0];
  return (
    <Page width='max-w-[1100px]'>
      <div className='mb-4 flex items-center justify-between'>
        <PageTitle>Your Lists</PageTitle>
        <TextButton onClick={() => setMaking(!making)}>{making ? 'Cancel' : 'Create a List'}</TextButton>
      </div>
      {making && (
        <NewList
          onDone={(made) => {
            setId(made);
            setMaking(false);
          }}
        />
      )}
      {current ? (
        <div className={cn(wide && 'flex gap-8')}>
          <nav
            className={cn(wide ? 'w-[220px] shrink-0 space-y-1' : 'mb-4 flex gap-2 overflow-x-auto', css.row)}
          >
            {lists.map((list) => (
              <button
                key={list.id}
                type='button'
                aria-current={list.id === current.id}
                onClick={() => setId(list.id)}
                className={cn(
                  wide
                    ? 'block w-full rounded px-3 py-2.5 text-left'
                    : 'h-9 shrink-0 rounded-full border border-[#888c8c] px-4',
                  list.id === current.id ? 'bg-[#f0f2f2] font-bold' : 'hover:bg-[#f7fafa]'
                )}
              >
                {list.name}
                {wide && (
                  <span className='block text-[12px] font-normal text-[#565959]'>
                    {list.items.length} items
                  </span>
                )}
              </button>
            ))}
          </nav>
          <ListView key={current.id} list={current} />
        </div>
      ) : (
        !making && (
          <div className='py-8 text-center'>
            <p className='text-[18px]'>Keep things you want in one place.</p>
            <p className='mt-1 mb-4 text-[#565959]'>
              You see when their price drops. Others can see a list only when you make it public.
            </p>
            <Button onClick={() => setMaking(true)}>Create a List</Button>
          </div>
        )
      )}
    </Page>
  );
}

export function BrowsingHistory(): React.JSX.Element {
  const seen = amazon.use((s) => s.seen);
  const products = seen.flatMap(({ productId }) => productById(productId) ?? []);
  useDrawings(products.slice(0, 24));
  return (
    <Page width='max-w-[1200px]'>
      <div className='mb-4 flex items-center justify-between'>
        <PageTitle>Your Browsing History</PageTitle>
        {products.length > 0 && (
          <TextButton onClick={() => amazon.set((s) => void (s.seen = []))}>Remove all items</TextButton>
        )}
      </div>
      {products.length ? (
        <div className='grid grid-cols-2 gap-x-4 gap-y-7 @2xl:grid-cols-4 @5xl:grid-cols-5'>
          {products.map((product) => (
            <div key={product.id}>
              <Tile product={product} />
              <TextButton
                className='mt-1 text-[13px]'
                onClick={() =>
                  amazon.set((s) => void (s.seen = s.seen.filter((entry) => entry.productId !== product.id)))
                }
              >
                Remove from view
              </TextButton>
            </div>
          ))}
        </div>
      ) : (
        <p className='py-8 text-[#565959]'>
          You have no recently viewed items. After viewing product pages, look here to find them again.
        </p>
      )}
    </Page>
  );
}

/** What the player owns from here. Also what others in the world learn through `order.delivered`. */
export function Stuff(): React.JSX.Element {
  const me = useAccount('amazon');
  const { wide } = useShop();
  const orders = amazon.use((s) => s.orders).filter(({ accountId }) => accountId === me?.id);
  const things = orders.flatMap((order) =>
    order.parcels
      .filter(({ deliveredAt, fate }) => deliveredAt && fate !== 'stolen')
      .flatMap((parcel) =>
        parcel.lines
          .map((i) => ({
            order,
            parcel,
            line: order.lines[i],
            left: order.lines[i].quantity - order.lines[i].gone
          }))
          .filter(({ left }) => left > 0)
      )
  );
  const worth = things.reduce((sum, { line, left }) => sum + line.unitCents * left, 0);
  const count = things.reduce((n, { left }) => n + left, 0);
  const now = useNow(MINUTE);
  return (
    <Page width='max-w-[900px]'>
      <PageTitle>Your stuff</PageTitle>
      <p className='mt-1 mb-4 text-[#565959]'>
        {things.length
          ? `${count} ${count === 1 ? 'thing' : 'things'}, bought for ${plain(worth)}`
          : 'Everything that was delivered to you will be listed here.'}
      </p>
      <ul className='divide-y divide-[#d5d9d9] border-y border-[#d5d9d9]'>
        {things.map(({ order, parcel, line, left }) => {
          const product = productById(line.productId);
          const until = returnableUntil(order, parcel);
          return (
            <li
              key={`${parcel.id}${line.productId}${line.choice.join()}`}
              className='flex items-center gap-4 py-3'
            >
              {product && <Picture product={product} className='size-[72px] shrink-0' />}
              <div className='min-w-0 flex-1'>
                <Go to={`/dp/${line.productId}`} className='line-clamp-2'>
                  {left > 1 ? `${left} x ` : ''}
                  {wide ? line.title : shortTitle(line.title)}
                </Go>
                <p className='text-[13px] text-[#565959]'>
                  Since{' '}
                  {localText(parcel.deliveredAt ?? order.at, {
                    month: 'long',
                    day: 'numeric',
                    year: 'numeric'
                  })}
                  {parcel.fate === 'damaged' && '. Arrived broken'}
                  {until &&
                    until > now &&
                    `. Can go back until ${localText(until, { month: 'short', day: 'numeric' })}`}
                </p>
              </div>
              <Go to={`/orders/${order.id}`} className='shrink-0 text-[13px]'>
                View order
              </Go>
            </li>
          );
        })}
      </ul>
    </Page>
  );
}
