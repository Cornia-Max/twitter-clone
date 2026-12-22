import { useState } from 'react';
import cn from 'clsx';
import { compact, shortDate } from '@/ui/format';
import { PayWith } from '@/ui/pay-with';
import { setMethodOnFile, useMethodOnFile } from '@/world/methods';
import { usd } from '@/world/money';
import { postsBy, storedPost, TOPICS, useMe, usePost } from '../../../engine';
import { metricsAt } from '../../../engine/metrics';
import {
  ConfirmDialog,
  DialogHeader,
  Empty,
  QuoteCard,
  to,
  useActions,
  useNav,
  XButton,
  XDialog
} from '../../../ui';
import {
  audienceSize,
  endCampaign,
  estimate,
  launch,
  OBJECTIVES,
  pauseCampaign,
  REGIONS,
  resultsAt,
  resumeCampaign,
  useCampaigns
} from '../../engine/ads';
import { Card, CheckRow, Chip, useTime } from '../parts';
import { topicName } from './analytics';
import type { MoreScreenProps } from '../../../ui';
import type { AdAudience, Campaign, Objective, Region } from '../../engine/ads';

const STATUS: Record<Campaign['status'], string> = {
  review: 'In review',
  active: 'Active',
  paused: 'Paused',
  ended: 'Completed',
  rejected: 'Rejected'
};

/** The campaigns of the account, and posts worth promoting. */
export function AdsHome(): React.JSX.Element | null {
  const { navigate } = useNav();
  const me = useMe();
  const campaigns = useCampaigns();
  const now = useTime(30_000);
  if (!me) return null;
  const candidates = postsBy(me.id, now)
    .filter(
      (p) => !p.repostOfId && !p.replyToId && p.status === 'live' && !campaigns.some((c) => c.postId === p.id)
    )
    .slice(0, 5);
  return (
    <div className='flex flex-col gap-4 p-4'>
      <h2 className='text-xl font-extrabold'>Promote your posts</h2>
      <p className='text-(--x-dim)'>
        A promoted post is shown to people who don’t follow you. You choose who, and how much a day. It
        carries the word “Promoted”.
      </p>
      {campaigns.map((campaign) => (
        <CampaignCard key={campaign.id} campaign={campaign} now={now} />
      ))}
      {candidates.length > 0 && (
        <section className='flex flex-col gap-3'>
          <h3 className='mt-2 font-bold'>Posts you can promote</h3>
          {candidates.map((post) => (
            <div key={post.id}>
              <QuoteCard id={post.id} />
              <div className='mt-2 flex items-center justify-between text-(--x-dim)'>
                <span>{compact(metricsAt(post.metrics, post.waves, now).views)} views so far</span>
                <XButton size='sm' look='outline' onClick={() => navigate(to.promote(post.id))}>
                  Promote
                </XButton>
              </div>
            </div>
          ))}
        </section>
      )}
      {!candidates.length && !campaigns.length && (
        <Empty
          title='Nothing to promote yet'
          action={{ label: 'Write a post', run: () => navigate('/compose/post') }}
        >
          Post something first. You can put money behind it at any time.
        </Empty>
      )}
    </div>
  );
}

function CampaignCard({ campaign, now }: { campaign: Campaign; now: number }): React.JSX.Element {
  const [asking, setAsking] = useState(false);
  const results = resultsAt(campaign, now);
  const { status, objective, audience, dailyCents, days } = campaign;
  const main =
    objective === 'followers'
      ? 'follows'
      : objective === 'website'
        ? 'clicks'
        : objective === 'engagement'
          ? 'engagements'
          : 'views';
  return (
    <Card>
      <div className='flex items-center justify-between gap-2'>
        <b>{OBJECTIVES[objective].name}</b>
        <span
          className={cn(
            'rounded-full px-2 py-0.5 text-[13px] font-bold',
            status === 'active'
              ? 'bg-(--x-repost)/15 text-(--x-repost)'
              : status === 'rejected'
                ? 'bg-(--x-danger)/15 text-(--x-danger)'
                : 'bg-(--x-field) text-(--x-dim)'
          )}
        >
          {STATUS[status]}
        </span>
      </div>
      <p className='mb-3 text-[13px] text-(--x-dim)'>
        {usd(dailyCents)} a day · {days} {days === 1 ? 'day' : 'days'} · {REGIONS[audience.region].name}
        {audience.topics.length > 0 && ` · ${audience.topics.map(topicName).join(', ')}`} · since{' '}
        {shortDate(campaign.createdAt)}
      </p>
      <QuoteCard id={campaign.postId} />
      {campaign.why && <p className='mt-2 text-[14px] text-(--x-dim)'>{campaign.why}</p>}
      <div className='mt-3 grid grid-cols-4 text-center'>
        {(
          [
            ['Impressions', compact(results.views)],
            ['Engagements', compact(results.engagements)],
            [
              objective === 'website' ? 'Link clicks' : 'Follows',
              compact(objective === 'website' ? results.clicks : results.follows)
            ],
            ['Spent', usd(results.spendCents)]
          ] as const
        ).map(([name, value]) => (
          <span key={name}>
            <b className='block text-[17px]'>{value}</b>
            <span className='text-[13px] text-(--x-dim)'>{name}</span>
          </span>
        ))}
      </div>
      {results[main] > 0 && results.spendCents > 0 && main !== 'views' && (
        <p className='mt-2 text-center text-[13px] text-(--x-dim)'>
          {usd(Math.round(results.spendCents / results[main]))} per{' '}
          {{ follows: 'new follower', clicks: 'link click', engagements: 'engagement' }[main]}
        </p>
      )}
      {(status === 'active' || status === 'review' || status === 'paused') && (
        <div className='mt-3 flex gap-2'>
          {status === 'paused' ? (
            <XButton size='sm' onClick={() => resumeCampaign(campaign.id)}>
              Resume
            </XButton>
          ) : (
            status === 'active' && (
              <XButton size='sm' look='outline' onClick={() => pauseCampaign(campaign.id)}>
                Pause
              </XButton>
            )
          )}
          <XButton size='sm' look='outline-danger' onClick={() => setAsking(true)}>
            End campaign
          </XButton>
        </div>
      )}
      <ConfirmDialog
        open={asking}
        title='End this campaign?'
        text='It stops at once and can’t be started again. You only pay for the days it ran.'
        confirm='End campaign'
        danger
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          endCampaign(campaign.id);
        }}
      />
    </Card>
  );
}

const BUDGETS = [500, 1000, 2500, 5000, 10_000, 25_000];
const LENGTHS = [1, 3, 7, 14, 30];

/** "Promote post": goal, audience, budget, payment. */
export function Promote({ path }: MoreScreenProps): React.JSX.Element {
  const { close, navigate } = useNav();
  const { toast } = useActions();
  const id = path.split('/')[3]?.split('?')[0];
  const post = usePost(id);
  const me = useMe();
  const known = useMethodOnFile('x-ads');
  const [step, setStep] = useState(0);
  const [objective, setObjective] = useState<Objective>('reach');
  const [audience, setAudience] = useState<AdAudience>({ region: 'worldwide', topics: [] });
  const [dailyCents, setDaily] = useState(1000);
  const [days, setDays] = useState(3);
  const [source, setSource] = useState(known);
  const [error, setError] = useState<string>();
  if (!post || post.authorId !== me?.id)
    return (
      <XDialog open onClose={close} label='Promote post' className='p-8 text-center'>
        <p className='mb-5 text-[17px] font-bold'>Only your own posts can be promoted.</p>
        <XButton onClick={close}>Close</XButton>
      </XDialog>
    );
  const [low, high] = estimate({ objective, audience, dailyCents, days }, storedPost(id));
  const titles = ['What’s your goal?', 'Who should see it?', 'Budget and length', 'Payment'];
  const next = (): void => {
    if (step < 3) return setStep(step + 1);
    if (!source) return;
    const result = launch({ postId: id, objective, audience, dailyCents, days, source });
    if (!result.ok) return setError(result.message);
    setMethodOnFile('x-ads', source);
    toast('Your ad is in review.');
    navigate(`${to.monetization}/ads`, { replace: true });
  };
  return (
    <XDialog open onClose={close} label='Promote post' className='flex h-[650px] max-h-[90cqh] flex-col'>
      <DialogHeader
        title={titles[step]}
        back={step > 0}
        onClose={() => (step ? setStep(step - 1) : close())}
      />
      <div className='h-1 shrink-0 bg-(--x-field)'>
        <div className='h-full bg-(--x-accent) transition-[width]' style={{ width: `${(step + 1) * 25}%` }} />
      </div>
      <div className='min-h-0 flex-1 overflow-y-auto py-3'>
        {step === 0 && (
          <>
            {(Object.keys(OBJECTIVES) as Objective[]).map((key) => (
              <CheckRow
                key={key}
                round
                title={<b>{OBJECTIVES[key].name}</b>}
                text={OBJECTIVES[key].text}
                checked={objective === key}
                onChange={() => setObjective(key)}
              />
            ))}
            <div className='px-4 pt-3'>
              <QuoteCard id={id} still />
            </div>
          </>
        )}
        {step === 1 && (
          <div className='px-4'>
            <h3 className='mb-2 font-bold'>Location</h3>
            <div className='flex flex-wrap gap-2'>
              {(Object.keys(REGIONS) as Region[]).map((key) => (
                <Chip
                  key={key}
                  on={audience.region === key}
                  onClick={() => setAudience({ ...audience, region: key })}
                >
                  {REGIONS[key].name}
                </Chip>
              ))}
            </div>
            <h3 className='mt-6 mb-1 font-bold'>Interests</h3>
            <p className='mb-3 text-(--x-dim)'>Leave this empty to reach everybody.</p>
            <div className='flex flex-wrap gap-2'>
              {TOPICS.map((topic) => {
                const on = audience.topics.includes(topic);
                return (
                  <Chip
                    key={topic}
                    on={on}
                    onClick={() =>
                      setAudience({
                        ...audience,
                        topics: on ? audience.topics.filter((t) => t !== topic) : [...audience.topics, topic]
                      })
                    }
                  >
                    {topicName(topic)}
                  </Chip>
                );
              })}
            </div>
            <p className='mt-6 rounded-xl bg-(--x-card) px-4 py-3'>
              Audience size: <b>{compact(audienceSize(audience))}</b> people
            </p>
          </div>
        )}
        {step === 2 && (
          <div className='px-4'>
            <h3 className='mb-2 font-bold'>Budget per day</h3>
            <div className='flex flex-wrap gap-2'>
              {BUDGETS.map((cents) => (
                <Chip key={cents} on={cents === dailyCents} onClick={() => setDaily(cents)}>
                  {usd(cents).replace('.00', '')}
                </Chip>
              ))}
            </div>
            <label className='mt-3 flex items-center gap-2 text-(--x-dim)'>
              Or an amount of your own: $
              <input
                type='number'
                min={1}
                max={50000}
                value={Math.round(dailyCents / 100)}
                onChange={(event) =>
                  setDaily(Math.max(100, Math.min(5_000_000, Math.round(Number(event.target.value) * 100))))
                }
                className='w-24 rounded border border-(--x-line-strong) bg-transparent px-2 py-1 text-(--x-text) outline-none focus:border-(--x-accent)'
              />
            </label>
            <h3 className='mt-6 mb-2 font-bold'>Length</h3>
            <div className='flex flex-wrap gap-2'>
              {LENGTHS.map((n) => (
                <Chip key={n} on={n === days} onClick={() => setDays(n)}>
                  {n} {n === 1 ? 'day' : 'days'}
                </Chip>
              ))}
            </div>
            <div className='mt-6 rounded-xl bg-(--x-card) px-4 py-3'>
              <p className='flex justify-between'>
                <span className='text-(--x-dim)'>Estimated impressions</span>
                <b>
                  {compact(low)} – {compact(high)}
                </b>
              </p>
              <p className='mt-1 flex justify-between'>
                <span className='text-(--x-dim)'>Total at most</span>
                <b>{usd(dailyCents * days)}</b>
              </p>
            </div>
          </div>
        )}
        {step === 3 && (
          <div className='px-4'>
            <PayWith
              value={source}
              onChange={(value) => (setSource(value), setError(undefined))}
              autoSelect
            />
            <div className='mt-4 rounded-xl bg-(--x-card) px-4 py-3 text-(--x-dim)'>
              {usd(dailyCents)} is charged each day the ad runs, {usd(dailyCents * days)} at most. Ads are
              reviewed before they run; an account or post that breaks the X Rules can’t advertise.
            </div>
            {error && (
              <p role='alert' className='mt-4 text-(--x-danger)'>
                {error}
              </p>
            )}
          </div>
        )}
      </div>
      <footer className='shrink-0 border-t border-(--x-line) p-3'>
        <XButton look='accent' size='lg' className='w-full' disabled={step === 3 && !source} onClick={next}>
          {step === 3 ? 'Start campaign' : 'Next'}
        </XButton>
      </footer>
    </XDialog>
  );
}
