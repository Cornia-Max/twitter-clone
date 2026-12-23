import { useState } from 'react';
import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { openApp } from '@/os/api';
import { compact, RelativeTime, shortDate } from '@/ui/format';
import { SimMark } from '@/ui/sim-mark';
import { useAgreements } from '@/world/agreements';
import { partners as talks } from '@/world/partners';
import { usd } from '@/world/money';
import {
  accountById,
  conversationId,
  findOnX,
  startConversation,
  storedPost,
  useMe,
  useSuggestions
} from '../../../engine';
import { AvatarImage, Icon, NameBadges, to, useActions, useNav, XButton } from '../../../ui';
import {
  partners,
  postDeals,
  postWorth,
  setOffersOpen,
  setPaidLabel,
  useApproaches
} from '../../engine/partners';
import { Card, CheckRow } from '../parts';
import type { StoredAccount } from '../../../engine';
import type { Agreement } from '@/contracts/agreements';
import type { Approach, PostDeal } from '../../engine/partners';

const DUTY: Record<string, string> = { open: 'To do', met: 'Done', missed: 'Missed', waived: 'Waived' };

/** Who wants to work with the player, what was agreed, and where to pitch. */
export function Partnerships(): React.JSX.Element | null {
  const { navigate } = useNav();
  const me = useMe();
  const approaches = useApproaches();
  const agreements = useAgreements();
  const open = partners.use((s) => !s.closed[me?.id ?? '']);
  const over = talks.use((s) =>
    approaches.map(({ actorId }) => s.byId[actorId]).map((talk) => (talk?.over ? talk.over.by : ''))
  );
  if (!me) return null;
  const deals = postDeals(Object.fromEntries(agreements.map((a) => [a.id, a])));
  const worth = postWorth(me.id);
  return (
    <div className='flex flex-col gap-4 p-4'>
      <h2 className='text-xl font-extrabold'>Paid partnerships</h2>
      <Card>
        <p className='text-(--x-dim)'>What one post of yours is worth to a brand</p>
        <p className='mt-1 text-[31px] leading-10 font-extrabold'>
          {worth.views > 400
            ? `$${compact(Math.round(worth.low / 100))} – $${compact(Math.round(worth.high / 100))}`
            : 'Not much yet'}
        </p>
        <p className='text-(--x-dim)'>
          {worth.views > 0
            ? `Your usual post is seen ${compact(worth.views)} times. Sponsors compare that with what the same views cost as ads.`
            : 'Brands look at how many people usually see your posts. Post first.'}
        </p>
      </Card>

      {deals.length > 0 && (
        <section className='flex flex-col gap-3'>
          <h3 className='text-[17px] font-bold'>Contracts</h3>
          {deals.map((deal) => (
            <Deal key={`${deal.agreement.id}:${deal.duty.id}`} deal={deal} />
          ))}
        </section>
      )}

      <section>
        <h3 className='mb-1 text-[17px] font-bold'>Offers from brands</h3>
        {approaches.map((approach, i) => {
          const { id, brandId, name, via, wants, gives, at } = approach;
          const account = accountById(brandId);
          return (
            <div key={id} className='flex gap-3 border-b border-(--x-line) py-3'>
              <AvatarImage account={account} size={40} />
              <div className='min-w-0 flex-1'>
                <p className='flex items-center gap-1'>
                  <b className='truncate'>{name}</b>
                  {account && <NameBadges account={account} />}
                  {gives && <SimMark provenance='simulated' />}
                  <span className='shrink-0 text-(--x-dim)'>
                    · <RelativeTime at={at} />
                  </span>
                </p>
                {gives && <p className='font-bold'>{gives}</p>}
                <p className='text-(--x-dim)'>{wants}</p>
                <p className='text-[13px] text-(--x-dim)'>{statusOf(approach, agreements, over[i])}</p>
              </div>
              <XButton
                size='sm'
                look='outline'
                onClick={() =>
                  via === 'email'
                    ? openApp('gmail')
                    : account && navigate(to.conversation(conversationId(me.id, account.id)))
                }
              >
                {via === 'email' ? 'Open mail' : 'Answer'}
              </XButton>
            </div>
          );
        })}
        {!approaches.length && (
          <p className='text-(--x-dim)'>
            Nobody yet. Brands notice accounts whose posts are seen a lot; you can also ask them yourself.
          </p>
        )}
      </section>

      <Pitch />
      <Card className='px-0! py-1!'>
        <CheckRow
          title='Open to brand deals'
          text='When this is off, brands don’t write to you.'
          checked={open}
          onChange={(on) => setOffersOpen(on)}
        />
      </Card>
      <p className='text-[13px] leading-4 text-(--x-dim)'>
        A post you’re paid for has to say so. X adds the paid partnership label when a post matches a signed
        contract.
      </p>
    </div>
  );
}

/** Where an offer stands, from the contract and the talk itself. */
function statusOf({ actorId, at, until }: Approach, agreements: Agreement[], over = ''): string {
  const paper = agreements
    .filter((one) => one.counterpartyId === actorId && one.offeredAt >= at)
    .sort((a, b) => b.offeredAt - a.offeredAt)[0];
  if (paper?.status === 'offered') return 'Contract waits for your signature';
  if (paper?.status === 'signed') return 'Signed';
  if (paper?.status === 'completed') return 'Done and paid';
  if (paper) return 'Contract ended';
  if (over === 'player') return 'You said no';
  if (over) return 'They took it back';
  if (until === undefined) return 'Open';
  return until < clock.now() ? 'Ran out' : `Open until ${shortDate(until)}`;
}

function Deal({ deal: { agreement, duty } }: { deal: PostDeal }): React.JSX.Element {
  const { navigate } = useNav();
  const me = useMe();
  const hidden = partners.use((s) => s.unlabelled);
  const pay = agreement.obligations.find(
    ({ by, check }) => by === 'counterparty' && check?.kind === 'payment'
  );
  const mentions = duty.check?.kind === 'x_post' ? duty.check.mentions : [];
  const postId = duty.evidence?.startsWith('post:') ? duty.evidence.slice(5) : undefined;
  const post = storedPost(postId);
  const late = duty.status === 'open' && !!duty.dueAt && duty.dueAt < clock.now();
  return (
    <Card>
      <div className='flex items-start justify-between gap-2'>
        <span className='flex items-center gap-1'>
          <b>{agreement.counterpartyName}</b>
          <SimMark provenance='simulated' />
        </span>
        <span
          className={cn(
            'rounded-full px-2 py-0.5 text-[13px] font-bold',
            duty.status === 'met'
              ? 'bg-(--x-repost)/15 text-(--x-repost)'
              : late || duty.status === 'missed'
                ? 'bg-(--x-danger)/15 text-(--x-danger)'
                : 'bg-(--x-field)'
          )}
        >
          {agreement.status === 'offered' ? 'Waiting for your signature' : (DUTY[duty.status] ?? duty.status)}
        </span>
      </div>
      <p className='mt-1'>{duty.text}</p>
      <p className='mt-1 text-[13px] text-(--x-dim)'>
        {duty.dueAt && `Due ${shortDate(duty.dueAt)} · `}
        {pay?.check?.kind === 'payment'
          ? `${usd(pay.check.amountCents)} ${pay.status === 'met' ? 'paid' : pay.status === 'missed' ? 'overdue' : 'after it’s online'}`
          : 'No payment agreed'}
        {mentions.length > 0 && ` · has to mention ${mentions.join(', ')}`}
      </p>
      <div className='mt-3 flex flex-wrap gap-2'>
        <XButton size='sm' look='outline' onClick={() => openApp('docusign', `/agreements/${agreement.id}`)}>
          {agreement.status === 'offered' ? 'Read and sign' : 'Open contract'}
        </XButton>
        {agreement.status === 'signed' && duty.status === 'open' && (
          <XButton
            size='sm'
            onClick={() => navigate(to.compose({ text: mentions[0] ? `${mentions[0]} ` : '' }))}
          >
            Write the post
          </XButton>
        )}
        {post && post.authorId === me?.id && (
          <XButton
            size='sm'
            look='outline'
            onClick={() => setPaidLabel(post.id, post.paidBy ? null : agreement.counterpartyName)}
          >
            {post.paidBy && !hidden[post.id] ? 'Remove paid label' : 'Add paid label'}
          </XButton>
        )}
      </div>
    </Card>
  );
}

/** Asking a company first. What comes of it is up to them. */
function Pitch(): React.JSX.Element {
  const { navigate } = useNav();
  const { toast } = useActions();
  const me = useMe();
  const [query, setQuery] = useState('');
  const { accounts } = useSuggestions(query);
  const go = (account: StoredAccount): void => {
    if (!me) return;
    startConversation(me.id, account.id);
    const text = `Hi! I’m ${me.name}, I post as @${me.handle}. I’d like a paid partnership: a post about ${account.name}. My usual post is seen ${compact(postWorth(me.id).views)} times. Interested?`;
    navigate(`${to.message(account.handle)}&text=${encodeURIComponent(text)}`);
  };
  return (
    <Card>
      <h3 className='font-bold'>Offer a deal</h3>
      <p className='mb-3 text-(--x-dim)'>
        Pick a company, say in your own words what you want to do together. They decide what they answer.
      </p>
      <form
        className='flex h-10 items-center gap-2 rounded-full border border-(--x-line-strong) px-4 focus-within:border-(--x-accent)'
        onSubmit={(event) => {
          event.preventDefault();
          const handle = query.trim().replace(/^@/, '');
          if (/^\w{2,15}$/.test(handle))
            void findOnX(handle).then(({ account, why }) => (account ? go(account) : toast(why)));
        }}
      >
        <Icon name='search' size={17} className='text-(--x-dim)' />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder='Company or @username'
          aria-label='Company or username'
          className='min-w-0 flex-1 bg-transparent outline-none placeholder:text-(--x-dim)'
        />
      </form>
      {query.trim() &&
        accounts.slice(0, 5).map((account) => (
          <button
            key={account.id}
            type='button'
            onClick={() => go(account)}
            className='mt-1 flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-(--x-hover)'
          >
            <AvatarImage account={account} size={32} />
            <span className='flex min-w-0 items-center gap-0.5 font-bold'>
              <span className='truncate'>{account.name}</span> <NameBadges account={account} size={16} />
            </span>
            <span className='truncate text-(--x-dim)'>@{account.handle}</span>
          </button>
        ))}
    </Card>
  );
}
