import { useState } from 'react';
import cn from 'clsx';
import { DAY, MINUTE, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { openApp } from '@/os/api';
import { timeOfDay, compact, RelativeTime, shortDate } from '@/ui/format';
import { SimMark } from '@/ui/sim-mark';
import { getActor } from '@/world/actors';
import { useAgreements } from '@/world/agreements';
import { partners as talks } from '@/world/partners';
import { usd } from '@/world/money';
import {
  accountById,
  findAccount,
  conversationId,
  findOnX,
  meet,
  storedPost,
  useConversation,
  useMe,
  useSuggestions
} from '../../../engine';
import { AvatarImage, Field, Icon, NameBadges, to, useActions, useNav, XButton } from '../../../ui';
import {
  partners,
  postDeals,
  postWorth,
  setOffersOpen,
  setPaidLabel,
  useApproaches
} from '../../engine/partners';
import { Card, CheckRow } from '../parts';
import type { BrandGift } from '@/contracts/brands';
import type { StoredAccount } from '../../../engine';
import type { Agreement } from '@/contracts/agreements';
import type { Talk } from '@/world/partners';
import type { Approach, PostDeal } from '../../engine/partners';

const DUTY: Record<string, string> = { open: 'To do', met: 'Done', missed: 'Missed', waived: 'Waived' };

/** Who wants to work with the player, what was agreed, and where to pitch. */
export function Partnerships(): React.JSX.Element | null {
  const { navigate } = useNav();
  const me = useMe();
  const now = useNow(MINUTE / 2);
  // What is still on its way to the player has not been made yet.
  const approaches = useApproaches().filter(({ at }) => at <= now);
  const gifts = (me && tryService('brands')?.gifts(me.id)) || [];
  const asked = talks.use((s) =>
    Object.values(s.byId)
      .filter(
        ({ by, channel, companyId }) =>
          by === 'player' && channel === 'x_dm' && !!companyId === !!me?.companyId
      )
      .sort((a, b) => b.openedAt - a.openedAt)
  );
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
          const gift = gifts.find((one) => !one.amends && one.at === at);
          const closed = gift
            ? !!gift.sentAt || gift.until < now
            : isClosed(approach, agreements, over[i], now);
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
                {gives && <p className='font-bold'>{sumOf(approach, agreements)}</p>}
                {!gift?.sentAt && <p className='text-(--x-dim)'>{wants}</p>}
                <p className='text-[13px] text-(--x-dim)'>
                  {gift ? whereIs(gift, now) : statusOf(approach, agreements, over[i], now)}
                </p>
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
                {via === 'email' ? 'Open mail' : closed ? 'Open chat' : 'Answer'}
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

      {gifts.some(({ amends, sentAt }) => amends && sentAt) && (
        <section>
          <h3 className='mb-1 text-[17px] font-bold'>Sent to put things right</h3>
          {gifts
            .filter(({ amends, sentAt }) => amends && sentAt)
            .map((gift) => (
              <div key={`${gift.handle}:${gift.at}`} className='border-b border-(--x-line) py-3'>
                <p className='flex items-center gap-1'>
                  <b className='truncate'>{gift.name}</b>
                  <SimMark provenance='simulated' />
                </p>
                <p>{gift.sent ?? gift.what}</p>
                <p className='text-[13px] text-(--x-dim)'>{whereIs(gift, now)}</p>
              </div>
            ))}
        </section>
      )}

      {asked.length > 0 && (
        <section>
          <h3 className='mb-1 text-[17px] font-bold'>What you proposed</h3>
          {asked.map((talk) => (
            <Asked key={talk.actorId} talk={talk} myAccount={me.id} agreements={agreements} />
          ))}
        </section>
      )}

      <Pitch />
      <Card className='px-0! py-1!'>
        <CheckRow
          title='Open to brand deals'
          text='When this is off, nobody sends you offers or presents. Support still answers when something you bought is broken.'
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

/** The newest contract with somebody since they started to talk about it. */
const paperOf = (actorId: string, since: number, agreements: Agreement[]): Agreement | undefined =>
  agreements
    .filter((one) => one.counterpartyId === actorId && one.offeredAt >= since)
    .sort((a, b) => b.offeredAt - a.offeredAt)[0];

const payOf = (paper: Agreement | undefined): string => {
  const pay = paper?.obligations.find(
    ({ by, check }) => by === 'counterparty' && check?.kind === 'payment'
  )?.check;
  return pay?.kind === 'payment' ? usd(pay.amountCents) : '';
};

const agreedOn = (paper: Agreement): string => (payOf(paper) ? ` for ${payOf(paper)}` : '');

/** What stands in the contract; until there is one, the talk may be further than the sum they opened with. */
function sumOf({ actorId, at, gives = '' }: Approach, agreements: Agreement[]): string {
  const agreed = payOf(paperOf(actorId, at, agreements));
  return agreed || (/^\$[\d,.]+$/.test(gives) ? `${gives} to begin with` : gives);
}

function paperStatus(paper: Agreement): string {
  if (paper.status === 'offered') return `Contract${agreedOn(paper)} waits for your signature`;
  if (paper.status === 'signed') return `Signed${agreedOn(paper)}`;
  if (paper.status === 'completed') return `Done${agreedOn(paper)}`;
  return 'Contract ended';
}

/** Where an offer stands, from the contract and the talk itself. */
function statusOf(
  { actorId, at, until }: Approach,
  agreements: Agreement[],
  over: string | undefined,
  now: number
): string {
  const paper = paperOf(actorId, at, agreements);
  if (paper) return paperStatus(paper);
  if (over === 'player') return 'You said no';
  if (over) return 'They took it back';
  if (until === undefined) return 'Open';
  return until < now ? 'Ran out' : `Open until ${shortDate(until)}`;
}
const isClosed = (
  { actorId, at, until }: Approach,
  agreements: Agreement[],
  over: string | undefined,
  now: number
): boolean => !!over || !!paperOf(actorId, at, agreements) || (until !== undefined && until < now);

/** Something free: promised, on its way, or there. */
function whereIs({ sentAt, arrivesAt = 0, arrivedAt, until, waitsAt }: BrandGift, now: number): string {
  if (waitsAt) return `Reserved for you. Sign in to ${waitsAt} and it is on your balance.`;
  if (arrivedAt) return `Arrived ${shortDate(arrivedAt)}`;
  if (sentAt)
    return arrivesAt - now < DAY / 2
      ? `On its way, there about ${timeOfDay(arrivesAt)}`
      : `On its way, there about ${shortDate(arrivesAt)}`;
  return until < now ? 'Ran out' : `Waits for your answer until ${shortDate(until)}`;
}

/** A proposal of the player's own, also one that nobody ever answered. */
function Asked({
  talk,
  myAccount,
  agreements
}: {
  talk: Talk;
  myAccount: string;
  agreements: Agreement[];
}): React.JSX.Element | null {
  const { navigate } = useNav();
  const actor = getActor(talk.actorId);
  const account = findAccount(actor?.handles.x ?? '');
  const id = conversationId(myAccount, account?.id ?? '');
  const { messages } = useConversation(id);
  if (!account) return null;
  const paper = paperOf(talk.actorId, talk.openedAt, agreements);
  const since = messages.filter(({ at }) => at >= talk.openedAt);
  const answered = since.some(({ fromId }) => fromId === account.id);
  const status = paper
    ? paperStatus(paper)
    : talk.over
      ? talk.over.by === 'player'
        ? 'You let it go'
        : 'They said no'
      : answered
        ? 'They answered'
        : since.some(({ seenAt }) => seenAt)
          ? 'Read, no answer yet'
          : 'Sent, not read yet';
  return (
    <div className='flex gap-3 border-b border-(--x-line) py-3'>
      <AvatarImage account={account} size={40} />
      <div className='min-w-0 flex-1'>
        <p className='flex items-center gap-1'>
          <b className='truncate'>{account.name}</b>
          <NameBadges account={account} />
          <span className='shrink-0 text-(--x-dim)'>
            · <RelativeTime at={talk.openedAt} />
          </span>
        </p>
        <p className='line-clamp-2 text-(--x-dim)'>{talk.idea}</p>
        <p className='text-[13px] text-(--x-dim)'>{status}</p>
      </div>
      <XButton size='sm' look='outline' onClick={() => navigate(to.conversation(id))}>
        Open chat
      </XButton>
    </div>
  );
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
  const now = useNow(MINUTE);
  // With the contract gone nothing is left to do.
  const over = !['offered', 'signed', 'completed'].includes(agreement.status) && duty.status !== 'met';
  const late = duty.status === 'open' && !!duty.dueAt && duty.dueAt < now;
  // After the reminder there is still time to put it right.
  const lastDay = duty.status === 'missed' && duty.cureBy && duty.cureBy > now ? duty.cureBy : undefined;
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
              : over || late || duty.status === 'missed'
                ? 'bg-(--x-danger)/15 text-(--x-danger)'
                : 'bg-(--x-field)'
          )}
        >
          {over
            ? 'Contract ended'
            : agreement.status === 'offered'
              ? 'Waiting for your signature'
              : (DUTY[duty.status] ?? duty.status)}
        </span>
      </div>
      <p className='mt-1'>{duty.text}</p>
      {!over && (
        <p className='mt-1 text-[13px] text-(--x-dim)'>
          {lastDay
            ? `Overdue, still possible until ${shortDate(lastDay)} · `
            : duty.status !== 'met' && duty.dueAt && `Due ${shortDate(duty.dueAt)} · `}
          {pay?.check?.kind === 'payment'
            ? `${usd(pay.check.amountCents)} ${pay.status === 'met' ? 'paid' : pay.status === 'missed' ? 'overdue' : 'after it’s online'}`
            : 'No payment agreed'}
          {/* Any of the words is enough; the first is the one they asked for. */}
          {mentions[0] && ` · has to mention ${mentions[0]}`}
        </p>
      )}
      <div className='mt-3 flex flex-wrap gap-2'>
        <XButton size='sm' look='outline' onClick={() => openApp('docusign', `/agreements/${agreement.id}`)}>
          {agreement.status === 'offered' ? 'Read and sign' : 'Open contract'}
        </XButton>
        {agreement.status === 'signed' && (duty.status === 'open' || lastDay) && (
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

/** Asking a company first, in the player's own words. What comes of it is up to them. */
function Pitch(): React.JSX.Element {
  const { navigate } = useNav();
  const { toast } = useActions();
  const me = useMe();
  const [query, setQuery] = useState('');
  const [company, setCompany] = useState<StoredAccount | null>(null);
  const [idea, setIdea] = useState('');
  const [price, setPrice] = useState('');
  const [until, setUntil] = useState('');
  const [sending, setSending] = useState(false);
  const { accounts } = useSuggestions(query);
  const typed = query.trim().replace(/^@/, '');
  const shown = accounts.slice(0, 5);
  // X only suggests whom it has met. The big names are there from the start, and any other username can be looked up.
  const others = (typed.length > 1 ? (tryService('brands')?.named(typed) ?? []) : [])
    .filter(({ handle }) => !shown.some((one) => one.handle.toLowerCase() === handle.toLowerCase()))
    .slice(0, 5 - shown.length);
  const canLookUp =
    /^\w{2,15}$/.test(typed) &&
    ![...shown, ...others].some(({ handle }) => handle.toLowerCase() === typed.toLowerCase());
  const [looking, setLooking] = useState('');
  const pick = (account: StoredAccount): void => {
    if (!meet(account)?.simulatable) return toast('X can’t send offers to this account.');
    setCompany(account);
    setQuery('');
  };
  const lookUp = async (handle: string): Promise<void> => {
    setLooking(handle);
    const { account, why } = await findOnX(handle);
    setLooking('');
    if (account) pick(account);
    else toast(why);
  };
  const send = async (): Promise<void> => {
    const desk = tryService('deals')?.partners;
    const actor = company && meet(company);
    if (!me || !desk || !actor || !company) return;
    setSending(true);
    const text = [
      idea.trim(),
      price.trim() && `My price: ${price.trim()}.`,
      until && `My offer stands until ${dayOf(until)}.`
    ]
      .filter(Boolean)
      .join('\n\n');
    const sent = await desk.propose({
      actorId: actor.id,
      way: 'x',
      text,
      ...(me.companyId && { companyId: me.companyId })
    });
    setSending(false);
    if (!sent.ok) return toast(sent.message ?? 'It could not be sent.');
    setCompany(null);
    setIdea('');
    setPrice('');
    setUntil('');
    navigate(to.conversation(conversationId(me.id, company.id)));
  };
  return (
    <Card>
      <h3 className='font-bold'>Offer a deal</h3>
      <p className='mb-3 text-(--x-dim)'>
        Pick a company and say in your own words what you want to do together. They decide what they answer.
      </p>
      {company ? (
        <div className='flex flex-col gap-3'>
          <div className='flex items-center gap-3'>
            <AvatarImage account={company} size={40} />
            <span className='flex min-w-0 flex-1 flex-col'>
              <span className='flex items-center gap-0.5 font-bold'>
                <span className='truncate'>{company.name}</span> <NameBadges account={company} size={16} />
              </span>
              <span className='truncate text-(--x-dim)'>@{company.handle}</span>
            </span>
            <XButton size='sm' look='outline' onClick={() => setCompany(null)}>
              Change
            </XButton>
          </div>
          <Field label='What you want to do together' value={idea} onText={setIdea} rows={4} counter={800} />
          <Field label='What you ask for, or pay (optional)' value={price} onText={setPrice} counter={80} />
          <Field label='Until when it stands (optional)' type='date' value={until} onText={setUntil} />
          <XButton disabled={idea.trim().length < 12 || sending} onClick={() => void send()}>
            {sending ? 'Sending' : 'Send offer'}
          </XButton>
        </div>
      ) : (
        <>
          <form
            className='flex h-10 items-center gap-2 rounded-full border border-(--x-line-strong) px-4 focus-within:border-(--x-accent)'
            onSubmit={(event) => {
              event.preventDefault();
              if (/^\w{2,15}$/.test(typed)) void lookUp(typed);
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
          {typed &&
            shown.map((account) => (
              <button
                key={account.id}
                type='button'
                onClick={() => pick(account)}
                className='mt-1 flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-(--x-hover)'
              >
                <AvatarImage account={account} size={32} />
                <span className='flex min-w-0 items-center gap-0.5 font-bold'>
                  <span className='truncate'>{account.name}</span> <NameBadges account={account} size={16} />
                </span>
                <span className='truncate text-(--x-dim)'>@{account.handle}</span>
              </button>
            ))}
          {[...others, ...(canLookUp ? [{ handle: typed, name: `Look up @${typed}` }] : [])].map(
            ({ handle, name }) => (
              <button
                key={handle}
                type='button'
                disabled={!!looking}
                onClick={() => void lookUp(handle)}
                className='mt-1 flex min-h-11 w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-(--x-hover)'
              >
                <span className='grid size-8 shrink-0 place-items-center'>
                  <Icon name='search' size={17} className='text-(--x-dim)' />
                </span>
                <span className='truncate font-bold'>{name}</span>
                <span className='truncate text-(--x-dim)'>
                  {looking === handle ? 'Looking' : handle === typed ? '' : `@${handle}`}
                </span>
              </button>
            )
          )}
        </>
      )}
    </Card>
  );
}

/** "2026-12-31" as people write it, without the time zone moving it by a day. */
const dayOf = (date: string): string =>
  new Date(`${date}T12:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
