import { useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { HOUR, useNow } from '@/kernel/clock';
import { CATALOGUE } from '../engine/catalogue';
import { boughtBefore } from '../engine/lists';
import { priceOf } from '../engine/pricing';
import { usePrime } from '../engine/prime';
import { shortTitle } from '../engine/products';
import { deals, forYou, seenLately } from '../engine/recommend';
import { saleAt } from '../engine/sales';
import { amazon } from '../engine/state';
import css from './amazon.module.css';
import { Button, Go, Picture, Title, useDrawings } from './kit';
import { ArrivingCards } from './arriving';
import { Shelf } from './pieces';
import { productPath, searchPath, signInPath, useMe, useShop } from './shop';
import type { Product } from '../engine/types';

const inShelf = (text: RegExp): Product[] => CATALOGUE.filter(({ crumbs }) => text.test(crumbs.join('>')));

interface Block {
  title: string;
  link: { label: string; to: string };
  products: Product[];
}

function useHome(): {
  blocks: Block[];
  picks: Product[];
  seen: Product[];
  dealsNow: Product[];
  again: Product[];
  sale: ReturnType<typeof saleAt>;
} {
  const now = useNow(HOUR);
  const history = amazon.use((s) => ({ searches: s.searches, seen: s.seen, orders: s.orders }));
  const hour = Math.floor(now / HOUR);
  return useMemo(() => {
    const picks = forYou(now);
    const seen = seenLately(16);
    const dealsNow = deals(now).slice(0, 20);
    const again = boughtBefore().map(({ product }) => product);
    const last = history.searches[0]?.text;
    const blocks: Block[] = [
      ...(last
        ? [
            {
              title: `More on “${last}”`,
              link: { label: 'See all results', to: searchPath(last) },
              products: picks.slice(0, 4)
            }
          ]
        : []),
      {
        title: 'Build your own AI machine',
        link: { label: 'Shop graphics cards', to: searchPath('graphics card') },
        products: inShelf(/Graphics Cards/).slice(0, 4)
      },
      {
        title: 'For the server room',
        link: { label: 'See racks, power and switches', to: searchPath('server rack') },
        products: [
          ...inShelf(/Servers$/).slice(0, 1),
          ...inShelf(/Server Racks/).slice(0, 1),
          ...inShelf(/Uninterruptible/).slice(0, 1),
          ...inShelf(/Switches/).slice(0, 1)
        ]
      },
      {
        title: 'A desk to work at',
        link: { label: 'Shop home office', to: searchPath('standing desk') },
        products: [
          ...inShelf(/Desks/).slice(0, 1),
          ...inShelf(/Chairs/).slice(0, 1),
          ...inShelf(/Monitors$/).slice(0, 1),
          ...inShelf(/Keyboards/).slice(0, 1)
        ]
      },
      {
        title: 'Read up on machine learning',
        link: { label: 'Shop books', to: '/s?i=Books' },
        products: inShelf(/Machine Learning/).slice(0, 4)
      },
      {
        title: 'New laptops',
        link: { label: 'Shop laptops', to: searchPath('laptop') },
        products: inShelf(/Laptops/).slice(0, 4)
      },
      {
        title: 'More memory, more room',
        link: { label: 'Shop SSDs and RAM', to: searchPath('ssd') },
        products: [...inShelf(/Solid State/).slice(0, 3), ...inShelf(/>Memory/).slice(0, 1)]
      },
      {
        title: 'Phones and chargers',
        link: { label: 'Shop cell phones', to: '/s?i=Cell+Phones+%26+Accessories' },
        products: inShelf(/Cell Phones|Chargers/).slice(0, 4)
      }
    ];
    return { blocks, picks, seen, dealsNow, again, sale: saleAt(now) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the history decides what is shown
  }, [hour, history]);
}

/* ------------------------------------------------------- app ------------------------------------------------------ */

const CARD_COLOURS = ['#ff6200', '#2a72b5', '#0e7a62', '#6d3bbd', '#c2185b'];

function BigCard({
  title,
  products,
  to,
  colour
}: {
  title: string;
  products: Product[];
  to: string;
  colour: string;
}): React.JSX.Element {
  return (
    <section
      className='w-[min(66cqw,290px)] shrink-0 snap-start rounded-lg p-3'
      style={{ background: colour }}
    >
      <Go to={to} plain>
        <Title className='mb-2.5 line-clamp-2 min-h-[50px] max-w-[200px] !text-[23px] !leading-[25px] text-white'>
          {title}
        </Title>
      </Go>
      <div className='grid grid-cols-2 gap-2'>
        {products.slice(0, 4).map((product) => (
          <Go key={product.id} to={productPath(product.id)} plain label={product.title}>
            <Picture product={product} bare className='aspect-[0.73] w-full rounded-md bg-white' />
          </Go>
        ))}
      </div>
    </section>
  );
}

function SmallCard({
  title,
  product,
  to,
  off
}: {
  title: string;
  product: Product;
  to?: string;
  off?: number;
}): React.JSX.Element {
  return (
    <Go
      to={to ?? productPath(product.id)}
      plain
      className='relative flex w-[136px] shrink-0 flex-col overflow-hidden rounded-lg border border-[#d5d9d9] bg-white p-2.5'
    >
      <span className={cn(css.display, 'line-clamp-2 min-h-[36px] text-[16px] leading-[18px]')}>{title}</span>
      <Picture product={product} bare className='mt-1.5 h-[104px] w-full' />
      {off ? (
        <span className='absolute inset-x-0 bottom-0 bg-[#cc0c39] py-0.5 text-center text-[12px] font-bold text-white'>
          Up to {off}% off
        </span>
      ) : null}
    </Go>
  );
}

function AppHome(): React.JSX.Element {
  const { blocks, picks, seen, dealsNow, again, sale } = useHome();
  const now = useNow(HOUR);
  const { go, path } = useShop();
  const me = useMe();
  useDrawings([...picks.slice(0, 8), ...seen.slice(0, 6)]);
  const cards = [
    { title: 'Recommended for you', products: picks.slice(0, 4), to: '/s?k=recommended' },
    { title: 'More top picks for you', products: picks.slice(4, 8), to: '/deals' },
    ...blocks.map(({ title, products, link }) => ({ title, products, to: link.to }))
  ];
  cards[0].to = productPath(picks[0]?.id ?? '');
  return (
    <div className='bg-white pb-6'>
      <div
        className={cn('flex snap-x scroll-pl-3 gap-2 overflow-x-auto px-3 pb-3', css.row)}
        style={{ background: 'linear-gradient(180deg,#ff7a24 0,#ff9a55 38%,#fff 88%)' }}
      >
        {cards.map((card, i) => (
          <BigCard key={card.title} {...card} colour={CARD_COLOURS[i % CARD_COLOURS.length]} />
        ))}
      </div>
      {!me && (
        <div className='mx-3 mb-4 rounded-lg border border-[#d5d9d9] p-4 text-center'>
          <p className='mb-2 text-[16px]'>Sign in for the best experience</p>
          <Button className='w-full' onClick={() => go(signInPath(path))}>
            Sign in securely
          </Button>
          <Go to='/register' className='mt-2 inline-block'>
            Create account
          </Go>
        </div>
      )}
      <ArrivingCards />
      <div className={cn('flex gap-2 overflow-x-auto px-3 pb-3', css.row)}>
        {seen.slice(0, 5).map((product) => (
          <SmallCard key={product.id} title='Keep shopping for' product={product} />
        ))}
        {dealsNow.slice(0, 4).map((product) => (
          <SmallCard
            key={`d${product.id}`}
            title={`${sale.name}: ${shortTitle(product.title, 26)}`}
            product={product}
            to='/deals'
            off={priceOf(product, now).off}
          />
        ))}
      </div>
      <Shelf
        title={sale.name}
        link={{ label: 'See all deals', to: '/deals' }}
        products={dealsNow}
        className='mt-3'
      />
      <Shelf
        title='Buy again'
        link={{ label: 'See more', to: '/buy-again' }}
        products={again}
        className='mt-5'
      />
      <Shelf title='Based on what you looked at' products={seen.length ? picks : []} className='mt-5' />
      {blocks.slice(0, 5).map((block) => (
        <Shelf
          key={block.title}
          title={block.title}
          link={block.link}
          products={block.products}
          className='mt-5'
        />
      ))}
    </div>
  );
}

/* ------------------------------------------------------ desktop ---------------------------------------------------- */

const HEROES = [
  { bg: 'linear-gradient(100deg,#0c4a6e,#38a3c7 60%,#d6f0f5)', ink: '#fff' },
  { bg: 'linear-gradient(100deg,#5b1e8c,#a855c7 55%,#f6d9f0)', ink: '#fff' },
  { bg: 'linear-gradient(100deg,#ffe3b8,#ffc46b 60%,#ff9d2e)', ink: '#0f1111' }
];

function Hero({
  slides
}: {
  slides: { title: string; line: string; to: string; products: Product[] }[];
}): React.JSX.Element {
  const [at, setAt] = useState(0);
  const slide = slides[at % slides.length];
  const { bg, ink } = HEROES[at % HEROES.length];
  const turn = (by: number): void => setAt((i) => (i + by + slides.length) % slides.length);
  return (
    <div className='relative h-[420px]' style={{ background: bg, color: ink }}>
      <Go to={slide.to} plain className='mx-auto flex h-[270px] max-w-[1400px] items-center gap-4 px-24'>
        <span className='min-w-0 flex-1'>
          <span className={cn(css.display, 'block text-[42px] leading-[46px]')}>{slide.title}</span>
          <span className='mt-1 block text-[20px] leading-7'>{slide.line}</span>
        </span>
        <span className='flex shrink-0 gap-3'>
          {slide.products.slice(0, 3).map((product) => (
            <Picture key={product.id} product={product} bare className='size-[176px] rounded-2xl bg-white' />
          ))}
        </span>
      </Go>
      {([-1, 1] as const).map((by) => (
        <button
          key={by}
          type='button'
          aria-label={by < 0 ? 'Previous slide' : 'Next slide'}
          onClick={() => turn(by)}
          className={cn(
            'absolute top-0 grid h-[250px] w-20 place-items-center text-[#0f1111] focus-visible:outline-2',
            by < 0 ? 'left-0' : 'right-0'
          )}
        >
          {by < 0 ? (
            <ChevronLeft size={44} strokeWidth={1.3} />
          ) : (
            <ChevronRight size={44} strokeWidth={1.3} />
          )}
        </button>
      ))}
      <div className='pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#e3e6e6] to-transparent' />
    </div>
  );
}

function QuadCard({ title, link, products }: Block): React.JSX.Element {
  return (
    <section className='flex flex-col bg-white p-5'>
      <Title className='mb-3 min-h-[27px]'>{title}</Title>
      <div className='grid flex-1 grid-cols-2 gap-x-4 gap-y-3'>
        {products.slice(0, 4).map((product) => (
          <Go key={product.id} to={productPath(product.id)} plain>
            <Picture product={product} className='aspect-[1.2] w-full' />
            <span className='mt-1 line-clamp-1 text-[12px] leading-4'>{shortTitle(product.title, 34)}</span>
          </Go>
        ))}
      </div>
      <Go to={link.to} className='mt-4 text-[13px]'>
        {link.label}
      </Go>
    </section>
  );
}

function DeskHome(): React.JSX.Element {
  const { blocks, picks, seen, dealsNow, again, sale } = useHome();
  const { go, path, layout } = useShop();
  const me = useMe();
  const prime = usePrime();
  const top = useRef<HTMLDivElement>(null);
  useDrawings(picks.slice(0, 8));
  return (
    <div ref={top} className='bg-[#e3e6e6] pb-8'>
      {layout === 'desk' ? (
        <Hero
          slides={[
            { title: sale.name, line: 'Reduced today, while stock lasts', to: '/deals', products: dealsNow },
            {
              title: 'Hardware for your own models',
              line: 'Graphics cards, memory and everything around them',
              to: searchPath('graphics card'),
              products: inShelf(/Graphics Cards/)
            },
            {
              title: 'Work from a better desk',
              line: 'Standing desks, chairs and screens',
              to: searchPath('standing desk'),
              products: inShelf(/Desks|Chairs|Monitors$/)
            }
          ]}
        />
      ) : null}
      <div
        className={cn(
          'relative mx-auto max-w-[1500px] px-5',
          layout === 'desk' ? '-mt-[170px]' : 'px-0 pt-3'
        )}
      >
        <div className='grid grid-cols-1 gap-5 @2xl:grid-cols-2 @5xl:grid-cols-4'>
          {me ? (
            <div className='@2xl:hidden'>
              <ArrivingCards />
            </div>
          ) : null}
          {blocks.slice(0, me ? 4 : 3).map((block) => (
            <QuadCard key={block.title} {...block} />
          ))}
          {!me && (
            <div className='flex flex-col gap-5'>
              <section className='bg-white p-5'>
                <Title className='mb-3'>Sign in for the best experience</Title>
                <Button className='w-full' onClick={() => go(signInPath(path))}>
                  Sign in securely
                </Button>
              </section>
              <Go
                to='/prime'
                plain
                className='flex flex-1 flex-col justify-center bg-[#0b3a8f] p-6 text-white'
              >
                <span className={cn(css.display, 'text-[27px] leading-[29px]')}>
                  Fast, free delivery with Prime
                </span>
                <span className='mt-2'>
                  {prime.trialAvailable ? 'Try it free for 30 days' : 'See your membership'}
                </span>
              </Go>
            </div>
          )}
        </div>
        {me && (
          <div className='mt-5 hidden bg-white py-5 @2xl:block'>
            <ArrivingCards />
            <Shelf
              title={`${sale.name} for you`}
              link={{ label: 'See all deals', to: '/deals' }}
              products={dealsNow}
              className='px-5'
            />
          </div>
        )}
        {!me && (
          <div className='mt-5 bg-white p-5'>
            <Shelf title={sale.name} link={{ label: 'See all deals', to: '/deals' }} products={dealsNow} />
          </div>
        )}
        <div className='mt-5 grid gap-5 @2xl:grid-cols-2 @5xl:grid-cols-4'>
          {blocks.slice(me ? 4 : 3, me ? 8 : 7).map((block) => (
            <QuadCard key={block.title} {...block} />
          ))}
        </div>
        {again.length > 0 && (
          <div className='mt-5 bg-white p-5'>
            <Shelf title='Buy again' link={{ label: 'See more', to: '/buy-again' }} products={again} />
          </div>
        )}
        {seen.length > 0 && (
          <div className='mt-5 bg-white p-5'>
            <Shelf
              title='Your browsing history'
              link={{ label: 'View or edit', to: '/history' }}
              products={seen}
              small
            />
          </div>
        )}
        <div className='mt-5 bg-white p-5'>
          <Shelf title={seen.length ? 'Based on what you looked at' : 'Popular right now'} products={picks} />
        </div>
      </div>
    </div>
  );
}

export const Home = (): React.JSX.Element => (useShop().layout === 'app' ? <AppHome /> : <DeskHome />);
