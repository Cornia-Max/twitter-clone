import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { Paperclip, X } from 'lucide-react';
import { brainAvailable, BrainError } from '@/brain';
import { newId } from '@/kernel/ids';
import { openApp } from '@/os/api';
import { pickFiles } from '@/ui/file-picker';
import { actors } from '@/world/actors';
import { broughtProof, EMPTY, makeTrue, plainlyNot, readStory, stories } from '@/world/story';
import { Area, Busy, Button, Field, Pick, QUIET, RED, RULE, TextLink } from './parts';
import type { Counted, Draft, Known, Reading } from '@/world/story';

export const KNOWN = [
  ['everybody', 'Everybody'],
  ['involved', 'Only those involved'],
  ['me', 'Only me so far'],
  ['picked', 'People I pick']
] as const satisfies readonly (readonly [Known, string])[];

/** What a story cannot change, with the place where it is changed. */
const COUNTED: Record<Counted, { text: string; label: string; app: string; path: string }> = {
  money: { text: 'Money is set in Settings.', label: 'Open Cash', app: 'settings', path: '/cash' },
  machines: {
    text: 'Machines are bought or rented, not written.',
    label: 'Open Shopping',
    app: 'shopping',
    path: '/'
  },
  ownership: {
    text: 'Who owns a company is settled by buying it.',
    label: 'Open Company',
    app: 'company',
    path: '/'
  },
  models: {
    text: 'How good a model is shows when it is tested.',
    label: 'Open Hugging Face',
    app: 'huggingface',
    path: '/'
  },
  users: { text: 'How many people use something is counted where they use it.', label: '', app: '', path: '' }
};

export const patchDraft = (key: string, change: Partial<Draft>): void =>
  stories.set((s) => {
    s.drafts[key] = { ...EMPTY, ...s.drafts[key], ...change };
  });
const clear = (key: string): void =>
  stories.set((s) => {
    delete s.drafts[key];
    delete s.readings[key];
  });

const problemOf = (error: unknown): string => {
  if (!(error instanceof BrainError)) return 'Something went wrong. What you wrote is still here.';
  return {
    no_key: 'Claude is not connected yet, and somebody has to read it. What you wrote stays here.',
    bad_key: 'Your Claude key does not work. What you wrote stays here.',
    no_credit: 'There is no credit left at Anthropic. What you wrote stays here.',
    budget: 'Today’s budget for Claude is used up. What you wrote stays here.',
    rate_limited: 'Claude is busy right now. Try again in a minute.',
    network: 'No connection. What you wrote stays here.',
    refused: 'Claude does not want to take this down. Try it in other words, or leave a part out.',
    bad_output: 'That did not work. Try again.',
    aborted: 'Stopped.'
  }[error.problem];
};

export function People({
  picked,
  onChange
}: {
  picked: Draft['picked'];
  onChange: (picked: Draft['picked']) => void;
}): React.JSX.Element {
  const [query, setQuery] = useState('');
  const all = actors.use((s) => s.byId);
  const wanted = query.trim().toLowerCase();
  const chosen = new Set(picked.map(({ id }) => id));
  const found = Object.values(all)
    .filter(
      ({ id, name, relation }) =>
        !chosen.has(id) && (wanted ? name.toLowerCase().includes(wanted) : relation.familiarity > 0)
    )
    .sort((a, b) => b.relation.familiarity - a.relation.familiarity)
    .slice(0, 6);
  return (
    <div className='mt-3'>
      {picked.length > 0 && (
        <ul className='mb-2 flex flex-wrap gap-2'>
          {picked.map(({ id, name }) => (
            <li key={id}>
              <button
                type='button'
                aria-label={`Remove ${name}`}
                onClick={() => onChange(picked.filter((one) => one.id !== id))}
                className='flex min-h-10 items-center gap-1.5 rounded-full bg-[#3f6fb5]/15 px-3.5 text-[14px]'
              >
                {name} <X size={14} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        value={query}
        aria-label='Find somebody'
        placeholder='Find somebody by name'
        onChange={(event) => setQuery(event.target.value)}
        className={cn(
          'h-11 w-full border-b bg-transparent text-[16px] outline-none focus:border-[#3f6fb5]',
          RULE
        )}
      />
      <ul>
        {found.map((actor) => (
          <li key={actor.id}>
            <button
              type='button'
              onClick={() => {
                onChange([...picked, { id: actor.id, name: actor.name }]);
                setQuery('');
              }}
              className='flex min-h-11 w-full items-baseline gap-2 text-left text-[15px] hover:bg-[#3f6fb5]/10'
            >
              {actor.name}
              <span className={cn('min-w-0 truncate text-[13px]', QUIET)}>
                {actor.occupation ?? actor.headline ?? ''}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {wanted && !found.length && (
        <p className={cn('py-2 text-[14px]', QUIET)}>
          Nobody you know is called that. Name them in the text.
        </p>
      )}
    </div>
  );
}

/** The field, and what has been understood. `storyId`: something is added to that story. */
export function Write({
  storyId,
  onDone
}: {
  storyId?: string;
  onDone: (id: string) => void;
}): React.JSX.Element {
  const key = storyId ?? '';
  const draft = stories.use((s) => s.drafts[key]) ?? EMPTY;
  const reading = stories.use((s) => s.readings[key]);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState('');
  const [question, setQuestion] = useState<{ text: string; answers: string[] } | null>(null);
  const [more, setMore] = useState(!!draft.since || !!draft.known || draft.files.length > 0);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);

  const patch = (change: Partial<Draft>): void => patchDraft(key, change);
  const read = async (asked?: Draft['asked']): Promise<void> => {
    if (busy) return;
    setTrouble('');
    setQuestion(null);
    const now = { ...draft, storyId, asked };
    const no = plainlyNot(now.text);
    if (no) return setTrouble(no);
    if (!brainAvailable('live')) return setTrouble(problemOf(new BrainError('no_key', '')));
    setBusy(true);
    try {
      const outcome = await readStory(now);
      if (outcome.kind === 'reading') stories.set((s) => void (s.readings[key] = outcome.reading));
      if (!here.current) return;
      if (outcome.kind === 'no') setTrouble(outcome.why);
      if (outcome.kind === 'question') setQuestion({ text: outcome.question, answers: outcome.answers });
    } catch (error) {
      if (here.current) setTrouble(problemOf(error));
      if (!(error instanceof BrainError)) console.error('[story]', error);
    } finally {
      if (here.current) setBusy(false);
    }
  };

  if (reading)
    return (
      <Understood
        reading={reading}
        added={!!storyId}
        onBack={() => stories.set((s) => void delete s.readings[key])}
        onChange={(change) => stories.set((s) => change(s.readings[key]))}
        onSay={() => {
          const id = makeTrue({ ...draft, storyId }, reading, draft.files.map(broughtProof));
          clear(key);
          onDone(id);
        }}
      />
    );

  return (
    <div>
      <label
        htmlFor={`story-words-${key}`}
        className={
          storyId ? 'sr-only' : 'block text-[26px] leading-tight font-semibold @xl/story:text-[30px]'
        }
      >
        {storyId ? 'What happened then?' : 'What is true in this world?'}
      </label>
      <Area
        id={`story-words-${key}`}
        value={draft.text}
        maxLength={4000}
        placeholder={
          storyId
            ? 'And then they ...'
            : 'The government has been using its own secret version of Claude since October, and only the people involved know it.'
        }
        onChange={(event) => patch({ text: event.target.value })}
        className={cn(
          'mt-3 bg-size-[100%_2rem] py-0 font-serif text-[19px] leading-8 placeholder:text-[#8592a9] dark:placeholder:text-[#66738c]',
          'bg-[linear-gradient(transparent_calc(2rem-1px),#cfdaea_calc(2rem-1px))] dark:bg-[linear-gradient(transparent_calc(2rem-1px),#2b364a_calc(2rem-1px))]',
          storyId ? 'min-h-16' : 'min-h-40'
        )}
      />
      {more ? (
        <>
          {!storyId && (
            <Field label='Since when'>
              <input
                type='month'
                aria-label='Since when, the month'
                value={draft.since}
                onChange={(event) => patch({ since: event.target.value })}
                className={cn(
                  'h-11 rounded-lg border bg-transparent px-3 text-[16px] dark:scheme-dark',
                  RULE
                )}
              />
            </Field>
          )}
          {!storyId && (
            <Field label='Who knows it'>
              <Pick
                label='Who knows it'
                value={draft.known}
                options={KNOWN}
                onChange={(known) => patch({ known })}
              />
              {draft.known === 'picked' && (
                <People picked={draft.picked} onChange={(picked) => patch({ picked })} />
              )}
            </Field>
          )}
          <Field label='Proof'>
            {draft.files.map((file) => (
              <p key={file.path} className='flex min-h-10 items-center gap-2 text-[15px]'>
                <Paperclip size={16} aria-hidden />{' '}
                <span className='min-w-0 flex-1 truncate'>{file.name}</span>
                <button
                  type='button'
                  aria-label={`Remove ${file.name}`}
                  className='grid size-10 place-items-center rounded-full hover:bg-[#3f6fb5]/10'
                  onClick={() => patch({ files: draft.files.filter(({ path }) => path !== file.path) })}
                >
                  <X size={16} />
                </button>
              </p>
            ))}
            <TextLink
              onClick={() =>
                void pickFiles({ multiple: true, max: 4, title: 'Proof' }).then((files) => {
                  if (files.length)
                    patch({
                      files: [
                        ...draft.files,
                        ...files.map(({ name, volume, path }) => ({ name, volume, path }))
                      ].slice(0, 6)
                    });
                })
              }
            >
              Attach a photo, a screenshot or a file
            </TextLink>
          </Field>
        </>
      ) : (
        <TextLink className='mt-3' onClick={() => setMore(true)}>
          {storyId ? 'Add proof' : 'Since when, who knows it, proof'}
        </TextLink>
      )}
      {question && (
        <div className={cn('mt-5 border-l-2 border-[#c8402f] pl-4')}>
          <p className='text-[17px]'>{question.text}</p>
          <div className='mt-3 flex flex-wrap gap-2'>
            {question.answers.map((answer) => (
              <Button key={answer} onClick={() => void read({ question: question.text, answer })}>
                {answer}
              </Button>
            ))}
          </div>
        </div>
      )}
      {trouble && (
        <div role='alert' className={cn('mt-5 text-[15px] leading-relaxed', RED)}>
          {trouble}{' '}
          {/not connected|key does not work|budget/.test(trouble) && (
            <TextLink onClick={() => openApp('settings', '/claude')}>Open Settings</TextLink>
          )}
        </div>
      )}
      <div className='mt-6'>
        {busy ? (
          <Busy>Reading it</Busy>
        ) : (
          <Button
            kind='ink'
            disabled={!draft.text.trim() && !draft.files.length}
            onClick={() => void read()}
            className='w-full @sm/story:w-auto'
          >
            Make it true
          </Button>
        )}
      </div>
    </div>
  );
}

function Understood({
  reading,
  added,
  onBack,
  onChange,
  onSay
}: {
  reading: Reading;
  added: boolean;
  onBack: () => void;
  onChange: (change: (reading: Reading) => void) => void;
  onSay: () => void;
}): React.JSX.Element {
  const [trouble, setTrouble] = useState('');
  const said = useRef(false);
  const facts = reading.facts.filter(({ text }) => text.trim());
  return (
    <div>
      <h1 className='text-[26px] leading-tight font-semibold'>{added ? 'This is new' : reading.title}</h1>
      <p className={cn('mt-1 text-[14px]', QUIET)}>
        Everybody will live with these lines. Change one by tapping it.
      </p>
      <ul className='mt-4'>
        {reading.facts.map((fact, i) => (
          <li key={fact.id} className={cn('flex items-start gap-1 border-b py-2', RULE)}>
            <div className='min-w-0 flex-1'>
              {fact.of && (
                <p className={cn('pt-1 text-[13px]', QUIET)}>Only {fact.of} knows this side of it</p>
              )}
              <Area
                aria-label={`Line ${i + 1}`}
                value={fact.text}
                maxLength={400}
                onChange={(event) => onChange((r) => void (r.facts[i].text = event.target.value))}
                className='py-1 font-serif text-[18px] leading-7'
              />
            </div>
            <button
              type='button'
              aria-label={`Remove line ${i + 1}`}
              onClick={() => onChange((r) => void r.facts.splice(i, 1))}
              className='grid size-11 shrink-0 place-items-center rounded-full hover:bg-[#3f6fb5]/10'
            >
              <X size={18} />
            </button>
          </li>
        ))}
      </ul>
      <TextLink
        className='mt-1'
        onClick={() => onChange((r) => void r.facts.push({ id: newId('fact'), text: '', of: '' }))}
      >
        Add a line
      </TextLink>
      {!added && (
        <Field label={`Who knows it${reading.sinceText ? `, since ${reading.sinceText}` : ''}`}>
          <Pick
            label='Who knows it'
            value={reading.known}
            options={KNOWN.filter(([id]) => id !== 'picked' || reading.known === 'picked')}
            onChange={(known) => known && onChange((r) => void (r.known = known))}
          />
        </Field>
      )}
      {!added && reading.known === 'everybody' && reading.news !== undefined && reading.size >= 0.12 && (
        <Field label='How people take it'>
          <Pick
            label='How people take it'
            value={reading.news ? 'news' : 'old'}
            options={[
              ['news', 'It becomes known today'],
              ['old', 'They have known it for long']
            ]}
            onChange={(how) => how && onChange((r) => void (r.news = how === 'news'))}
          />
        </Field>
      )}
      {reading.counted.map((what) => (
        <p key={what} className={cn('mt-4 text-[14px]', QUIET)}>
          {COUNTED[what].text}{' '}
          {COUNTED[what].app && (
            <TextLink onClick={() => openApp(COUNTED[what].app, COUNTED[what].path)}>
              {COUNTED[what].label}
            </TextLink>
          )}
        </p>
      ))}
      {trouble && (
        <p role='alert' className={cn('mt-4 text-[15px]', RED)}>
          {trouble}
        </p>
      )}
      <div className='mt-6 flex flex-wrap gap-2'>
        <Button
          kind='ink'
          disabled={!facts.length}
          onClick={() => {
            const no = plainlyNot(facts.map(({ text }) => text).join('\n'));
            if (no) return setTrouble(no);
            // A second tap would make a second one.
            if (said.current) return;
            said.current = true;
            onChange((r) => void (r.facts = r.facts.filter(({ text }) => text.trim())));
            onSay();
          }}
        >
          So it is
        </Button>
        <Button onClick={onBack}>Back to my words</Button>
      </div>
    </div>
  );
}
