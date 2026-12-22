import { useEffect, useState } from 'react';
import cn from 'clsx';
import { Sparkles } from 'lucide-react';
import { BrainError } from '@/brain';
import { svgDataUrl } from '@/ui/safe-svg';
import { Media } from '@/ui/media';
import { playerName, usePlayer } from '@/world/player';
import { newId } from '@/kernel/ids';
import { pickPictures } from '../../shared/media';
import { publish } from '../engine/campaigns';
import { CATEGORIES, categoryOf } from '../engine/categories';
import { drawCover } from '../engine/causes';
import {
  dropDraft,
  editDraft,
  freshDraft,
  goalCents,
  MAX_TITLE,
  missing,
  organizerNames,
  STEPS
} from '../engine/draft';
import { gofundme } from '../engine/state';
import { improve } from '../engine/writing';
import css from './gofundme.module.css';
import { Button, Cover, dollars, Field, Go, Notice, Problem, TextButton } from './kit';
import { Drawing, Icon } from './icons';
import { GoFundMeLogo } from './logo';
import { signInPath, useMe, useSite } from './site';
import type { ReactNode } from 'react';
import type { Beneficiary } from '../engine/types';
import type { Draft, Step } from '../engine/draft';
import type { LargeIcon } from './icons';

/** /start: what it takes, and the button. */
export function Start(): React.JSX.Element {
  const { go } = useSite();
  const draft = gofundme.use((s) => ({ draft: s.draft })).draft;
  const steps: [LargeIcon, string, string][] = [
    [
      'fast',
      'Use our tools to create your fundraiser',
      'You’ll be guided through a few steps to add your goal, story and photo. You can change everything later.'
    ],
    ['chat', 'Reach donors by sharing', 'Share your link and keep people posted with updates.'],
    [
      'direct',
      'Receive what you raise',
      'Add your bank account and transfer the money there. You don’t have to reach your goal.'
    ]
  ];
  return (
    <div className='pb-6'>
      <section className='mx-auto max-w-[860px] px-5 pt-10 text-center @3xl:pt-20'>
        <h1 className={cn(css.display, 'text-[48px] leading-none tracking-[-.04em] @3xl:text-[78px]')}>
          Start fundraising on GoFundMe
        </h1>
        <p className='mx-auto mt-5 max-w-[560px] text-[20px] leading-7 text-[#6f6f6f]'>
          Everything you need to help your fundraiser succeed is here.
        </p>
        <Button size='l' className='mt-8' onClick={() => go('/create')}>
          {draft ? 'Continue your fundraiser' : 'Start a GoFundMe'}
        </Button>
      </section>
      <section className='mt-14 bg-[#ccf88e] text-[#0b291a]'>
        <div className='mx-auto grid max-w-[1152px] grid-cols-1 gap-8 px-6 py-12 @3xl:grid-cols-3'>
          {steps.map(([icon, title, text], i) => (
            <div key={title}>
              <Drawing name={icon} size={56} />
              <h2 className='mt-3 text-[22px] leading-7 font-bold'>
                {i + 1}. {title}
              </h2>
              <p className='mt-1'>{text}</p>
            </div>
          ))}
        </div>
      </section>
      <section className='mx-auto max-w-[760px] px-5 pt-14'>
        <h2 className={cn(css.display, 'text-[36px] leading-10')}>What it costs</h2>
        <p className='mt-3 text-[18px] leading-7'>
          Starting is free. From every donation, 2.9% + $0.30 goes to payment processing. A donation of $100
          leaves you $96.80. <Go to='/help/pricing'>See pricing</Go>
        </p>
      </section>
    </div>
  );
}

const TALK: Record<Step, [string, string]> = {
  where: ['Let’s begin your fundraising journey!', 'We’re here to guide you every step of the way.'],
  who: [
    'Tell us who you’re raising funds for',
    'This tells donors how you are connected to the person or cause.'
  ],
  goal: [
    'Set your starting goal',
    'You can always change it as you go along. Donors look at whether it fits what you need.'
  ],
  cover: [
    'Add a cover photo',
    'A good photo tells your story at a glance. Donors trust pictures of real things.'
  ],
  story: ['Tell donors your story', 'Say who you are, what the money is for, and why it is needed now.'],
  review: ['Review and launch', 'Check how it looks. You can still edit everything once it is live.']
};

const COUNTRIES =
  'United States,Canada,United Kingdom,Ireland,Australia,Germany,Austria,Switzerland,France,Spain,Italy,Portugal,Netherlands,Belgium,Denmark,Sweden,Norway,Finland,Luxembourg,Mexico'.split(
    ','
  );

export function Create(): React.JSX.Element {
  const { params, go, path } = useSite();
  const me = useMe();
  const saved = gofundme.use((s) => ({ draft: s.draft })).draft;
  const draft = saved ?? freshDraft();
  const wanted = params.get('step') as Step | null;
  const category = params.get('category');
  // Nobody jumps over a step that is not finished.
  const open = STEPS.findIndex((step) => missing(draft, step) !== null);
  const reached = open < 0 ? STEPS.length - 1 : open;
  const index = Math.min(wanted ? Math.max(0, STEPS.indexOf(wanted)) : 0, reached);
  const step = STEPS[index];
  const [problem, setProblem] = useState<string | null>(null);
  const names = organizerNames();
  const [organizer, setOrganizer] = useState(names[0]);

  useEffect(() => {
    const found = category && categoryOf(category);
    if (found) editDraft({ category: found.id });
  }, [category]);

  const move = (by: number): void => {
    setProblem(null);
    if (index + by < 0) return go('/start');
    go(`/create?step=${STEPS[index + by]}`);
  };
  const next = (): void => {
    const gap = missing(draft, step);
    if (gap) return setProblem(gap);
    if (step !== 'review') return move(1);
    if (!me) return go(signInPath('/create?step=review'));
    const result = publish(organizer);
    if (!result.ok) return setProblem(result.message);
    go(`/manage/${result.campaign.id}?new=1`, { replace: true });
  };
  const [title, text] = TALK[step];
  // It goes away as soon as it is fixed.
  const shown = problem && (missing(draft, step) ?? (step === 'review' ? problem : null));
  return (
    <div className='flex min-h-full flex-col bg-[#f5f5f5] @3xl:flex-row' data-path={path}>
      <div className='flex flex-col px-5 pt-3 pb-7 @3xl:w-[36%] @3xl:px-12 @3xl:pt-9'>
        <button
          type='button'
          aria-label='GoFundMe home'
          onClick={() => go('/')}
          className='mb-7 self-start @3xl:mb-0'
        >
          <GoFundMeLogo className='h-[34px]' />
        </button>
        <div className='@3xl:my-auto'>
          <h1 className={cn(css.display, 'text-[32px] leading-[36px] @3xl:text-[44px] @3xl:leading-[48px]')}>
            {title}
          </h1>
          <p className='mt-3 max-w-[380px] text-[#6f6f6f]'>{text}</p>
        </div>
      </div>
      <form
        className='flex flex-1 flex-col rounded-t-[32px] bg-white @3xl:rounded-l-[40px] @3xl:rounded-tr-none'
        onSubmit={(event) => {
          event.preventDefault();
          next();
        }}
      >
        <div className='mx-auto w-full max-w-[640px] flex-1 px-5 py-8 @3xl:flex @3xl:flex-col @3xl:justify-center @3xl:px-10'>
          {step === 'where' && <Where draft={draft} />}
          {step === 'who' && <Who draft={draft} />}
          {step === 'goal' && <Goal draft={draft} />}
          {step === 'cover' && <CoverStep draft={draft} />}
          {step === 'story' && <Story draft={draft} />}
          {step === 'review' && (
            <Review draft={draft} names={names} organizer={organizer} setOrganizer={setOrganizer} />
          )}
        </div>
        <div className='sticky bottom-0 bg-white'>
          {shown && (
            <div className='mx-auto max-w-[640px] px-5 pb-4 @3xl:px-10'>
              <Problem>{shown}</Problem>
            </div>
          )}
          <span className='block h-1.5 bg-[#ececec]'>
            <span
              className='block h-full bg-[#4a9d44] transition-[width]'
              style={{ width: `${((index + 1) / STEPS.length) * 100}%` }}
            />
          </span>
          <div className='flex items-center justify-between px-5 py-4 @3xl:px-10'>
            <button
              type='button'
              aria-label='Back'
              onClick={() => move(-1)}
              className='grid size-12 place-items-center rounded-full shadow-[inset_0_0_0_1px_#b7b7b6] hover:bg-[#f5f5f5]'
            >
              <Icon name='arrow-left' size={18} />
            </button>
            {saved && (
              <TextButton
                className='text-[14px] text-[#6f6f6f]'
                onClick={() => {
                  dropDraft();
                  go('/start');
                }}
              >
                Discard
              </TextButton>
            )}
            <Button type='submit'>
              {step === 'review' ? (me ? 'Launch fundraiser' : 'Sign in to launch') : 'Continue'}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}

const Heading = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <h2 className='mb-3 text-[20px] leading-7 font-bold'>{children}</h2>
);

function Where({ draft }: { draft: Draft }): React.JSX.Element {
  const countries = COUNTRIES.includes(draft.country) ? COUNTRIES : [draft.country, ...COUNTRIES];
  return (
    <>
      <Heading>Where will the funds go?</Heading>
      <p className='mb-4 text-[15px] leading-[22px] text-[#6f6f6f]'>
        Choose the location where you plan to withdraw your funds.
      </p>
      <div className='grid grid-cols-2 gap-3'>
        <Field label='Country'>
          <select
            value={draft.country}
            onChange={(event) => editDraft({ country: event.target.value })}
            className='h-7 w-full bg-transparent outline-none'
          >
            {countries.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </Field>
        <Field
          label={draft.country === 'United States' ? 'ZIP code' : 'Postal code'}
          value={draft.zip}
          autoComplete='off'
          maxLength={10}
          onChange={(event) => editDraft({ zip: event.target.value })}
        />
      </div>
      <div className='mt-9'>
        <Heading>What best describes why you’re fundraising?</Heading>
        <div className='flex flex-wrap gap-2' role='radiogroup' aria-label='Category'>
          {CATEGORIES.map(({ id, name }) => (
            <button
              key={id}
              type='button'
              role='radio'
              aria-checked={draft.category === id}
              onClick={() => editDraft({ category: id })}
              className={cn(
                'h-10 rounded-full px-4 text-[15px]',
                draft.category === id
                  ? 'bg-[#eefbdd] font-bold shadow-[inset_0_0_0_2px_#274a34]'
                  : 'shadow-[inset_0_0_0_1px_#b7b7b6] hover:bg-[#f5f5f5]'
              )}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

const WHO: { id: Beneficiary; icon: LargeIcon; title: string; text: string }[] = [
  {
    id: 'self',
    icon: 'volunteer',
    title: 'Yourself',
    text: 'Funds are delivered to your bank account for your own use'
  },
  {
    id: 'other',
    icon: 'handshake',
    title: 'Someone else',
    text: 'You receive the funds and pass them on'
  },
  { id: 'charity', icon: 'nonprofit', title: 'Charity', text: 'Funds go to a nonprofit you name' }
];

function Who({ draft }: { draft: Draft }): React.JSX.Element {
  return (
    <>
      <div role='radiogroup' aria-label='Who are you fundraising for?' className='space-y-3'>
        {WHO.map(({ id, icon, title, text }) => (
          <button
            key={id}
            type='button'
            role='radio'
            aria-checked={draft.beneficiary === id}
            onClick={() => editDraft({ beneficiary: id })}
            className={cn(
              'flex w-full items-center gap-5 rounded-2xl p-5 text-left',
              draft.beneficiary === id
                ? 'bg-[#eefbdd] shadow-[inset_0_0_0_2px_#274a34]'
                : 'bg-[#fafafa] hover:bg-[#f2f2f2]'
            )}
          >
            <Drawing name={icon} size={52} className='shrink-0 text-[#274a34]' />
            <span>
              <b className='block text-[18px]'>{title}</b>
              <span className='text-[15px] leading-[22px] text-[#6f6f6f]'>{text}</span>
            </span>
          </button>
        ))}
      </div>
      {draft.beneficiary && draft.beneficiary !== 'self' && (
        <Field
          className='mt-5'
          label={draft.beneficiary === 'charity' ? 'Name of the charity' : 'Their full name'}
          value={draft.beneficiaryName}
          autoComplete='off'
          maxLength={80}
          autoFocus
          onChange={(event) => editDraft({ beneficiaryName: event.target.value })}
        />
      )}
    </>
  );
}

function Goal({ draft }: { draft: Draft }): React.JSX.Element {
  const cents = goalCents(draft);
  return (
    <>
      <Heading>How much would you like to raise?</Heading>
      <label className='flex h-[92px] items-center rounded-xl border border-[#b7b7b6] px-5 focus-within:border-[#274a34] focus-within:shadow-[0_0_0_1px_#274a34]'>
        <span className='text-[28px] font-bold'>$</span>
        <input
          value={draft.goal}
          inputMode='numeric'
          autoComplete='off'
          autoFocus
          aria-label='Your goal in dollars'
          onChange={(event) => {
            const digits = event.target.value.replace(/\D/g, '').slice(0, 9);
            editDraft({ goal: digits ? Number(digits).toLocaleString('en-US') : '' });
          }}
          className='min-w-0 flex-1 bg-transparent text-right text-[44px] font-bold tracking-[-.03em] outline-none'
        />
        <span className='ml-3 pt-4 text-[14px] font-bold'>USD</span>
      </label>
      <div className='mt-3 flex flex-wrap gap-2'>
        {[1500, 5000, 12000, 25000].map((value) => (
          <Button
            key={value}
            size='s'
            tone='white'
            onClick={() => editDraft({ goal: value.toLocaleString('en-US') })}
          >
            ${value.toLocaleString('en-US')}
          </Button>
        ))}
      </div>
      <p className='mt-6 text-[15px] leading-[22px] text-[#6f6f6f]'>
        Keep in mind that 2.9% + $0.30 of every donation goes to payment processing.
        {cents >= 100_00 &&
          ` If you reach ${dollars(cents)} with donations of $50, you receive about ${dollars(Math.round((cents * (50 - 1.75)) / 50 / 100) * 100)}.`}
      </p>
    </>
  );
}

function CoverStep({ draft }: { draft: Draft }): React.JSX.Element {
  const [what, setWhat] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const upload = (): void =>
    void pickPictures('Choose a cover photo').then(([item]) => {
      if (item) editDraft({ cover: item });
    });
  const draw = (): void => {
    setBusy(true);
    setProblem(null);
    void drawCover(what || draft.title || (categoryOf(draft.category ?? '')?.name ?? 'a small community'))
      .then((svg) => {
        if (!svg)
          return setProblem('Nothing could be drawn right now. Check your Claude key, or add a photo.');
        editDraft({
          cover: {
            id: newId('media'),
            kind: 'svg',
            url: svgDataUrl(svg),
            alt: what || draft.title,
            provenance: 'simulated'
          }
        });
      })
      .finally(() => setBusy(false));
  };
  return (
    <>
      {draft.cover ? (
        <div>
          <Media item={draft.cover} className='aspect-[16/10] w-full rounded-3xl object-cover' />
          <div className='mt-3 flex gap-2'>
            <Button size='s' tone='white' onClick={upload}>
              Change photo
            </Button>
            <Button size='s' tone='white' onClick={() => editDraft({ cover: null })}>
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <button
          type='button'
          onClick={upload}
          className='grid aspect-[16/10] w-full place-items-center rounded-3xl border-2 border-dashed border-[#b7b7b6] bg-[#fafafa] hover:bg-[#f5f5f5]'
        >
          <span className='text-center'>
            <Icon name='photo' size={36} className='mx-auto text-[#274a34]' />
            <b className='mt-3 block'>Add a photo</b>
            <span className='text-[14px] text-[#6f6f6f]'>From your phone or computer</span>
          </span>
        </button>
      )}
      <div className='mt-6 rounded-2xl bg-[#f5f5f5] p-4'>
        <b className='flex items-center gap-2'>
          <Sparkles size={18} /> No photo? Have one drawn
        </b>
        <div className='mt-3 flex gap-2'>
          <input
            value={what}
            maxLength={300}
            aria-label='What the picture shows'
            placeholder='What should it show?'
            onChange={(event) => setWhat(event.target.value)}
            className='h-11 min-w-0 flex-1 rounded-xl border border-[#b7b7b6] bg-white px-3 outline-none focus:border-[#274a34]'
          />
          <Button className='!min-h-11' busy={busy} onClick={draw}>
            Draw
          </Button>
        </div>
        {problem && <p className='mt-2 text-[14px] leading-5 text-[#b01509]'>{problem}</p>}
      </div>
    </>
  );
}

function Story({ draft }: { draft: Draft }): React.JSX.Element {
  const [busy, setBusy] = useState(false);
  const [before, setBefore] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const enhance = (): void => {
    setBusy(true);
    setProblem(null);
    improve(draft)
      .then((text) => {
        if (!text.trim()) return;
        setBefore(draft.story);
        editDraft({ story: text.trim() });
      })
      .catch((error: unknown) => {
        if (!(error instanceof BrainError)) throw error;
        setProblem(error.message);
      })
      .finally(() => setBusy(false));
  };
  return (
    <>
      <Field
        label='Give your fundraiser a title'
        value={draft.title}
        maxLength={MAX_TITLE}
        autoComplete='off'
        placeholder='Help me…'
        hint={`${MAX_TITLE - draft.title.length} characters left`}
        onChange={(event) => editDraft({ title: event.target.value })}
      />
      <Field label='Tell your story' className='mt-4'>
        <textarea
          value={draft.story}
          rows={11}
          maxLength={8000}
          aria-label='Tell your story'
          placeholder={'Hi, my name is… and I’m fundraising for…'}
          onChange={(event) => editDraft({ story: event.target.value })}
          className='block w-full resize-none bg-transparent pt-1 leading-6 outline-none'
        />
      </Field>
      <div className='mt-3 flex flex-wrap items-center gap-3'>
        <Button size='s' tone='white' busy={busy} disabled={draft.story.trim().length < 20} onClick={enhance}>
          <Sparkles size={16} /> Enhance
        </Button>
        {before !== null && (
          <TextButton
            className='text-[14px]'
            onClick={() => {
              editDraft({ story: before });
              setBefore(null);
            }}
          >
            Undo
          </TextButton>
        )}
        <span className='text-[13px] leading-[18px] text-[#6f6f6f]'>
          Write a few notes first. Nothing is added that you did not say.
        </span>
      </div>
      {problem && <p className='mt-2 text-[14px] leading-5 text-[#b01509]'>{problem}</p>}
    </>
  );
}

function Review({
  draft,
  names,
  organizer,
  setOrganizer
}: {
  draft: Draft;
  names: string[];
  organizer: string;
  setOrganizer: (name: string) => void;
}): React.JSX.Element {
  const { go } = useSite();
  const player = usePlayer();
  const rows: [string, string, Step][] = [
    ['Title', draft.title, 'story'],
    ['Goal', dollars(goalCents(draft)), 'goal'],
    [
      'For',
      draft.beneficiary === 'self' ? (player ? playerName() : 'Yourself') : draft.beneficiaryName,
      'who'
    ],
    ['Category', categoryOf(draft.category ?? '')?.name ?? '', 'where']
  ];
  return (
    <>
      <Cover
        item={draft.cover}
        category={draft.category ?? 'community'}
        className='aspect-[16/9] w-full rounded-3xl'
      />
      <dl className='mt-5 divide-y divide-[#e8e8e8]'>
        {rows.map(([label, value, step]) => (
          <div key={label} className='flex items-center gap-4 py-3'>
            <dt className='w-20 shrink-0 text-[14px] text-[#6f6f6f]'>{label}</dt>
            <dd className='min-w-0 flex-1 font-bold break-words'>{value}</dd>
            <TextButton className='text-[14px]' onClick={() => go(`/create?step=${step}`)}>
              Edit
            </TextButton>
          </div>
        ))}
      </dl>
      <div className='mt-3 rounded-2xl bg-[#f5f5f5] p-4'>
        <p className='line-clamp-6 text-[15px] leading-[22px] whitespace-pre-line'>{draft.story}</p>
        <TextButton className='mt-2 text-[14px]' onClick={() => go('/create?step=story')}>
          Edit story
        </TextButton>
      </div>
      {names.length > 1 && (
        <Field label='Organizer' className='mt-4'>
          <select
            value={organizer}
            onChange={(event) => setOrganizer(event.target.value)}
            className='h-7 w-full bg-transparent outline-none'
          >
            {names.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </Field>
      )}
      <Notice tone='lime' className='mt-5'>
        By launching, you confirm that everything is true and that the money goes to what your page says. Our
        Trust & Safety team checks fundraisers that people report.
      </Notice>
    </>
  );
}
