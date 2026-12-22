import { useState } from 'react';
import cn from 'clsx';
import { ImagePlus, X as Cross } from 'lucide-react';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { useMirror } from '@/mirror/use-mirror';
import { openApp } from '@/os/api';
import { accountsState, switchAccount } from '@/world/accounts';
import { getActor } from '@/world/actors';
import { draw } from '@/world/pictures';
import { compact, shortDate, timeAgo, timeOfDay } from '@/ui/format';
import { pickFile } from '@/ui/file-picker';
import { Media } from '@/ui/media';
import { companyActorId, giveOrder, mindOf } from '../../engine/talk';
import {
  dropPost,
  handleOf,
  LONGEST,
  mentionsFor,
  publish,
  replyAs,
  savePost,
  schedulePost,
  xAccountOf
} from '../../engine/voice';
import { getFirm, nameOf, talks, unread, useThread } from '../../engine/state';
import { Chat } from '../chat';
import {
  Area,
  Badge,
  Block,
  Button,
  Empty,
  INK,
  LINE,
  Modal,
  Page,
  QUIET,
  Row,
  Tabs,
  useConsole
} from '../kit';
import type { MediaItem } from '@/contracts/common';
import type { XPost } from '@/contracts/social';
import type { FirmPost } from '../../engine/state';

const local = (at: number): string => {
  const d = new Date(at - new Date(at).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
};

/** Sending later: a day and a time in the player's zone. */
function Later({
  onPick,
  onClose
}: {
  onPick: (at: number) => void;
  onClose: () => void;
}): React.JSX.Element {
  const [value, setValue] = useState(local(Math.ceil((clock.now() + 2 * HOUR) / HOUR) * HOUR));
  const at = new Date(value).getTime();
  return (
    <Modal
      open
      onClose={onClose}
      title='Schedule'
      size='w-[360px]'
      footer={
        <Button look='main' disabled={!(at > clock.now())} onClick={() => onPick(at)}>
          Schedule
        </Button>
      }
    >
      <label className='block text-[12px] font-medium'>
        Day and time
        <input
          type='datetime-local'
          value={value}
          min={local(clock.now())}
          max={local(clock.now() + 365 * DAY)}
          onChange={(e) => setValue(e.target.value)}
          className={cn(
            'mt-1 block h-9 w-full rounded-[5px] border bg-transparent px-2.5 text-[14px] scheme-light dark:scheme-dark',
            LINE
          )}
        />
      </label>
      {!(at > clock.now()) && <p className='text-[#b3261e] dark:text-[#ff9b93]'>That time has passed.</p>}
    </Modal>
  );
}

function Compose({ edit, onDone }: { edit?: FirmPost; onDone?: () => void }): React.JSX.Element {
  const { firm } = useConsole();
  const [text, setText] = useState(edit?.text ?? '');
  const [media, setMedia] = useState<MediaItem[]>(edit?.media ?? []);
  const [later, setLater] = useState(false);
  const [error, setError] = useState('');
  const [drawing, setDrawing] = useState(false);
  const over = LONGEST - text.length;
  const reset = (): void => {
    setText('');
    setMedia([]);
    setError('');
    onDone?.();
  };
  const store = (): string | null => savePost(firm.id, { id: edit?.id, text, media });
  return (
    <div>
      <Area
        label={`Post as ${firm.name}`}
        value={text}
        rows={4}
        onChange={(e) => setText(e.target.value)}
        placeholder='What the company says'
      />
      {media.length > 0 && (
        <div className='mt-2 flex gap-2'>
          {media.map((m) => (
            <div key={m.id} className={cn('relative overflow-hidden rounded-[6px] border', LINE)}>
              <Media item={m} className='h-28 w-auto max-w-56 object-cover' />
              <button
                type='button'
                aria-label='Remove picture'
                onClick={() => setMedia([])}
                className='absolute top-1 right-1 grid size-6 place-items-center rounded-full bg-black/70 text-white'
              >
                <Cross size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
      {error && <p className='mt-2 text-[#b3261e] dark:text-[#ff9b93]'>{error}</p>}
      <div className='mt-2.5 flex flex-wrap items-center gap-2'>
        <Button
          icon={<ImagePlus size={14} />}
          onClick={async () => {
            const file = await pickFile({ accept: 'image/*' });
            if (file)
              setMedia([
                { id: newId('med'), kind: 'image', url: file.url, alt: file.name, provenance: 'player' }
              ]);
          }}
        >
          Picture
        </Button>
        <Button
          busy={drawing}
          disabled={!text.trim()}
          onClick={async () => {
            setDrawing(true);
            const item = await draw({
              brief: `Picture for a post by ${firm.name} on X: "${text.trim()}"`,
              by: getActor(companyActorId(firm))
            }).catch(() => null);
            if (item) setMedia([item]);
            else setError('The design team sent nothing back.');
            setDrawing(false);
          }}
        >
          Have one made
        </Button>
        <span className={cn('ml-auto tabular-nums', over < 0 ? 'text-[#b3261e] dark:text-[#ff9b93]' : QUIET)}>
          {over}
        </span>
        <Button
          disabled={!text.trim() || over < 0}
          onClick={() => {
            store();
            reset();
          }}
        >
          Save draft
        </Button>
        <Button disabled={!text.trim() || over < 0} onClick={() => setLater(true)}>
          Schedule
        </Button>
        <Button
          look='main'
          disabled={(!text.trim() && !media.length) || over < 0}
          onClick={() => {
            const id = store();
            if (id && publish(firm.id, id)) reset();
            else
              setError(
                `${getFirm(firm.id)?.posts.find((p) => p.id === id)?.why ?? 'X did not take it.'} It is kept as a draft.`
              );
          }}
        >
          Post now
        </Button>
      </div>
      {later && (
        <Later
          onClose={() => setLater(false)}
          onPick={(at) => {
            const id = store();
            if (id) schedulePost(firm.id, id, at);
            setLater(false);
            reset();
          }}
        />
      )}
    </div>
  );
}

const STATUS: Record<FirmPost['status'], string> = {
  draft: 'draft',
  scheduled: 'scheduled',
  posted: 'posted',
  dropped: 'discarded',
  failed: 'X did not take it'
};

function PostCard({ post }: { post: FirmPost }): React.JSX.Element {
  const { firm } = useConsole();
  const [editing, setEditing] = useState(false);
  const live = post.postId ? tryService('social')?.post(post.postId) : undefined;
  const handle = handleOf(firm);
  if (editing)
    return (
      <div className={cn('border-b p-3.5 last:border-b-0', LINE)}>
        <Compose edit={post} onDone={() => setEditing(false)} />
      </div>
    );
  return (
    <article className={cn('border-b px-3.5 py-3 last:border-b-0', LINE)}>
      <p className='text-[14px] leading-[1.5] break-words whitespace-pre-wrap'>{post.text}</p>
      {post.media?.map((m) => (
        <Media key={m.id} item={m} className='mt-2 max-h-64 w-auto rounded-[6px]' />
      ))}
      <div className={cn('mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px]', QUIET)}>
        <span>
          {post.by === 'player' ? 'You' : post.by === firm.id ? firm.name : nameOf(post.by)} ·{' '}
          {post.status === 'scheduled' && post.sendAt
            ? `goes out ${shortDate(post.sendAt)}, ${timeOfDay(post.sendAt)}`
            : `${STATUS[post.status]}, ${timeAgo(post.sendAt ?? post.at, { style: 'long' })}`}
          {post.status === 'failed' && post.why && `: ${post.why}`}
        </span>
        {live && (
          <span className='tabular-nums'>
            {compact(live.metrics.views)} views · {compact(live.metrics.replies)} replies ·{' '}
            {compact(live.metrics.reposts)} reposts · {compact(live.metrics.likes)} likes
          </span>
        )}
        <span className='ml-auto flex gap-1'>
          {(post.status === 'draft' || post.status === 'failed' || post.status === 'scheduled') && (
            <>
              <Button look='ghost' onClick={() => dropPost(firm.id, post.id)}>
                Discard
              </Button>
              <Button look='ghost' onClick={() => setEditing(true)}>
                Edit
              </Button>
              <Button look='ghost' onClick={() => publish(firm.id, post.id)}>
                {post.status === 'draft' ? 'Approve and post' : 'Post now'}
              </Button>
            </>
          )}
          {live && handle && (
            <Button look='ghost' onClick={() => openApp('x', `/${handle}/status/${live.id}`)}>
              Open on X
            </Button>
          )}
        </span>
      </div>
    </article>
  );
}

function Mentions(): React.JSX.Element {
  const { firm } = useConsole();
  const handle = handleOf(firm);
  const inWorld = mentionsFor(firm);
  const { data, loading } = useMirror(
    () =>
      firm.real && handle
        ? mirror.xProfile(handle).then(async (p) => {
            const top = p?.latest.filter(({ replies }) => replies > 0).slice(0, 2) ?? [];
            const replies = await Promise.all(top.map(({ id }) => mirror.xReplies(id)));
            return replies.flat().slice(0, 12);
          })
        : Promise.resolve([]),
    [handle, firm.real]
  );
  const [answering, setAnswering] = useState<XPost>();
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  return (
    <div className='space-y-4'>
      <Block title='Replies and mentions' flush>
        {inWorld.slice(0, 60).map((p) => (
          <Row key={p.id} className='items-start'>
            <span className='min-w-0 flex-1'>
              <span className='font-medium'>{tryService('social')?.account(p.authorId)?.name}</span>{' '}
              <span className={QUIET}>· {timeAgo(p.createdAt)}</span>
              <span className='block leading-[1.45] whitespace-pre-wrap'>{p.text}</span>
            </span>
            <Button
              look='ghost'
              onClick={() => {
                setError('');
                setAnswering(p);
              }}
            >
              Reply
            </Button>
          </Row>
        ))}
        {!inWorld.length && (
          <Empty
            action={handle && <Button onClick={() => openApp('x', `/${handle}`)}>Open @{handle} on X</Button>}
          >
            Nobody has replied to the company yet.
          </Empty>
        )}
      </Block>
      {firm.real && (loading || !!data?.length) && (
        <Block title='What people write under its real posts' flush>
          {loading && !data && <Row className={QUIET}>Loading from X</Row>}
          {data?.map((p) => (
            <Row key={p.id} className='items-start'>
              <span className='min-w-0 flex-1'>
                <span className='font-medium'>{p.name}</span>{' '}
                <span className={QUIET}>
                  @{p.handle} · {timeAgo(p.createdAt)}
                </span>
                <span className='block leading-[1.45] break-words whitespace-pre-wrap'>{p.text}</span>
              </span>
            </Row>
          ))}
        </Block>
      )}
      <Modal
        open={!!answering}
        onClose={() => setAnswering(undefined)}
        title={`Reply as ${firm.name}`}
        footer={
          <Button
            look='main'
            disabled={!text.trim() || text.length > LONGEST}
            onClick={() => {
              if (!answering) return;
              const { post, why } = replyAs(firm, answering, text);
              if (!post) return setError(why ?? 'X did not take it.');
              setAnswering(undefined);
              setText('');
            }}
          >
            Reply
          </Button>
        }
      >
        <p className={cn('border-l-2 pl-3', LINE)}>{answering?.text}</p>
        <Area label='Reply' value={text} rows={4} autoFocus onChange={(e) => setText(e.target.value)} />
        {error && <p className='mt-2 text-[#b3261e] dark:text-[#ff9b93]'>{error}</p>}
      </Modal>
    </div>
  );
}

/** A company the player founded speaks through an account they opened for it on X. */
function Connect({ onChosen }: { onChosen: () => void }): React.JSX.Element {
  const { firm } = useConsole();
  // Another account opened on X shows up here by itself.
  const logins = accountsState.use((s) => s.accounts);
  const social = tryService('social');
  const free = logins ? (social?.mine() ?? []).filter(({ companyId }) => !companyId) : [];
  const signUp = (): void => openApp('x', '/i/flow/signup');
  return (
    <Page title='X account' sub={`${firm.name} has no account on X yet.`}>
      <Block title='Which account speaks for the company?' flush>
        {free.map((account) => (
          <Row key={account.id}>
            <span className='min-w-0 flex-1'>
              <span className='block truncate font-medium'>{account.name}</span>
              <span className={cn('block truncate', QUIET)}>
                @{account.handle} · {compact(account.followers)} followers
              </span>
            </span>
            <Button
              onClick={() => {
                social?.companyAccount(mindOf(firm), account.id);
                onChosen();
              }}
            >
              Use this one
            </Button>
          </Row>
        ))}
        {free.length ? (
          <Row>
            <span className={cn('min-w-0 flex-1', QUIET)}>
              Most companies have one of their own, next to that of the founder.
            </span>
            <Button look='main' onClick={signUp}>
              Open one on X
            </Button>
          </Row>
        ) : (
          <Empty
            action={
              <Button look='main' onClick={signUp}>
                Open one on X
              </Button>
            }
          >
            You have no account on X that could speak for {firm.name}.
          </Empty>
        )}
      </Block>
    </Page>
  );
}

export function Social(): React.JSX.Element {
  const { firm, go, rest } = useConsole();
  const [tab, setTab] = useState('posts');
  const [, chosen] = useState(0);
  const threads = Object.values(talks.use((s) => s.byId))
    .filter((t) => t.firmId === firm.id && t.kind === 'contact')
    .sort((a, b) => b.movedAt - a.movedAt);
  const thread = useThread(rest[0] === 'messages' ? rest[1] : undefined);
  const handle = handleOf(firm);
  // Its account joins the player's own once X has answered.
  const logins = accountsState.use((s) => s.accounts);
  const account = xAccountOf(firm);
  const mine = !!account && account.id in logins;

  if (thread?.kind === 'contact' && thread.firmId === firm.id)
    return (
      <Page
        parent={{ label: 'X account', path: '/social/messages' }}
        title={nameOf(thread.withId)}
        sub={getActor(thread.withId)?.headline}
        actions={
          <Button
            onClick={() => {
              const t = giveOrder(
                firm.id,
                `Take care of ${nameOf(thread.withId)}, who wrote to us on X: "${thread.messages.find(({ from }) => from === thread.withId)?.text ?? ''}"`,
                { title: `Message from ${nameOf(thread.withId)}` }
              );
              if (t) go(`/requests/${t.id}`);
            }}
          >
            Hand over to the team
          </Button>
        }
      >
        <Block
          flush
          className='flex h-[min(620px,66cqh)] min-h-[340px] flex-col [&>div]:min-h-0 [&>div]:flex-1'
        >
          <Chat thread={thread} className='h-full' placeholder={`Answer as ${firm.name}`} />
        </Block>
      </Page>
    );

  const shown = rest[0] === 'messages' ? 'messages' : tab;
  const waiting = firm.posts.filter(({ status }) => status === 'draft' || status === 'failed');
  const planned = firm.posts.filter(({ status }) => status === 'scheduled');
  const posted = firm.posts.filter(({ status }) => status === 'posted');
  if (firm.kind === 'own' && !account) return <Connect onChosen={() => chosen((n) => n + 1)} />;
  return (
    <Page
      title='X account'
      sub={
        handle ? (
          <>
            <button
              type='button'
              className={cn('font-medium', INK)}
              onClick={() => openApp('x', `/${handle}`)}
            >
              @{handle}
            </button>
            {account ? ` · ${compact(account.followers)} followers` : ''}
          </>
        ) : (
          'Its account could not be found on X.'
        )
      }
      actions={
        account &&
        mine && (
          <Button
            onClick={() => {
              switchAccount(account.id);
              openApp('x', '/home');
            }}
          >
            Use X as @{account.handle}
          </Button>
        )
      }
    >
      <Tabs
        label='X account'
        value={shown}
        onChange={(id) => {
          setTab(id);
          go(id === 'messages' ? '/social/messages' : '/social', { replace: true });
        }}
        items={[
          { id: 'posts', label: 'Posts', count: waiting.length },
          { id: 'messages', label: 'Messages', count: threads.filter(unread).length },
          { id: 'mentions', label: 'Mentions' }
        ]}
      />
      {shown === 'messages' ? (
        <Block flush>
          {threads.map((t) => (
            <Row key={t.id} onClick={() => go(`/social/messages/${t.id}`)}>
              <span className='min-w-0 flex-1'>
                <span className={cn('block truncate', unread(t) ? 'font-semibold' : 'font-medium')}>
                  {nameOf(t.withId)} <span className={cn('font-normal', QUIET)}>{t.title}</span>
                </span>
                <span className={cn('block truncate', QUIET)}>{t.messages.at(-1)?.text}</span>
              </span>
              <span className={cn('shrink-0 text-[12px]', QUIET)}>{timeAgo(t.movedAt)}</span>
            </Row>
          ))}
          {!threads.length && <Empty>Nobody has written to the company on X.</Empty>}
        </Block>
      ) : shown === 'mentions' ? (
        <Mentions />
      ) : (
        <div className='space-y-4'>
          <Block>
            <Compose />
          </Block>
          {waiting.length > 0 && (
            <Block title='Waiting for your approval' flush>
              {waiting.map((p) => (
                <PostCard key={p.id} post={p} />
              ))}
            </Block>
          )}
          {planned.length > 0 && (
            <Block title='Scheduled' flush>
              {planned.map((p) => (
                <PostCard key={p.id} post={p} />
              ))}
            </Block>
          )}
          <Block title='Posted' aside={posted.length > 0 && <Badge>{posted.length}</Badge>} flush>
            {posted.slice(0, 30).map((p) => (
              <PostCard key={p.id} post={p} />
            ))}
            {!posted.length && <Empty>Nothing was posted from here yet.</Empty>}
          </Block>
        </div>
      )}
    </Page>
  );
}
