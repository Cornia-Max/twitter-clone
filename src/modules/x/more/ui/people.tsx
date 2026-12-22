import { useState } from 'react';
import { openUrl } from '@/os/api';
import { useNow } from '@/kernel/clock';
import { accountById, rateNote, useMe } from '../../engine';
import { posts } from '../../engine/state';
import { Empty, PageHeader, QuoteCard, UserCell, useNav, XButton, XTabs } from '../../ui';
import { answerRequest, useFollowRequests } from '../engine/privacy';
import { createSlice } from '@/kernel/slice';
import type { Id } from '@/contracts/common';

/** /follower_requests, for a protected account. */
export function FollowerRequests(): React.JSX.Element {
  const { navigate } = useNav();
  const me = useMe();
  const requests = useFollowRequests();
  return (
    <>
      <PageHeader title='Follower requests' subtitle={me && `@${me.handle}`} />
      {requests.map((account) => (
        <UserCell
          key={account.id}
          account={account}
          bio
          action={
            <span className='flex gap-2'>
              <XButton size='sm' look='outline' onClick={() => answerRequest(account.id, false)}>
                Decline
              </XButton>
              <XButton size='sm' onClick={() => answerRequest(account.id, true)}>
                Accept
              </XButton>
            </span>
          }
        />
      ))}
      {!requests.length && (
        <Empty
          title='No follower requests'
          action={
            me?.protected
              ? undefined
              : { label: 'Privacy settings', run: () => navigate('/settings/privacy_and_safety/audience') }
          }
        >
          {me?.protected
            ? 'When someone asks to follow you, you decide here.'
            : 'Your posts are public, so everybody can follow you without asking.'}
        </Empty>
      )}
    </>
  );
}

/** /jobs. The openings of this world are on LinkedIn, so the search leads there. */
export function Jobs(): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [place, setPlace] = useState('');
  const go = (): void =>
    openUrl(
      `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(query.trim())}${place.trim() && `&location=${encodeURIComponent(place.trim())}`}`
    );
  const box = 'h-11 w-full rounded-full bg-(--x-field) px-4 outline-none placeholder:text-(--x-dim)';
  return (
    <>
      <PageHeader title='Jobs' />
      <form
        className='flex flex-col gap-3 p-4'
        onSubmit={(event) => {
          event.preventDefault();
          go();
        }}
      >
        <h2 className='text-[31px] leading-9 font-extrabold'>Search for jobs</h2>
        <p className='mb-2 text-(--x-dim)'>
          Openings, applications and your own job posts are on LinkedIn. Your search opens there.
        </p>
        <input
          className={box}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder='Job title or skill'
          aria-label='Job title or skill'
        />
        <input
          className={box}
          value={place}
          onChange={(e) => setPlace(e.target.value)}
          placeholder='Location or “remote”'
          aria-label='Location'
        />
        <XButton type='submit' look='accent' size='lg'>
          Search on LinkedIn
        </XButton>
      </form>
    </>
  );
}

/** Which notes the player has rated already. */
const rated = createSlice('x.ratedNotes', () => ({ by: {} as Record<Id, 'yes' | 'no'> }));

/** /i/communitynotes: proposed notes to rate, and the ones readers see. */
export function NotesHub(): React.JSX.Element {
  const me = useMe();
  const [tab, setTab] = useState<'rate' | 'shown' | 'mine'>('rate');
  useNow(30_000);
  const byId = posts.use((s) => s.byId);
  const mine = rated.use((s) => s.by);
  const noted = Object.values(byId)
    .filter((p) => p.communityNote && p.status === 'live')
    .sort((a, b) => b.createdAt - a.createdAt);
  const list = noted.filter((p) =>
    tab === 'rate'
      ? p.communityNote?.status === 'proposed' && p.authorId !== me?.id
      : tab === 'shown'
        ? p.communityNote?.status === 'shown'
        : p.authorId === me?.id
  );
  return (
    <>
      <PageHeader
        title='Community Notes'
        below={
          <XTabs
            label='Community Notes'
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'rate', label: 'Needs your help' },
              { id: 'shown', label: 'Rated helpful' },
              { id: 'mine', label: 'On your posts' }
            ]}
          />
        }
      />
      {list.map((post) => (
        <div key={post.id} className='border-b border-(--x-line) p-4'>
          <QuoteCard id={post.id} />
          <div className='mt-3 rounded-2xl bg-(--x-card) p-4'>
            <b>{post.communityNote?.status === 'shown' ? 'Readers added context' : 'Proposed note'}</b>
            <p className='mt-1'>{post.communityNote?.text}</p>
            {tab === 'rate' && (
              <div className='mt-3 flex flex-wrap items-center gap-2'>
                <span className='text-(--x-dim)'>
                  {mine[post.id] ? 'Thanks for rating.' : 'Is this note helpful?'}
                </span>
                {!mine[post.id] &&
                  (['yes', 'no'] as const).map((answer) => (
                    <XButton
                      key={answer}
                      size='sm'
                      look='outline'
                      onClick={() => {
                        rateNote(post.id, answer === 'yes');
                        rated.set((s) => void (s.by[post.id] = answer));
                      }}
                    >
                      {answer === 'yes' ? 'Yes' : 'No'}
                    </XButton>
                  ))}
              </div>
            )}
          </div>
          <p className='mt-2 text-[13px] text-(--x-dim)'>
            On a post by @{accountById(post.authorId)?.handle}
          </p>
        </div>
      ))}
      {!list.length && (
        <Empty title={tab === 'rate' ? 'Nothing to rate right now' : 'No notes here'}>
          Community Notes add context to posts that leave something out. Open a post’s menu to write one. Real
          posts are never annotated.
        </Empty>
      )}
    </>
  );
}
