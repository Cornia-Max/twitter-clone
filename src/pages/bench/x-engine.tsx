import { useState } from 'react';
import cn from 'clsx';
import { Bench } from '@/os/bench';
import { switchAccount, accountsOf, createAccount } from '@/world/accounts';
import x from '@/modules/x/module';
import * as engine from '@/modules/x/engine';
import { Avatar } from '@/ui/avatar';
import { SimMark } from '@/ui/sim-mark';
import type { Id } from '@/contracts/common';
import type { ModuleDef, SurfaceProps } from '@/contracts/module';

/** Plain view on the X engine: every hook and command, no design. The product's screens live in src/modules/x/ui. */
const TABS = ['home', 'search', 'trends', 'notifications', 'messages', 'state'] as const;

const button =
  'rounded border border-neutral-600 px-2 py-0.5 text-xs hover:bg-neutral-800 disabled:opacity-40';
const act = (run: () => unknown) => (): void => {
  try {
    run();
  } catch (error) {
    if (error instanceof engine.XError) alert(error.message);
    else throw error;
  }
};

interface GoProps {
  go: (to: string) => void;
}

function Post({ id, go, depth = 0 }: { id: Id; depth?: number } & GoProps): React.JSX.Element | null {
  const post = engine.usePost(id);
  const author = engine.useXAccount(post?.authorId);
  if (!post || !author) return null;
  if (post.repostOfId)
    return (
      <div>
        <p className='px-3 pt-2 text-xs text-neutral-500'>{author.name} reposted</p>
        <Post id={post.repostOfId} go={go} />
      </div>
    );
  const { metrics: m, viewer: v } = post;
  return (
    <article
      className='flex gap-2 border-b border-neutral-800 px-3 py-2 text-sm'
      style={{ marginLeft: depth * 24 }}
      data-post={id}
    >
      <Avatar
        src={author.avatarUrl}
        name={author.name}
        size={36}
        square={author.verified === 'gold' || author.verified === 'grey'}
      />
      <div className='min-w-0 flex-1'>
        <p className='flex flex-wrap items-center gap-1 text-xs text-neutral-400'>
          <button className='font-bold text-white' onClick={() => go(`/${author.handle}`)}>
            {author.name}
          </button>
          @{author.handle} · {new Date(post.createdAt).toLocaleString()} · {post.provenance}
          <SimMark provenance={post.provenance} />
        </p>
        <button
          className='block w-full text-left whitespace-pre-wrap'
          onClick={() => go(`/${author.handle}/status/${id}`)}
        >
          {post.status === 'live' ? post.text : `[${post.status}] ${post.statusReason ?? ''}`}
        </button>
        {post.media.length > 0 && (
          <div className='mt-1 flex gap-1'>
            {post.media.map((item) => (
              <img
                key={item.id}
                src={item.posterUrl ?? item.url}
                alt=''
                className='h-24 rounded object-cover'
              />
            ))}
          </div>
        )}
        {post.card && (
          <p className='mt-1 rounded border border-neutral-700 p-1 text-xs'>
            {post.card.domain}: {post.card.title}
          </p>
        )}
        {post.poll?.options.map((option, i) => (
          <button key={i} className={cn(button, 'mt-1 block')} onClick={act(() => engine.vote(id, i))}>
            {option.label}: {option.votes} {post.poll?.playerVote === i && '(you)'}
          </button>
        ))}
        {post.quoteId && (
          <div className='mt-1 rounded border border-neutral-700'>
            <Post id={post.quoteId} go={go} />
          </div>
        )}
        {post.communityNote && (
          <p className='mt-1 text-xs text-sky-300'>
            Note ({post.communityNote.status}): {post.communityNote.text}
          </p>
        )}
        <div className='mt-1 flex flex-wrap gap-1 tabular-nums'>
          <span className={button}>replies {m.replies}</span>
          <button
            className={cn(button, v.reposted && 'text-green-400')}
            onClick={act(() => engine.repost(id))}
          >
            repost {m.reposts}
          </button>
          <button className={cn(button, v.liked && 'text-pink-400')} onClick={act(() => engine.like(id))}>
            like {m.likes}
          </button>
          <button
            className={cn(button, v.bookmarked && 'text-sky-400')}
            onClick={act(() => engine.bookmark(id))}
          >
            save {m.bookmarks}
          </button>
          <button
            className={cn(button, v.disliked && 'text-red-400')}
            onClick={act(() => engine.dislike(id))}
          >
            down
          </button>
          <span className={button}>views {m.views}</span>
          {author.isPlayer ? (
            <button className={button} onClick={act(() => engine.deletePost(id))}>
              delete
            </button>
          ) : (
            <button className={button} onClick={act(() => engine.report({ postId: id }, 'abuse'))}>
              report
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function Compose({ replyToId }: { replyToId?: Id }): React.JSX.Element {
  const [text, setText] = useState('');
  const check = engine.checkPost({ text, replyToId });
  return (
    <form
      className='flex items-start gap-2 border-b border-neutral-800 p-3'
      onSubmit={(event) => {
        event.preventDefault();
        act(() => {
          engine.createPost({ text, replyToId });
          setText('');
        })();
      }}
    >
      <textarea
        aria-label='Post text'
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={replyToId ? 'Post your reply' : "What's happening?"}
        className='min-h-10 flex-1 rounded bg-neutral-900 p-2 text-sm'
      />
      <button className={button} disabled={!check.ok} title={check.ok ? '' : check.message}>
        Post {engine.postLength(text)}
      </button>
    </form>
  );
}

function Home({ go }: GoProps): React.JSX.Element {
  const [kind, setKind] = useState<engine.FeedKind>('foryou');
  const feed = engine.useTimeline(kind);
  const block = engine.usePostingBlock();
  return (
    <>
      {block && <p className='bg-red-950 p-2 text-xs'>{block.message}</p>}
      <Compose />
      <div className='flex items-center gap-2 p-2 text-xs'>
        {(['foryou', 'following'] as const).map((k) => (
          <button key={k} className={cn(button, k === kind && 'bg-neutral-700')} onClick={() => setKind(k)}>
            {k}
          </button>
        ))}
        <button className={button} disabled={!feed.pending} onClick={feed.showNew}>
          Show {feed.pending} posts
        </button>
        <button className={button} onClick={() => void feed.refresh()}>
          refresh
        </button>
        <span>{feed.loading ? 'loading' : `${feed.ids.length} posts`}</span>
        <span className='text-amber-300'>{feed.trouble}</span>
      </div>
      {feed.ids.map((id) => (
        <Post key={id} id={id} go={go} />
      ))}
      <button className={cn(button, 'm-3')} onClick={feed.loadMore}>
        older
      </button>
    </>
  );
}

function Thread({ id, go }: { id: Id } & GoProps): React.JSX.Element {
  const thread = engine.useThread(id);
  return (
    <>
      {thread.ancestors.map((a) => (
        <Post key={a} id={a} go={go} />
      ))}
      {thread.missing && <p className='p-3 text-sm'>This post doesn’t exist.</p>}
      <div className='bg-neutral-900'>
        <Post id={id} go={go} />
      </div>
      <Compose replyToId={id} />
      <p className='p-2 text-xs text-neutral-400'>
        {thread.writing ? 'people are typing' : `${thread.groups.length} replies`} {thread.trouble}
      </p>
      {thread.groups.map((group) =>
        group.map((reply, depth) => <Post key={reply} id={reply} go={go} depth={depth} />)
      )}
      {thread.hidden.length > 0 && <p className='p-2 text-xs'>{thread.hidden.length} probable spam</p>}
    </>
  );
}

const PROFILE_TABS: engine.XProfileTab[] = ['posts', 'replies', 'highlights', 'media', 'likes'];
function Profile({ handle, go }: { handle: string } & GoProps): React.JSX.Element {
  const profile = engine.useProfile(handle);
  const [tab, setTab] = useState<engine.XProfileTab>('posts');
  const { ids, pinnedId } = engine.useProfilePosts(handle, tab);
  const { account, relation, messaging } = profile;
  const my = engine.useMe();
  if (!account)
    return (
      <p className='p-4 text-sm'>
        {profile.loading ? 'loading' : (profile.trouble ?? 'This account doesn’t exist')}
      </p>
    );
  return (
    <>
      <header className='flex flex-col gap-1 border-b border-neutral-800 p-3 text-sm'>
        <div className='flex items-center gap-2'>
          <Avatar src={account.avatarUrl} name={account.name} size={56} />
          <div>
            <h2 className='font-bold'>
              {account.name} ({account.verified})
            </h2>
            <p className='text-xs text-neutral-400'>
              @{account.handle} · {account.provenance} · joined{' '}
              {new Date(account.joinedAt).toLocaleDateString()}
            </p>
          </div>
        </div>
        <p>{account.bio}</p>
        <p className='text-xs tabular-nums'>
          {account.following.toLocaleString()} following · {account.followers.toLocaleString()} followers ·{' '}
          {account.posts.toLocaleString()} posts {relation.followedBy && '· follows you'}
        </p>
        {!account.isPlayer && (
          <div className='flex gap-1'>
            {(['follow', 'mute', 'block'] as const).map((name) => (
              <button key={name} className={button} onClick={act(() => engine[name](account.id))}>
                {{ follow: relation.following, mute: relation.muted, block: relation.blocked }[name]
                  ? `undo ${name}`
                  : name}
              </button>
            ))}
            <button
              className={button}
              disabled={!messaging.ok || !my}
              title={messaging.ok ? '' : messaging.message}
              onClick={() => my && go(`/messages/${engine.startConversation(my.id, account.id).id}`)}
            >
              message
            </button>
          </div>
        )}
        {profile.trouble && <p className='text-xs text-amber-300'>{profile.trouble}</p>}
      </header>
      <nav className='flex gap-1 p-2'>
        {PROFILE_TABS.map((t) => (
          <button key={t} className={cn(button, t === tab && 'bg-neutral-700')} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </nav>
      {pinnedId && <Post id={pinnedId} go={go} />}
      {ids.map((id) => (
        <Post key={id} id={id} go={go} />
      ))}
    </>
  );
}

function Search({ go }: GoProps): React.JSX.Element {
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<engine.XSearchTab>('top');
  const results = engine.useXSearch(query, tab);
  const typing = engine.useSuggestions(text);
  return (
    <>
      <form
        className='flex gap-2 p-3'
        onSubmit={(event) => {
          event.preventDefault();
          engine.rememberSearch(text);
          setQuery(text);
        }}
      >
        <input
          aria-label='Search'
          value={text}
          onChange={(event) => setText(event.target.value)}
          className='flex-1 rounded bg-neutral-900 px-2 text-sm'
        />
        <button className={button}>search</button>
      </form>
      <p className='px-3 text-xs text-neutral-400'>
        {[...typing.accounts.map((a) => a.handle), ...typing.handles].slice(0, 8).join(' · ')}
      </p>
      <nav className='flex gap-1 p-2'>
        {(['top', 'latest', 'people', 'media'] as const).map((t) => (
          <button key={t} className={cn(button, t === tab && 'bg-neutral-700')} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
        <span className='text-xs'>{results.loading ? 'searching' : results.trouble}</span>
      </nav>
      {(tab === 'people' ? results.people : results.people.slice(0, 3)).map((a) => (
        <button
          key={a.id}
          className='flex w-full items-center gap-2 px-3 py-1 text-left text-sm'
          onClick={() => go(`/${a.handle}`)}
        >
          <Avatar src={a.avatarUrl} name={a.name} size={28} /> {a.name} @{a.handle} ·{' '}
          {a.followers.toLocaleString()}
        </button>
      ))}
      {results.ids.map((id) => (
        <Post key={id} id={id} go={go} />
      ))}
    </>
  );
}

function Trends(): React.JSX.Element {
  const { trends, news, loading } = engine.useTrends();
  const people = engine.useWhoToFollow(5);
  return (
    <div className='flex flex-col gap-2 p-3 text-sm'>
      {loading && 'loading'}
      {[...trends, ...news].map((t) => (
        <p key={t.id}>
          <span className='text-xs text-neutral-400'>
            {t.category} · {t.provenance}
          </span>
          <br />
          {t.title} {t.posts !== undefined && `(${t.posts.toLocaleString()} posts)`}
        </p>
      ))}
      <p className='text-xs text-neutral-400'>Who to follow: {people.map((p) => p.handle).join(', ')}</p>
    </div>
  );
}

function Notifications({ go }: GoProps): React.JSX.Element {
  const { items, unread } = engine.useXNotifications('all');
  const cases = engine.useMyCases();
  return (
    <div className='flex flex-col gap-2 p-3 text-sm'>
      <p>
        {unread} unread{' '}
        <button className={button} onClick={() => engine.markNotificationsRead()}>
          mark read
        </button>
      </p>
      {items.map((n) => (
        <button
          key={n.id}
          className={cn('text-left', !n.read && 'font-semibold')}
          onClick={() => n.postId && go(`/i/status/${n.postId}`)}
          data-note={n.kind}
        >
          <span className='text-xs text-neutral-400'>
            {new Date(n.at).toLocaleString()} · {n.kind}
          </span>
          <br />
          {n.actorIds.length > 0 && engine.peopleLine(n.actorIds, n.others)} {n.text}
        </button>
      ))}
      {cases.map((c) => (
        <p key={c.id} className='text-xs text-neutral-400'>
          case {c.status}: {c.decision?.sanction} {c.decision?.rule} {c.decision?.explanation}
          {c.status === 'decided' && (
            <button
              className={button}
              onClick={() => engine.appealCase(c.id, 'I believe this did not break the rules.')}
            >
              appeal
            </button>
          )}
        </p>
      ))}
    </div>
  );
}

function Messages({ id, go }: { id?: Id } & GoProps): React.JSX.Element {
  const { inbox, requests } = engine.useConversations();
  const chat = engine.useConversation(id ?? '');
  const [text, setText] = useState('');
  return (
    <div className='flex flex-col gap-2 p-3 text-sm'>
      {[...inbox, ...requests].map(({ conversation, others, last, unread }) => (
        <button
          key={conversation.id}
          className='text-left'
          onClick={() => go(`/messages/${conversation.id}`)}
        >
          {conversation.request && '[request] '}
          <b>{others.map((o) => o.name).join(', ')}</b> {unread > 0 && `(${unread})`} {last?.text}
        </button>
      ))}
      {id && (
        <section className='border-t border-neutral-700 pt-2'>
          {chat.messages.map((m) => (
            <p key={m.id} data-message>
              <b>{chat.view?.others.find((o) => o.id === m.fromId)?.name ?? 'You'}</b>: {m.text}{' '}
              {m.reactions.map((r) => r.emoji).join('')}{' '}
              <span className='text-xs text-neutral-500'>
                {new Date(m.at).toLocaleTimeString()} {m.seenAt && 'Seen'}
              </span>
            </p>
          ))}
          {chat.typing && <p className='text-xs'>{chat.typing.name} is typing</p>}
          <form
            className='mt-2 flex gap-2'
            onSubmit={(event) => {
              event.preventDefault();
              void chat.send(text).then(
                () => setText(''),
                (error: unknown) => alert(error instanceof Error ? error.message : String(error))
              );
            }}
          >
            <input
              aria-label='Message'
              value={text}
              onChange={(event) => setText(event.target.value)}
              className='flex-1 rounded bg-neutral-900 px-2'
            />
            <button className={button}>send</button>
          </form>
          {!chat.can.ok && <p className='text-xs text-amber-300'>{chat.can.message}</p>}
        </section>
      )}
    </div>
  );
}

function State(): React.JSX.Element {
  const mine = engine.useMyAccounts();
  return (
    <div className='flex flex-col gap-2 p-3 text-xs'>
      {mine.map((a) => (
        <button key={a.id} className={button} onClick={() => switchAccount(a.id)}>
          @{a.handle}: {a.followers} followers, {a.posts} posts
        </button>
      ))}
      <p>
        buzz {engine.buzz().toFixed(3)}, sentiment {engine.sentiment().toFixed(3)}
      </p>
    </div>
  );
}

function Debug({ path, navigate }: SurfaceProps): React.JSX.Element {
  const [, first = 'home', second, third] = path.split('?')[0].split('/');
  const tab = TABS.find((t) => t === first);
  const badges = engine.useXBadges();
  const my = engine.useMe();
  return (
    <div className='flex h-full flex-col bg-black text-white'>
      <nav className='flex flex-wrap items-center gap-1 border-b border-neutral-800 p-2'>
        {TABS.map((t) => (
          <button
            key={t}
            className={cn(button, t === tab && 'bg-neutral-700')}
            onClick={() => navigate(`/${t}`)}
          >
            {t}
            {t === 'notifications' && ` ${badges.notifications}`}
            {t === 'messages' && ` ${badges.messages}`}
          </button>
        ))}
        {my && (
          <button className={button} onClick={() => navigate(`/${my.handle}`)}>
            @{my.handle} {my.followers}
          </button>
        )}
      </nav>
      <main className='min-h-0 flex-1 overflow-y-auto' key={path}>
        {first === 'home' || !first ? (
          <Home go={navigate} />
        ) : tab === 'search' ? (
          <Search go={navigate} />
        ) : tab === 'trends' ? (
          <Trends />
        ) : tab === 'notifications' ? (
          <Notifications go={navigate} />
        ) : tab === 'messages' ? (
          <Messages id={second} go={navigate} />
        ) : tab === 'state' ? (
          <State />
        ) : second === 'status' && third ? (
          <Thread id={third} go={navigate} />
        ) : (
          <Profile handle={first} go={navigate} />
        )}
      </main>
    </div>
  );
}

const bench: ModuleDef = {
  id: 'x-bench',
  apps: [{ id: 'xengine', name: 'X engine', brand: 'x', component: Debug, preinstalled: true, home: '/home' }]
};

async function seed(): Promise<void> {
  if (!accountsOf('x').length)
    await createAccount({ service: 'x', displayName: 'Alex Rivera', username: 'alexrivera_sim' });
  Object.assign(window, { __x: engine });
}

const modules = [x, bench];
export default function Page(): React.JSX.Element {
  return <Bench modules={modules} seed={seed} />;
}
