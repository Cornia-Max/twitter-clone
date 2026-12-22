import { useState } from 'react';
import { mediumDate } from './dates';
import { Go } from './link';
import { plain, queryOf } from './route';
import { SimMark } from '@/ui/sim-mark';
import { houseOf } from '../engine/houses';
import { counterText } from '../engine/papers';
import { lumenCount, lumenTitle, onLumen } from '../engine/record';
import { caseById, useCases } from '../engine/state';
import { redact } from '../engine/statute';
import type { SurfaceProps } from '@/contracts/module';
import type { TakedownCase } from '@/contracts/takedowns';
import type { ReactNode } from 'react';

const LINK = 'text-[#019ce0] underline hover:text-[#016a99]';
const LABEL = 'text-[13px] font-semibold text-[#808080]';

function Logo({ width }: { width: number }): React.JSX.Element {
  return (
    <svg viewBox='0 0 340 82' width={width} role='img' aria-label='Lumen' className='max-w-full'>
      <defs>
        <radialGradient id='lumen-ball' cx='.45' cy='.55' r='.6'>
          <stop offset='0' stopColor='#6cc4ee' />
          <stop offset='1' stopColor='#019ce0' />
        </radialGradient>
      </defs>
      <circle cx='43' cy='41' r='38' fill='url(#lumen-ball)' />
      <path
        d='M14 66C40 52 63 34 64 18 65 5 50 7 45 25 40 45 39 58 45 65c4 5 10 3 15-1'
        fill='none'
        stroke='#fff'
        strokeWidth='6.5'
      />
      <path
        d='M14 66C40 52 63 34 64 18 65 5 50 7 45 25 40 45 39 58 45 65c4 5 10 3 15-1'
        fill='none'
        stroke='#2aa9e2'
        strokeWidth='1.6'
      />
      <text
        x='86'
        y='70'
        fill='#019ce0'
        fontFamily='Rockwell, "Roboto Slab", "Bitstream Charter", Georgia, serif'
        fontWeight='600'
        fontSize='74'
        textLength='246'
        lengthAdjust='spacingAndGlyphs'
      >
        Lumen
      </text>
    </svg>
  );
}

function SearchForm({
  term,
  navigate,
  big
}: {
  term?: string;
  navigate: SurfaceProps['navigate'];
  big?: boolean;
}): React.JSX.Element {
  const [text, setText] = useState(term ?? '');
  return (
    <form
      role='search'
      className={`flex rounded-t bg-[#019ce0] ${big ? 'mx-[5%] rounded-b p-[9px] @3xl:mx-auto @3xl:w-[594px]' : 'p-3'}`}
      onSubmit={(event) => {
        event.preventDefault();
        navigate(`/notices/search?term=${encodeURIComponent(text.trim())}`);
      }}
    >
      <input
        type='search'
        value={text}
        onChange={(event) => setText(event.target.value)}
        aria-label='Search all notices'
        placeholder='Explore our database of notices…'
        className={`min-w-0 flex-1 rounded-l-[2px] bg-white px-3 text-base text-[#4c6fbe] outline-none ${big ? 'h-[52px]' : 'h-[42px]'}`}
      />
      <button
        type='submit'
        title='search'
        className='w-[70px] rounded-r-[2px] bg-[#72c97d] font-bold text-white hover:bg-[#4fbc5d]'
      >
        Go
      </button>
    </form>
  );
}

const Row = ({ label, children }: { label: string; children: ReactNode }): React.JSX.Element => (
  <dl className='mb-2.5 gap-4 @3xl:flex'>
    <dt className={`shrink-0 @3xl:w-[180px] ${LABEL}`}>{label}</dt>
    <dd className='min-w-0 flex-1 break-words'>{children}</dd>
  </dl>
);

const actionOf = (item: TakedownCase): string =>
  item.stage === 'restored' || item.stage === 'withdrawn' ? 'No' : 'Yes';

function Entity({
  role,
  name,
  lines
}: {
  role: string;
  name: string;
  lines: ReactNode[];
}): React.JSX.Element {
  return (
    <section className='flex-1 px-5 py-4 @3xl:px-[35px] @3xl:py-5'>
      <h5 className='mb-1 text-[17px] font-bold uppercase'>{role}</h5>
      <h6 className='text-sm font-bold'>{name}</h6>
      {lines.filter(Boolean).map((line, index) => (
        <span key={index} className='block text-[13px] font-light'>
          {line}
        </span>
      ))}
    </section>
  );
}

function Urls({ label, urls }: { label: string; urls: string[] }): React.JSX.Element {
  const counts = lumenCount(urls);
  return (
    <Row label={label}>
      {counts.length ? (
        <ol className='list-inside list-decimal'>
          {counts.map(([host, count]) => (
            <li key={host}>
              {host} - {count} {count === 1 ? 'URL' : 'URLs'}
            </li>
          ))}
        </ol>
      ) : (
        'No original URLs were submitted.'
      )}
    </Row>
  );
}

function Notice({
  item,
  navigate
}: {
  item: TakedownCase;
  navigate: SurfaceProps['navigate'];
}): React.JSX.Element {
  const [full, setFull] = useState(false);
  const { notice, claimant, counter } = item;
  const platform = houseOf(item.platform)?.name ?? item.platform;
  const at = item.removedAt ?? item.openedAt;
  if (!notice) return <NotFound />;
  const clean = (text: string): string => redact(text, notice);
  return (
    <article className='overflow-hidden rounded-b bg-white'>
      <header className='bg-[#009cdf] text-white'>
        <h1 className='px-5 pt-6 pb-4 text-lg leading-[1.2] font-bold @3xl:px-[35px]'>
          {lumenTitle(item)} <SimMark provenance='simulated' />
        </h1>
        <div className='flex flex-col @3xl:flex-row'>
          <Entity
            role='sender'
            name={claimant.name}
            lines={[
              notice.behalfOf && <span className='text-white/60'>on behalf of {notice.behalfOf}</span>,
              '[Private]',
              <span key='date' className='mt-2 block text-white/60'>
                Sent on {mediumDate(item.openedAt)}
              </span>
            ]}
          />
          <Entity
            role='recipient'
            name={platform}
            lines={[
              <span key='date' className='mt-2 block text-white/60'>
                Received on {mediumDate(at)}
              </span>
            ]}
          />
          <Entity role='submitter' name={platform} lines={[]} />
        </div>
      </header>
      <div className='p-[17px] @3xl:p-[35px]'>
        <h2 className='text-[19px] leading-[1.5] font-bold'>Re: {clean(item.material.title)}</h2>
        <p className='mb-6 text-[11px] font-bold text-[#808080] uppercase'>Sent via: Online form or email</p>
        <Row label='Notice Type:'>{item.kind === 'trademark' ? 'Trademark' : 'DMCA'}</Row>
        <Row label='Action taken:'>{actionOf(item)}</Row>
        <section className='my-8'>
          <h4 className='mb-4 text-base font-bold'>
            {item.kind === 'trademark' ? 'Mark' : 'Copyright claim'} #1
          </h4>
          {notice.mark ? (
            <>
              <Row label='Mark'>{notice.mark.name}</Row>
              <Row label='Registration'>
                {notice.mark.registration} ({notice.mark.office})
              </Row>
              <Row label='Goods'>{notice.mark.goods}</Row>
              <Row label='Description'>{clean(notice.claim)}</Row>
            </>
          ) : (
            <>
              <Row label='Kind of Work:'>Unspecified</Row>
              <Row label='Description'>{clean(notice.work)}</Row>
              <Urls label='Original URLs:' urls={notice.workUrl ? [notice.workUrl] : []} />
            </>
          )}
          {full ? (
            <Row label='Allegedly Infringing URLs:'>
              <ol className='list-inside list-decimal'>
                {[...notice.urls, ...(notice.files ?? [])].map((url) => (
                  <li key={url} className='break-all'>
                    {/^https?:/.test(url) ? (
                      <Go to={url} className={LINK}>
                        {url}
                      </Go>
                    ) : (
                      url
                    )}
                  </li>
                ))}
              </ol>
              <p className='mt-2 whitespace-pre-line'>{clean(notice.claim)}</p>
            </Row>
          ) : (
            <>
              <Urls label='Allegedly Infringing URLs:' urls={notice.urls} />
              <button type='button' onClick={() => setFull(true)} className={LINK}>
                Click here to request access and see full URLs.
              </button>
            </>
          )}
        </section>
        {counter && (
          <section className='mb-8 border-t border-[#ddd] pt-6'>
            <h4 className='mb-3 text-base font-bold'>Counter notice, {mediumDate(item.counteredAt ?? at)}</h4>
            <p className='whitespace-pre-line'>{redact(counterText(item), counter)}</p>
          </section>
        )}
        <Row label='Jurisdictions'>US</Row>
        <Row label='Topics'>
          <Go
            to={item.kind === 'trademark' ? '/topics/9' : '/topics/14'}
            navigate={navigate}
            className={LINK}
          >
            {item.kind === 'trademark' ? 'Trademark' : 'DMCA Notices'}
          </Go>
        </Row>
      </div>
    </article>
  );
}

const NotFound = (): React.JSX.Element => (
  <div className='rounded-b bg-white p-[35px]'>
    <h1 className='text-[26px] font-extrabold'>Page Not Found</h1>
    <p className='mt-3'>The page you were looking for does not exist.</p>
  </div>
);

const matches = (item: TakedownCase, term: string): boolean => {
  const text = [
    lumenTitle(item),
    item.claimant.name,
    item.claimant.behalfOf,
    houseOf(item.platform)?.name,
    item.notice?.work,
    item.material.title,
    ...lumenCount(item.notice?.urls ?? []).map(([host]) => host)
  ]
    .join(' ')
    .toLowerCase();
  return term
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
};

const PAGE = 10;
function Results({
  cases,
  query,
  navigate
}: {
  cases: TakedownCase[];
  query: URLSearchParams;
  navigate: SurfaceProps['navigate'];
}): React.JSX.Element {
  const term = query.get('term') ?? '';
  const [oldest, setOldest] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const found = cases.filter((item) => !term || matches(item, term));
  const sorted = oldest ? found.toReversed() : found;
  return (
    <div className='rounded-b bg-white pb-4'>
      <div className='flex flex-wrap items-center justify-between gap-2 px-5 pt-4 text-[13px] text-[#777a83] @3xl:px-[35px]'>
        <span>
          {found.length} {found.length === 1 ? 'result' : 'results'}
          {term && <> for &ldquo;{term}&rdquo;</>}
        </span>
        {found.length > 1 && (
          <button type='button' onClick={() => setOldest(!oldest)} className='underline'>
            Sort by: {oldest ? 'Oldest' : 'Newest'}
          </button>
        )}
      </div>
      {sorted.slice(0, shown).map((item) => (
        <article key={item.id} className='border-b border-[#e1e1e1] px-5 py-5 @3xl:px-[35px]'>
          <h3 className='text-[17px] font-bold'>
            <Go
              to={`/notices/${item.lumenId}`}
              navigate={navigate}
              className='text-[#1c7ed6] hover:underline'
            >
              {lumenTitle(item)}
            </Go>{' '}
            <SimMark provenance='simulated' className='text-[#777a83]' />
          </h3>
          <p className='text-[13px] text-[#777a83]'>
            {item.claimant.name}
            {item.claimant.behalfOf && ` on behalf of ${item.claimant.behalfOf}`} to{' '}
            {houseOf(item.platform)?.name} on {mediumDate(item.removedAt ?? item.openedAt)}
          </p>
          <p className='mt-1 line-clamp-2 text-[13px]'>
            {redact(item.notice?.work ?? '', item.notice ?? { phone: '', email: '', address: '' })}
          </p>
        </article>
      ))}
      {!found.length && (
        <p className='px-5 py-8 @3xl:px-[35px]'>
          {term
            ? 'No results. Try fewer words, the name of the sender or of the website.'
            : 'No notices have been submitted yet.'}
        </p>
      )}
      {sorted.length > shown && (
        <button type='button' onClick={() => setShown(shown + PAGE)} className={`m-5 ${LINK}`}>
          Next &rsaquo;
        </button>
      )}
    </div>
  );
}

const NAV: [string, string][] = [
  ['Search', '/'],
  ['Topics', '/topics/1'],
  ['Research and Media Mentions', '/media_mentions/search'],
  ['About', '/pages/about']
];

const Footer = ({
  navigate,
  small
}: {
  navigate: SurfaceProps['navigate'];
  small?: boolean;
}): React.JSX.Element => (
  <footer
    className={`mx-auto flex w-full max-w-[1088px] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-6 text-[#8994a0] ${small ? 'text-[11px] @3xl:max-w-[750px]' : 'text-[13px]'}`}
  >
    <span>(cc) 2017 Lumen</span>
    <nav className='flex flex-wrap gap-5'>
      {[
        ['Legal', '/pages/legal'],
        ['Privacy', '/pages/privacy'],
        ['Contact', '/pages/contact']
      ].map(([label, to]) => (
        <Go key={to} to={to} navigate={navigate} className='hover:text-[#019ce0]'>
          {label}
        </Go>
      ))}
    </nav>
  </footer>
);

const ROOT =
  '@container light flex h-full flex-col overflow-x-hidden overflow-y-auto font-["Open_Sans","Source_Sans_3_Variable",Helvetica,Arial,sans-serif] text-[15px] leading-[1.375] text-[#444]';

/** lumendatabase.org: every notice of this world that a platform passed on, readable by everybody. */
export default function Lumen({ path, navigate }: SurfaceProps): React.JSX.Element {
  useCases();
  const cases = onLumen();
  const page = plain(path);
  const query = queryOf(path);
  if (page === '/')
    return (
      <div className={`${ROOT} bg-[#f7f9fb]`}>
        <div className='mx-auto w-full max-w-[750px] flex-1'>
          <nav className='flex flex-wrap justify-center gap-x-5 gap-y-1 px-4 pt-6 text-[13px] text-[#0089c4]'>
            {NAV.slice(1).map(([label, to]) => (
              <Go key={to} to={to} navigate={navigate} className='hover:underline'>
                {label}
              </Go>
            ))}
          </nav>
          <section className='pt-[8vh] pb-[8vh] @3xl:pt-[17vh] @3xl:pb-[14vh]'>
            <h1 className='mb-8 flex justify-center px-5'>
              <Logo width={340} />
            </h1>
            <SearchForm navigate={navigate} big />
            <p className='mt-9 px-5 text-center text-[11px] text-[#5e5e5e] @3xl:px-[100px]'>
              The Lumen database collects and analyzes legal complaints and requests for removal of online
              materials, helping Internet users to know their rights and understand the law. These data enable
              us to study the prevalence of legal threats and let Internet users see the source of content
              removals.
            </p>
          </section>
          <section className='mx-4 mb-6 rounded-[3px] bg-white px-10 pt-5 pb-8 text-[13px] max-@3xl:px-5'>
            <h2 className='mb-2 text-[13px] font-bold tracking-wide text-[#0a7bae] uppercase'>
              Recent Takedown Notices
            </h2>
            <ol>
              {cases.slice(0, 8).map((item) => (
                <li key={item.id} className='mb-[0.8em]'>
                  <Go
                    to={`/notices/${item.lumenId}`}
                    navigate={navigate}
                    className='font-semibold text-[#019ce0] hover:underline'
                  >
                    {lumenTitle(item)}
                  </Go>{' '}
                  <SimMark provenance='simulated' />
                  <span className='block text-[11px] text-[#a9abb1]'>
                    {mediumDate(item.removedAt ?? item.openedAt)}
                  </span>
                </li>
              ))}
              {!cases.length && <li>No notices have been submitted yet.</li>}
            </ol>
          </section>
        </div>
        <Footer navigate={navigate} small />
      </div>
    );
  const id = /^\/notices\/(\d+)/.exec(page)?.[1];
  const item = id ? caseById(cases.find((c) => String(c.lumenId) === id)?.id) : undefined;
  return (
    <div className={`${ROOT} bg-[#dae2ef]`}>
      <header className='bg-[#f7f9fb]'>
        <div className='mx-auto flex max-w-[1088px] flex-wrap items-center justify-between px-2.5 py-4'>
          <Go to='/' navigate={navigate}>
            <Logo width={265} />
          </Go>
          <nav className='flex flex-wrap'>
            {NAV.map(([label, to]) => (
              <Go
                key={to}
                to={to}
                navigate={navigate}
                className='rounded-[2px] px-4 py-2.5 text-[#0089c4] hover:bg-[#30b5ee] hover:text-white max-@3xl:px-2.5 max-@3xl:py-1.5 max-@3xl:text-[13px]'
              >
                {label}
              </Go>
            ))}
          </nav>
        </div>
        <div className='mx-auto max-w-[1088px] px-2.5'>
          <SearchForm key={path} term={query.get('term') ?? undefined} navigate={navigate} />
        </div>
      </header>
      <main className='mx-auto w-full max-w-[1088px] flex-1 px-2.5 pb-10'>
        {id ? (
          item ? (
            <Notice item={item} navigate={navigate} />
          ) : (
            <NotFound />
          )
        ) : (
          <Results key={path} cases={cases} query={query} navigate={navigate} />
        )}
      </main>
      <div className='bg-[#f7f9fb]'>
        <Footer navigate={navigate} />
      </div>
    </div>
  );
}
