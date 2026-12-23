import { useEffect, useState } from 'react';
import cn from 'clsx';
import {
  BadgeCheck,
  BookOpen,
  Check,
  ChevronRight,
  Menu as MenuIcon,
  Search,
  ShieldCheck,
  Star,
  X
} from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { companies as companyState } from '@/world/company';
import { getActor } from '@/world/actors';
import { usd } from '@/world/money';
import { Avatar } from '@/ui/avatar';
import { RelativeTime } from '@/ui/format';
import { SimMark } from '@/ui/sim-mark';
import { brainAvailable, BrainError } from '@/brain';
import { homeOf } from '../../engine/cast';
import { openMarket } from '../../engine/counsel';
import { acceptProposal, closeJob, postJob } from '../../engine/jobs';
import { portalLink } from '../../engine/portal';
import { law, saidNo } from '../../engine/state';
import { UpcounselLogo } from '../marks';
import { routeOf, visit } from '../route';
import styles from '../law.module.css';
import type { SurfaceProps } from '@/contracts/module';
import type { Lawyer, Review } from '../../engine/state';
import type { ReactNode } from 'react';

type Go = SurfaceProps['navigate'];

/** What people look for, and which words in a lawyer's own description of their work answer it. */
const SERVICES: [name: string, words: RegExp][] = [
  ['Business', /business|commercial|corporate|contract/i],
  ['Contracts', /contract|commercial/i],
  ['Copyrights', /copyright|intellectual|ip\b|media/i],
  ['Employment', /employ|labou?r|wage/i],
  ['Consumer', /consumer|small claim/i],
  ['Litigation', /litigat|dispute|trial|claim/i],
  ['Intellectual Property', /intellectual|patent|trade ?mark|copyright|ip\b/i],
  ['Internet', /tech|internet|privacy|data|software/i],
  ['Investments', /invest|venture|securit|fund/i],
  ['Mergers', /merger|acquisition|takeover|m&a/i],
  ['Patents', /patent|intellectual/i],
  ['Regulatory', /regulat|government|compliance|authorit/i],
  ['Securities', /securit|invest/i],
  ['Startup', /start.?up|formation|incorporat|venture|corporate/i],
  ['Trademarks', /trade ?mark|intellectual/i]
];

const GREEN =
  'rounded-[3px] border border-[#00c76b] bg-[#00c76b] font-semibold text-white hover:bg-[#00b05f]';
const BLUE =
  'block w-full rounded-[3px] border border-[#009ddc] bg-[#009ddc] px-3 py-2.5 text-center text-[13px] font-semibold text-white hover:bg-[#008bc4] disabled:opacity-60 @4xl:w-[110px]';
const GREY =
  'block w-full rounded-[3px] border border-[#75808f] bg-[#75808f] px-3 py-2.5 text-center text-[13px] font-semibold text-white hover:bg-[#656f7d] @4xl:w-[110px]';

const average = (reviews: Review[]): number =>
  reviews.length ? reviews.reduce((sum, { stars }) => sum + stars, 0) / reviews.length : 0;

const Stars = ({ value, size = 19 }: { value: number; size?: number }): React.JSX.Element => (
  <span className='inline-flex gap-[3px]' role='img' aria-label={`${value.toFixed(1)} of 5 stars`}>
    {[1, 2, 3, 4, 5].map((n) => (
      <Star
        key={n}
        style={{ width: size, height: size }}
        className={value >= n - 0.25 ? 'fill-[#ffdc0f] text-[#ffdc0f]' : 'fill-[#d8dfe6] text-[#d8dfe6]'}
      />
    ))}
  </span>
);

export default function UpCounsel({ path, navigate }: SurfaceProps): React.JSX.Element {
  const { parts, query } = routeOf(path);
  const [page, id] = parts;
  const [problem, setProblem] = useState('');
  const [round, setRound] = useState(0);
  useEffect(() => {
    openMarket()
      .then(() => setProblem(''))
      .catch((error) =>
        setProblem(error instanceof BrainError ? error.message : 'The list of attorneys could not be loaded.')
      );
  }, [round]);
  const lawyers = law.use((s) => s.lawyers);
  return (
    <div
      className={cn(
        styles.arial,
        'light flex h-full flex-col overflow-y-auto bg-white text-[15px] text-[#545e6b]'
      )}
    >
      <Head navigate={navigate} />
      <div className='flex-1'>
        {page === 'profile' && lawyers[id] ? (
          <Profile lawyer={lawyers[id]} navigate={navigate} />
        ) : page === 'jobs' && id === 'new' ? (
          <PostJob
            lawyer={lawyers[query.get('lawyer') ?? '']}
            field={query.get('field')}
            navigate={navigate}
          />
        ) : page === 'jobs' ? (
          <Jobs id={id} navigate={navigate} />
        ) : page === 'how-it-works' ? (
          <HowItWorks navigate={navigate} />
        ) : (
          <Directory
            lawyers={Object.values(lawyers)}
            wanted={query.get('service')}
            words={query.get('q') ?? ''}
            problem={problem}
            retry={() => setRound(round + 1)}
            navigate={navigate}
          />
        )}
      </div>
      <footer className='mt-12 shrink-0 bg-[#545e6b] px-4 py-8 text-center text-[13px] text-white'>
        <SimMark provenance='simulated' verbose />{' '}
        <span className='mt-2 block'>Every attorney on this page is invented.</span>
      </footer>
    </div>
  );
}

function Head({ navigate }: { navigate: Go }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState<string | null>(null);
  const jobs = Object.keys(law.use((s) => s.jobs)).length;
  const links: [string, string][] = [
    ['How It Works', '/how-it-works'],
    ['Our Lawyers', '/lawyers'],
    ...(jobs ? [['My Jobs', '/jobs'] as [string, string]] : [])
  ];
  const go = (to: string): void => {
    setOpen(false);
    navigate(to);
  };
  return (
    <header className='sticky top-0 z-10 shrink-0 border-b border-[#e3e8ed] bg-white shadow-[0_1px_2px_rgba(0,0,0,.08)]'>
      <div className='flex h-[53px] items-center justify-between px-[15px] @4xl:h-[65px] @4xl:pr-[65px] @4xl:pl-[50px]'>
        <button aria-label='UpCounsel home' onClick={() => go('/lawyers')}>
          <UpcounselLogo className='h-[27px] text-[#009ddc] @4xl:h-[34px]' />
        </button>
        <nav className='hidden items-center gap-[30px] font-semibold @4xl:flex'>
          {links.map(([name, to]) => (
            <button key={to} className='hover:text-[#009ddc]' onClick={() => go(to)}>
              {name}
            </button>
          ))}
          <button aria-label='Search attorneys' onClick={() => setWords(words === null ? '' : null)}>
            <Search className='size-4' strokeWidth={2.5} />
          </button>
          <button
            className={cn(GREEN, 'h-10 px-[19px] text-[14px] tracking-[1px] uppercase')}
            onClick={() => go('/jobs/new')}
          >
            Post a Job
          </button>
        </nav>
        <button
          className='p-2 @4xl:hidden'
          aria-label='Menu'
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? <X className='size-6 text-[#a4adb8]' /> : <MenuIcon className='size-6 text-[#a4adb8]' />}
        </button>
      </div>
      {open && (
        <nav className='border-t border-[#e3e8ed] px-[15px] pb-4 font-semibold @4xl:hidden'>
          {links.map(([name, to]) => (
            <button key={to} className='block w-full py-3 text-left' onClick={() => go(to)}>
              {name}
            </button>
          ))}
          <button
            className={cn(GREEN, 'mt-2 w-full py-2.5 text-[14px] tracking-[1px] uppercase')}
            onClick={() => go('/jobs/new')}
          >
            Post a Job
          </button>
        </nav>
      )}
      {words !== null && (
        <form
          className='flex justify-end gap-2 border-t border-[#e3e8ed] px-[50px] py-3'
          onSubmit={(event) => {
            event.preventDefault();
            go(`/lawyers?q=${encodeURIComponent(words)}`);
          }}
        >
          <input
            autoFocus
            aria-label='Name or field of law'
            placeholder='Name or field of law'
            className={cn(FIELD, 'w-80')}
            value={words}
            onChange={({ target }) => setWords(target.value)}
          />
          <button className='rounded-[3px] bg-[#009ddc] px-4 font-semibold text-white'>Search</button>
        </form>
      )}
    </header>
  );
}

const FIELD =
  'h-10 rounded-[3px] border border-[#c9d1da] bg-white px-3 text-[15px] outline-none focus:border-[#009ddc]';

function Directory({
  lawyers,
  wanted,
  words,
  problem,
  retry,
  navigate
}: {
  lawyers: Lawyer[];
  wanted: string | null;
  words: string;
  problem: string;
  retry: () => void;
  navigate: Go;
}): React.JSX.Element {
  const home = homeOf();
  const place = law.use((s) => ({ of: s.marketOf })).of;
  const test = SERVICES.find(([name]) => name === wanted)?.[1];
  const list = lawyers.filter(
    (l) =>
      (!test || test.test(l.practice.join(' '))) &&
      words
        .toLowerCase()
        .split(/\s+/)
        .every((w) => `${l.name} ${l.practice.join(' ')} ${l.profile}`.toLowerCase().includes(w))
  );
  const reviews = lawyers.flatMap((l) => l.reviews);
  return (
    <>
      <div className='bg-[#009ddc] px-4 py-[25px] text-center text-white'>
        <h1 className='mx-auto max-w-[330px] text-[30px] leading-[33px] font-semibold @3xl:max-w-none'>
          {home.city} Attorneys &amp; Lawyers
        </h1>
        <button
          className={cn(GREEN, 'mt-5 px-[25px] py-2 text-[16px] @3xl:text-[20px]')}
          onClick={() => navigate('/jobs/new')}
        >
          Post a Job &amp; Get Free Proposals
        </button>
      </div>
      <p className='mx-auto flex max-w-[930px] items-center gap-1.5 px-[18px] pt-[33px] text-[13px] @4xl:px-1'>
        <button className='text-[#009ddc]' onClick={() => navigate('/lawyers')}>
          Our Lawyers
        </button>
        <ChevronRight className='size-3.5' strokeWidth={3} /> {home.region || home.country}
        <ChevronRight className='size-3.5' strokeWidth={3} /> {home.city} Attorneys
      </p>
      <h2 className='mx-auto max-w-[760px] px-4 pt-14 pb-12 text-center text-[35px] leading-[38px] font-semibold @4xl:pt-[80px] @4xl:pb-[100px]'>
        Popular Legal Services Covered by our {home.city} Attorneys
      </h2>
      <ul className='mx-auto grid max-w-[1140px] gap-x-[30px] px-[15px] @2xl:grid-cols-2 @4xl:grid-cols-4 @7xl:px-0'>
        {SERVICES.map(([name]) => (
          <li key={name} className='-mb-px border-y border-[#d8dfe6]'>
            <button
              className={cn(
                'w-full py-[10px] text-left text-[#009ddc] hover:underline',
                wanted === name && 'font-bold'
              )}
              onClick={() =>
                navigate(wanted === name ? '/lawyers' : `/lawyers?service=${encodeURIComponent(name)}`)
              }
            >
              {name}
            </button>
          </li>
        ))}
      </ul>
      <div className='mx-auto mt-[50px] flex max-w-[1140px] flex-col gap-[25px] px-[15px] @5xl:flex-row @7xl:px-0'>
        <div className='min-w-0 flex-1 space-y-5'>
          {!place && !problem && (
            <p className='rounded-[3px] bg-[#f2f4f6] p-8 text-center'>Loading attorneys in {home.city}...</p>
          )}
          {!place && problem && (
            <div className='rounded-[3px] bg-[#f2f4f6] p-8 text-center'>
              <p className='mb-4'>{problem}</p>
              <button className={cn(BLUE, 'mx-auto w-auto!')} onClick={retry}>
                Try again
              </button>
            </div>
          )}
          {list.map((lawyer) => (
            <Card key={lawyer.id} lawyer={lawyer} navigate={navigate} />
          ))}
          {place && !list.length && (
            <p className='rounded-[3px] bg-[#f2f4f6] p-8 text-center'>
              No attorney in {home.city} matches {words ? `"${words}"` : (wanted ?? 'this')}. Post a job:
              attorneys who do it anyway will answer.
            </p>
          )}
        </div>
        <aside className='w-full space-y-5 @5xl:w-[260px]'>
          {reviews.length > 0 && (
            <div className='rounded-[3px] bg-[#f2f4f6] p-5 text-center'>
              <h3 className='text-[16px] font-semibold'>{home.city} Lawyers</h3>
              <p className='mt-3 flex items-center justify-center gap-2 text-[16px] font-semibold'>
                {average(reviews).toFixed(1)} <Stars value={average(reviews)} size={20} />
              </p>
              <p className='text-[11px] text-[#75808f]'>
                Based on {reviews.length === 1 ? 'one review' : `${reviews.length} reviews`}
              </p>
            </div>
          )}
          <p className='flex items-center gap-4 rounded-[3px] bg-[#f2f4f6] p-3 text-[13px]'>
            <ShieldCheck className='size-8 shrink-0 fill-[#009ddc] text-white' /> UpCounsel is a secure
            service for your business legal needs
          </p>
        </aside>
      </div>
    </>
  );
}

function Face({ lawyer, size }: { lawyer: Lawyer; size: number }): React.JSX.Element {
  return <Avatar name={lawyer.name} src={getActor(lawyer.id)?.avatarUrl} size={size} />;
}

function Facts({ lawyer }: { lawyer: Lawyer }): React.JSX.Element {
  const year = new Date(useNow(3_600_000)).getFullYear();
  return (
    <p className='mt-4 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-[12px] @4xl:justify-start'>
      <span>
        <b>{Math.max(1, year - lawyer.admitted)}</b> yrs experience
      </span>
      <span className='h-5 w-0.5 bg-[#d8dfe6]' />
      <span>
        <b>{usd(lawyer.hourlyCents).replace(/\.00$/, '')}</b> per hour
      </span>
      <span className='h-5 w-0.5 bg-[#d8dfe6]' />
      <span>Licensed in {homeOf().countryCode === 'US' ? homeOf().region : homeOf().country}</span>
      <span className='hidden h-5 w-0.5 bg-[#d8dfe6] @md:block' />
      <span className='flex items-center gap-1 text-[13px] text-[#a4adb8]'>
        <Check className='size-3.5 text-[#00c76b]' strokeWidth={5} /> verified
      </span>
    </p>
  );
}

const Quote = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <div className='mt-3.5 flex gap-2.5 text-left text-[13px] leading-[18.5px] text-[#777]'>
    <svg viewBox='0 0 24 24' aria-hidden className='size-6 shrink-0'>
      <circle cx='12' cy='12' r='11' fill='#fff' stroke='#009ddc' strokeWidth='1.6' />
      <path
        fill='#009ddc'
        d='M12 5a4 4 0 0 1 4 4.200c0 2-.8 3.500-1.700 4.300v1.300l4.200 2a9.500 9.500 0 0 1-13 0l4.200-2v-1.300C8.800 12.700 8 11.200 8 9.200A4 4 0 0 1 12 5z'
      />
    </svg>
    <span className='min-w-0'>&quot;{children}&quot;</span>
  </div>
);

function Card({ lawyer, navigate }: { lawyer: Lawyer; navigate: Go }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const { reviews, profile } = lawyer;
  const long = profile.length > 240 && !open;
  return (
    <article className='flex flex-col items-center gap-4 rounded-[3px] bg-[#f2f4f6] p-5 @4xl:flex-row @4xl:items-start'>
      <Face lawyer={lawyer} size={135} />
      <div className='min-w-0 flex-1 text-center @4xl:pr-6 @4xl:text-left'>
        <button
          className='text-[23px] leading-[25px] font-semibold text-[#009ddc] hover:underline'
          onClick={() => navigate(`/profile/${lawyer.id}`)}
        >
          {lawyer.name}
        </button>
        <p className='mt-1.5 flex items-center justify-center gap-2.5 text-[12px] font-semibold text-[#777] @4xl:justify-start'>
          {reviews.length ? (
            <>
              <Stars value={average(reviews)} /> {reviews.length}{' '}
              {reviews.length === 1 ? 'review' : 'reviews'}
            </>
          ) : (
            'No reviews yet'
          )}
        </p>
        <p className='mt-1.5 text-[13px] leading-[18.6px] text-[#777]'>
          {long ? `${profile.slice(0, 210)}... ` : profile}
          {long && (
            <button className='font-semibold text-[#545e6b]' onClick={() => setOpen(true)}>
              read more
            </button>
          )}
        </p>
        <Facts lawyer={lawyer} />
        {reviews[0] && <Quote>{reviews[0].text}</Quote>}
      </div>
      <div className='w-full shrink-0 space-y-2.5 @4xl:w-auto'>
        <button className={BLUE} onClick={() => navigate(`/jobs/new?lawyer=${lawyer.id}`)}>
          Get Proposal
        </button>
        <button className={GREY} onClick={() => navigate(`/profile/${lawyer.id}`)}>
          View Profile
        </button>
      </div>
    </article>
  );
}

function Profile({ lawyer, navigate }: { lawyer: Lawyer; navigate: Go }): React.JSX.Element {
  const firm = law.use((s) => s.firms)[lawyer.firmId];
  const email = getActor(lawyer.id)?.handles.email;
  return (
    <main className='mx-auto max-w-[930px] px-4 pt-10'>
      <div className='flex flex-col items-center gap-6 text-center @3xl:flex-row @3xl:items-start @3xl:text-left'>
        <Face lawyer={lawyer} size={160} />
        <div className='min-w-0 flex-1'>
          <h1 className='text-[30px] leading-9 font-semibold'>{lawyer.name}</h1>
          <p className='mt-1'>
            {lawyer.title}, {firm?.name}
          </p>
          {lawyer.reviews.length > 0 && (
            <p className='mt-2 flex items-center justify-center gap-2 text-[13px] font-semibold text-[#777] @3xl:justify-start'>
              <Stars value={average(lawyer.reviews)} /> {lawyer.reviews.length}{' '}
              {lawyer.reviews.length === 1 ? 'review' : 'reviews'}
            </p>
          )}
          <Facts lawyer={lawyer} />
        </div>
        <button
          className={cn(BLUE, '@4xl:w-[150px]!')}
          onClick={() => navigate(`/jobs/new?lawyer=${lawyer.id}`)}
        >
          Get Proposal
        </button>
      </div>
      {(
        [
          ['About', <p key='about'>{lawyer.profile}</p>],
          ['Practice Areas', <p key='practice'>{lawyer.practice.join(', ')}</p>],
          [
            'Firm',
            firm && (
              <div key='firm'>
                <p>{firm.about}</p>
                <p className='mt-2'>
                  {firm.address}, {firm.city}. Founded {firm.founded},{' '}
                  {firm.size === 1 ? 'one attorney' : `${firm.size} attorneys`}.
                </p>
              </div>
            )
          ],
          [
            'License and Contact',
            <p key='contact'>
              Admitted {lawyer.admitted}, bar number {lawyer.licence}
              <br />
              {email && (
                <button
                  className='text-[#009ddc] underline'
                  onClick={() =>
                    visit(`https://mail.google.com/mail/?view=cm&to=${encodeURIComponent(email)}`)
                  }
                >
                  {email}
                </button>
              )}
            </p>
          ]
        ] as const
      ).map(([title, content]) => (
        <section key={title} className='mt-8 border-t border-[#d8dfe6] pt-5'>
          <h2 className='mb-2 flex items-center gap-2 text-[18px] font-semibold'>
            {title === 'License and Contact' ? (
              <BadgeCheck className='size-5 text-[#00c76b]' />
            ) : title === 'Practice Areas' ? (
              <BookOpen className='size-5 text-[#009ddc]' />
            ) : null}
            {title}
          </h2>
          <div className='leading-[22px] text-[#777]'>{content}</div>
        </section>
      ))}
      <section className='mt-8 border-t border-[#d8dfe6] pt-5'>
        <h2 className='mb-2 text-[18px] font-semibold'>Reviews</h2>
        {lawyer.reviews.map(({ text, stars }) => (
          <div key={text} className='mb-5'>
            <Stars value={stars} size={15} />
            <Quote>{text}</Quote>
          </div>
        ))}
        {!lawyer.reviews.length && <p className='text-[#777]'>Nobody has reviewed {lawyer.name} yet.</p>}
      </section>
    </main>
  );
}

function PostJob({
  lawyer,
  field,
  navigate
}: {
  lawyer?: Lawyer;
  field: string | null;
  navigate: Go;
}): React.JSX.Element {
  // The one that is still being fought comes first, not the one that was decided last month.
  const cases = Object.values(law.use((s) => s.cases))
    .filter(({ stage }) => stage !== 'closed')
    .sort((a, b) => Number(!!a.judgment) - Number(!!b.judgment) || b.openedAt - a.openedAt);
  const firms = Object.values(companyState.use((s) => s.items));
  const [about, setAbout] = useState('');
  const [service, setService] = useState(field ?? 'Litigation');
  const [caseId, setCaseId] = useState(cases[0]?.id ?? '');
  const [companyId, setCompanyId] = useState(cases[0]?.companyId ?? '');
  const ready = about.trim().length >= 20;
  return (
    <form
      className='mx-auto max-w-[640px] space-y-5 px-4 pt-10'
      onSubmit={(event) => {
        event.preventDefault();
        const job = postJob({
          about: about.trim(),
          field: service,
          ...(caseId && { caseId }),
          ...(companyId && { companyId }),
          ...(lawyer && { lawyerId: lawyer.id })
        });
        navigate(`/jobs/${job.id}`, { replace: true });
      }}
    >
      <h1 className='text-[30px] leading-9 font-semibold'>
        {lawyer ? `Ask ${lawyer.name} for a proposal` : 'Post a Job'}
      </h1>
      <p className='text-[#777]'>
        {lawyer
          ? `Only ${lawyer.name} reads this.`
          : 'Attorneys who want the work send you a proposal, usually within hours. It is free and binds you to nothing.'}
      </p>
      <label className='block font-semibold'>
        What do you need help with?
        <textarea
          rows={7}
          className='mt-1.5 w-full rounded-[3px] border border-[#c9d1da] p-3 font-normal outline-none focus:border-[#009ddc]'
          placeholder='What happened, what you want, and by when'
          value={about}
          onChange={({ target }) => setAbout(target.value)}
        />
      </label>
      <label className='block font-semibold'>
        Legal service
        <select
          className={cn(FIELD, 'mt-1.5 block w-full font-normal')}
          value={service}
          onChange={({ target }) => setService(target.value)}
        >
          {SERVICES.map(([name]) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      {cases.length > 0 && (
        <label className='block font-semibold'>
          Case
          <select
            className={cn(FIELD, 'mt-1.5 block w-full font-normal')}
            value={caseId}
            onChange={({ target }) => setCaseId(target.value)}
          >
            {cases.map(({ id, title }) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
            <option value=''>None of these</option>
          </select>
        </label>
      )}
      {firms.length > 0 && (
        <label className='block font-semibold'>
          Client
          <select
            className={cn(FIELD, 'mt-1.5 block w-full font-normal')}
            value={companyId}
            onChange={({ target }) => setCompanyId(target.value)}
          >
            <option value=''>Me personally</option>
            {firms.map(({ id, legalName }) => (
              <option key={id} value={id}>
                {legalName}
              </option>
            ))}
          </select>
        </label>
      )}
      <button className={cn(GREEN, 'px-6 py-2.5 text-[16px] disabled:opacity-50')} disabled={!ready}>
        {lawyer ? 'Send' : 'Post a Job'}
      </button>
      {!ready && about.trim() && (
        <p className='text-[13px] text-[#777]'>Say a little more, so that attorneys can answer.</p>
      )}
    </form>
  );
}

function Jobs({ id, navigate }: { id?: string; navigate: Go }): React.JSX.Element {
  const { jobs, lawyers } = law.use((s) => ({ jobs: s.jobs, lawyers: s.lawyers }));
  const job = id ? jobs[id] : undefined;
  if (!job)
    return (
      <main className='mx-auto max-w-[930px] px-4 pt-10'>
        <h1 className='mb-6 text-[30px] leading-9 font-semibold'>My Jobs</h1>
        {Object.values(jobs)
          .sort((a, b) => b.at - a.at)
          .map((j) => ({ ...j, offers: j.proposals.filter((p) => !saidNo(p)).length }))
          .map((j) => (
            <button
              key={j.id}
              className='mb-4 block w-full rounded-[3px] bg-[#f2f4f6] p-5 text-left hover:bg-[#e9edf0]'
              onClick={() => navigate(`/jobs/${j.id}`)}
            >
              <span className='line-clamp-2'>{j.about}</span>
              <span className='mt-2 block text-[13px] text-[#777]'>
                {j.field}, <RelativeTime at={j.at} />, {j.offers} {j.offers === 1 ? 'proposal' : 'proposals'}
                {j.closedAt ? ', closed' : ''}
              </span>
            </button>
          ))}
        {!Object.keys(jobs).length && <p>You have not posted a job yet.</p>}
      </main>
    );
  const offers = job.proposals.filter((p) => !saidNo(p));
  return (
    <main className='mx-auto max-w-[930px] px-4 pt-10'>
      <h1 className='mb-2 text-[24px] leading-8 font-semibold'>{job.field}</h1>
      <p className='leading-[22px] whitespace-pre-wrap text-[#777]'>{job.about}</p>
      <p className='mt-2 text-[13px] text-[#a4adb8]'>
        Posted <RelativeTime at={job.at} />
        {!job.closedAt && (
          <button className='ml-3 text-[#009ddc]' onClick={() => closeJob(job.id)}>
            Close job
          </button>
        )}
      </p>
      <h2 className='mt-8 mb-4 text-[20px] font-semibold'>
        {offers.length} {offers.length === 1 ? 'Proposal' : 'Proposals'}
      </h2>
      {!job.proposals.length && (
        <p className='rounded-[3px] bg-[#f2f4f6] p-6'>
          {job.closedAt
            ? 'This job was closed without a proposal.'
            : brainAvailable()
              ? 'Attorneys are reading your job. You get an email when proposals arrive.'
              : 'Attorneys can only answer with a Claude key. Add one in Settings.'}
        </p>
      )}
      {job.proposals.map((p) => {
        const lawyer = lawyers[p.lawyerId];
        return (
          lawyer && (
            <article key={p.lawyerId} className='mb-5 rounded-[3px] bg-[#f2f4f6] p-5'>
              <div className='flex items-center gap-3'>
                <Face lawyer={lawyer} size={52} />
                <div>
                  <button
                    className='text-[18px] font-semibold text-[#009ddc]'
                    onClick={() => navigate(`/profile/${lawyer.id}`)}
                  >
                    {lawyer.name}
                  </button>
                  <p className='text-[13px]'>{usd(lawyer.hourlyCents)} per hour</p>
                </div>
              </div>
              <p className='mt-3 leading-[22px] whitespace-pre-wrap text-[#777]'>{p.text}</p>
              {!saidNo(p) && (
                <p className='mt-3 text-[13px]'>
                  {p.contingency
                    ? `Fee: ${Math.round(p.contingency * 100)}% of what is recovered`
                    : `Estimated total: ${usd(p.estimateCents)}`}{' '}
                  · Retainer: {p.retainerCents ? usd(p.retainerCents) : 'none'}
                </p>
              )}
              {saidNo(p) ? (
                <button className={cn(BLUE, 'mt-4 w-auto! px-5')} onClick={() => navigate('/lawyers')}>
                  Ask somebody else
                </button>
              ) : p.status === 'open' ? (
                <button
                  className={cn(BLUE, 'mt-4 w-auto! px-5')}
                  onClick={() => {
                    const engagement = acceptProposal(job.id, p.lawyerId);
                    if (engagement) visit(portalLink(`/matters/${engagement.id}`));
                  }}
                >
                  Hire {lawyer.name.split(' ')[0]}
                </button>
              ) : (
                <p className='mt-4 text-[13px] font-semibold'>
                  {p.status === 'accepted' ? 'Hired' : 'Not chosen'}
                </p>
              )}
            </article>
          )
        );
      })}
    </main>
  );
}

const HowItWorks = ({ navigate }: { navigate: Go }): React.JSX.Element => (
  <main className='mx-auto max-w-[760px] px-4 pt-12 text-center'>
    <h1 className='text-[35px] leading-[40px] font-semibold'>How It Works</h1>
    <ol className='mt-10 space-y-8'>
      {[
        ['Post a job', 'Say what happened and what you need. Attach a running case if there is one.'],
        [
          'Get proposals',
          'Attorneys write what they would do and what it costs. Compare price, experience and reviews.'
        ],
        [
          'Hire',
          'The engagement letter comes to your client portal. Work starts when it is signed and the retainer is paid.'
        ]
      ].map(([title, text], i) => (
        <li key={title}>
          <span className='mx-auto grid size-10 place-items-center rounded-full bg-[#009ddc] text-[18px] font-semibold text-white'>
            {i + 1}
          </span>
          <h2 className='mt-3 text-[20px] font-semibold'>{title}</h2>
          <p className='mt-1 text-[#777]'>{text}</p>
        </li>
      ))}
    </ol>
    <button className={cn(GREEN, 'mt-10 px-[25px] py-2 text-[18px]')} onClick={() => navigate('/jobs/new')}>
      Post a Job &amp; Get Free Proposals
    </button>
  </main>
);
