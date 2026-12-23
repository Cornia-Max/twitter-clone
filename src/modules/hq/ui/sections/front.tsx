import { useState } from 'react';
import cn from 'clsx';
import { ArrowUp, ExternalLink, RotateCw, Undo2 } from 'lucide-react';
import { openUrl } from '@/os/api';
import { siteOf, useSite, versionsOf } from '@/world/sites';
import { frontParts } from '@/world/console-sections';
import { timeAgo } from '@/ui/format';
import { LivePage } from '@/ui/live-page';
import { Spinner } from '@/ui/spinner';
import { front, ordersFor, sayFront, takeBackFront } from '../../engine/front';
import { Badge, Block, Button, Empty, HOVER, LINE, Page, QUIET, Row, useConsole } from '../kit';
import type { FrontOrder, FrontPiece } from '../../engine/front';

/** A page as large as on a phone, shown at half its size, so that two of them stand next to each other. */
const Half = ({
  title,
  url,
  original,
  onOpen
}: {
  title: string;
  url: string;
  original?: boolean;
  onOpen: () => void;
}): React.JSX.Element => (
  <figure className='min-w-0 flex-1'>
    <figcaption className='mb-1.5 text-[13px] font-medium'>{title}</figcaption>
    <button
      type='button'
      aria-label={`${title}: open ${url}`}
      onClick={onOpen}
      className={cn(
        'relative block h-[min(340px,48cqh)] min-h-[260px] w-full cursor-pointer overflow-hidden rounded-[10px] border bg-white outline-none focus-visible:ring-2 focus-visible:ring-[var(--ac)]/60',
        LINE
      )}
    >
      {/* The tap belongs to the button: inside the small picture nothing can be aimed at. */}
      <div className='pointer-events-none absolute top-0 left-0 h-[200%] w-[200%] origin-top-left scale-50'>
        <LivePage url={url} original={original} className='size-full' />
      </div>
    </button>
  </figure>
);

const pieceText = (piece: FrontPiece): string =>
  piece.kind === 'part'
    ? `${piece.label}: ${piece.after || 'as usual again'}`
    : piece.kind === 'page'
      ? `New page ${new URL(piece.url).pathname}`
      : `Changed ${piece.path === '/' ? 'the home page' : piece.path}`;

function Said({
  order,
  newest,
  onAgain
}: {
  order: FrontOrder;
  newest: boolean;
  /** Says the same once more. Not while something is being done. */
  onAgain?: () => void;
}): React.JSX.Element {
  const gone = order.state === 'undone';
  return (
    <Row className='items-start py-3!'>
      <span className='min-w-0 flex-1'>
        <span className={cn('block text-[14px] leading-5 whitespace-pre-line', gone && QUIET)}>
          {order.words}
        </span>
        {order.pieces.map((piece) => (
          <span key={pieceText(piece)} className={cn('block text-[12.5px] leading-[18px]', QUIET)}>
            {piece.kind === 'page' && !gone ? (
              <button type='button' className='underline' onClick={() => openUrl(piece.url)}>
                {pieceText(piece)}
              </button>
            ) : (
              pieceText(piece)
            )}
          </span>
        ))}
        <span className={cn('block text-[12.5px] leading-[18px]', QUIET)}>
          {order.state === 'busy' ? '' : `${order.note} · `}
          {timeAgo(order.at)}
        </span>
      </span>
      {order.state === 'busy' && <Spinner size={16} label={order.note} />}
      {order.state === 'done' && (
        <Button
          look={newest ? 'plain' : 'ghost'}
          icon={<Undo2 size={14} />}
          onClick={() => void takeBackFront(order.id)}
        >
          Take back
        </Button>
      )}
      {gone && <Badge>Taken back</Badge>}
      {order.state === 'asked' && <Badge tone='accent'>Asks you</Badge>}
      {order.state === 'failed' && (
        <span className='flex shrink-0 flex-col items-end gap-1.5'>
          <Badge tone='warn'>Not done</Badge>
          {onAgain && (
            <Button icon={<RotateCw size={14} />} onClick={onAgain}>
              Try again
            </Button>
          )}
        </span>
      )}
    </Row>
  );
}

/** One field for everything the public sees. What is said there is online a minute later. */
export function Front(): React.JSX.Element {
  const { firm } = useConsole();
  const [text, setText] = useState('');
  const { items } = front.use((s) => ({ items: s.items }));
  const orders = ordersFor(firm.id, items);
  const host = siteOf(firm.id) ?? firm.domain;
  const url = host ? `https://${host}/` : '';
  useSite(url || 'https://none.invalid/');
  const busy = orders.find(({ state }) => state === 'busy');
  const newest = orders.find(({ state }) => state === 'done');
  const changed = host ? versionsOf(host).some(({ live }) => live) : false;
  const parts = frontParts(firm.id);
  const asked = orders[0]?.state === 'asked' ? orders[0] : undefined;
  const ideas = asked
    ? []
    : newest
      ? ['No, bigger', 'Shorter, and calmer', 'Take that back']
      : [
          'Make the headline about safety',
          'Change the main button to orange',
          'Add a page about our programme for schools'
        ];
  const say = (): void => {
    if (!text.trim() || busy) return;
    void sayFront(firm.id, text);
    setText('');
  };
  return (
    <Page
      title='Change the website'
      sub='Say what should be different. The web team does it, and everybody in this world sees it.'
      actions={
        host && (
          <Button icon={<ExternalLink size={14} />} onClick={() => openUrl(url)}>
            {host}
          </Button>
        )
      }
    >
      {asked && (
        <p role='status' className='mb-2.5 text-[15px] leading-6 text-pretty'>
          <span className={cn('block text-[12.5px] leading-5', QUIET)}>The web team asks</span>
          {asked.note}
        </p>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          say();
        }}
        className={cn(
          'flex items-end gap-2 rounded-[14px] border bg-white p-2 focus-within:border-[var(--ac)] dark:bg-[#1a1c20]',
          LINE
        )}
      >
        <textarea
          aria-label='What should be different?'
          rows={2}
          value={text}
          maxLength={2000}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            say();
          }}
          placeholder={
            asked
              ? 'Your answer'
              : newest
                ? 'What else? Or: no, bigger'
                : 'Make the headline about safety and the button orange'
          }
          className='min-h-12 flex-1 resize-none bg-transparent px-2 py-1.5 text-[16px] leading-6 outline-none placeholder:text-[#8b9099]'
        />
        <button
          type='submit'
          aria-label='Tell the web team'
          disabled={!text.trim() || !!busy}
          className='grid size-11 shrink-0 cursor-pointer place-items-center rounded-full bg-[var(--ac)] text-[var(--ac-on)] disabled:cursor-default disabled:opacity-40'
        >
          <ArrowUp size={20} />
        </button>
      </form>
      <div className='mt-2 flex flex-wrap gap-1.5'>
        {ideas.map((idea) => (
          <button
            key={idea}
            type='button'
            onClick={() => setText(idea)}
            className={cn('h-9 cursor-pointer rounded-full border px-3 text-[13px]', LINE, HOVER)}
          >
            {idea}
          </button>
        ))}
      </div>
      {busy && (
        <p role='status' className='mt-4 flex items-center gap-2.5 text-[14px]'>
          <Spinner size={16} /> {busy.note}. That takes about a minute.
        </p>
      )}
      {host ? (
        <div className='mt-5 flex gap-3'>
          {changed && <Half title='Before' url={url} original onOpen={() => openUrl(url)} />}
          <Half title={changed ? 'Now' : 'How it looks'} url={url} onOpen={() => openUrl(url)} />
        </div>
      ) : (
        <Block className='mt-5'>
          <Empty>
            {firm.kind === 'own'
              ? 'Your company has no website yet. Buy a domain and put a site on it, then you can change it here.'
              : `${firm.name} has no website.`}
          </Empty>
        </Block>
      )}
      {parts.length > 0 && (
        <p className={cn('mt-3 text-[13px] leading-5', QUIET)}>
          It works for these too: {parts.map(({ label }) => label).join(', ')}.
        </p>
      )}
      {orders.length > 0 && (
        <Block title='What you said' flush className='mt-5'>
          {orders.slice(0, 20).map((order) => (
            <Said
              key={order.id}
              order={order}
              newest={order.id === newest?.id}
              onAgain={busy ? undefined : () => void sayFront(firm.id, order.words)}
            />
          ))}
        </Block>
      )}
    </Page>
  );
}
