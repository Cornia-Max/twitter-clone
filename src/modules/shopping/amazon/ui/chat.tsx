import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ChevronDown, MoreVertical, RotateCcw, SendHorizontal } from 'lucide-react';
import { brainAvailable } from '@/brain';
import { Menu } from '@/ui/menu';
import { SimMark } from '@/ui/sim-mark';
import { useAccount } from '@/world/accounts';
import { localText } from '../../shared/zone';
import { alexa, askAlexa } from '../engine/alexa';
import { priceOf } from '../engine/pricing';
import { productById, shortTitle } from '../engine/products';
import { amazon } from '../engine/state';
import { askSupport, endChat, startChat, watchChat } from '../engine/support';
import css from './amazon.module.css';
import { Go, Note, Picture, PriceLine, RatingLine, TextButton, useDrawings } from './kit';
import { AlexaMark } from './icons';
import { AddButton, DeliveryText } from './pieces';
import { NeedsSignIn } from './orders';
import { productPath, searchPath, useShop } from './shop';
import type { ReactNode } from 'react';
import type { AlexaLine } from '../engine/alexa';

/** Keeps the newest line in view while something is written. */
function useBottom(key: unknown): React.RefObject<HTMLDivElement | null> {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' });
  }, [key]);
  return box;
}

function Composer({
  placeholder,
  onSend,
  busy,
  start
}: {
  placeholder: string;
  onSend: (text: string) => void;
  busy?: boolean;
  start?: ReactNode;
}): React.JSX.Element {
  const [text, setText] = useState('');
  return (
    <form
      className='flex items-center gap-2 border-t border-[#d5d9d9] bg-white p-3'
      onSubmit={(event) => {
        event.preventDefault();
        if (!text.trim() || busy) return;
        onSend(text);
        setText('');
      }}
    >
      {start}
      <input
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        enterKeyHint='send'
        className='h-11 min-w-0 flex-1 rounded-full border border-[#888c8c] px-4 text-[15px] outline-none focus:shadow-[0_0_0_3px_#c8f3fa]'
      />
      <button
        type='submit'
        aria-label='Send'
        disabled={!text.trim() || busy}
        className='grid size-11 shrink-0 place-items-center rounded-full bg-[#ffd814] disabled:opacity-40'
      >
        <SendHorizontal size={19} />
      </button>
    </form>
  );
}

const Dots = (): React.JSX.Element => (
  <span className='flex w-fit gap-1 rounded-2xl bg-[#f0f2f2] px-4 py-3.5' aria-label='Typing'>
    {[0, 1, 2].map((i) => (
      <span
        key={i}
        className='size-1.5 animate-bounce rounded-full bg-[#888c8c]'
        style={{ animationDelay: `${i * 140}ms` }}
      />
    ))}
  </span>
);

const TOPICS = [
  'Where is my package?',
  'Something arrived damaged',
  'I want to return an item',
  'A charge I don’t recognize'
];

export function Support(): React.JSX.Element {
  const me = useAccount('amazon');
  const chat = amazon.use((s) => s.chat);
  const orders = amazon.use((s) => s.orders).filter(({ accountId }) => accountId === me?.id);
  const box = useBottom(`${chat.lines.length}${chat.typing}`);
  const about = orders.find(({ id }) => id === chat.orderId);
  useEffect(() => watchChat(), []);
  return (
    <NeedsSignIn>
      <div className='mx-auto flex h-full max-w-[760px] flex-col bg-white @3xl:border-x @3xl:border-[#d5d9d9]'>
        <div className='flex items-center gap-3 border-b border-[#d5d9d9] px-4 py-3'>
          <div className='min-w-0 flex-1'>
            <h1 className='text-[17px] leading-6 font-bold'>
              Amazon Customer Service <SimMark provenance='simulated' />
            </h1>
            {about && (
              <p className='truncate text-[13px] text-[#565959]'>
                About order {about.id}: {shortTitle(about.lines[0].title, 40)}
              </p>
            )}
          </div>
          {chat.lines.length > 0 && <TextButton onClick={endChat}>End chat</TextButton>}
        </div>
        <div ref={box} className='min-h-0 flex-1 space-y-2 overflow-y-auto p-4'>
          {!chat.lines.length && (
            <div>
              <p className='text-[20px] leading-7'>
                Hi{me ? ` ${me.displayName.split(' ')[0]}` : ''}, what can we help you with?
              </p>
              {!about && orders.length > 0 && (
                <>
                  <p className='mt-4 mb-2 font-bold'>Choose the order it is about</p>
                  {orders.slice(0, 4).map((order) => {
                    const product = productById(order.lines[0].productId);
                    return (
                      <button
                        key={order.id}
                        type='button'
                        onClick={() => startChat(order.id)}
                        className='mb-2 flex w-full items-center gap-3 rounded-lg border border-[#d5d9d9] p-2.5 text-left hover:bg-[#f7fafa]'
                      >
                        {product && <Picture product={product} className='size-12 shrink-0' />}
                        <span className='min-w-0'>
                          <span className='line-clamp-1'>{order.lines[0].title}</span>
                          <span className='text-[13px] text-[#565959]'>
                            {localText(order.at, { month: 'long', day: 'numeric' })}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </>
              )}
              <div className='mt-4 flex flex-wrap gap-2'>
                {TOPICS.map((topic) => (
                  <button
                    key={topic}
                    type='button'
                    onClick={() => askSupport(topic)}
                    className='rounded-full border border-[#888c8c] px-3.5 py-1.5 hover:bg-[#f7fafa]'
                  >
                    {topic}
                  </button>
                ))}
              </div>
            </div>
          )}
          {chat.lines.map((line, i) => (
            <div
              key={i}
              className={cn('flex flex-col', line.from === 'player' ? 'items-end' : 'items-start')}
            >
              <p
                className={cn(
                  'max-w-[82%] rounded-2xl px-3.5 py-2 text-[15px] leading-[21px] break-words whitespace-pre-line',
                  line.from === 'player' ? 'rounded-br-md bg-[#d9f0f5]' : 'rounded-bl-md bg-[#f0f2f2]'
                )}
              >
                {line.text}
              </p>
              {chat.lines[i + 1]?.from !== line.from && (
                <span className='mt-0.5 px-1 text-[11px] text-[#565959]'>
                  {localText(line.at, { hour: 'numeric', minute: '2-digit' })}
                </span>
              )}
            </div>
          ))}
          {chat.typing && <Dots />}
          {!brainAvailable('live') && chat.lines.at(-1)?.from === 'player' && (
            <Note tone='warn'>
              All associates are busy right now. We’ll answer as soon as someone is free, and send you a
              notification.
            </Note>
          )}
        </div>
        <Composer placeholder='Type your message' onSend={askSupport} />
      </div>
    </NeedsSignIn>
  );
}

/* ------------------------------------------------- Alexa for Shopping ------------------------------------------------ */

const AlexaWord = (): React.JSX.Element => (
  <span className='flex items-center gap-1.5 text-[15px]'>
    <i className='bg-gradient-to-r from-[#1a45ff] to-[#19b7ff] bg-clip-text text-[19px] font-bold text-transparent'>
      alexa
    </i>{' '}
    for shopping
  </span>
);

function Offer({ id }: { id: string }): React.JSX.Element | null {
  const product = productById(id);
  if (!product) return null;
  return (
    <article className='flex overflow-hidden rounded-lg border border-[#d5d9d9] bg-white'>
      <Go to={productPath(id)} plain label={product.title} className='w-[112px] shrink-0 bg-[#f7f7f7]'>
        <Picture product={product} className='size-full' />
      </Go>
      <div className='min-w-0 flex-1 p-3'>
        <Go to={productPath(id)} plain className='line-clamp-2 leading-[19px]'>
          {product.title}
        </Go>
        <RatingLine product={product} short />
        <PriceLine price={priceOf(product)} />
        <div>
          <DeliveryText product={product} short />
        </div>
        <AddButton product={product} className='mt-1.5 !min-h-[32px]' />
      </div>
    </article>
  );
}

function Answer({ line, last }: { line: AlexaLine; last: boolean }): React.JSX.Element {
  const { go } = useShop();
  useDrawings((line.products ?? []).flatMap((id) => productById(id) ?? []));
  return (
    <div className='space-y-3'>
      <p className='text-[15px] leading-[22px] break-words whitespace-pre-line'>{line.text}</p>
      {line.products?.map((id) => (
        <Offer key={id} id={id} />
      ))}
      {line.searches?.map((query) => (
        <Go key={query} to={searchPath(query)} className='mr-4 inline-block'>
          See more: {query}
        </Go>
      ))}
      {last && !!line.followUps?.length && (
        <div className='flex flex-wrap gap-2'>
          {line.followUps.map((question) => (
            <button
              key={question}
              type='button'
              onClick={() => void askAlexa(question)}
              className='rounded-full border border-[#9dc7ff] bg-[#f3f8ff] px-3 py-1.5 text-left text-[13px] leading-[18px] text-[#1050b5]'
            >
              {question}
            </button>
          ))}
        </div>
      )}
      {last && line.products && (
        <button type='button' className='sr-only' onClick={() => go('/')}>
          Home
        </button>
      )}
    </div>
  );
}

const STARTERS = [
  'What do I need to run a 70B model at home?',
  'Compare used RTX 3090 cards with an RTX 5090',
  'Which UPS fits a machine with two graphics cards?',
  'A quiet keyboard for late nights'
];

export function Alexa(): React.JSX.Element {
  const { params, back, go } = useShop();
  const { lines, productId, busy } = alexa.use((s) => s);
  const [problem, setProblem] = useState<string | null>(null);
  const wanted = params.get('p');
  const question = params.get('q');
  const asked = useRef(false);
  const box = useBottom(`${lines.length}${busy}`);
  const product = productId ? productById(productId) : undefined;
  const ask = (text: string): void => {
    setProblem(null);
    void askAlexa(text).then((trouble) => {
      if (trouble) setProblem(trouble);
    });
  };
  useEffect(() => {
    if (wanted && productById(wanted)) alexa.set((s) => void (s.productId = wanted));
    if (!question || asked.current) return;
    asked.current = true;
    go(wanted ? `/alexa?p=${wanted}` : '/alexa', { replace: true });
    ask(question);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a question that came with the link
  }, [wanted, question]);
  return (
    <div className='mx-auto flex h-full max-w-[760px] flex-col bg-white @3xl:border-x @3xl:border-[#d5d9d9]'>
      <div className='flex h-[52px] items-center gap-2 border-b border-[#e7e9e9] px-3'>
        <button type='button' aria-label='Close' onClick={back} className='grid size-9 place-items-center'>
          <ChevronDown size={22} />
        </button>
        <AlexaWord />
        <SimMark provenance='simulated' />
        <span className='flex-1' />
        {lines.length > 0 && (
          <button
            type='button'
            aria-label='New conversation'
            onClick={() => alexa.set((s) => Object.assign(s, { lines: [], productId: null }))}
            className='grid size-9 place-items-center'
          >
            <RotateCcw size={18} />
          </button>
        )}
        <Menu
          align='end'
          className={cn(css.root, 'w-[200px]')}
          items={[
            { label: 'Browsing history', onSelect: () => go('/history') },
            { label: 'Customer service', onSelect: () => go('/chat') }
          ]}
          trigger={
            <button type='button' aria-label='More' className='grid size-9 place-items-center'>
              <MoreVertical size={19} />
            </button>
          }
        />
      </div>
      <div ref={box} className='min-h-0 flex-1 space-y-4 overflow-y-auto p-4'>
        {!lines.length && (
          <div className='pt-6 text-center'>
            <AlexaMark size={56} className='mx-auto' />
            <p className={cn(css.display, 'mt-2 text-[24px] leading-8')}>What are you shopping for?</p>
            <div className='mx-auto mt-5 grid max-w-[460px] gap-2'>
              {STARTERS.map((text) => (
                <button
                  key={text}
                  type='button'
                  onClick={() => ask(text)}
                  className='rounded-xl border border-[#d5d9d9] px-4 py-3 text-left hover:bg-[#f7fafa]'
                >
                  {text}
                </button>
              ))}
            </div>
          </div>
        )}
        {lines.map((line, i) =>
          line.from === 'player' ? (
            <p
              key={i}
              className='ml-auto w-fit max-w-[82%] rounded-2xl rounded-br-md bg-[#eceff0] px-3.5 py-2 text-[15px] leading-[21px] break-words'
            >
              {line.text}
            </p>
          ) : (
            <Answer key={i} line={line} last={i === lines.length - 1} />
          )
        )}
        {busy && <Dots />}
        {problem && (
          <Note tone='warn'>
            {problem === 'no_key'
              ? 'Alexa needs a Claude key. Add one in Settings, then ask again.'
              : 'Alexa can’t answer right now. Try again in a moment.'}
          </Note>
        )}
      </div>
      {product && (
        <div className='flex items-center gap-2 border-t border-[#e7e9e9] px-3 py-1.5 text-[13px]'>
          <Picture product={product} className='size-9 shrink-0' />
          <span className='min-w-0 flex-1 truncate'>About: {shortTitle(product.title)}</span>
          <TextButton onClick={() => alexa.set((s) => void (s.productId = null))}>Remove</TextButton>
        </div>
      )}
      <Composer placeholder='Ask a shopping question' onSend={ask} busy={busy} />
    </div>
  );
}
