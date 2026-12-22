import { useState } from 'react';
import cn from 'clsx';
import { BriefcaseBusiness, ChevronDown, FileText, Image as ImageIcon, Link2, Smile, X } from 'lucide-react';
import { newId } from '@/kernel/ids';
import { mirror } from '@/mirror';
import { toast } from '@/os/api';
import { EmojiPicker } from '@/ui/emoji-picker';
import { HelperPanel, Mark, useHelperOn } from '@/ui/helper';
import { pickFiles } from '@/ui/file-picker';
import { Media } from '@/ui/media';
import { Menu } from '@/ui/menu';
import { mimeOf } from '@/ui/mime';
import { getActor } from '@/world/actors';
import { useCompany } from '@/world/company';
import { openGap } from '@/world/helper';
import { useHoldings } from '@/world/holdings';
import { postById, publish } from '../../engine/feed';
import { leadsPage } from '../../engine/pages';
import { hiring, linkedin, ME, PAGE, threads } from '../../engine/state';
import { send } from '../../engine/threads';
import { Button, Empty, Face, Field, RoundButton, Sheet, Small, useNav, useWho } from './kit';
import { Mini } from './post';
import type { Id, MediaItem } from '@/contracts/common';
import type { Post } from '../../engine/types';

const kindOf = (mime: string): MediaItem['kind'] =>
  mime === 'image/gif'
    ? 'gif'
    : mime.startsWith('image/')
      ? 'image'
      : mime.startsWith('video/')
        ? 'video'
        : 'file';

/** What another app shared with this one, by its address. */
const received = (url: string): MediaItem => {
  const [name] = decodeURIComponent(url)
    .split(/[?#]/)[0]
    .match(/[^/]+$/) ?? ['file'];
  return { id: newId('media'), kind: kindOf(mimeOf(name)), url, name, alt: name, provenance: 'player' };
};

/** "Start a post". Also reposts with a comment and shares a job. */
export function Composer({
  open,
  onClose,
  repostOfId,
  jobId,
  as: start = ME,
  text: first = '',
  files = []
}: {
  open: boolean;
  onClose: () => void;
  repostOfId?: Id;
  jobId?: Id;
  as?: Id;
  text?: string;
  /** Addresses of files to begin with. */
  files?: string[];
}): React.JSX.Element | null {
  return open ? (
    <Writer
      onClose={onClose}
      repostOfId={repostOfId}
      jobId={jobId}
      start={start}
      first={first}
      files={files}
    />
  ) : null;
}

function Writer({
  onClose,
  repostOfId,
  jobId,
  start,
  first,
  files
}: {
  onClose: () => void;
  repostOfId?: Id;
  jobId?: Id;
  start: Id;
  first: string;
  files: string[];
}): React.JSX.Element {
  const { navigate } = useNav();
  const [as, setAs] = useState(start);
  const [text, setText] = useState(first);
  const [media, setMedia] = useState(() => files.slice(0, 9).map(received));
  const [article, setArticle] = useState<Post['article']>();
  const [link, setLink] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState(jobId);
  const page = linkedin.use((s) => s.page);
  const company = useCompany();
  const jobs = hiring.use((s) => Object.values(s.jobs).filter(({ status }) => status === 'open'));
  const houses = useHoldings().filter(({ companyId }) => leadsPage(companyId) && companyId !== company?.id);
  const who = useWho(as);
  const original = repostOfId ? postById(repostOfId) : undefined;
  const ready = !!(text.trim() || media.length || article || job || original) && text.length <= 3000;

  const attach = async (accept?: string): Promise<void> => {
    const files = await pickFiles({
      accept,
      multiple: true,
      max: accept ? 9 : 1,
      title: accept ? 'Select files to begin' : 'Share a document'
    });
    if (!files.length) return;
    setArticle(undefined);
    setMedia((old) => [
      ...old,
      ...files.map((f): MediaItem => ({
        id: newId('media'),
        kind: kindOf(f.mime),
        url: f.url,
        name: f.name,
        sizeBytes: f.sizeBytes,
        alt: f.name,
        provenance: 'player'
      }))
    ]);
  };
  const addLink = async (): Promise<void> => {
    const url = link?.trim() ?? '';
    const full = /^https?:\/\//.test(url) ? url : `https://${url}`;
    if (!/^https?:\/\/[^\s.]+\.[^\s]{2,}$/.test(full)) return toast('Enter a complete link.');
    setBusy(true);
    const page = await mirror.article(full).catch(() => null);
    setBusy(false);
    const site = new URL(full).hostname.replace(/^www\./, '');
    setArticle({
      url: full,
      title: page?.title || site,
      site,
      ...(page?.heroImage && { imageUrl: page.heroImage })
    });
    setLink(undefined);
  };
  const helps = useHelperOn();
  const [helping, setHelping] = useState(false);
  const post = (): void => {
    const gap = openGap(text);
    if (gap) return toast(gap);
    const made = publish({ text, as, media, article, repostOfId, jobId: job });
    onClose();
    toast('Post successful.', { label: 'View post', run: () => navigate(`/feed/update/${made.id}`) });
  };
  const tool =
    'grid size-10 place-items-center rounded-full text-(--li-button) hover:bg-(--li-hover) disabled:opacity-40';
  return (
    <Sheet
      open
      onClose={onClose}
      title={original ? 'Repost with your thoughts' : 'Create a post'}
      width='w-[744px]'
    >
      <div className='flex min-h-full flex-col @3xl:min-h-[380px]'>
        <Menu
          trigger={
            <button
              type='button'
              className='flex items-center gap-3 self-start rounded-lg p-1 pr-3 text-left hover:bg-(--li-hover)'
            >
              <Face id={as} size={56} />
              <span>
                <b className='flex items-center gap-1 text-[18px] leading-6 font-semibold'>
                  {who.name} <ChevronDown size={18} />
                </b>
                <span className='text-[14px] text-(--li-soft)'>Post to Anyone</span>
              </span>
            </button>
          }
          items={[
            { label: 'You', icon: <Face id={ME} size={20} />, checked: as === ME, onSelect: () => setAs(ME) },
            ...(page
              ? [
                  {
                    label: 'Your company page',
                    icon: <Face id={PAGE} size={20} />,
                    checked: as === PAGE,
                    onSelect: () => setAs(PAGE)
                  }
                ]
              : []),
            ...houses.map(({ companyId, name }) => ({
              label: name,
              icon: <Face id={companyId} size={20} />,
              checked: as === companyId,
              onSelect: () => setAs(companyId)
            }))
          ]}
        />
        <textarea
          autoFocus
          value={text}
          aria-label='Text of your post'
          placeholder='What do you want to talk about?'
          className='mt-4 field-sizing-content min-h-32 w-full flex-1 resize-none bg-transparent text-[18px] leading-7 outline-none placeholder:text-(--li-soft)'
          onChange={({ target }) => setText(target.value)}
        />
        {helps && !helping && (
          <Button look='line' className='mt-3 self-start' onClick={() => setHelping(true)}>
            <span className='flex items-center gap-1.5'>
              <Mark size={17} /> {text.trim() ? 'Rewrite with AI' : 'Write with AI'}
            </span>
          </Button>
        )}
        {helps && helping && (
          <HelperPanel
            app='linkedin'
            talk={original ? `post:${original.id}` : 'post'}
            tone='[--ai:var(--li-blue)] [--ai-on:var(--li-on-blue)]'
            text={text}
            write={setText}
            onClose={() => setHelping(false)}
            className='mt-3 border-t border-(--li-rule) px-4 pt-3'
          />
        )}
        {media.length > 0 && (
          <div className={cn('mt-3 grid gap-2', media.length > 1 && 'grid-cols-2')}>
            {media.map((item) => (
              <div key={item.id} className='relative'>
                <Media item={item} controls className='max-h-72 w-full rounded object-cover' />
                <RoundButton
                  aria-label={`Remove ${item.name}`}
                  className='absolute top-2 right-2 size-8 bg-black/70 text-white hover:bg-black'
                  onClick={() => setMedia(media.filter((m) => m !== item))}
                >
                  <X size={18} />
                </RoundButton>
              </div>
            ))}
          </div>
        )}
        {article && (
          <div className='relative mt-3 overflow-hidden rounded-lg bg-(--li-field)'>
            {article.imageUrl && (
              <img src={article.imageUrl} alt='' className='aspect-[1.91] w-full object-cover' />
            )}
            <p className='p-3 text-[14px]'>
              <b className='block'>{article.title}</b>
              <span className='text-[12px] text-(--li-soft)'>{article.site}</span>
            </p>
            <RoundButton
              aria-label='Remove link'
              className='absolute top-2 right-2 size-8 bg-black/70 text-white hover:bg-black'
              onClick={() => setArticle(undefined)}
            >
              <X size={18} />
            </RoundButton>
          </div>
        )}
        {job && (
          <p className='mt-3 flex items-center justify-between rounded-lg border border-(--li-line) p-3 text-[14px]'>
            <span>
              Job attached: <b>{hiring.get().jobs[job]?.title}</b>
            </span>
            <RoundButton aria-label='Remove job' className='size-8' onClick={() => setJob(undefined)}>
              <X size={18} />
            </RoundButton>
          </p>
        )}
        {original && (
          <div className='mt-3 overflow-hidden rounded-lg border border-(--li-line) pb-3'>
            <Mini post={original} />
          </div>
        )}
        {link !== undefined && (
          <form
            className='mt-3 flex items-end gap-2'
            onSubmit={(event) => {
              event.preventDefault();
              void addLink();
            }}
          >
            <Field
              label='Link'
              autoFocus
              boxClass='flex-1'
              value={link}
              placeholder='https://'
              onChange={({ target }) => setLink(target.value)}
            />
            <Button type='submit' look='line' busy={busy}>
              Add
            </Button>
          </form>
        )}
        <div className='sticky bottom-0 -mx-5 mt-4 -mb-4 flex items-center gap-1 border-t border-(--li-rule) bg-(--li-card) px-4 py-3'>
          <EmojiPicker
            keepOpen
            align='start'
            trigger={
              <button type='button' aria-label='Open emoji keyboard' className={tool}>
                <Smile size={22} />
              </button>
            }
            onPick={(emoji) => setText((t) => t + emoji)}
          />
          {!original && (
            <>
              <button
                type='button'
                aria-label='Add media'
                className={tool}
                disabled={media.length >= 9}
                onClick={() => void attach('image/*,video/*')}
              >
                <ImageIcon size={22} />
              </button>
              <button
                type='button'
                aria-label='Add a document'
                className={tool}
                onClick={() => void attach()}
              >
                <FileText size={22} />
              </button>
              <button type='button' aria-label='Add a link' className={tool} onClick={() => setLink('')}>
                <Link2 size={22} />
              </button>
              {jobs.length > 0 && (
                <Menu
                  side='top'
                  trigger={
                    <button type='button' aria-label='Share that you’re hiring' className={tool}>
                      <BriefcaseBusiness size={22} />
                    </button>
                  }
                  items={jobs.map((j) => ({
                    label: j.title,
                    description: j.location || j.workplace,
                    onSelect: () => setJob(j.id)
                  }))}
                />
              )}
            </>
          )}
          <Small className={cn('ml-auto tabular-nums', text.length > 3000 && 'text-(--li-red)')}>
            {text.length > 2600 && `${3000 - text.length}`}
          </Small>
          <Button disabled={!ready} onClick={post}>
            Post
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

/** "Send": to anybody in the network. */
export function SendTo({
  open,
  onClose,
  text
}: {
  open: boolean;
  onClose: () => void;
  text: string;
}): React.JSX.Element {
  const [picked, setPicked] = useState<Id[]>([]);
  const [words, setWords] = useState('');
  const [note, setNote] = useState('');
  const connections = linkedin.use((s) => s.connections);
  const talks = threads.use((s) => s.byId);
  const ids = [
    ...new Set([
      ...Object.values(talks)
        .sort((a, b) => (b.messages.at(-1)?.at ?? 0) - (a.messages.at(-1)?.at ?? 0))
        .map((t) => t.id),
      ...Object.keys(connections)
    ])
  ]
    .filter((id) => getActor(id)?.name.toLowerCase().includes(words.trim().toLowerCase()))
    .slice(0, 40);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title='Send'
      width='w-[552px]'
      footer={
        <Button
          disabled={!picked.length}
          onClick={() => {
            for (const id of picked) send(id, note.trim() ? `${note.trim()}\n${text}` : text);
            toast(picked.length === 1 ? 'Message sent.' : `Sent to ${picked.length} people.`);
            setPicked([]);
            onClose();
          }}
        >
          Send
        </Button>
      }
    >
      <Field label='Search people' value={words} onChange={({ target }) => setWords(target.value)} />
      <ul className='my-3 max-h-72 overflow-y-auto'>
        {ids.map((id) => (
          <Person
            key={id}
            id={id}
            on={picked.includes(id)}
            onToggle={() => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))}
          />
        ))}
      </ul>
      {!ids.length && (
        <Empty art='people' title='Nobody found' text='You can send this to people you are connected with.' />
      )}
      {ids.length > 0 && (
        <Field label='Message' value={note} onChange={({ target }) => setNote(target.value)} />
      )}
    </Sheet>
  );
}
function Person({ id, on, onToggle }: { id: Id; on: boolean; onToggle: () => void }): React.JSX.Element {
  const { name, headline } = useWho(id);
  return (
    <li>
      <label className='flex cursor-pointer items-center gap-3 rounded px-1 py-2 hover:bg-(--li-hover)'>
        <Face id={id} size={40} />
        <span className='min-w-0 flex-1'>
          <b className='block truncate text-[14px]'>{name}</b>
          <Small className='truncate'>{headline}</Small>
        </span>
        <input type='checkbox' checked={on} onChange={onToggle} className='size-4 accent-[#057642]' />
      </label>
    </li>
  );
}
