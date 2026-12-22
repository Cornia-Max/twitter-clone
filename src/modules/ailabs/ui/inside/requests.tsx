import { useState } from 'react';
import { timeAgo } from '@/ui/format';
import { carryOut, drop, giveOrder, orderKey, orders } from '../../engine/inside/orders';
import { inPlainWords } from '../../engine/inside/change';
import { working } from '../../engine/inside/cast';
import { FIELD, Main, Outline } from '../chat/kit';
import { Part, Said, useLab, Waiting } from './kit';
import type { Order } from '../../engine/inside/orders';

function OrderCard({ order }: { order: Order }): React.JSX.Element {
  const { lab } = useLab();
  const changes = order.done ?? order.changes.flatMap((change) => inPlainWords(lab.id, change) || []);
  const against = order.remarks.some(({ stance }) => stance === 'against');
  return (
    <li className='border-b border-(--line) py-5 last:border-0'>
      {order.words && (
        <p className='mb-2 text-[13px] leading-5 text-(--soft)'>
          You, {timeAgo(order.at, { style: 'long' })}: {order.words}
        </p>
      )}
      <ul className='[&>li]:border-0 [&>li]:py-2'>
        {order.remarks.map((remark, i) => (
          <Said key={i} {...remark} />
        ))}
      </ul>
      {changes.length > 0 && order.state !== 'dropped' && (
        <div className='mt-2 rounded-lg bg-(--hover) px-3.5 py-3'>
          <p className='text-[13px] text-(--soft)'>{order.state === 'done' ? 'Done' : 'What would change'}</p>
          <ul className='mt-1 grid gap-1.5 text-[14px] leading-5'>
            {changes.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      {order.state === 'open' && (
        <div className='mt-3 flex flex-wrap gap-2'>
          <Main onClick={() => carryOut(order.id)}>{against ? 'Do it anyway' : 'Do it'}</Main>
          <Outline onClick={() => drop(order.id)}>Leave it</Outline>
        </div>
      )}
      {order.state === 'dropped' && order.changes.length > 0 && (
        <p className='mt-2 text-[13px] text-(--soft)'>You left it as it was.</p>
      )}
    </li>
  );
}

/** What the player wants, in their own words, and what the people responsible say to it. */
export function Requests(): React.JSX.Element {
  const { lab } = useLab();
  const [text, setText] = useState('');
  const [asked, setAsked] = useState('');
  const [all, setAll] = useState(false);
  const mine = orders.use((s) => s.items).filter((order) => order.labId === lab.id);
  const { state } = working.use((s) => ({ state: s.by[orderKey(lab.id)] }));
  const ask = (words: string): void => {
    setAsked(words);
    setText('');
    void giveOrder(lab.id, words);
  };
  return (
    <Part title='Tell them what you want'>
      <form
        className='py-4'
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim() && state !== 'busy') ask(text.trim());
        }}
      >
        <textarea
          rows={3}
          value={text}
          maxLength={1500}
          aria-label='What you want changed'
          placeholder='Make the free plan more generous. Let it talk less like a brochure.'
          onChange={(event) => setText(event.target.value)}
          className={FIELD}
        />
        <Main type='submit' className='mt-2' disabled={!text.trim() || state === 'busy'}>
          Put it to them
        </Main>
      </form>
      <Waiting
        work={orderKey(lab.id)}
        text='The people responsible are thinking about it'
        onAgain={() => asked && ask(asked)}
      />
      <ul>
        {(all ? mine : mine.slice(0, 2)).map((order) => (
          <OrderCard key={order.id} order={order} />
        ))}
      </ul>
      {!all && mine.length > 2 && (
        <Outline className='mt-2' onClick={() => setAll(true)}>
          Earlier ones
        </Outline>
      )}
    </Part>
  );
}
