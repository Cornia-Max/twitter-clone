import { useState } from 'react';
import cn from 'clsx';
import { toast } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { Media } from '@/ui/media';
import { usd } from '@/world/money';
import { localText } from '../../shared/zone';
import { pickPictures } from '../../shared/media';
import {
  deleteCampaign,
  editCampaign,
  endCampaign,
  postUpdate,
  refundDonation,
  removeUpdate,
  setDonations,
  thank
} from '../engine/campaigns';
import { CATEGORIES } from '../engine/categories';
import { balanceCents, sentCents } from '../engine/fees';
import { campaignPath } from '../engine/messages';
import { withdraw } from '../engine/payouts';
import { gofundme } from '../engine/state';
import { DonorRow, pageOfMine } from './campaign';
import css from './gofundme.module.css';
import { ago, Button, Cover, dollars, Field, Go, Notice, Problem, Ring, short, Tag, TextButton } from './kit';
import { Drawing, Icon } from './icons';
import { ShareDialog } from './share';
import { useMinute, useSite } from './site';
import type { ReactNode } from 'react';
import type { MediaItem } from '@/contracts/common';
import type { CategoryId } from '../engine/categories';
import type { Donation, MyCampaign } from '../engine/types';

function State({ campaign }: { campaign: MyCampaign }): React.JSX.Element {
  if (campaign.hidden) return <Tag tone='amber'>Hidden</Tag>;
  if (campaign.status === 'review') return <Tag tone='amber'>Under review</Tag>;
  if (campaign.status === 'removed') return <Tag>Removed</Tag>;
  if (campaign.status === 'ended') return <Tag>Ended</Tag>;
  return campaign.donationsOff ? <Tag tone='teal'>Donations paused</Tag> : <Tag tone='lime'>Active</Tag>;
}

export function Manage(): React.JSX.Element {
  const { go } = useSite();
  const { campaigns, draft } = gofundme.use((s) => ({ campaigns: s.campaigns, draft: s.draft }));
  return (
    <div className='mx-auto max-w-[860px] px-5 pt-6 pb-8 @3xl:pt-10'>
      <div className='mb-7 flex flex-wrap items-center justify-between gap-4'>
        <h1 className={cn(css.display, 'text-[36px] leading-10')}>Your fundraisers</h1>
        {campaigns.length > 0 && <Button onClick={() => go('/create')}>Start a GoFundMe</Button>}
      </div>
      {draft && (
        <button
          type='button'
          onClick={() => go('/create')}
          className='mb-4 flex w-full items-center gap-4 rounded-3xl border border-dashed border-[#b7b7b6] p-4 text-left hover:bg-[#fafafa]'
        >
          <Cover
            item={draft.cover}
            category={draft.category ?? 'community'}
            className='h-20 w-28 shrink-0 rounded-2xl'
          />
          <span className='min-w-0 flex-1'>
            <b className='line-clamp-1 text-[18px]'>{draft.title || 'Untitled fundraiser'}</b>
            <span className='text-[#6f6f6f]'>Draft. Finish it and launch.</span>
          </span>
          <Icon name='chevron-right' size={16} />
        </button>
      )}
      {!campaigns.length && !draft && (
        <div className='rounded-3xl bg-[#eefbdd] px-6 py-12 text-center'>
          <Drawing name='wishes' size={72} className='mx-auto text-[#274a34]' />
          <h2 className='mt-3 text-[22px] leading-7 font-bold'>You haven’t started a fundraiser yet</h2>
          <p className='mx-auto mt-1 max-w-[420px]'>
            It takes a few minutes, and you can change everything once it is online.
          </p>
          <Button className='mt-5' onClick={() => go('/start')}>
            Start a GoFundMe
          </Button>
        </div>
      )}
      <div className='space-y-4'>
        {campaigns.map((campaign) => (
          <button
            key={campaign.id}
            type='button'
            onClick={() => go(`/manage/${campaign.id}`)}
            className='flex w-full items-center gap-4 rounded-3xl border border-[#d8d8d8] p-4 text-left hover:bg-[#fafafa]'
          >
            <Cover
              item={campaign.cover}
              category={campaign.category}
              className='h-20 w-28 shrink-0 rounded-2xl @2xl:h-24 @2xl:w-36'
            />
            <span className='min-w-0 flex-1'>
              <span className='mb-1 block'>
                <State campaign={campaign} />
              </span>
              <b className='line-clamp-1 text-[18px] leading-6'>{campaign.title}</b>
              <span className='block text-[15px] text-[#6f6f6f]'>
                {dollars(campaign.raisedCents)} raised of {short(campaign.goalCents)}
              </span>
            </span>
            <Icon name='chevron-right' size={16} className='shrink-0' />
          </button>
        ))}
      </div>
    </div>
  );
}

const TABS = [
  ['', 'Overview'],
  ['donations', 'Donations'],
  ['updates', 'Updates'],
  ['transfers', 'Transfers'],
  ['edit', 'Edit']
] as const;

export function Dashboard({ id, tab }: { id: string; tab: string }): React.JSX.Element {
  const { go, params } = useSite();
  const campaign = gofundme.use((s) => ({ found: s.campaigns.find((c) => c.id === id) })).found;
  const [share, setShare] = useState(params.has('new'));
  if (!campaign)
    return (
      <div className='px-6 py-20 text-center'>
        <h1 className='text-[24px] font-bold'>This fundraiser doesn’t exist anymore</h1>
        <Button className='mt-5' onClick={() => go('/manage')}>
          Your fundraisers
        </Button>
      </div>
    );
  return (
    <div className='mx-auto max-w-[980px] px-5 pt-4 pb-10 @3xl:pt-8'>
      <Go to='/manage' plain className='inline-flex items-center gap-1.5 text-[14px] hover:underline'>
        <Icon name='chevron-left' size={12} /> Your fundraisers
      </Go>
      <div className='mt-4 flex items-start gap-4 @2xl:gap-5'>
        <Cover
          item={campaign.cover}
          category={campaign.category}
          className='h-[76px] w-[104px] shrink-0 rounded-2xl @2xl:h-[138px] @2xl:w-[220px] @2xl:rounded-3xl'
        />
        <div className='min-w-0 flex-1'>
          <State campaign={campaign} />
          <h1 className={cn(css.display, 'mt-2 text-[22px] leading-[26px] @2xl:text-[28px] @2xl:leading-8')}>
            {campaign.title}
          </h1>
          <div className='mt-3 flex flex-wrap gap-2'>
            {campaign.status === 'live' && (
              <Button size='s' className='!min-h-10' onClick={() => setShare(true)}>
                Share
              </Button>
            )}
            {campaign.status !== 'removed' && !campaign.hidden && (
              <Button
                size='s'
                className='!min-h-10'
                tone='white'
                onClick={() => go(campaignPath(campaign.slug))}
              >
                View fundraiser
              </Button>
            )}
          </div>
        </div>
      </div>
      <nav
        className={cn(css.row, 'mt-6 mb-6 flex overflow-x-auto @2xl:gap-1 border-b border-[#d8d8d8]')}
        aria-label='Fundraiser'
      >
        {TABS.map(([to, label]) => (
          <button
            key={label}
            type='button'
            aria-current={tab === to ? 'page' : undefined}
            onClick={() => go(`/manage/${id}${to && `/${to}`}`, { replace: true })}
            className={cn(
              '-mb-px shrink-0 border-b-[3px] px-[7px] pb-2.5 @2xl:px-3',
              tab === to ? 'border-[#274a34] font-bold' : 'border-transparent text-[#6f6f6f]'
            )}
          >
            {label}
          </button>
        ))}
      </nav>
      {tab === 'donations' ? (
        <Donations campaign={campaign} />
      ) : tab === 'updates' ? (
        <Updates campaign={campaign} />
      ) : tab === 'transfers' ? (
        <Transfers campaign={campaign} />
      ) : tab === 'edit' ? (
        <Edit key={campaign.id} campaign={campaign} />
      ) : (
        <Overview campaign={campaign} onShare={() => setShare(true)} />
      )}
      <ShareDialog page={pageOfMine(campaign)} open={share} onClose={() => setShare(false)} />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }): React.JSX.Element {
  return (
    <div className='rounded-2xl bg-[#f5f5f5] p-4'>
      <p className='text-[14px] leading-5 text-[#6f6f6f]'>{label}</p>
      <p className='mt-0.5 text-[24px] leading-8 font-bold tracking-[-.02em]'>{value}</p>
    </div>
  );
}

function Banner({ campaign }: { campaign: MyCampaign }): React.JSX.Element | null {
  if (campaign.hidden)
    return (
      <Notice tone='amber' title='Your fundraiser is hidden' className='mb-5'>
        {campaign.hidden.by} asked us to take it offline ({campaign.hidden.reason}). Reply to our email if you
        disagree.
      </Notice>
    );
  if (campaign.status === 'review')
    return (
      <Notice tone='amber' title='We are reviewing your fundraiser' className='mb-5'>
        Donations and transfers are paused.{' '}
        {campaign.safety?.question ?? 'This usually takes one to two days. You do not have to do anything.'}
        {campaign.safety?.question && ' Reply to our email to answer.'}
      </Notice>
    );
  if (campaign.status === 'removed')
    return (
      <Notice tone='amber' title='This fundraiser was removed' className='mb-5'>
        {campaign.safety?.reason ?? ''} All donors have been refunded.
      </Notice>
    );
  return null;
}

function Overview({ campaign, onShare }: { campaign: MyCampaign; onShare: () => void }): React.JSX.Element {
  const { go } = useSite();
  const now = useMinute();
  const { bank } = gofundme.use((s) => ({ bank: s.bank }));
  const shared =
    campaign.pushes.some(({ kind }) => kind !== 'published') || Object.keys(campaign.posts).length > 0;
  const todo: [boolean, string, string, () => void][] = [
    [
      shared,
      'Share it',
      'Hardly anybody finds a new fundraiser by chance. People come because somebody showed it to them.',
      onShare
    ],
    [
      campaign.beneficiary === 'charity' || (!!bank && bank.status !== 'failed'),
      'Set up bank transfers',
      'Donors look for organizers who are verified, and you can receive the money right away.',
      () => go('/transfers')
    ],
    [
      campaign.updates.length > 0,
      'Post an update',
      'Say what has happened since, or what the first donations are used for.',
      () => go(`/manage/${campaign.id}/updates`)
    ]
  ];
  const open = todo.filter(([done]) => !done);
  return (
    <>
      <Banner campaign={campaign} />
      <div className='flex items-center gap-5'>
        <Ring raised={campaign.raisedCents} goal={campaign.goalCents} size={92} />
        <div>
          <p className='text-[28px] leading-9 tracking-[-.02em]'>
            <b>{dollars(campaign.raisedCents)}</b>{' '}
            <span className='text-[#6f6f6f]'>of {short(campaign.goalCents)}</span>
          </p>
          <p className='text-[#6f6f6f]'>
            Started {localText(campaign.createdAt, { month: 'long', day: 'numeric' })}
          </p>
        </div>
      </div>
      <div className='mt-6 grid grid-cols-2 gap-3 @2xl:grid-cols-4'>
        <Stat label='Donations' value={campaign.count.toLocaleString('en-US')} />
        <Stat label='Visits' value={campaign.visits.toLocaleString('en-US')} />
        <Stat
          label='Average donation'
          value={
            campaign.count ? dollars(Math.round(campaign.raisedCents / campaign.count / 100) * 100) : '–'
          }
        />
        <Stat label='Ready to transfer' value={dollars(balanceCents(campaign))} />
      </div>
      {campaign.status === 'live' && open.length > 0 && (
        <section className='mt-8'>
          <h2 className='mb-3 text-[20px] leading-7 font-bold'>Next steps</h2>
          <div className='space-y-3'>
            {open.map(([, title, text, run]) => (
              <button
                key={title}
                type='button'
                onClick={run}
                className='flex w-full items-center gap-4 rounded-2xl border border-[#d8d8d8] p-4 text-left hover:bg-[#fafafa]'
              >
                <span className='min-w-0 flex-1'>
                  <b className='block'>{title}</b>
                  <span className='text-[15px] leading-[22px] text-[#6f6f6f]'>{text}</span>
                </span>
                <Icon name='chevron-right' size={16} className='shrink-0' />
              </button>
            ))}
          </div>
        </section>
      )}
      {campaign.donations.length > 0 && (
        <section className='mt-8'>
          <h2 className='mb-4 text-[20px] leading-7 font-bold'>Latest donations</h2>
          <div className='space-y-5'>
            {campaign.donations.slice(0, 4).map((gift) => (
              <DonorRow key={gift.id} gift={gift} now={now} />
            ))}
          </div>
          <TextButton className='mt-4 font-bold' onClick={() => go(`/manage/${campaign.id}/donations`)}>
            See all donations
          </TextButton>
        </section>
      )}
    </>
  );
}

const THANKS = 'Thank you so much for your donation. It means a lot to me.';

function Donations({ campaign }: { campaign: MyCampaign }): React.JSX.Element {
  const now = useMinute();
  const [to, setTo] = useState<Donation | 'all' | null>(null);
  const [text, setText] = useState(THANKS);
  const [refunding, setRefunding] = useState<Donation | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [most, setMost] = useState(40);
  const waiting = campaign.donations.filter((gift) => !gift.mine && !gift.thanks && !gift.refundedAt).length;
  if (!campaign.donations.length)
    return (
      <p className='rounded-2xl bg-[#f5f5f5] p-5'>
        No donations yet. When somebody donates, you can thank them here.
      </p>
    );
  return (
    <>
      <div className='mb-5 flex flex-wrap items-center justify-between gap-3'>
        <p>
          {campaign.count.toLocaleString('en-US')} {campaign.count === 1 ? 'donation' : 'donations'},{' '}
          {usd(campaign.raisedCents)}
        </p>
        {waiting > 1 && (
          <Button size='s' className='!min-h-10' onClick={() => (setText(THANKS), setTo('all'))}>
            Thank all {waiting}
          </Button>
        )}
      </div>
      <ul className='divide-y divide-[#e8e8e8]'>
        {campaign.donations.slice(0, most).map((gift) => (
          <li key={gift.id} className='flex flex-wrap items-start justify-between gap-3 py-4'>
            <div className='min-w-0 flex-1 basis-[240px]'>
              <DonorRow gift={gift} now={now} />
              {gift.comment && <p className='mt-2 pl-14 break-words whitespace-pre-line'>{gift.comment}</p>}
              {gift.thanks && (
                <p className='mt-2 ml-14 rounded-xl bg-[#f5f5f5] px-3 py-2 text-[15px] leading-[22px]'>
                  <b>You</b> {gift.thanks.text}
                </p>
              )}
            </div>
            {!gift.refundedAt && !gift.mine && (
              <span className='flex gap-2 pl-14'>
                {!gift.thanks && (
                  <Button size='s' tone='white' onClick={() => (setText(THANKS), setTo(gift))}>
                    Say thanks
                  </Button>
                )}
                <Button size='s' tone='white' onClick={() => (setProblem(null), setRefunding(gift))}>
                  Refund
                </Button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {campaign.donations.length > most && (
        <Button tone='white' size='s' className='mt-4 !min-h-10' onClick={() => setMost(most + 100)}>
          Show more
        </Button>
      )}
      <Dialog
        open={!!to}
        onClose={() => setTo(null)}
        label='Thank donors'
        className={cn(css.root, 'w-[480px] rounded-3xl p-6')}
      >
        <h2 className='text-[22px] leading-7 font-bold'>
          {to === 'all' ? `Thank ${waiting} donors` : `Thank ${(to && to.name) ?? 'your anonymous donor'}`}
        </h2>
        <p className='mt-1 text-[15px] leading-[22px] text-[#6f6f6f]'>
          They get it by email
          {to !== 'all' && to?.comment ? ', and it is shown under their words of support' : ''}.
        </p>
        <textarea
          value={text}
          rows={4}
          maxLength={1000}
          aria-label='Your thank-you note'
          onChange={(event) => setText(event.target.value)}
          className='mt-4 block w-full rounded-xl border border-[#b7b7b6] p-3 outline-none focus:border-[#274a34]'
        />
        <div className='mt-4 flex justify-end gap-2'>
          <Button tone='white' onClick={() => setTo(null)}>
            Cancel
          </Button>
          <Button
            disabled={!text.trim()}
            onClick={() => {
              thank(campaign.id, text, to && to !== 'all' ? to.id : undefined);
              setTo(null);
            }}
          >
            Send
          </Button>
        </div>
      </Dialog>
      <Dialog
        open={!!refunding}
        onClose={() => setRefunding(null)}
        label='Refund donation'
        role='alertdialog'
        className={cn(css.root, 'w-[440px] rounded-3xl p-6')}
      >
        <h2 className='text-[22px] leading-7 font-bold'>
          Refund {refunding && usd(refunding.cents)} to {refunding?.name ?? 'an anonymous donor'}?
        </h2>
        <p className='mt-2 text-[#6f6f6f]'>
          They get the full amount back, including the processing fee. This cannot be undone.
        </p>
        {problem && (
          <div className='mt-3'>
            <Problem>{problem}</Problem>
          </div>
        )}
        <div className='mt-5 flex justify-end gap-2'>
          <Button tone='white' onClick={() => setRefunding(null)}>
            Cancel
          </Button>
          <Button
            tone='red'
            onClick={() => {
              if (!refunding) return;
              const result = refundDonation(campaign.id, refunding.id);
              if (!result.ok) return setProblem(result.message);
              setRefunding(null);
            }}
          >
            Refund
          </Button>
        </div>
      </Dialog>
    </>
  );
}

function Updates({ campaign }: { campaign: MyCampaign }): React.JSX.Element {
  const now = useMinute();
  const [text, setText] = useState('');
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <>
      {campaign.status !== 'removed' && (
        <form
          className='rounded-3xl border border-[#d8d8d8] p-5'
          onSubmit={(event) => {
            event.preventDefault();
            const result = postUpdate(campaign.id, text, media);
            if (!result.ok) return setProblem(result.message);
            setText('');
            setMedia([]);
            setProblem(null);
            toast('Update posted');
          }}
        >
          <h2 className='text-[20px] leading-7 font-bold'>Post an update</h2>
          <p className='text-[15px] leading-[22px] text-[#6f6f6f]'>
            {campaign.count
              ? `It goes on your page and by email to ${campaign.count.toLocaleString('en-US')} ${campaign.count === 1 ? 'donor' : 'donors'}.`
              : 'It goes on your page.'}
          </p>
          <textarea
            value={text}
            rows={5}
            maxLength={5000}
            aria-label='Your update'
            placeholder='What has happened since?'
            onChange={(event) => setText(event.target.value)}
            className='mt-3 block w-full rounded-xl border border-[#b7b7b6] p-3 outline-none focus:border-[#274a34]'
          />
          {media.length > 0 && (
            <div className='mt-3 flex flex-wrap gap-2'>
              {media.map((item) => (
                <span key={item.id} className='relative'>
                  <Media item={item} className='h-24 rounded-xl object-cover' />
                  <button
                    type='button'
                    aria-label='Remove picture'
                    onClick={() => setMedia(media.filter(({ id }) => id !== item.id))}
                    className='absolute top-1 right-1 grid size-7 place-items-center rounded-full bg-white shadow'
                  >
                    <Icon name='close' size={11} />
                  </button>
                </span>
              ))}
            </div>
          )}
          {problem && (
            <div className='mt-3'>
              <Problem>{problem}</Problem>
            </div>
          )}
          <div className='mt-3 flex justify-between'>
            <Button
              tone='white'
              onClick={() =>
                void pickPictures('Add photos', 4).then((items) =>
                  setMedia((before) => [...before, ...items].slice(0, 4))
                )
              }
            >
              <Icon name='photo' size={18} /> Add photos
            </Button>
            <Button type='submit' disabled={!text.trim()}>
              Post
            </Button>
          </div>
        </form>
      )}
      <div className='mt-7 space-y-6'>
        {campaign.updates.map((update) => (
          <article key={update.id} className='border-b border-[#e8e8e8] pb-5'>
            <p className='flex items-center justify-between text-[14px] text-[#6f6f6f]'>
              {ago(update.at, now)}
              <button
                type='button'
                aria-label='Delete update'
                onClick={() => removeUpdate(campaign.id, update.id)}
                className='grid size-9 place-items-center rounded-full hover:bg-[#f5f5f5]'
              >
                <Icon name='trash' size={16} />
              </button>
            </p>
            <p className='break-words whitespace-pre-line'>{update.text}</p>
            {update.media.map((item) => (
              <Media key={item.id} item={item} className='mt-3 max-h-[340px] rounded-2xl' />
            ))}
          </article>
        ))}
      </div>
    </>
  );
}

const day = (at: number): string => localText(at, { month: 'short', day: 'numeric', year: 'numeric' });

export function Transfers({ campaign }: { campaign: MyCampaign }): React.JSX.Element {
  const { go } = useSite();
  const { bank } = gofundme.use((s) => ({ bank: s.bank }));
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const cents = balanceCents(campaign);
  const { beneficiary, beneficiaryName = '' } = campaign;
  const send = (straight: boolean): void => {
    const result = withdraw(campaign.id, straight);
    setSaid(
      result.ok
        ? {
            ok: true,
            text: `${usd(result.cents)} is on its way. It should arrive by ${localText(result.arrivesAt, { weekday: 'long', month: 'long', day: 'numeric' })}.`
          }
        : { ok: false, text: result.message }
    );
  };
  const rows: [string, string][] = [
    ['Raised', usd(campaign.raisedCents)],
    ['Payment processing (2.9% + $0.30 each)', `− ${usd(campaign.feeCents)}`],
    ['Already transferred', `− ${usd(sentCents(campaign))}`]
  ];
  return (
    <>
      <Banner campaign={campaign} />
      <div className='grid grid-cols-1 items-start gap-6 @3xl:grid-cols-[minmax(0,1fr)_340px]'>
        <div className='rounded-3xl border border-[#d8d8d8] p-6'>
          <p className='text-[#6f6f6f]'>Available to transfer</p>
          <p className='text-[40px] leading-[48px] font-bold tracking-[-.03em]'>{usd(cents)}</p>
          <dl className='mt-4 space-y-2 border-t border-[#e8e8e8] pt-4 text-[15px]'>
            {rows.map(([label, value]) => (
              <div key={label} className='flex justify-between gap-4'>
                <dt className='text-[#6f6f6f]'>{label}</dt>
                <dd className='whitespace-nowrap'>{value}</dd>
              </div>
            ))}
          </dl>
          {beneficiary !== 'self' && (
            <Button
              className='mt-5 w-full'
              disabled={cents < 1_00 || (campaign.status !== 'live' && campaign.status !== 'ended')}
              onClick={() => send(true)}
            >
              Send to {beneficiaryName}
            </Button>
          )}
          {beneficiary !== 'charity' && (
            <Button
              tone={beneficiary === 'other' ? 'white' : 'dark'}
              className={cn('w-full', beneficiary === 'other' ? 'mt-3' : 'mt-5')}
              disabled={cents < 1_00 || bank?.status !== 'ready' || campaign.status === 'review'}
              onClick={() => send(false)}
            >
              Transfer to your bank
            </Button>
          )}
          {beneficiary !== 'self' && (
            <p className='mt-3 text-[14px] leading-5 text-[#6f6f6f]'>
              {beneficiary === 'charity'
                ? `Donations for a charity never pass through your hands. PayPal Giving Fund pays them out to ${beneficiaryName}.`
                : `Donors see who received the money. If you take it to your own bank, you have to pass it on to ${beneficiaryName}.`}
            </p>
          )}
          {said && (
            <p
              role='status'
              className={cn(
                'mt-3 rounded-xl px-4 py-3 text-[15px] leading-[22px]',
                said.ok ? 'bg-[#eefbdd]' : 'bg-[#fdeceb] text-[#8c1007]'
              )}
            >
              {said.text}
            </p>
          )}
        </div>
        {beneficiary !== 'charity' && (
          <button
            type='button'
            onClick={() => go('/transfers')}
            className='flex items-center gap-4 rounded-3xl bg-[#f5f5f5] p-5 text-left hover:bg-[#ececec]'
          >
            <Icon name='bank' size={26} className='shrink-0 text-[#274a34]' />
            <span className='min-w-0 flex-1'>
              <b className='block'>{bank ? bank.bank : 'Set up transfers'}</b>
              <span className='text-[15px] leading-[22px] text-[#6f6f6f]'>
                {!bank
                  ? 'Add the bank account the money goes to.'
                  : bank.status === 'ready'
                    ? 'Verified'
                    : bank.status === 'checking'
                      ? `Being verified until ${day(bank.readyAt)}`
                      : bank.problem}
              </span>
            </span>
            <Icon name='chevron-right' size={16} />
          </button>
        )}
      </div>
      {campaign.transfers.length > 0 && (
        <section className='mt-8'>
          <h2 className='mb-2 text-[20px] leading-7 font-bold'>History</h2>
          <ul className='divide-y divide-[#e8e8e8]'>
            {campaign.transfers.map((transfer) => (
              <li key={transfer.id} className='flex items-center justify-between gap-4 py-3.5'>
                <span className='min-w-0'>
                  <b className='block truncate'>{transfer.bank}</b>
                  <span className='text-[14px] leading-5 text-[#6f6f6f]'>
                    {
                      {
                        on_its_way: `Sent ${day(transfer.at)}, arrives by ${day(transfer.arrivesAt)}`,
                        arrived: `Arrived ${day(transfer.arrivesAt)}`,
                        returned: 'Returned'
                      }[transfer.status]
                    }
                  </span>
                </span>
                <b>{usd(transfer.cents)}</b>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Edit({ campaign }: { campaign: MyCampaign }): React.JSX.Element {
  const { go } = useSite();
  const [title, setTitle] = useState(campaign.title);
  const [story, setStory] = useState(campaign.story);
  const [goal, setGoal] = useState((campaign.goalCents / 100).toLocaleString('en-US'));
  const [category, setCategory] = useState<CategoryId>(campaign.category);
  const [cover, setCover] = useState(campaign.cover);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [asking, setAsking] = useState<'end' | 'delete' | null>(null);
  if (campaign.status === 'removed') return <Banner campaign={campaign} />;
  return (
    <>
      <form
        className='max-w-[640px] space-y-4'
        onSubmit={(event) => {
          event.preventDefault();
          const result = editCampaign(campaign.id, {
            title,
            story,
            goalCents: Math.round(Number(goal.replace(/[^\d.]/g, '')) * 100) || 0,
            category,
            cover
          });
          setSaid(
            result.ok
              ? { ok: true, text: 'Saved. The page is up to date.' }
              : { ok: false, text: result.message }
          );
        }}
      >
        <div className='flex items-center gap-4'>
          <Cover item={cover} category={category} className='h-24 w-36 rounded-2xl' />
          <Button
            tone='white'
            size='s'
            onClick={() => void pickPictures('Choose a cover photo').then(([item]) => item && setCover(item))}
          >
            Change photo
          </Button>
        </div>
        <Field
          label='Title'
          value={title}
          maxLength={60}
          onChange={(event) => setTitle(event.target.value)}
        />
        <div className='grid grid-cols-2 gap-3'>
          <Field
            label='Goal in dollars'
            inputMode='numeric'
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
          />
          <Field label='Category'>
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value as CategoryId)}
              className='h-7 w-full bg-transparent outline-none'
            >
              {CATEGORIES.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label='Story'>
          <textarea
            value={story}
            rows={12}
            maxLength={8000}
            aria-label='Story'
            onChange={(event) => setStory(event.target.value)}
            className='block w-full bg-transparent pt-1 outline-none'
          />
        </Field>
        {said && (said.ok ? <Notice tone='lime'>{said.text}</Notice> : <Problem>{said.text}</Problem>)}
        <Button type='submit'>Save</Button>
      </form>
      {campaign.status === 'live' && (
        <section className='mt-10 max-w-[640px] divide-y divide-[#e8e8e8] border-t border-[#d8d8d8]'>
          <div className='flex items-center justify-between gap-4 py-4'>
            <span>
              <b className='block'>{campaign.donationsOff ? 'Donations are off' : 'Accept donations'}</b>
              <span className='text-[15px] leading-[22px] text-[#6f6f6f]'>
                Your page stays online either way.
              </span>
            </span>
            <Button tone='white' size='s' onClick={() => setDonations(campaign.id, !!campaign.donationsOff)}>
              {campaign.donationsOff ? 'Turn on' : 'Turn off'}
            </Button>
          </div>
          <div className='flex items-center justify-between gap-4 py-4'>
            <span>
              <b className='block'>End fundraiser</b>
              <span className='text-[15px] leading-[22px] text-[#6f6f6f]'>
                Nobody can donate anymore. You can still transfer the money and post updates.
              </span>
            </span>
            <Button tone='white' size='s' onClick={() => setAsking('end')}>
              End
            </Button>
          </div>
        </section>
      )}
      <div className='max-w-[640px] border-t border-[#d8d8d8] py-4'>
        <TextButton className='text-[#b01509]' onClick={() => setAsking('delete')}>
          Delete fundraiser
        </TextButton>
      </div>
      <Dialog
        open={!!asking}
        onClose={() => setAsking(null)}
        label={asking === 'end' ? 'End fundraiser' : 'Delete fundraiser'}
        role='alertdialog'
        className={cn(css.root, 'w-[440px] rounded-3xl p-6')}
      >
        <h2 className='text-[22px] leading-7 font-bold'>
          {asking === 'end' ? 'End this fundraiser?' : 'Delete this fundraiser?'}
        </h2>
        <p className='mt-2 text-[#6f6f6f]'>This cannot be undone.</p>
        <div className='mt-5 flex justify-end gap-2'>
          <Button tone='white' onClick={() => setAsking(null)}>
            Cancel
          </Button>
          <Button
            tone='red'
            onClick={() => {
              setAsking(null);
              if (asking === 'end') return endCampaign(campaign.id);
              const result = deleteCampaign(campaign.id);
              if (result.ok) go('/manage', { replace: true });
              else setSaid({ ok: false, text: result.message });
            }}
          >
            {asking === 'end' ? 'End it' : 'Delete'}
          </Button>
        </div>
      </Dialog>
    </>
  );
}
