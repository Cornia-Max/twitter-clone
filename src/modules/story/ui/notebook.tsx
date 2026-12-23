import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, ChevronRight, FileText, Paperclip, X } from 'lucide-react';
import { tryService } from '@/kernel/services';
import { openApp, openUrl, toast } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { pickFiles } from '@/ui/file-picker';
import { fullDate, plural, shortDate } from '@/ui/format';
import { parseVfsUrl } from '@/ui/media-url';
import { whatFollowed } from '@/world/buzz';
import {
  ABOUT_IT,
  broughtProof,
  changed,
  editStory,
  endStory,
  forget,
  goOn,
  headlinesOf,
  isOut,
  keptQuiet,
  neverHappened,
  plainlyNot,
  stories,
  touches
} from '@/world/story';
import { Area, Button, Field, INK, Pick, QUIET, RED, RULE, TextLink } from './parts';
import { ProofPage } from './proof';
import { KNOWN, patchDraft, People, Write } from './write';
import type { SurfaceProps } from '@/contracts/module';
import type { Fact, Known, Story } from '@/world/story';

const knownText = (story: Story): string =>
  story.goneAt
    ? 'Never happened'
    : story.known === 'everybody'
      ? 'Everybody knows'
      : story.outAt
        ? 'It has come out'
        : {
            involved: 'Only those involved know',
            me: 'Only you know',
            picked: `${story.picked.map(({ name }) => name).join(', ') || 'Nobody'} and you know`
          }[story.known];

const sinceText = (story: Story): string =>
  `${story.sinceText ? `Since ${story.sinceText}` : `Written down ${shortDate(story.at)}`}${
    story.endedAt ? `, ended ${shortDate(story.endedAt)}` : ''
  }`;

function List({ onOpen }: { onOpen: (id: string) => void }): React.JSX.Element | null {
  const items = stories.use((s) => s.items);
  if (!items.length) return null;
  return (
    <section className='mt-10'>
      <h2 className={cn('text-[14px] font-medium', QUIET)}>What is true so far</h2>
      <ul className='mt-1'>
        {items.map((story) => (
          <li key={story.id} className={cn('border-b', RULE)}>
            <button
              type='button'
              onClick={() => onOpen(story.id)}
              className='flex w-full items-center gap-3 py-3.5 text-left outline-none hover:bg-[#3f6fb5]/5 focus-visible:ring-2 focus-visible:ring-[#3f6fb5]'
            >
              <span className='min-w-0 flex-1'>
                <span
                  className={cn(
                    'block font-serif text-[19px] leading-snug',
                    story.goneAt && 'line-through opacity-60'
                  )}
                >
                  {story.title}
                </span>
                <span className={cn('mt-0.5 block text-[13.5px]', QUIET)}>
                  {[
                    sinceText(story),
                    knownText(story),
                    story.proof.length > 0 && plural(story.proof.length, 'proof', 'proofs')
                  ]
                    .filter(Boolean)
                    .join('. ')}
                </span>
              </span>
              <ChevronRight size={18} className={QUIET} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Line({ story, fact }: { story: Story; fact: Fact }): React.JSX.Element {
  const [text, setText] = useState(fact.text);
  const [trouble, setTrouble] = useState('');
  const gone = !!story.goneAt;
  const keep = (): void => {
    const now = text.trim();
    if (now === fact.text) return setTrouble('');
    const no = now ? plainlyNot(now) : 'A line cannot be empty. The cross removes it.';
    if (no) return setTrouble(no);
    setTrouble('');
    editStory(story.id, (s) => {
      const one = s.facts.find(({ id }) => id === fact.id);
      if (one) one.text = now;
    });
    changed(story.id);
  };
  return (
    <li className={cn('border-b py-1.5', RULE)}>
      {fact.of && <p className={cn('pt-1 text-[13px]', QUIET)}>Only {fact.of} knows this side of it</p>}
      <div className='flex items-start gap-1'>
        <Area
          aria-label='A line of the story'
          value={text}
          readOnly={gone}
          maxLength={400}
          onChange={(event) => setText(event.target.value)}
          onBlur={keep}
          className={cn('min-w-0 flex-1 py-1 font-serif text-[18px] leading-7', gone && 'opacity-60')}
        />
        {!gone && story.facts.length > 1 && (
          <button
            type='button'
            aria-label={`Remove: ${fact.text}`}
            onClick={() => {
              editStory(story.id, (s) => void (s.facts = s.facts.filter(({ id }) => id !== fact.id)));
              changed(story.id);
            }}
            className={cn(
              'grid size-10 shrink-0 place-items-center rounded-full hover:bg-[#3f6fb5]/10',
              QUIET
            )}
          >
            <X size={16} />
          </button>
        )}
      </div>
      {trouble && (
        <p role='alert' className={cn('pb-1 text-[14px]', RED)}>
          {trouble}
        </p>
      )}
    </li>
  );
}

interface Step {
  at: number;
  text: string;
  open?: { label: string; run: () => void };
}

const short = (text: string): string => {
  const line = text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return line.length > 180 ? `${line.slice(0, 177).replace(/\s+\S*$/, '')}...` : line;
};

/** What most people have read about it on X. A secret has nothing to be read about. */
function talkOnX(story: Story): Step[] {
  const social = tryService('social');
  if (!isOut(story)) return [];
  const shared = new Set((tryService('press')?.articles() ?? []).map(({ url }) => url));
  const about = (text: string): boolean => touches(story, text) >= ABOUT_IT;
  return (
    (social?.postsAbout?.(about, story.newsAt ?? story.outAt ?? story.at, 20) ?? [])
      // A newspaper that shares its article says nothing the article does not say.
      .filter(({ card }) => !card || !shared.has(card.url))
      .slice(0, 5)
      .map((post) => {
        const by = social?.account(post.authorId);
        return {
          at: post.createdAt,
          text: `${by?.name ?? 'Somebody'} on X: ${short(post.text)}`,
          open: {
            label: 'Open',
            run: () => openApp('x', `/${by?.handle ?? 'i'}/status/${post.id}`)
          }
        };
      })
  );
}

/** Everything that goes back to it, as the world itself keeps it. */
function stepsOf(story: Story): Step[] {
  const roots = headlinesOf(story);
  const articles = tryService('press')?.articles() ?? [];
  const written = (headlineId: string): Step[] =>
    articles
      .filter((article) => article.headlineId === headlineId)
      .map(({ publishedAt, outlet, title, url }) => ({
        at: publishedAt,
        text: `${outlet}: ${title}`,
        open: { label: 'Read it', run: () => openUrl(url) }
      }));
  const follows = whatFollowed([
    ...roots,
    // What those who know a secret have done with it goes back to the story itself.
    {
      id: story.id,
      at: story.at,
      title: story.title,
      facts: '',
      kind: 'other',
      about: 'world',
      importance: 0,
      tags: []
    }
  ]);
  return [
    ...roots.flatMap(({ id, at, title }) => {
      const pieces = written(id);
      return pieces.length ? pieces : [{ at, text: title }];
    }),
    ...follows.flatMap((one): Step[] =>
      one.kind === 'deed'
        ? [{ at: one.at, text: `${one.link.name}: ${one.link.text}` }]
        : (() => {
            const pieces = written(one.headline.id);
            return pieces.length ? pieces : [{ at: one.at, text: one.headline.title }];
          })()
    ),
    ...talkOnX(story),
    ...story.came.map(({ at, text, open }) => ({
      at,
      text,
      ...(open && { open: { label: 'Open', run: () => openApp(open.app, open.path) } })
    }))
  ].sort((a, b) => a.at - b.at);
}

function Page({ story, navigate }: { story: Story; navigate: SurfaceProps['navigate'] }): React.JSX.Element {
  const [asking, setAsking] = useState(false);
  const gone = !!story.goneAt;
  const steps = stepsOf(story);
  const setKnown = (known: Known | ''): void => {
    if (!known || known === story.known) return;
    const opened = known === 'everybody' && !isOut(story);
    editStory(story.id, (s) => {
      s.known = known;
      // Taken back: what the player says counts, also against what has come out since.
      if (known !== 'everybody') delete s.outAt;
    });
    changed(story.id, { opened });
  };
  const attach = async (): Promise<void> => {
    const files = await pickFiles({ multiple: true, max: 4, title: 'Proof' });
    if (files.length) editStory(story.id, (s) => void s.proof.push(...files.map(broughtProof)));
  };
  return (
    <article>
      <h1 className={cn('text-[26px] leading-tight font-semibold', gone && 'line-through')}>{story.title}</h1>
      <p className={cn('mt-1 text-[14px]', QUIET)}>
        {gone
          ? 'It never happened. What was printed about it stays as the rumour it was.'
          : `${sinceText(story)}. ${knownText(story)}.`}
      </p>
      <ul className='mt-4'>
        {story.facts.map((fact) => (
          <Line key={fact.id} story={story} fact={fact} />
        ))}
      </ul>

      {!gone && (
        <>
          <section className='mt-6'>
            <Write storyId={story.id} onDone={() => toast('Added')} />
          </section>
          <Field label='Who knows it'>
            <Pick
              label='Who knows it'
              value={story.outAt && story.known !== 'everybody' ? '' : story.known}
              options={KNOWN}
              onChange={setKnown}
            />
            {story.outAt && story.known !== 'everybody' && (
              <p className={cn('mt-2 text-[14px]', QUIET)}>
                It came out on {fullDate(story.outAt)}. People talk about it, and those concerned have their
                own version.
              </p>
            )}
            {!isOut(story) && keptQuiet(story) && (
              <p className={cn('mt-2 text-[14px]', QUIET)}>
                Newspapers decide for themselves what they print. Choose Everybody, and it is known at once.
              </p>
            )}
            {story.known === 'picked' && (
              <People
                picked={story.picked}
                onChange={(picked) => {
                  editStory(story.id, (s) => void (s.picked = picked));
                  changed(story.id);
                }}
              />
            )}
          </Field>
        </>
      )}

      <Field label='Proof'>
        <ul>
          {story.proof.map((proof) => (
            <li key={proof.id} className={cn('flex items-center border-b', RULE)}>
              <button
                type='button'
                onClick={() =>
                  proof.made === 'here'
                    ? navigate(`/s/${story.id}/proof/${proof.id}`)
                    : openApp('files', `/open?volume=${proof.volume}&path=${encodeURIComponent(proof.path)}`)
                }
                className='flex min-h-12 min-w-0 flex-1 items-center gap-2.5 text-left text-[15px] hover:underline'
              >
                {proof.made === 'here' ? (
                  <FileText size={17} aria-hidden />
                ) : (
                  <Paperclip size={17} aria-hidden />
                )}
                <span className='min-w-0 truncate'>{proof.name}</span>
              </button>
              <button
                type='button'
                aria-label={`Take ${proof.name} off the story`}
                onClick={() =>
                  editStory(story.id, (s) => void (s.proof = s.proof.filter(({ id }) => id !== proof.id)))
                }
                className={cn('grid size-10 place-items-center rounded-full hover:bg-[#3f6fb5]/10', QUIET)}
              >
                <X size={16} />
              </button>
            </li>
          ))}
        </ul>
        {!gone && (
          <div className='mt-3 flex flex-wrap gap-2'>
            <Button onClick={() => navigate(`/s/${story.id}/proof/new`)}>Write it for me</Button>
            <Button onClick={() => void attach()}>Attach a file</Button>
          </div>
        )}
      </Field>

      <Field label='What has come of it'>
        {steps.length ? (
          <ol>
            {steps.map(({ at, text, open }, i) => (
              <li key={i} className={cn('border-b py-2.5 text-[15px] leading-relaxed', RULE)}>
                <span className={cn('mr-2 text-[13px]', QUIET)}>{shortDate(at)}</span>
                {text}{' '}
                {open && (
                  <TextLink onClick={open.run} className='-my-2 min-h-0 py-2 text-[15px]'>
                    {open.label}
                  </TextLink>
                )}
              </li>
            ))}
          </ol>
        ) : (
          <p className={cn('text-[15px]', QUIET)}>
            {isOut(story) ? 'Nothing yet.' : 'Nothing yet. A secret takes its time.'}
          </p>
        )}
      </Field>

      <div className='mt-8 flex flex-wrap gap-2'>
        {gone ? (
          <Button
            onClick={() => {
              forget(story.id);
              navigate('/', { replace: true });
            }}
          >
            Take it off the list
          </Button>
        ) : (
          <>
            {story.endedAt ? (
              <Button onClick={() => goOn(story.id)}>It goes on</Button>
            ) : (
              <Button onClick={() => endStory(story.id)}>It ends today</Button>
            )}
            <Button kind='red' onClick={() => setAsking(true)}>
              It never happened
            </Button>
          </>
        )}
      </div>

      <Dialog
        open={asking}
        onClose={() => setAsking(false)}
        label='It never happened'
        className={cn('w-full max-w-sm rounded-2xl bg-white p-5 dark:bg-[#1b2333]', INK)}
      >
        <p className='text-[18px] font-semibold'>It never happened?</p>
        <p className={cn('mt-2 text-[15px] leading-relaxed', QUIET)}>
          Nobody will know of it any more, and nothing further comes of it. What was already printed stays, as
          a rumour. Your files stay in Files.
        </p>
        <div className='mt-5 flex justify-end gap-2'>
          <Button onClick={() => setAsking(false)}>Keep it</Button>
          <Button
            kind='ink'
            onClick={() => {
              setAsking(false);
              neverHappened(story.id);
              if (!stories.get().items.some(({ id }) => id === story.id)) navigate('/', { replace: true });
            }}
          >
            It never happened
          </Button>
        </div>
      </Dialog>
    </article>
  );
}

/** Words or files that came from another app go into the field of a new story. */
function useHandedOver({ path, navigate }: Pick<SurfaceProps, 'path' | 'navigate'>): void {
  const taken = useRef('');
  useEffect(() => {
    const [, search] = path.split('?');
    if (!search || taken.current === path) return;
    taken.current = path;
    const query = new URLSearchParams(search);
    const text = (query.get('text') ?? '').trim();
    const files = (query.get('files') ?? '').split(',').flatMap((url) => {
      const place = parseVfsUrl(url);
      return place ? [{ ...place, name: place.path.slice(place.path.lastIndexOf('/') + 1) }] : [];
    });
    if (text || files.length) {
      const old = stories.get().drafts[''];
      stories.set((s) => void delete s.readings['']);
      patchDraft('', {
        text:
          old?.text.trim() && text && !old.text.includes(text)
            ? `${old.text.trim()}\n${text}`
            : text || old?.text || '',
        ...(files.length && { files: [...(old?.files ?? []), ...files].slice(0, 6) })
      });
    }
    navigate('/', { replace: true });
  }, [path, navigate]);
}

export default function Notebook({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  useHandedOver({ path, navigate });
  const [, , id, what, proofId] = path.split('?')[0].split('/');
  const story = stories.use((s) => s.items.find((one) => one.id === id));
  const known = stories.use((s) => s.items.length);
  const proof = story?.proof.find((one) => one.id === proofId);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo(0, 0);
  }, [id, what, proofId]);
  // Seen before anything was ever written, the page says what it is for.
  const reading = stories.use((s) => !!s.readings['']);
  const first = !known && !reading;
  return (
    <div
      ref={scroller}
      className={cn(
        '@container/story h-full overflow-y-auto overscroll-contain bg-[#fdfdfb] font-google dark:bg-[#141a26]',
        INK
      )}
    >
      <div className='mx-auto flex min-h-full max-w-[680px]'>
        {/* The margin of the page. It has nothing to say, so it goes where there is no room. */}
        <div aria-hidden className='w-4 shrink-0 @xl/story:w-14' />
        <main className='min-w-0 flex-1 border-l border-[#c8402f]/45 px-4 pt-3 pb-16 @xl/story:px-7'>
          {story ? (
            <>
              <button
                type='button'
                aria-label='Back'
                onClick={back}
                className='mb-3 -ml-2.5 grid size-11 place-items-center rounded-full outline-none hover:bg-[#3f6fb5]/10 focus-visible:ring-2 focus-visible:ring-[#3f6fb5]'
              >
                <ArrowLeft size={22} />
              </button>
              {what === 'proof' && (proof || proofId === 'new') ? (
                <ProofPage
                  key={proofId}
                  story={story}
                  proof={proof}
                  onSaved={(saved) =>
                    proofId === 'new' && navigate(`/s/${story.id}/proof/${saved.id}`, { replace: true })
                  }
                />
              ) : (
                <Page key={story.id} story={story} navigate={navigate} />
              )}
            </>
          ) : (
            <div className='pt-5'>
              <Write onDone={(made) => navigate(`/s/${made}`)} />
              {first && (
                <p className={cn('mt-8 max-w-[52ch] text-[14.5px] leading-relaxed', QUIET)}>
                  Write what you like: who did what, and who knows it. Everybody in this world then lives with
                  it: they know it, hide it, report it or argue about it.
                </p>
              )}
              <List onOpen={(one) => navigate(`/s/${one}`)} />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
