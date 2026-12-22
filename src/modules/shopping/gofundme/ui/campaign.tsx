import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { BrainError } from '@/brain';
import { openApp } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { Media } from '@/ui/media';
import { Spinner } from '@/ui/spinner';
import { svgDataUrl } from '@/ui/safe-svg';
import { localText } from '../../shared/zone';
import { isOnline } from '../engine/campaigns';
import { categoryOf } from '../engine/categories';
import { drawCovers, openCause, pageOfCause } from '../engine/causes';
import { topOf } from '../engine/cause-model';
import { follow } from '../engine/giving';
import { SUPPORT } from '../engine/messages';
import { causes, gofundme } from '../engine/state';
import css from './gofundme.module.css';
import {
  ago,
  Button,
  Cover,
  dollars,
  Go,
  Heart,
  Initial,
  Notice,
  Problem,
  Ring,
  short,
  Tag,
  TextButton
} from './kit';
import { Drawing, Icon } from './icons';
import { ShareDialog } from './share';
import { useMinute, useSite } from './site';
import type { Ms } from '@/contracts/common';
import type { CampaignPage, Donation, MyCampaign } from '../engine/types';

export const pageOfMine = (campaign: MyCampaign): CampaignPage => ({ ...campaign, mine: true });

/** The page behind an address, whoever it belongs to. */
export function usePage(slug: string): { page: CampaignPage | null; now: Ms } {
  const now = useMinute();
  const own = gofundme.use((s) => ({
    campaign: s.campaigns.find((c) => c.slug === slug || c.id === slug),
    gifts: s.gifts
  }));
  const { byId } = causes.use((s) => ({ byId: s.byId }));
  const cause = useMemo(
    () => (own.campaign ? undefined : Object.values(byId).find((c) => c.slug === slug || c.id === slug)),
    [byId, slug, own.campaign]
  );
  return {
    now,
    page: own.campaign ? pageOfMine(own.campaign) : cause ? pageOfCause(cause, now, svgDataUrl) : null
  };
}

export function DonorRow({ gift, now }: { gift: Donation; now: Ms }): React.JSX.Element {
  return (
    <div className='flex items-center gap-4'>
      <Initial name={gift.name} />
      <span className='min-w-0'>
        <span className='block truncate leading-[22px]'>{gift.name ?? 'Anonymous'}</span>
        <span className='flex items-center gap-2 text-[14px] leading-5'>
          <b className={cn(gift.refundedAt && 'line-through opacity-60')}>{dollars(gift.cents)}</b>
          <span className='text-[#6f6f6f]'>
            · &nbsp;{gift.monthly ? 'monthly' : ago(gift.at, now)}
            {gift.refundedAt ? ' · refunded' : ''}
          </span>
        </span>
      </span>
    </div>
  );
}

function Donors({
  page,
  now,
  sort,
  onClose
}: {
  page: CampaignPage;
  now: Ms;
  sort: 'new' | 'top' | null;
  onClose: () => void;
}): React.JSX.Element {
  const [chosen, setChosen] = useState<'new' | 'top' | null>(null);
  const active = chosen ?? sort ?? 'new';
  const cause = causes.get().byId[page.id];
  const list = page.donations.filter(({ refundedAt }) => !refundedAt);
  const rows =
    active === 'new'
      ? list
      : cause
        ? [...list.filter(({ mine }) => mine), ...topOf(cause, now, 40)].sort((a, b) => b.cents - a.cents)
        : [...list].sort((a, b) => b.cents - a.cents);
  const close = (): void => {
    setChosen(null);
    onClose();
  };
  return (
    <Dialog
      open={!!sort}
      onClose={close}
      label='Donations'
      fullScreenOnNarrow
      className={cn(css.root, 'flex max-h-[80cqh] w-[480px] flex-col rounded-3xl')}
    >
      <div className='flex items-center justify-between px-6 pt-6'>
        <h2 className='text-[20px] font-bold'>Donations ({page.count.toLocaleString('en-US')})</h2>
        <button
          type='button'
          aria-label='Close'
          onClick={close}
          className='-mr-2 grid size-10 place-items-center'
        >
          <Icon name='close' size={18} />
        </button>
      </div>
      <div className='flex gap-2 px-6 py-4'>
        {(['new', 'top'] as const).map((id) => (
          <button
            key={id}
            type='button'
            aria-pressed={active === id}
            onClick={() => setChosen(id)}
            className={cn(
              'h-8 rounded-full px-4 text-[14px] font-bold',
              active === id ? 'bg-[#274a34] text-[#ccf88e]' : 'shadow-[inset_0_0_0_1px_#b7b7b6]'
            )}
          >
            {id === 'new' ? 'Newest' : 'Top'}
          </button>
        ))}
      </div>
      <div className='min-h-0 flex-1 space-y-5 overflow-y-auto px-6 pb-6'>
        {rows.slice(0, 120).map((gift) => (
          <DonorRow key={gift.id} gift={gift} now={now} />
        ))}
      </div>
    </Dialog>
  );
}

function Meter({ page, big }: { page: CampaignPage; big?: boolean }): React.JSX.Element {
  return (
    <div className='flex items-center gap-4'>
      <Ring raised={page.raisedCents} goal={page.goalCents} />
      <div className='min-w-0'>
        <p className={cn('leading-7 tracking-[-.01em]', big ? 'text-[23px]' : 'text-[21px]')}>
          <b>{dollars(page.raisedCents)} raised</b>{' '}
          <span className='text-[#6f6f6f]'>of {short(page.goalCents)}</span>
        </p>
        <p className='text-[14px] leading-5 text-[#6f6f6f]'>
          {page.count.toLocaleString('en-US')} {page.count === 1 ? 'donation' : 'donations'}
        </p>
      </div>
    </div>
  );
}

/** "Get updates": a bell on the desktop, a button under the organizer on a phone. */
function Follow({ id, words }: { id: string; words?: boolean }): React.JSX.Element {
  const { following } = gofundme.use((s) => ({ following: s.following }));
  const on = following.includes(id);
  return (
    <button
      type='button'
      aria-pressed={on}
      aria-label={words ? undefined : on ? 'Stop getting updates' : 'Get updates'}
      onClick={() => follow(id)}
      className={cn(
        'flex shrink-0 items-center justify-center gap-2 rounded-full font-bold shadow-[inset_0_0_0_1px_#b7b7b6]',
        words ? 'h-10 px-4 text-[14px]' : 'size-12',
        on ? 'bg-[#dafaae]' : 'hover:bg-[#f5f5f5]'
      )}
    >
      <Icon name={on ? 'check' : 'notification'} size={words ? 16 : 20} />
      {words && (on ? 'Getting updates' : 'Get updates')}
    </button>
  );
}

function Actions({ page, onShare }: { page: CampaignPage; onShare: () => void }): React.JSX.Element | null {
  const { go, wide } = useSite();
  const closed = page.status !== 'live' || page.donationsOff;
  if (page.mine)
    return (
      <div className='grid gap-2'>
        <Button onClick={() => go(`/manage/${page.id}`)}>Manage fundraiser</Button>
        {page.status === 'live' && (
          <Button tone='lime' onClick={onShare}>
            Share
          </Button>
        )}
      </div>
    );
  if (closed) return null;
  const donate = (): void => go(`/f/${page.slug}/donate`);
  return wide ? (
    <div className='grid gap-2'>
      <Button tone='lime' onClick={donate}>
        <Heart /> Donate now
      </Button>
      <span className='flex gap-2'>
        <Button className='flex-1' onClick={onShare}>
          Share
        </Button>
        <Follow id={page.id} />
      </span>
    </div>
  ) : (
    <div className='flex gap-2'>
      <Button tone='lime' className='flex-1' onClick={donate}>
        <Heart /> Donate
      </Button>
      <Button className='flex-1' onClick={onShare}>
        Share
      </Button>
    </div>
  );
}

function DonorList({
  page,
  now,
  most,
  open
}: {
  page: CampaignPage;
  now: Ms;
  most: number;
  open: (sort: 'new' | 'top') => void;
}): React.JSX.Element {
  const list = page.donations.filter(({ refundedAt }) => !refundedAt);
  if (!list.length)
    return (
      <p className='rounded-2xl bg-[#f5f5f5] p-4 text-[15px] leading-[22px]'>
        {page.mine
          ? 'No donations yet. They come from people who know about it: share your fundraiser.'
          : 'Be the first to donate.'}
      </p>
    );
  return (
    <>
      <div className='space-y-[22px]'>
        {list.slice(0, most).map((gift) => (
          <DonorRow key={gift.id} gift={gift} now={now} />
        ))}
      </div>
      <div className='mt-6 grid grid-cols-2 gap-4'>
        <Button tone='white' size='s' className='!min-h-10' onClick={() => open('new')}>
          See all
        </Button>
        <Button tone='white' size='s' className='!min-h-10' onClick={() => open('top')}>
          <Icon name='star' size={16} /> See top
        </Button>
      </div>
    </>
  );
}

function Story({ page, waiting }: { page: CampaignPage; waiting: boolean }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const long = page.story.length > 620;
  return (
    <div>
      <div className={cn('relative', long && !open && 'max-h-[264px] overflow-hidden')}>
        <p className='break-words whitespace-pre-line'>{page.story}</p>
        {long && !open && (
          <span className='absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-white to-transparent' />
        )}
      </div>
      {waiting && (
        <p className='mt-3 flex items-center gap-2 text-[#6f6f6f]'>
          <Spinner size={16} /> Loading the story
        </p>
      )}
      {long && (
        <TextButton className='mt-3 font-bold' onClick={() => setOpen(!open)}>
          {open ? 'Read less' : 'Read more'}
        </TextButton>
      )}
    </div>
  );
}

const Line = (): React.JSX.Element => <hr className='my-6 border-[#d8d8d8]' />;

function Updates({ page, now }: { page: CampaignPage; now: Ms }): React.JSX.Element | null {
  const [all, setAll] = useState(false);
  if (!page.updates.length) return null;
  return (
    <section>
      <Line />
      <h2 className='mb-4 text-[24px] leading-7 font-bold tracking-[-.02em]'>
        Updates ({page.updates.length})
      </h2>
      <div className='space-y-6'>
        {page.updates.slice(0, all ? undefined : 1).map((update) => (
          <article key={update.id}>
            <p className='text-[14px] leading-5 text-[#6f6f6f]'>
              {ago(update.at, now).replace(/^(\d.*)/, '$1 ago')} by {page.organizer}, Organizer
            </p>
            <p className='mt-1.5 break-words whitespace-pre-line'>{update.text}</p>
            {update.media.map((item) => (
              <Media key={item.id} item={item} className='mt-3 max-h-[420px] rounded-2xl' />
            ))}
          </article>
        ))}
      </div>
      {page.updates.length > 1 && (
        <TextButton className='mt-3 font-bold' onClick={() => setAll(!all)}>
          {all ? 'Show less' : 'See older updates'}
        </TextButton>
      )}
    </section>
  );
}

function Words({ page, now }: { page: CampaignPage; now: Ms }): React.JSX.Element | null {
  const { go } = useSite();
  const [most, setMost] = useState(4);
  const list = page.donations.filter(({ comment, refundedAt }) => comment && !refundedAt);
  if (!list.length) return null;
  return (
    <section>
      <Line />
      <h2 className='text-[24px] leading-7 font-bold tracking-[-.02em]'>Words of support ({list.length})</h2>
      <p className='mt-1 mb-5 text-[#6f6f6f]'>
        {page.mine || page.status !== 'live' ? (
          'From people who donated.'
        ) : (
          <>
            Please <TextButton onClick={() => go(`/f/${page.slug}/donate`)}>donate</TextButton> to share words
            of support.
          </>
        )}
      </p>
      <div className='space-y-6'>
        {list.slice(0, most).map((gift) => (
          <div key={gift.id} className='flex gap-4'>
            <Initial name={gift.name} />
            <div className='min-w-0'>
              <p className='leading-[22px] font-bold'>{gift.name ?? 'Anonymous'}</p>
              <p className='text-[14px] leading-5 text-[#6f6f6f]'>
                {dollars(gift.cents)} · {ago(gift.at, now)}
              </p>
              <p className='mt-1.5 break-words whitespace-pre-line'>{gift.comment}</p>
              {gift.thanks && (
                <p className='mt-2 rounded-xl bg-[#f5f5f5] px-3 py-2 text-[15px] leading-[22px]'>
                  <b>{page.organizer}</b> {gift.thanks.text}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>
      {list.length > most && (
        <Button tone='white' size='s' className='mt-5 !min-h-10' onClick={() => setMost(most + 20)}>
          Show more
        </Button>
      )}
    </section>
  );
}

const forWhom = (page: CampaignPage): string =>
  page.beneficiary === 'self' || !page.beneficiaryName || page.beneficiaryName === page.organizer
    ? page.organizer
    : `${page.organizer} is organizing this fundraiser${page.beneficiary === 'charity' ? ' to benefit' : ' on behalf of'} ${page.beneficiaryName}.`;

export function Campaign({ slug }: { slug: string }): React.JSX.Element {
  const { page, now } = usePage(slug);
  const { wide, go } = useSite();
  const [share, setShare] = useState(false);
  const [donors, setDonors] = useState<'new' | 'top' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const id = page && !page.mine ? page.id : null;
  const cause = causes.use((s) => (id ? s.byId[id] : undefined));
  const waiting = !!cause && !cause.detail && !problem;
  useEffect(() => {
    if (!id) return;
    const target = causes.get().byId[id];
    if (target) void drawCovers([target]);
    openCause(id).catch((error: unknown) => {
      if (!(error instanceof BrainError)) throw error;
      setProblem(error.message);
    });
  }, [id]);

  const own = page?.mine ? gofundme.get().campaigns.find((c) => c.id === page.id) : undefined;
  if (!page || page.status === 'removed' || (own && !isOnline(own)))
    return (
      <div className='mx-auto max-w-[560px] px-6 py-20 text-center'>
        <Drawing name='trust' size={72} className='mx-auto text-[#274a34]' />
        <h1 className={cn(css.display, 'mt-4 text-[36px] leading-10')}>
          {page ? 'Campaign not available' : 'Fundraiser not found'}
        </h1>
        <p className='mt-3 text-[#6f6f6f]'>
          {page
            ? 'This fundraiser is no longer accepting donations. If you donated, you have been refunded or will hear from us by email.'
            : 'The link may be wrong, or the organizer has deleted the fundraiser.'}
        </p>
        <Button className='mt-6' onClick={() => go('/discover')}>
          Find a fundraiser
        </Button>
      </div>
    );

  const paused = page.status === 'review' || page.donationsOff;
  const tag = paused ? (
    <Tag tone='teal'>Donations paused</Tag>
  ) : page.status === 'ended' ? (
    <Tag>Fundraiser ended</Tag>
  ) : null;
  const facts = (
    <span className='flex flex-wrap gap-2'>
      <Tag tone='teal'>
        <Icon name='gofundme-giving-guarantee' size={15} /> Donation protected
      </Tag>
      <Tag>
        {page.count.toLocaleString('en-US')} {page.count === 1 ? 'donation' : 'donations'}
      </Tag>
    </span>
  );
  const last = page.donations.find(({ refundedAt }) => !refundedAt);
  const contact = (): void =>
    openApp(
      'gmail',
      `/compose?to=${encodeURIComponent(SUPPORT)}&subject=${encodeURIComponent(`Report: ${page.title}`)}&body=${encodeURIComponent(`https://www.gofundme.com/f/${page.slug}\n\n`)}`
    );
  const below = (
    <>
      {page.mine && page.status === 'review' && (
        <Notice tone='amber' title='Under review' className='mb-5'>
          Donations and transfers are paused until our team has looked at this fundraiser.
        </Notice>
      )}
      <Story page={page} waiting={waiting} />
      {problem && (
        <div className='mt-4'>
          <Problem>{problem}</Problem>
        </div>
      )}
      <Updates page={page} now={now} />
      <Line />
      <h2 className='mb-4 text-[24px] leading-7 font-bold tracking-[-.02em]'>Organizer</h2>
      <div className='flex items-start gap-4'>
        <Initial name={page.organizer} size={48} />
        <div>
          <p className='font-bold'>{page.organizer}</p>
          <p className='text-[15px] leading-[22px] text-[#6f6f6f]'>
            Organizer
            <br />
            {page.place}
          </p>
        </div>
        {!wide && !page.mine && page.status === 'live' && (
          <span className='ml-auto'>
            <Follow id={page.id} words />
          </span>
        )}
      </div>
      <Words page={page} now={now} />
      <Line />
      <p className='flex flex-wrap items-center gap-x-3 gap-y-1'>
        Created {localText(page.createdAt, { month: 'long', day: 'numeric', year: 'numeric' })}
        <span aria-hidden>·</span>
        <Go to={`/discover/${page.category}`}>{categoryOf(page.category)?.name}</Go>
      </p>
      <div className='mt-6 flex gap-4 rounded-3xl bg-[#f5f5f5] p-5'>
        <Drawing name='guarantee' size={44} className='shrink-0 text-[#274a34]' />
        <p className='text-[15px] leading-[22px]'>
          <b className='block text-[16px]'>Your donation is protected</b>
          We guarantee a full refund for up to a year in the rare case of fraud.{' '}
          <Go to='/help/guarantee'>GoFundMe Giving Guarantee</Go>
        </p>
      </div>
      {!page.mine && (
        <button type='button' onClick={contact} className='mt-6 flex items-center gap-2 hover:underline'>
          <Icon name='flag' size={16} /> Report fundraiser
        </button>
      )}
    </>
  );
  const dialogs = (
    <>
      <ShareDialog page={page} open={share} onClose={() => setShare(false)} />
      <Donors page={page} now={now} sort={donors} onClose={() => setDonors(null)} />
    </>
  );

  if (wide)
    return (
      <div className='mx-auto max-w-[1152px] px-6 pt-8'>
        {tag && <div className='mb-3'>{tag}</div>}
        <h1 className={cn(css.display, 'mb-6 text-[40px] leading-[48px]')}>{page.title}</h1>
        <div className='grid grid-cols-[minmax(0,1fr)_358px] items-start gap-6'>
          <div>
            <Cover
              item={page.cover}
              category={page.category}
              waiting={waiting && !page.cover}
              className='aspect-[722/422] w-full rounded-3xl'
            />
            <div className='pr-14'>
              <p className='mt-4 flex items-center gap-3'>
                <Initial name={page.organizer} size={24} /> <b>{forWhom(page)}</b>
              </p>
              <hr className='my-4 border-[#d8d8d8]' />
              {facts}
              <hr className='mt-4 mb-6 border-[#d8d8d8]' />
              {below}
            </div>
          </div>
          <aside className='sticky top-6 rounded-3xl border border-[#d8d8d8] p-6'>
            <div className='mb-4 pt-2'>
              <Meter page={page} big />
            </div>
            <Actions page={page} onShare={() => setShare(true)} />
            <div className='mt-[18px]'>
              <DonorList page={page} now={now} most={5} open={setDonors} />
            </div>
          </aside>
        </div>
        {dialogs}
      </div>
    );

  return (
    <div>
      <div className='relative h-[470px] overflow-hidden'>
        <Cover
          item={page.cover}
          category={page.category}
          waiting={waiting && !page.cover}
          className='size-full'
        />
        <span className='absolute inset-0 bg-gradient-to-b from-black/45 via-black/5 via-40% to-black/75' />
        <p className='absolute top-4 left-6 flex items-center gap-4 text-white'>
          <Initial name={page.organizer} size={24} className='text-[#232323]' /> <b>{page.organizer}</b>
        </p>
        <div className='absolute inset-x-6 bottom-12 text-center'>
          {tag && <div className='mb-2'>{tag}</div>}
          <h1 className={cn(css.display, 'text-[24px] leading-[29px] tracking-[-.01em] text-white')}>
            {page.title}
          </h1>
          <span className='mt-3.5 inline-block rounded bg-[#232323] px-2 py-[5px] text-[14px] leading-[14px] font-bold text-white'>
            {page.count.toLocaleString('en-US')} {page.count === 1 ? 'donation' : 'donations'}
          </span>
        </div>
        <svg
          viewBox='0 0 100 3'
          preserveAspectRatio='none'
          aria-hidden
          className='absolute inset-x-0 -bottom-px h-3 w-full fill-white'
        >
          <path d='M0 3V2.8Q50 -2.4 100 2.8V3Z' />
        </svg>
      </div>
      <div className='px-6 pt-4 pb-8'>
        <div className='flex items-center gap-4'>
          <Ring raised={page.raisedCents} goal={page.goalCents} />
          <div className='min-w-0 flex-1'>
            <p className='text-[20px] leading-6 tracking-[-.01em]'>
              <b>{dollars(page.raisedCents)} raised</b>{' '}
              <span className='text-[#6f6f6f]'>of {short(page.goalCents)}</span>
            </p>
            {last && (
              <button
                type='button'
                onClick={() => setDonors('new')}
                className='mt-1 flex w-full items-center justify-between gap-2 text-left text-[15px] leading-5'
              >
                <span className='truncate'>
                  {last.name ?? 'Anonymous'} donated {dollars(last.cents)}
                </span>
                <Icon name='chevron-right' size={14} className='shrink-0' />
              </button>
            )}
          </div>
        </div>
        <div className='mt-3.5 mb-8'>
          <Actions page={page} onShare={() => setShare(true)} />
        </div>
        {page.beneficiary !== 'self' && <p className='mb-4'>{forWhom(page)}</p>}
        <div className='mb-6'>{facts}</div>
        {below}
        <Line />
        <h2 className='mb-5 text-[24px] leading-7 font-bold tracking-[-.02em]'>Donations</h2>
        <DonorList page={page} now={now} most={4} open={setDonors} />
      </div>
      {dialogs}
    </div>
  );
}
