import { money, usd } from '@/world/money';
import { useMe } from '../../../engine';
import {
  AvatarImage,
  GrokIcon,
  Icon,
  NameBadges,
  PageHeader,
  to,
  useNav,
  VerifiedBadge,
  XButton
} from '../../../ui';
import { isCreatorPlan, useMembership } from '../../engine/premium';
import { PLANS, priceOf } from '../../engine/plans';
import type { ReactNode } from 'react';
import type { IconName } from '../../../ui/core/icons';
import type { Ms } from '@/contracts/common';
import type { XAccount } from '@/contracts/social';
import type { PlanId } from '../../engine/plans';

const day = (at: Ms): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' });

interface Perk {
  icon: IconName | ReactNode;
  title: string;
  text: string;
  path: string;
}

/** What a plan switches on, and where it is used. Everything here works in the rest of the app. */
function perksOf(plan: PlanId, me: XAccount): { title: string; perks: Perk[] }[] {
  const { badge, grok, imagine } = PLANS[plan];
  const profile = to.profile(me.handle);
  const boost = plan === 'basic' ? 'a little' : plan === 'plus' ? 'the furthest' : 'further';
  return [
    {
      title: 'Your account',
      perks: [
        ...(badge
          ? [
              {
                icon: <VerifiedBadge kind={badge} size={22} />,
                title: badge === 'gold' ? 'Gold checkmark' : 'Blue checkmark',
                text: 'Next to your name on your profile, your posts and your replies.',
                path: profile
              }
            ]
          : []),
        ...(plan === 'org_full'
          ? [
              {
                icon: 'people' as const,
                title: 'Affiliates',
                text: 'Put your logo next to the names of your people.',
                path: '/settings/premium'
              }
            ]
          : []),
        ...(badge
          ? [
              {
                icon: 'mail' as const,
                title: 'Message people who only accept verified accounts',
                text: 'Your messages reach their inbox now.',
                path: to.messages
              }
            ]
          : [])
      ]
    },
    {
      title: 'Posting',
      perks: [
        {
          icon: 'compose',
          title: 'Longer posts',
          text: 'Up to 25,000 characters instead of 280.',
          path: to.compose()
        },
        {
          icon: 'edit',
          title: 'Edit post',
          text: 'In the first hour: open one of your posts and tap •••.',
          path: profile
        },
        {
          icon: 'play',
          title: 'Longer videos',
          text: 'Up to 3 hours instead of 2 minutes 20.',
          path: to.compose()
        },
        {
          icon: 'views',
          title: 'Reply boost',
          text: `X carries your posts and replies ${boost}.`,
          path: isCreatorPlan(plan) ? to.accountAnalytics : profile
        },
        {
          icon: 'bookmark',
          title: 'Bookmark folders',
          text: 'Sort what you have saved.',
          path: to.bookmarks
        }
      ]
    },
    ...(isCreatorPlan(plan)
      ? [
          {
            title: 'Creator Hub',
            perks: [
              {
                icon: 'money' as const,
                title: 'Get paid to post',
                text: 'Revenue sharing and Subscriptions: see what is missing and apply.',
                path: to.monetization
              },
              {
                icon: 'views' as const,
                title: 'Analytics',
                text: 'Views, engagements and followers, day by day.',
                path: to.accountAnalytics
              },
              {
                icon: 'article' as const,
                title: 'Articles',
                text: 'Write long pieces with headings and pictures.',
                path: to.articles
              }
            ]
          }
        ]
      : []),
    {
      title: 'Grok',
      perks: [
        {
          icon: <GrokIcon size={22} />,
          title: 'Higher limits',
          text: `${grok} questions and ${imagine} pictures every 2 hours.`,
          path: to.grok
        }
      ]
    }
  ].filter(({ perks }) => perks.length);
}

function PerkRow({ icon, title, text, path }: Perk): React.JSX.Element {
  const { navigate } = useNav();
  return (
    <button
      type='button'
      onClick={() => navigate(path)}
      className='flex w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-200 hover:bg-(--x-hover)'
    >
      <span className='grid size-10 shrink-0 place-items-center rounded-full bg-(--x-accent-soft) text-(--x-accent)'>
        {typeof icon === 'string' ? <Icon name={icon as IconName} size={22} /> : icon}
      </span>
      <span className='min-w-0 flex-1'>
        <b className='block leading-5'>{title}</b>
        <span className='mt-0.5 block text-[14px] leading-[18px] text-(--x-dim)'>{text}</span>
      </span>
      <Icon name='chevron' size={18} className='shrink-0 text-(--x-dim)' />
    </button>
  );
}

/** Premium for somebody who has it: the plan, and everything that is on, one tap away. `welcome` right after paying. */
export function Member({ welcome }: { welcome?: boolean }): React.JSX.Element | null {
  const { navigate } = useNav();
  const me = useMe();
  const membership = useMembership();
  const next = money.use((s) =>
    membership ? s.subscriptions[membership.subscriptionId]?.nextAt : undefined
  );
  if (!me || !membership) return null;
  const { plan, interval, until } = membership;
  const { name, badge } = PLANS[plan];
  return (
    <div className='min-h-full pb-10'>
      <PageHeader title='Premium' />
      <section
        className='mx-4 mt-2 rounded-2xl border border-(--x-line) px-5 pt-7 pb-5 text-center'
        style={{ background: 'radial-gradient(80% 90% at 50% 0%, var(--x-accent-soft), transparent)' }}
      >
        <span className='mx-auto block w-fit'>
          <AvatarImage account={me} size={80} />
        </span>
        <p className='mt-3 flex items-center justify-center gap-1 text-[19px] leading-6 font-extrabold'>
          <span className='truncate'>{me.name}</span>
          <NameBadges account={me} />
        </p>
        <p className='text-(--x-dim)'>@{me.handle}</p>
        {welcome ? (
          <h1 className='mt-4 font-chirp-extended text-[28px] leading-8 font-extrabold text-balance'>
            Welcome to {name}
          </h1>
        ) : (
          <h1 className='mt-4 text-xl font-extrabold'>{name}</h1>
        )}
        <p className='mt-1 text-(--x-dim)'>
          {welcome
            ? badge
              ? `Your ${badge} checkmark is on. Everybody on X sees it next to your name.`
              : 'Your features are on. Here is where to find them.'
            : until
              ? `Canceled. Everything stays on until ${day(until)}.`
              : `${usd(priceOf(plan, interval)).replace(/\.00$/, '')} per ${interval}${next ? `, renews ${day(next)}` : ''}`}
        </p>
        <div className='mt-5 flex flex-wrap justify-center gap-2'>
          <XButton look='solid' onClick={() => navigate(to.profile(me.handle))}>
            See my profile
          </XButton>
          {!welcome && (
            <XButton look='outline' onClick={() => navigate(`${to.premium}?plans=1`)}>
              {until ? 'Subscribe again' : 'Change plan'}
            </XButton>
          )}
          {!welcome && (
            <XButton look='outline' onClick={() => navigate('/settings/premium')}>
              Manage
            </XButton>
          )}
        </div>
      </section>
      {!badge && (
        <section className='mx-4 mt-4 flex items-center gap-3 rounded-2xl bg-(--x-card) p-4'>
          <VerifiedBadge kind='blue' size={28} />
          <p className='min-w-0 flex-1 text-[14px] leading-[18px]'>
            <b className='block text-[15px] leading-5'>Basic has no checkmark</b>
            <span className='text-(--x-dim)'>
              Premium has it, from {usd(PLANS.premium.month).replace(/\.00$/, '')} a month.
            </span>
          </p>
          <XButton size='sm' look='accent' onClick={() => navigate(`${to.premium}?plan=premium`)}>
            Get it
          </XButton>
        </section>
      )}
      {perksOf(plan, me).map(({ title, perks }) => (
        <section key={title}>
          <h2 className='px-4 pt-6 pb-1 text-xl font-extrabold'>{title}</h2>
          {perks.map((perk) => (
            <PerkRow key={perk.title} {...perk} />
          ))}
        </section>
      ))}
    </div>
  );
}
