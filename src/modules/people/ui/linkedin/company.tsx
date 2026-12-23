import { useEffect, useState } from 'react';
import cn from 'clsx';
import { Camera, ExternalLink, Pencil } from 'lucide-react';
import { mirror, useMirror } from '@/mirror';
import { openApp, openUrl, toast } from '@/os/api';
import { pickFile } from '@/ui/file-picker';
import { plural } from '@/ui/format';
import { useMediaUrl } from '@/ui/media';
import { SimMark } from '@/ui/sim-mark';
import { actors, useActor } from '@/world/actors';
import { useMovedTo } from '@/world/offices';
import { useCompany, useEmployees } from '@/world/company';
import { useHoldings } from '@/world/holdings';
import { orgActor, orgOf } from '@/world/orgs';
import { followersGrow, pageFollowers, savePage, toggleFollow } from '../../engine/network';
import { changePage, leadsPage, orgAt, pages, postOpening, putBack } from '../../engine/pages';
import { hiring, isEmployed, linkedin, PAGE, posts } from '../../engine/state';
import { Composer } from './composer';
import { Rail } from './feed';
import { JobRows, payRange, useRealJobs } from './jobs';
import {
  Area,
  Block,
  Bones,
  Button,
  Card,
  Cover,
  Empty,
  Face,
  Field,
  Go,
  look,
  Rich,
  RoundButton,
  Select,
  Sheet,
  Small,
  SubBar,
  Tabs,
  useNav,
  useWho
} from './kit';
import { ConnectButton } from './network';
import { PostCard } from './post';
import { fieldOf } from './search';
import type { Id } from '@/contracts/common';
import type { HousePage } from '../../engine/pages';
import type { CompanyPage, Post } from '../../engine/types';

const INDUSTRIES = [
  'Technology, Information and Internet',
  'Software Development',
  'Research Services',
  'IT Services and IT Consulting',
  'Data Infrastructure and Analytics',
  'Online Media',
  'Financial Services',
  'Business Consulting and Services',
  'Education',
  'Retail'
];
const SIZES = [
  '0-1 employees',
  '2-10 employees',
  '11-50 employees',
  '51-200 employees',
  '201-500 employees',
  '501-1,000 employees',
  '1,001-5,000 employees'
];
const TABS = [
  { id: 'home', label: 'Home' },
  { id: 'about', label: 'About' },
  { id: 'posts', label: 'Posts' },
  { id: 'jobs', label: 'Jobs' },
  { id: 'people', label: 'People' }
] as const;
type Tab = (typeof TABS)[number]['id'];

export function CompanyScreen({ slug, tab }: { slug: string; tab?: string }): React.JSX.Element {
  const { navigate } = useNav();
  const page = linkedin.use((s) => s.page);
  const org = orgAt(slug);
  const id = actors.use(
    (s) =>
      Object.values(s.byId).find(
        (a) =>
          a.kind === 'org' &&
          (a.id === slug ||
            a.handles.x?.toLowerCase() === slug.toLowerCase() ||
            (!!org && a.handles.email === org.domain))
      )?.id
  );
  // Nobody here has dealt with it yet: from now on it is known like any other.
  const unknown = !id && !!org && slug !== page?.slug;
  useEffect(() => {
    if (unknown) orgActor(org);
  }, [unknown, org]);
  const start = TABS.some((t) => t.id === tab) ? (tab as Tab) : 'home';
  if (page && (slug === page.slug || !slug)) return <OwnPage page={page} start={start} />;
  if (id) return <OrgPage id={id} start={start} />;
  if (unknown) return <Bones rows={3} />;
  return (
    <Empty title='This page doesn’t exist' text='Companies appear here once they have a LinkedIn Page.'>
      <Button look='line' onClick={() => navigate('/company/setup/new')}>
        Create a Company Page
      </Button>
    </Empty>
  );
}

function Frame({ name, children }: { name: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className='flex h-full flex-col'>
      <SubBar title={name} />
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto grid max-w-[1128px] items-start gap-6 @3xl:px-4 @3xl:py-6 @5xl:grid-cols-[minmax(0,1fr)_300px] @7xl:px-0'>
          <div className='min-w-0 space-y-2'>{children}</div>
          <Rail side='news' className='hidden @5xl:block' />
        </div>
      </div>
    </div>
  );
}
function Top({
  id,
  title,
  lines,
  actions,
  tab,
  onTab,
  cover,
  badge,
  tabs
}: {
  id: Id;
  title: string;
  lines: React.ReactNode;
  actions: React.ReactNode;
  tab: Tab;
  onTab: (t: Tab) => void;
  cover: { seed: string; url?: string };
  badge?: React.ReactNode;
  tabs: readonly (typeof TABS)[number][];
}): React.JSX.Element {
  return (
    <Card className='overflow-hidden'>
      <Cover seed={cover.seed} url={cover.url} className='h-[100px] @xl:h-[134px]' />
      <div className='px-4 @3xl:px-6'>
        <div className='-mt-14 w-fit border-4 border-white bg-white shadow-[0_2px_6px_rgb(0_0_0/.25)] @xl:-mt-[76px]'>
          <Face id={id} size={88} className='@xl:hidden' />
          <Face id={id} size={120} className='hidden! @xl:inline-block!' />
        </div>
        <h1 className='mt-4 flex flex-wrap items-center gap-2 text-[24px] leading-9 font-semibold'>
          {title} {badge}
        </h1>
        {lines}
        <div className='my-4 flex flex-wrap gap-2'>{actions}</div>
        <Tabs
          tabs={tabs}
          value={tab}
          onChange={onTab}
          className={cn('-mx-4 border-t border-(--li-line) px-2 @3xl:-mx-6 @3xl:px-4', look.hideBar)}
        />
      </div>
    </Card>
  );
}
const Facts = ({ rows }: { rows: [string, React.ReactNode][] }): React.JSX.Element => (
  <dl className='mt-5 space-y-4 text-[14px] leading-5'>
    {rows
      .filter(([, value]) => value)
      .map(([label, value]) => (
        <div key={label}>
          <dt className='text-[16px] font-semibold'>{label}</dt>
          <dd className='text-(--li-soft)'>{value}</dd>
        </div>
      ))}
  </dl>
);
const Site = ({ url }: { url: string }): React.JSX.Element => (
  <button
    type='button'
    className='inline-flex items-center gap-1 font-semibold text-(--li-blue) hover:underline'
    onClick={() => openUrl(url)}
  >
    {url.replace(/^https?:\/\//, '').replace(/\/$/, '')} <ExternalLink size={14} />
  </button>
);

/* ------------------------------------------------------ real ones ------------------------------------------------ */

function OrgPage({ id, start }: { id: Id; start: Tab }): React.JSX.Element {
  const [tab, setTab] = useState<Tab>(start);
  const who = useWho(id);
  const actor = useActor(id);
  const moved = useMovedTo(id);
  const org = actor && orgOf(actor);
  const following = linkedin.use((s) => !!s.following[id]);
  const changed = pages.use((s) => s.byId[id]);
  const list = pinnedFirst(
    posts.use((s) => s.items.filter((p) => p.authorId === id && !p.deleted)),
    changed
  );
  // Read again with every change of who runs what.
  const boss = useHoldings().some(({ companyId }) => companyId === id) && leadsPage(id);
  const [sheet, setSheet] = useState<'post' | 'page' | 'job'>();
  const { data: wiki, loading } = useMirror(async () => {
    const [best] = actor ? await mirror.wikiSearch(`${actor.name} company`, 1) : [];
    // A page about something else of the same name would be worse than none.
    return best?.title.toLowerCase().includes(who.name.split(' ')[0].toLowerCase())
      ? mirror.wikiSummary(best.title)
      : null;
  }, [id]);
  const { jobs, state } = useRealJobs(who.name);
  const own = jobs.filter((j) => j.domain && j.domain === org?.domain);
  const site = changed?.website ?? actor?.website ?? (org ? `https://${org.domain}` : '');
  const about = (
    <Block title='Overview'>
      {loading && !wiki ? (
        <Bones rows={1} className='px-0' />
      ) : (
        <>
          <p className='text-[14px] leading-6'>
            {changed?.about ??
              wiki?.extract ??
              actor?.bio ??
              `${who.name} has not written anything about itself here.`}
          </p>
          {wiki && !changed?.about && (
            <button
              type='button'
              className='mt-2 text-[12px] text-(--li-soft) hover:underline'
              onClick={() => openUrl(wiki.url)}
            >
              From Wikipedia, CC BY-SA
            </button>
          )}
        </>
      )}
      <Facts
        rows={[
          ['Website', site && <Site key='s' url={site} />],
          ['Industry', org && fieldOf(org)],
          ['Headquarters', moved],
          ['Stock', org?.ticker]
        ]}
      />
    </Block>
  );
  return (
    <Frame name={who.name}>
      <Top
        id={id}
        title={who.name}
        badge={actor?.real && <SimMark provenance='simulated' />}
        cover={{ seed: id, url: changed?.coverUrl }}
        tab={tab}
        onTab={setTab}
        tabs={TABS.filter((t) => t.id !== 'people')}
        lines={
          <>
            {(changed?.tagline ?? wiki?.description) && (
              <p className='text-[16px] leading-6'>{changed?.tagline ?? wiki?.description}</p>
            )}
            <p className='text-[14px] leading-5 text-(--li-soft)'>{org ? fieldOf(org) : ''}</p>
          </>
        }
        actions={
          <>
            {boss && (
              <>
                <Button size='md' onClick={() => setSheet('post')}>
                  Create a post
                </Button>
                <Button size='md' look='line' onClick={() => setSheet('job')}>
                  Post a job
                </Button>
                <Button size='md' look='grey' onClick={() => setSheet('page')}>
                  Edit page
                </Button>
              </>
            )}
            <Button size='md' look={following || boss ? 'grey' : 'fill'} onClick={() => toggleFollow(id)}>
              {following ? 'Following' : '+ Follow'}
            </Button>
            {site && (
              <Button size='md' look='line' onClick={() => openUrl(site)}>
                Visit website <ExternalLink size={16} />
              </Button>
            )}
          </>
        }
      />
      {(tab === 'home' || tab === 'about') && about}
      {(tab === 'home' || tab === 'jobs') && (own.length > 0 || tab === 'jobs') && (
        <Card className='pt-4 pb-2'>
          <h2 className='px-4 text-[20px] font-semibold @3xl:px-6'>
            {own.length ? plural(own.length, 'job opening') : 'Jobs'}
          </h2>
          <JobRows jobs={own.slice(0, tab === 'home' ? 3 : 60)} />
          {!own.length && state === 'loading' && <Bones rows={2} />}
          {!own.length && state !== 'loading' && <Empty title='There are no jobs right now' />}
        </Card>
      )}
      {boss && tab === 'jobs' && !!changed?.jobsOff.length && (
        <Block title='Taken down'>
          <ul>
            {changed.jobsOff.map((job) => (
              <li
                key={job.id}
                className='flex items-center justify-between gap-3 border-t border-(--li-line) py-2 text-[14px] first:border-0'
              >
                <span className='min-w-0'>{job.title}</span>
                <Button look='line' onClick={() => putBack(id, job.id)}>
                  Put back
                </Button>
              </li>
            ))}
          </ul>
        </Block>
      )}
      {(tab === 'home' || tab === 'posts') && (
        <div className='space-y-2'>
          {list.slice(0, tab === 'home' ? 3 : 40).map((p) => (
            <PostCard key={p.id} post={p} />
          ))}
          {tab === 'posts' && !list.length && (
            <Card>
              <Empty title='No posts yet' text='Follow the page and what it posts shows up in your feed.' />
            </Card>
          )}
        </div>
      )}
      {actor?.real && (
        <Small className='px-4 pb-4'>
          What this page posts and answers in this world is written by Claude. {who.name} has nothing to do
          with it.
        </Small>
      )}
      <Composer open={sheet === 'post'} onClose={() => setSheet(undefined)} as={id} />
      {sheet === 'page' && (
        <EditHouse
          id={id}
          first={{
            tagline: changed?.tagline ?? wiki?.description ?? '',
            about: changed?.about ?? wiki?.extract ?? '',
            website: site,
            logoUrl: changed?.logoUrl,
            coverUrl: changed?.coverUrl
          }}
          onClose={() => setSheet(undefined)}
        />
      )}
      {sheet === 'job' && <NewOpening id={id} onClose={() => setSheet(undefined)} />}
    </Frame>
  );
}

const pinnedFirst = (list: Post[], page: HousePage | undefined): Post[] =>
  page?.pinnedId
    ? [...list].sort((a, b) => Number(b.id === page.pinnedId) - Number(a.id === page.pinnedId))
    : list;

type Look = Pick<HousePage, 'tagline' | 'about' | 'website' | 'logoUrl' | 'coverUrl'>;
function EditHouse({ id, first, onClose }: { id: Id; first: Look; onClose: () => void }): React.JSX.Element {
  const [form, setForm] = useState(first);
  const choose = (key: 'logoUrl' | 'coverUrl') => (): void =>
    void pickFile({ accept: 'image/*' }).then((f) => f && setForm((old) => ({ ...old, [key]: f.url })));
  return (
    <Sheet
      open
      onClose={onClose}
      title='Edit page'
      width='w-[640px]'
      footer={
        <Button
          onClick={() => {
            const is = Object.entries(form).filter(
              ([key, value]) => value !== undefined && value !== first[key as keyof Look]
            );
            changePage(id, (page) => void Object.assign(page, Object.fromEntries(is)));
            toast('Page updated.');
            onClose();
          }}
        >
          Save
        </Button>
      }
    >
      <div className='space-y-4'>
        <div className='flex flex-wrap gap-2'>
          <Button look='line' onClick={choose('logoUrl')}>
            {form.logoUrl ? 'Logo chosen, change' : 'Change logo'}
          </Button>
          <Button look='line' onClick={choose('coverUrl')}>
            {form.coverUrl ? 'Cover chosen, change' : 'Change cover'}
          </Button>
        </div>
        <Field
          label='Tagline'
          maxLength={120}
          value={form.tagline}
          onChange={({ target }) => setForm({ ...form, tagline: target.value })}
        />
        <Area
          label='About'
          rows={8}
          max={2000}
          value={form.about ?? ''}
          onChange={({ target }) => setForm({ ...form, about: target.value })}
        />
        <Field
          label='Website'
          value={form.website}
          onChange={({ target }) => setForm({ ...form, website: target.value })}
        />
      </div>
    </Sheet>
  );
}
function NewOpening({ id, onClose }: { id: Id; onClose: () => void }): React.JSX.Element {
  const { navigate } = useNav();
  const [form, setForm] = useState({ title: '', location: '', text: '' });
  return (
    <Sheet
      open
      onClose={onClose}
      title='Post a job'
      width='w-[640px]'
      footer={
        <Button
          disabled={!form.title.trim() || !form.text.trim()}
          onClick={() => {
            const job = postOpening(id, form);
            toast('The job is live.');
            onClose();
            navigate(`/jobs/view/${job.id}`);
          }}
        >
          Post
        </Button>
      }
    >
      <div className='space-y-4'>
        <Field
          label='Job title'
          required
          value={form.title}
          onChange={({ target }) => setForm({ ...form, title: target.value })}
        />
        <Field
          label='Location'
          value={form.location}
          onChange={({ target }) => setForm({ ...form, location: target.value })}
        />
        <Area
          label='Description'
          rows={8}
          max={6000}
          value={form.text}
          onChange={({ target }) => setForm({ ...form, text: target.value })}
        />
      </div>
    </Sheet>
  );
}

/* ------------------------------------------------------- the player's -------------------------------------------- */

function OwnPage({ page, start }: { page: CompanyPage; start: Tab }): React.JSX.Element {
  const [tab, setTab] = useState<Tab>(start);
  const [writing, setWriting] = useState(false);
  const { navigate } = useNav();
  const company = useCompany();
  const moved = useMovedTo(company?.id);
  const staff = useEmployees().filter(isEmployed);
  const changed = pages.use((s) => s.byId[PAGE]);
  const list = pinnedFirst(
    posts.use((s) => s.items.filter((p) => p.authorId === PAGE && !p.deleted)),
    changed
  );
  const jobs = hiring.use((s) => Object.values(s.jobs).filter((j) => j.status === 'open'));
  const followers = pageFollowers(page);
  const overview = (
    <Block
      title={tab === 'home' ? 'About us' : 'Overview'}
      action={
        <RoundButton aria-label='Edit page' onClick={() => navigate('/company/setup/edit')}>
          <Pencil size={20} />
        </RoundButton>
      }
    >
      <p className='text-[14px] leading-6 whitespace-pre-wrap'>
        {page.about ? <Rich text={page.about} /> : 'Tell people what the company does.'}
      </p>
      <Facts
        rows={[
          [
            'Website',
            page.website && (
              <Site key='s' url={/^https?:/.test(page.website) ? page.website : `https://${page.website}`} />
            )
          ],
          ['Industry', page.industry],
          ['Company size', page.size],
          ['Headquarters', moved ?? page.location],
          ['Founded', company?.incorporatedAt && String(new Date(company.incorporatedAt).getFullYear())]
        ]}
      />
    </Block>
  );
  return (
    <Frame name={company?.name ?? ''}>
      <Top
        id={PAGE}
        title={company?.name ?? ''}
        cover={{ seed: page.slug, url: page.coverUrl }}
        tab={tab}
        onTab={setTab}
        tabs={TABS}
        lines={
          <>
            <p className='text-[16px] leading-6'>{page.tagline}</p>
            <p className='text-[14px] leading-5 text-(--li-soft)'>
              {[page.industry, moved ?? page.location, plural(followers, 'follower')]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </>
        }
        actions={
          <>
            <Button size='md' onClick={() => setWriting(true)}>
              Create a post
            </Button>
            <Button size='md' look='line' onClick={() => navigate('/hiring/new')}>
              Post a job
            </Button>
            <Button size='md' look='grey' onClick={() => navigate('/company/setup/edit')}>
              Edit page
            </Button>
          </>
        }
      />
      {(tab === 'home' || tab === 'about') && overview}
      {(tab === 'home' || tab === 'jobs') && (jobs.length > 0 || tab === 'jobs') && (
        <Block title={jobs.length ? 'Recent job openings' : 'Jobs'}>
          <ul>
            {jobs.map((j) => (
              <li key={j.id} className='border-t border-(--li-line) first:border-0'>
                <Go to={`/jobs/view/${j.id}`} className='flex gap-3 py-3 hover:bg-(--li-hover)'>
                  <Face id={PAGE} size={48} />
                  <span className='min-w-0 text-[14px] leading-5'>
                    <b className='block text-[16px] text-(--li-blue)'>{j.title}</b>
                    <span className='text-(--li-soft)'>
                      {[j.location, j.workplace, payRange(j)].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </Go>
              </li>
            ))}
          </ul>
          {!jobs.length && (
            <Empty title='There are no jobs right now' text='Post one and people will see it here.'>
              <Button onClick={() => navigate('/hiring/new')}>Post a job</Button>
            </Empty>
          )}
        </Block>
      )}
      {(tab === 'home' || tab === 'posts') && (
        <div className='space-y-2'>
          {list.slice(0, tab === 'home' ? 3 : 100).map((p) => (
            <PostCard key={p.id} post={p} />
          ))}
          {!list.length && tab === 'posts' && (
            <Card>
              <Empty
                title='No posts yet'
                text='Pages that post get more followers, and more people apply for their jobs.'
              >
                <Button onClick={() => setWriting(true)}>Start a post</Button>
              </Empty>
            </Card>
          )}
        </div>
      )}
      {tab === 'people' && (
        <Block title={plural(staff.length, 'associated member')}>
          <ul className='grid grid-cols-2 gap-2 @2xl:grid-cols-3'>
            {staff.map((e) => (
              <Colleague key={e.id} id={e.actorId} />
            ))}
          </ul>
          {!staff.length && (
            <Empty
              art='people'
              title='Nobody works here yet'
              text='People you hire show up here on their first day.'
            />
          )}
        </Block>
      )}
      <Composer open={writing} onClose={() => setWriting(false)} as={PAGE} />
    </Frame>
  );
}
function Colleague({ id }: { id: Id }): React.JSX.Element {
  const who = useWho(id);
  return (
    <li className='flex flex-col items-center rounded-lg border border-(--li-line) p-3 text-center'>
      <Go to={who.path} className='flex flex-1 flex-col items-center'>
        <Face id={id} size={72} />
        <b className='mt-2 line-clamp-1 text-[14px]'>{who.name}</b>
        <Small className='line-clamp-2'>{who.headline}</Small>
      </Go>
      <ConnectButton id={id} className='mt-3 w-full' />
    </li>
  );
}

/** New company page, and the same form to change it. */
export function CompanySetup(): React.JSX.Element {
  const { navigate, back } = useNav();
  const company = useCompany();
  const page = linkedin.use((s) => s.page);
  const staff = useEmployees().filter(isEmployed).length;
  const [form, setForm] = useState({
    slug:
      page?.slug ??
      (company?.name ?? '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, ''),
    tagline: page?.tagline ?? '',
    about: page?.about ?? company?.description ?? '',
    industry: page?.industry ?? INDUSTRIES[0],
    size: page?.size ?? SIZES[staff > 200 ? 4 : staff > 50 ? 3 : staff > 10 ? 2 : staff > 1 ? 1 : 0],
    website: page?.website ?? company?.domain ?? '',
    location: page?.location ?? company?.address?.split(',').slice(-2).join(',').trim() ?? '',
    logoUrl: page?.logoUrl ?? company?.logoUrl,
    coverUrl: page?.coverUrl
  });
  const [sure, setSure] = useState(!!page);
  const [error, setError] = useState('');
  const logo = useMediaUrl(form.logoUrl);
  const set =
    (key: keyof typeof form) =>
    ({ target }: { target: { value: string } }): void =>
      setForm({ ...form, [key]: target.value });
  const pick = (key: 'logoUrl' | 'coverUrl') => (): void =>
    void pickFile({ accept: 'image/*' }).then((f) => f && setForm((old) => ({ ...old, [key]: f.url })));
  if (!company)
    return (
      <div className='h-full overflow-y-auto'>
        <SubBar title='Create a Company Page' />
        <Empty
          title='You have no company yet'
          text='A page belongs to a registered company. The Company app founds one in a minute.'
        >
          <Button onClick={() => openApp('company')}>Start a company</Button>
        </Empty>
      </div>
    );
  return (
    <div className='flex h-full flex-col'>
      <SubBar title={page ? 'Edit page' : 'Create a Company Page'} />
      <form
        noValidate
        className='min-h-0 flex-1 overflow-y-auto'
        onSubmit={(event) => {
          event.preventDefault();
          if (!/^[a-z0-9-]{3,}$/.test(form.slug))
            return setError('The address needs at least three letters, numbers or hyphens.');
          if (!sure) return setError('Confirm that you may act for the company.');
          const first = !page;
          savePage(form);
          if (first) followersGrow(1);
          toast(first ? 'Your page is live.' : 'Page updated.');
          navigate(`/company/${form.slug}`, { replace: true });
        }}
      >
        <div className='mx-auto max-w-[780px] space-y-2 pb-8 @3xl:px-4 @3xl:py-6'>
          <Card className='space-y-4 px-4 py-5 @3xl:px-6'>
            <h1 className='hidden text-[20px] font-semibold @3xl:block'>
              {page ? 'Edit page' : `Create a page for ${company.name}`}
            </h1>
            <Small>* indicates required</Small>
            <Field label='Name' required value={company.name} disabled />
            <Field
              label='LinkedIn public URL'
              required
              value={form.slug}
              hint={`linkedin.com/company/${form.slug}`}
              onChange={({ target }) =>
                setForm({ ...form, slug: target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })
              }
            />
            <Field label='Website' value={form.website} placeholder='https://' onChange={set('website')} />
            <Select label='Industry' required value={form.industry} onChange={set('industry')}>
              {INDUSTRIES.map((i) => (
                <option key={i}>{i}</option>
              ))}
            </Select>
            <Select label='Organization size' required value={form.size} onChange={set('size')}>
              {SIZES.map((i) => (
                <option key={i}>{i}</option>
              ))}
            </Select>
            <Field label='Headquarters' value={form.location} onChange={set('location')} />
            <div className='flex flex-wrap items-center gap-4'>
              <span className='grid size-24 place-items-center overflow-hidden rounded-[2px] border border-(--li-line) bg-white'>
                {logo ? (
                  <img src={logo} alt='Logo' className='size-full object-contain' />
                ) : (
                  <Camera size={26} className='text-black/40' />
                )}
              </span>
              <div className='space-y-2'>
                <Button look='line' onClick={pick('logoUrl')}>
                  {form.logoUrl ? 'Change logo' : 'Upload logo'}
                </Button>
                <Button look='grey' className='ml-2' onClick={pick('coverUrl')}>
                  {form.coverUrl ? 'Change cover' : 'Upload cover'}
                </Button>
                <Small>300 x 300 px recommended. JPGs, JPEGs, and PNGs supported.</Small>
              </div>
            </div>
            <Field
              label='Tagline'
              maxLength={120}
              value={form.tagline}
              hint='Use your tagline to briefly describe what your organization does.'
              onChange={set('tagline')}
            />
            <Area label='About' rows={6} max={2000} value={form.about} onChange={set('about')} />
            {!page && (
              <label className='flex gap-2 text-[14px] leading-5'>
                <input
                  type='checkbox'
                  className='mt-0.5 size-4 shrink-0 accent-[#057642]'
                  checked={sure}
                  onChange={({ target }) => setSure(target.checked)}
                />
                I verify that I am an authorized representative of this organization and have the right to act
                on its behalf in the creation and management of this page.
              </label>
            )}
            {error && (
              <p role='alert' className='text-[14px] text-(--li-red)'>
                {error}
              </p>
            )}
            <div className='flex justify-end gap-2'>
              <Button look='grey' onClick={back}>
                Cancel
              </Button>
              <Button type='submit'>{page ? 'Save' : 'Create page'}</Button>
            </div>
          </Card>
        </div>
      </form>
    </div>
  );
}
