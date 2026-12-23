import { useEffect, useState } from 'react';
import cn from 'clsx';
import {
  Camera,
  Contact,
  GraduationCap,
  Lock,
  Pencil,
  Plus,
  Share2,
  UserMinus,
  UserPlus
} from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { openApp, share, toast } from '@/os/api';
import { pickFile } from '@/ui/file-picker';
import { plural } from '@/ui/format';
import { Menu } from '@/ui/menu';
import { SimMark } from '@/ui/sim-mark';
import { updateAccount } from '@/world/accounts';
import { useActor } from '@/world/actors';
import { useCompany } from '@/world/company';
import {
  actorBySlug,
  disconnect,
  editMe,
  openProfile,
  ownFollowers,
  profileStrength,
  profileViews,
  toggleFollow
} from '../../engine/network';
import { applicationOf, employeeOf, hiring, linkedin, ME, posts, useMe, useMember } from '../../engine/state';
import { reachable, send } from '../../engine/threads';
import { Composer } from './composer';
import { Rail } from './feed';
import { InMark } from './icons';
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
  Silent,
  Small,
  SubBar,
  Trouble,
  useNav,
  useWho,
  useLoad
} from './kit';
import { ConnectButton, Page } from './network';
import { Dots, Mini, PostCard, since } from './post';
import type { Id } from '@/contracts/common';
import type { Me, Position, Resume, School } from '../../engine/types';

export function Profile({ slug, activity }: { slug: string; activity?: boolean }): React.JSX.Element {
  const me = useMe();
  const { navigate } = useNav();
  const mine = slug === 'me' || slug === me?.slug;
  const id = mine ? ME : actorBySlug(slug)?.id;
  if (!id)
    return (
      <Empty
        art='people'
        title='This profile doesn’t exist'
        text='Check the address, or search for the person by name.'
      >
        <Button look='line' onClick={() => navigate('/search')}>
          Search
        </Button>
      </Empty>
    );
  if (activity) return <Activity id={id} />;
  return (
    <div className='flex h-full flex-col'>
      <SubBar title={<ProfileName id={id} />}>
        {mine && (
          <RoundButton aria-label='Settings' onClick={() => navigate('/settings')}>
            <Dots />
          </RoundButton>
        )}
      </SubBar>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto grid max-w-[1128px] items-start gap-6 @3xl:px-4 @3xl:py-6 @5xl:grid-cols-[minmax(0,1fr)_300px] @7xl:px-0'>
          <div className='min-w-0 space-y-2'>{mine ? <Mine /> : <Theirs id={id} />}</div>
          <Rail side='news' className='hidden @5xl:block' />
        </div>
      </div>
    </div>
  );
}
const ProfileName = ({ id }: { id: Id }): React.JSX.Element => <>{useWho(id).name}</>;

/* -------------------------------------------------------- somebody ----------------------------------------------- */

function Theirs({ id }: { id: Id }): React.JSX.Element {
  const { navigate } = useNav();
  const who = useWho(id);
  const actor = useActor(id);
  const member = useMember(id);
  const [recruiting, setRecruiting] = useState(false);
  const { connected, following } = linkedin.use((s) => ({
    connected: !!s.connections[id],
    following: !!s.following[id]
  }));
  const open = hiring.use((s) => Object.values(s.jobs).some((j) => j.status === 'open'));
  const employee = employeeOf(id);
  const application = applicationOf(id);
  const [state, load] = useLoad(id, () => (member?.resume ? undefined : openProfile(id)));
  if (actor?.kind === 'org') return <OrgHint path={who.path} />;
  const resume = member?.resume;
  const now = resume?.experience.find((p) => !p.to);
  const url = `https://www.linkedin.com${who.path}`;
  return (
    <>
      <Card className='overflow-hidden pb-5'>
        <Cover seed={id} className='h-[104px] @xl:h-[180px]' />
        <div className='px-4 @3xl:px-6'>
          <div className='-mt-[70px] mb-2 w-fit rounded-full border-4 border-(--li-card) @xl:-mt-[108px]'>
            <Face id={id} size={112} className='@xl:hidden' />
            <Face id={id} size={152} className='hidden! @xl:inline-block!' />
          </div>
          <div className='flex flex-wrap justify-between gap-x-8 gap-y-2'>
            <div className='min-w-0 flex-1 basis-72'>
              <h1 className='text-[24px] leading-[30px] font-semibold'>
                {who.name}{' '}
                <span className='text-[14px] font-normal text-(--li-soft)'>
                  · {connected ? '1st' : '3rd+'}
                </span>
                {actor?.real && <SimMark provenance='simulated' className='ml-1 align-middle' />}
              </h1>
              <p className='text-[16px] leading-6'>{who.headline}</p>
              <p className='mt-1 text-[14px] leading-5 text-(--li-soft)'>{actor?.location}</p>
              <p className='mt-1 text-[14px] font-semibold text-(--li-blue)'>
                {(member?.connections ?? 0) > 500
                  ? '500+ connections'
                  : plural(member?.connections ?? 0, 'connection')}
              </p>
            </div>
            <div className='space-y-2 text-[14px] font-semibold'>
              {(now?.company ?? member?.company) && (
                <Badge icon='firm' text={now?.company ?? member?.company ?? ''} />
              )}
              {resume?.education[0] && <Badge icon='school' text={resume.education[0].school} />}
            </div>
          </div>
          <div className='mt-4 flex flex-wrap items-center gap-2'>
            <ConnectButton id={id} primary className='min-w-28 flex-1 @xl:flex-none' />
            {!connected && (
              <Button
                look='line'
                className='min-w-28 flex-1 @xl:flex-none'
                onClick={() => navigate(`/messaging/${id}`)}
              >
                {reachable(id) !== 'free' && <Lock size={14} />} Message
              </Button>
            )}
            {open && !application && !employee && (
              <Button look='grey' onClick={() => setRecruiting(true)}>
                Invite to apply
              </Button>
            )}
            {employee && (
              <Button look='grey' onClick={() => openApp('gusto', `/people/${employee.id}`)}>
                Employee file
              </Button>
            )}
            {application && (
              <Button
                look='grey'
                onClick={() => navigate(`/hiring/jobs/${application.jobId}/applicants/${application.id}`)}
              >
                Application
              </Button>
            )}
            <Menu
              align='end'
              trigger={
                <button
                  type='button'
                  aria-label='More actions'
                  className='grid size-8 place-items-center rounded-full text-(--li-button) shadow-[inset_0_0_0_1px_var(--li-edge)] hover:bg-(--li-hover)'
                >
                  <Dots size={18} />
                </button>
              }
              items={[
                {
                  label: 'Share profile',
                  icon: <Share2 size={18} />,
                  onSelect: () => void share({ title: who.name, url })
                },
                {
                  label: following ? 'Unfollow' : 'Follow',
                  icon: <UserPlus size={18} />,
                  onSelect: () => toggleFollow(id),
                  disabled: connected
                },
                ...(connected
                  ? [
                      {
                        label: 'Remove connection',
                        icon: <UserMinus size={18} />,
                        onSelect: () => {
                          disconnect(id);
                          toast(`${who.name} is no longer a connection.`);
                        }
                      }
                    ]
                  : [])
              ]}
            />
          </div>
        </div>
      </Card>
      {member?.investor && (
        <Block title='Invests in'>
          <p className='text-[14px] leading-5'>{member.investor.thesis}</p>
          <Small className='mt-2'>
            {member.investor.role}, {member.investor.firm}
          </Small>
        </Block>
      )}
      <Sections resume={resume} />
      <Recent id={id} />
      {state === 'loading' && !resume && (
        <Card>
          <Bones rows={3} />
        </Card>
      )}
      {state === 'failed' && !resume && (
        <Card>
          <Trouble text='The rest of this profile could not be loaded.' onRetry={load} />
        </Card>
      )}
      {!resume && state === 'idle' && <Silent what='The rest of this profile cannot be written' />}
      <InviteToApply id={id} open={recruiting} onClose={() => setRecruiting(false)} />
    </>
  );
}
function OrgHint({ path }: { path: string }): React.JSX.Element {
  const { navigate } = useNav();
  useEffect(() => navigate(path, { replace: true }), [navigate, path]);
  return <Bones />;
}
const Badge = ({ icon, text }: { icon: 'firm' | 'school'; text: string }): React.JSX.Element => (
  <p className='flex max-w-64 items-center gap-2'>
    <Tile kind={icon} size={32} /> <span className='line-clamp-2'>{text}</span>
  </p>
);
/** The grey placeholder of a company or school without a logo. */
const Tile = ({ kind, size = 48 }: { kind: 'firm' | 'school'; size?: number }): React.JSX.Element => (
  <span
    className='grid shrink-0 place-items-center bg-(--li-box) text-(--li-soft)'
    style={{ width: size, height: size }}
  >
    {kind === 'school' ? (
      <GraduationCap size={size * 0.55} />
    ) : (
      <svg viewBox='0 0 48 48' width={size} height={size} aria-hidden>
        <path d='M9 12h16v24H9V12Zm18 8h12v16H27V20Z' fill='#a8b8c4' />
        <path
          d='M13 17h3v3h-3v-3Zm5 0h3v3h-3v-3Zm-5 6h3v3h-3v-3Zm5 0h3v3h-3v-3Zm-5 6h3v3h-3v-3Zm5 0h3v3h-3v-3Zm13-5h4v3h-4v-3Zm0 6h4v3h-4v-3Z'
          fill='#5f7a8c'
        />
      </svg>
    )}
  </span>
);

function Sections({
  resume,
  onEdit
}: {
  resume: Resume | undefined;
  onEdit?: (what: Editing) => void;
}): React.JSX.Element | null {
  const [all, setAll] = useState(false);
  if (!resume) return null;
  const tools = (kind: 'about' | 'experience' | 'education' | 'skills', add?: Editing): React.ReactNode =>
    onEdit && (
      <span className='flex'>
        <RoundButton
          aria-label={add ? `Add ${kind}` : `Edit ${kind}`}
          onClick={() => onEdit(add ?? { kind: kind as 'about' })}
        >
          {add ? <Plus size={24} /> : <Pencil size={20} />}
        </RoundButton>
      </span>
    );
  return (
    <>
      {(resume.about || onEdit) && (
        <Block title='About' action={tools('about')}>
          {resume.about ? (
            <p className='text-[14px] leading-5 whitespace-pre-wrap'>
              <Rich
                text={
                  all || resume.about.length < 320 ? resume.about : `${resume.about.slice(0, 300).trimEnd()}`
                }
              />
              {!all && resume.about.length >= 320 && (
                <button
                  type='button'
                  className='text-(--li-soft) hover:text-(--li-blue)'
                  onClick={() => setAll(true)}
                >
                  {' '}
                  …see more
                </button>
              )}
            </p>
          ) : (
            <p className='text-[14px] text-(--li-soft)'>
              Write a few lines about what you do. Investors and applicants read them.
            </p>
          )}
        </Block>
      )}
      {(resume.experience.length > 0 || onEdit) && (
        <Block title='Experience' action={tools('experience', { kind: 'job', index: -1 })}>
          <ul>
            {resume.experience.map((p, i) => (
              <li key={i} className='flex gap-3 border-t border-(--li-line) py-3 first:border-0'>
                <Tile kind='firm' />
                <div className='min-w-0 flex-1 text-[14px] leading-5'>
                  <b className='block text-[16px] leading-6'>{p.title}</b>
                  {p.company}
                  <Small className='mt-0.5 text-[14px]! leading-5!'>
                    {p.from} - {p.to ?? 'Present'}
                    {p.place ? ` · ${p.place}` : ''}
                  </Small>
                  {p.text && <p className='mt-2 whitespace-pre-wrap'>{p.text}</p>}
                </div>
                {onEdit && (
                  <RoundButton
                    aria-label={`Edit ${p.title}`}
                    onClick={() => onEdit({ kind: 'job', index: i })}
                  >
                    <Pencil size={18} />
                  </RoundButton>
                )}
              </li>
            ))}
            {!resume.experience.length && (
              <li className='py-2 text-[14px] text-(--li-soft)'>Add the places you worked at.</li>
            )}
          </ul>
        </Block>
      )}
      {(resume.education.length > 0 || onEdit) && (
        <Block title='Education' action={tools('education', { kind: 'school', index: -1 })}>
          <ul>
            {resume.education.map((p, i) => (
              <li key={i} className='flex gap-3 border-t border-(--li-line) py-3 first:border-0'>
                <Tile kind='school' />
                <div className='min-w-0 flex-1 text-[14px] leading-5'>
                  <b className='block text-[16px] leading-6'>{p.school}</b>
                  {p.degree}
                  <Small className='text-[14px]! leading-5!'>
                    {[p.from, p.to].filter(Boolean).join(' - ')}
                  </Small>
                </div>
                {onEdit && (
                  <RoundButton
                    aria-label={`Edit ${p.school}`}
                    onClick={() => onEdit({ kind: 'school', index: i })}
                  >
                    <Pencil size={18} />
                  </RoundButton>
                )}
              </li>
            ))}
            {!resume.education.length && (
              <li className='py-2 text-[14px] text-(--li-soft)'>Add your school or university.</li>
            )}
          </ul>
        </Block>
      )}
      {(resume.skills.length > 0 || onEdit) && (
        <Block title='Skills' action={tools('skills', { kind: 'skills' })}>
          <ul>
            {resume.skills.map((s) => (
              <li
                key={s}
                className='border-t border-(--li-line) py-3 text-[16px] font-semibold first:border-0'
              >
                {s}
              </li>
            ))}
            {!resume.skills.length && (
              <li className='py-2 text-[14px] text-(--li-soft)'>Add at least three skills to be found.</li>
            )}
          </ul>
        </Block>
      )}
    </>
  );
}

function Recent({ id }: { id: Id }): React.JSX.Element | null {
  const { path, navigate } = useNav();
  const list = posts.use((s) => s.items.filter((p) => p.authorId === id && !p.deleted));
  if (!list.length) return null;
  return (
    <Block title='Activity'>
      <div className={cn('-mx-1 flex gap-2 overflow-x-auto px-1 pb-1', look.hideBar)}>
        {list.slice(0, 6).map((p) => (
          <button
            key={p.id}
            type='button'
            className='w-[280px] shrink-0 overflow-hidden rounded-lg border border-(--li-line) pb-3 text-left hover:shadow-[0_0_0_1px_var(--li-rule)]'
            onClick={() => navigate(`/feed/update/${p.id}`)}
          >
            <Mini post={p} />
          </button>
        ))}
      </div>
      <Go
        to={`${path.split('?')[0].replace(/^\/me$/, `/in/${linkedin.get().me?.slug}`)}/recent-activity`}
        className='mt-2 block border-t border-(--li-line) pt-3 text-center text-[16px] font-semibold text-(--li-soft) hover:underline'
      >
        Show all posts →
      </Go>
    </Block>
  );
}
function Activity({ id }: { id: Id }): React.JSX.Element {
  const { name } = useWho(id);
  const list = posts.use((s) => s.items.filter((p) => p.authorId === id && !p.deleted));
  return (
    <div className='flex h-full flex-col'>
      <SubBar title={`${name.split(' ')[0]}’s activity`} />
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto max-w-[555px] space-y-2 @3xl:py-6'>
          {list.map((p) => (
            <PostCard key={p.id} post={p} />
          ))}
          {!list.length && <Empty title='No posts yet' />}
        </div>
      </div>
    </div>
  );
}

/** Sourcing: a message about an open position. Whoever says yes turns up among the applicants. */
function InviteToApply({
  id,
  open,
  onClose
}: {
  id: Id;
  open: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const jobs = hiring.use((s) => Object.values(s.jobs).filter((j) => j.status === 'open'));
  const { name } = useWho(id);
  const { navigate } = useNav();
  const company = useCompany();
  const [chosen, setChosen] = useState('');
  const job = jobs.find((j) => j.id === chosen) ?? jobs[0];
  const [text, setText] = useState<string>();
  const letter =
    text ??
    `Hi ${name.split(' ')[0]}, I run ${company?.name}. We are looking for a ${job?.title} and your background caught my eye. Would you be open to a short conversation?`;
  const way = open ? reachable(id) : 'free';
  return (
    <Sheet
      open={open && !!job}
      onClose={onClose}
      title='Invite to apply'
      width='w-[552px]'
      footer={
        way === 'premium' ? (
          <Button look='gold' onClick={() => navigate('/premium')}>
            Get InMail with Premium
          </Button>
        ) : (
          <Button
            disabled={!letter.trim()}
            onClick={() => {
              const result = send(id, letter, {
                subject: job?.title,
                cue: `The player wants them for an open position: ${job?.title}, ${job?.workplace}, ${job?.location || 'no office'}, job number ${job?.id}. If it interests them they say so and apply (apply_for_job); if they are content where they are, they decline politely or ask what is in it for them.`
              });
              if (!result.ok) return navigate('/premium');
              toast('Message sent.');
              onClose();
            }}
          >
            Send
          </Button>
        )
      }
    >
      {jobs.length > 1 && (
        <Select
          label='Job'
          boxClass='mb-4'
          value={job?.id}
          onChange={({ target }) => setChosen(target.value)}
        >
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.title}
            </option>
          ))}
        </Select>
      )}
      <Area
        label='Message'
        rows={7}
        max={1900}
        value={letter}
        onChange={({ target }) => setText(target.value)}
      />
      {way === 'inmail' && <Small className='mt-2'>Uses one InMail credit.</Small>}
      {way === 'premium' && (
        <Small className='mt-2'>
          {name} is outside your network. Connect first, or write an InMail with Premium.
        </Small>
      )}
    </Sheet>
  );
}

/* ----------------------------------------------------------- me -------------------------------------------------- */

type Editing = { kind: 'intro' | 'about' | 'skills' } | { kind: 'job' | 'school'; index: number };

function Mine(): React.JSX.Element | null {
  const me = useMe();
  const { navigate } = useNav();
  const [editing, setEditing] = useState<Editing>();
  const [writing, setWriting] = useState(false);
  const n = linkedin.use((s) => Object.keys(s.connections).length);
  const now = useNow(MINUTE);
  const followers = ownFollowers(now);
  const { named, hidden } = profileViews(me, now);
  if (!me) return null;
  const strength = profileStrength(me);
  const change = (what: 'photoUrl' | 'coverUrl') => (): void =>
    void pickFile({
      accept: 'image/*',
      title: what === 'photoUrl' ? 'Profile photo' : 'Background photo'
    }).then((file) => {
      if (!file) return;
      editMe({ [what]: file.url });
      toast(what === 'photoUrl' ? 'Profile photo updated.' : 'Background photo updated.');
    });
  return (
    <>
      <Card className='overflow-hidden pb-5'>
        <div className='relative'>
          <Cover seed={me.slug} url={me.coverUrl} className='h-[104px] @xl:h-[180px]' />
          <button
            type='button'
            aria-label='Change background photo'
            className='absolute top-3 right-3 grid size-9 place-items-center rounded-full bg-(--li-card) text-(--li-blue) shadow'
            onClick={change('coverUrl')}
          >
            <Camera size={18} />
          </button>
        </div>
        <div className='px-4 @3xl:px-6'>
          <button
            type='button'
            aria-label='Change profile photo'
            className='-mt-[70px] mb-2 block w-fit rounded-full border-4 border-(--li-card) @xl:-mt-[108px]'
            onClick={change('photoUrl')}
          >
            <Face id={ME} size={112} className='@xl:hidden' />
            <Face id={ME} size={152} className='hidden! @xl:inline-block!' />
          </button>
          <div className='flex items-start justify-between gap-2'>
            <div className='min-w-0'>
              <h1 className='text-[24px] leading-[30px] font-semibold'>
                {me.firstName} {me.lastName}
                {me.pronouns && (
                  <span className='ml-2 text-[14px] font-normal text-(--li-soft)'>({me.pronouns})</span>
                )}
              </h1>
              <p className='text-[16px] leading-6'>{me.headline || 'Add a headline'}</p>
              <p className='mt-1 text-[14px] leading-5 text-(--li-soft)'>{me.location}</p>
              <p className='mt-1 text-[14px] leading-5'>
                {followers > 0 && (
                  <span className='text-(--li-soft)'>{plural(followers + n, 'follower')} · </span>
                )}
                <Go to='/mynetwork/connections' className='font-semibold text-(--li-blue) hover:underline'>
                  {plural(n, 'connection')}
                </Go>
              </p>
            </div>
            <RoundButton aria-label='Edit intro' onClick={() => setEditing({ kind: 'intro' })}>
              <Pencil size={20} />
            </RoundButton>
          </div>
          <div className='mt-4 flex flex-wrap gap-2'>
            <Button aria-pressed={!!me.openToWork} onClick={() => editMe({ openToWork: !me.openToWork })}>
              {me.openToWork ? 'Open to work: on' : 'Open to'}
            </Button>
            <Button look='line' onClick={() => setEditing({ kind: 'skills' })}>
              Add profile section
            </Button>
            <Button
              look='grey'
              onClick={() =>
                void share({
                  title: `${me.firstName} ${me.lastName}`,
                  url: `https://www.linkedin.com/in/${me.slug}`
                })
              }
            >
              Share
            </Button>
          </div>
        </div>
      </Card>
      {strength < 1 && (
        <Block title='Suggested for you'>
          <p className='text-[14px] leading-5'>
            Your profile is {Math.round(strength * 100)}% complete. The more people see, the more of them
            accept your invitations.
          </p>
          <div className='mt-3 h-2 overflow-hidden rounded-full bg-(--li-box)'>
            <div className='h-full rounded-full bg-(--li-green)' style={{ width: `${strength * 100}%` }} />
          </div>
          <div className='mt-3 flex flex-wrap gap-2'>
            {!me.photoUrl && (
              <Button look='grey' onClick={change('photoUrl')}>
                Add a photo
              </Button>
            )}
            {me.about.length <= 80 && (
              <Button look='grey' onClick={() => setEditing({ kind: 'about' })}>
                Write a summary
              </Button>
            )}
            {!me.education.length && (
              <Button look='grey' onClick={() => setEditing({ kind: 'school', index: -1 })}>
                Add education
              </Button>
            )}
            {me.skills.length < 3 && (
              <Button look='grey' onClick={() => setEditing({ kind: 'skills' })}>
                Add skills
              </Button>
            )}
          </div>
        </Block>
      )}
      <Block title='Analytics'>
        <button
          type='button'
          className='flex items-center gap-3 rounded text-left text-[14px] leading-5 hover:underline'
          onClick={() => navigate('/me/profile-views')}
        >
          <Contact size={24} className='text-(--li-soft)' />
          <span>
            <b className='block text-[16px]'>{plural(named.length + hidden, 'profile view')}</b> Discover
            who’s viewed your profile.
          </span>
        </button>
      </Block>
      <Sections resume={me} onEdit={setEditing} />
      <div className='px-4 @3xl:px-0'>
        <Button look='line' onClick={() => setWriting(true)}>
          Create a post
        </Button>
      </div>
      <Recent id={ME} />
      {editing && (
        <Editor key={JSON.stringify(editing)} me={me} what={editing} onClose={() => setEditing(undefined)} />
      )}
      <Composer open={writing} onClose={() => setWriting(false)} />
    </>
  );
}

function Editor({ me, what, onClose }: { me: Me; what: Editing; onClose: () => void }): React.JSX.Element {
  if (what.kind === 'intro') return <Intro me={me} onClose={onClose} />;
  if (what.kind === 'about')
    return (
      <Words
        title='Edit about'
        label='You can write about your years of experience, industry, or skills.'
        value={me.about}
        max={2600}
        onClose={onClose}
        onSave={(about) => editMe({ about })}
      />
    );
  if (what.kind === 'skills')
    return (
      <Words
        title='Skills'
        label='One skill per line'
        value={me.skills.join('\n')}
        max={800}
        onClose={onClose}
        onSave={(text) =>
          editMe({
            skills: [
              ...new Set(
                text
                  .split('\n')
                  .map((s) => s.trim())
                  .filter(Boolean)
              )
            ].slice(0, 50)
          })
        }
      />
    );
  if (what.kind === 'job') return <JobForm me={me} index={what.index} onClose={onClose} />;
  return <SchoolForm me={me} index={what.kind === 'school' ? what.index : -1} onClose={onClose} />;
}
function Words({
  title,
  label,
  value,
  max,
  onSave,
  onClose
}: {
  title: string;
  label: string;
  value: string;
  max: number;
  onSave: (text: string) => void;
  onClose: () => void;
}): React.JSX.Element {
  const [text, setText] = useState(value);
  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      footer={
        <Button
          onClick={() => {
            onSave(text.trim());
            onClose();
          }}
        >
          Save
        </Button>
      }
    >
      <Area
        label={label}
        rows={9}
        max={max}
        autoFocus
        value={text}
        onChange={({ target }) => setText(target.value)}
      />
    </Sheet>
  );
}
function Intro({ me, onClose }: { me: Me; onClose: () => void }): React.JSX.Element {
  const [form, setForm] = useState({
    firstName: me.firstName,
    lastName: me.lastName,
    pronouns: me.pronouns ?? '',
    headline: me.headline,
    location: me.location,
    industry: me.industry ?? ''
  });
  const [error, setError] = useState(false);
  const bind = (
    key: keyof typeof form
  ): { value: string; onChange: React.ChangeEventHandler<HTMLInputElement> } => ({
    value: form[key],
    onChange: ({ target }) => setForm({ ...form, [key]: target.value })
  });
  return (
    <Sheet
      open
      onClose={onClose}
      title='Edit intro'
      footer={
        <Button
          onClick={() => {
            if (!form.firstName.trim() || !form.lastName.trim() || !form.headline.trim())
              return setError(true);
            editMe({ ...form, pronouns: form.pronouns || undefined });
            updateAccount(me.accountId, { displayName: `${form.firstName.trim()} ${form.lastName.trim()}` });
            onClose();
          }}
        >
          Save
        </Button>
      }
    >
      <div className='space-y-4'>
        <Field
          label='First name'
          required
          error={error && !form.firstName.trim() ? 'First name is a required field' : undefined}
          {...bind('firstName')}
        />
        <Field
          label='Last name'
          required
          error={error && !form.lastName.trim() ? 'Last name is a required field' : undefined}
          {...bind('lastName')}
        />
        <Select
          label='Pronouns'
          value={form.pronouns}
          onChange={({ target }) => setForm({ ...form, pronouns: target.value })}
        >
          {['', 'She/Her', 'He/Him', 'They/Them'].map((p) => (
            <option key={p} value={p}>
              {p || 'Please select'}
            </option>
          ))}
        </Select>
        <Field
          label='Headline'
          required
          maxLength={220}
          error={error && !form.headline.trim() ? 'Headline is a required field' : undefined}
          {...bind('headline')}
        />
        <Field label='Industry' {...bind('industry')} />
        <Field label='Location' {...bind('location')} />
      </div>
    </Sheet>
  );
}
function JobForm({ me, index, onClose }: { me: Me; index: number; onClose: () => void }): React.JSX.Element {
  const [form, setForm] = useState<Position>(me.experience[index] ?? { title: '', company: '', from: '' });
  const [now, setNow] = useState(!me.experience[index]?.to);
  const [error, setError] = useState(false);
  const save = (): void => {
    if (!form.title.trim() || !form.company.trim() || !form.from.trim()) return setError(true);
    const job: Position = { ...form, to: now ? undefined : form.to?.trim() || undefined };
    editMe({
      experience: index < 0 ? [job, ...me.experience] : me.experience.map((p, i) => (i === index ? job : p))
    });
    onClose();
  };
  const need = (value: string): string | undefined =>
    error && !value.trim() ? 'This field is required' : undefined;
  return (
    <Sheet
      open
      onClose={onClose}
      title={index < 0 ? 'Add experience' : 'Edit experience'}
      footer={
        <>
          {index >= 0 && (
            <Button
              look='text'
              className='mr-auto'
              onClick={() => {
                editMe({ experience: me.experience.filter((_, i) => i !== index) });
                onClose();
              }}
            >
              Delete experience
            </Button>
          )}
          <Button onClick={save}>Save</Button>
        </>
      }
    >
      <div className='space-y-4'>
        <Field
          label='Title'
          required
          placeholder='Ex: Retail Sales Manager'
          value={form.title}
          error={need(form.title)}
          onChange={({ target }) => setForm({ ...form, title: target.value })}
        />
        <Field
          label='Company or organization'
          required
          value={form.company}
          error={need(form.company)}
          onChange={({ target }) => setForm({ ...form, company: target.value })}
        />
        <label className='flex items-center gap-2 text-[14px]'>
          <input
            type='checkbox'
            className='size-4 accent-[#057642]'
            checked={now}
            onChange={({ target }) => setNow(target.checked)}
          />{' '}
          I am currently working in this role
        </label>
        <div className='grid grid-cols-2 gap-3'>
          <Field
            label='Start date'
            required
            placeholder='Mar 2024'
            value={form.from}
            error={need(form.from)}
            onChange={({ target }) => setForm({ ...form, from: target.value })}
          />
          <Field
            label='End date'
            disabled={now}
            placeholder={now ? 'Present' : 'Mar 2026'}
            value={now ? '' : (form.to ?? '')}
            onChange={({ target }) => setForm({ ...form, to: target.value })}
          />
        </div>
        <Field
          label='Location'
          value={form.place ?? ''}
          onChange={({ target }) => setForm({ ...form, place: target.value })}
        />
        <Area
          label='Description'
          rows={5}
          max={2000}
          value={form.text ?? ''}
          onChange={({ target }) => setForm({ ...form, text: target.value })}
        />
      </div>
    </Sheet>
  );
}
function SchoolForm({
  me,
  index,
  onClose
}: {
  me: Me;
  index: number;
  onClose: () => void;
}): React.JSX.Element {
  const [form, setForm] = useState<School>(
    me.education[index] ?? { school: '', degree: '', from: '', to: '' }
  );
  const [error, setError] = useState(false);
  const set =
    (key: keyof School): React.ChangeEventHandler<HTMLInputElement> =>
    ({ target }) =>
      setForm({ ...form, [key]: target.value });
  return (
    <Sheet
      open
      onClose={onClose}
      title={index < 0 ? 'Add education' : 'Edit education'}
      footer={
        <>
          {index >= 0 && (
            <Button
              look='text'
              className='mr-auto'
              onClick={() => {
                editMe({ education: me.education.filter((_, i) => i !== index) });
                onClose();
              }}
            >
              Delete education
            </Button>
          )}
          <Button
            onClick={() => {
              if (!form.school.trim()) return setError(true);
              editMe({
                education:
                  index < 0 ? [form, ...me.education] : me.education.map((p, i) => (i === index ? form : p))
              });
              onClose();
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className='space-y-4'>
        <Field
          label='School'
          required
          value={form.school}
          error={error && !form.school.trim() ? 'School is a required field' : undefined}
          onChange={set('school')}
        />
        <Field label='Degree' value={form.degree} onChange={set('degree')} />
        <div className='grid grid-cols-2 gap-3'>
          <Field label='Start year' value={form.from} onChange={set('from')} />
          <Field label='End year (or expected)' value={form.to} onChange={set('to')} />
        </div>
      </div>
    </Sheet>
  );
}

/** Who looked: the last one for free, everybody with Premium. */
export function Viewers(): React.JSX.Element {
  const me = useMe();
  const now = useNow(MINUTE);
  const premium = linkedin.use((s) => !!s.premium);
  const { navigate } = useNav();
  const { named: list, hidden } = profileViews(me, now);
  const total = list.length + hidden;
  return (
    <Page title='Who’s viewed your profile'>
      <p className='px-4 pb-3 text-[14px] text-(--li-soft)'>
        <b className='block text-[24px] leading-8 text-(--li-text)'>{total.toLocaleString('en-US')}</b>{' '}
        Profile viewers in the past 90 days
      </p>
      <ul>
        {list.slice(0, premium ? 60 : 1).map((v) => (
          <Viewer key={`${v.actorId}${v.at}`} id={v.actorId} when={since(v.at, now)} />
        ))}
      </ul>
      {premium && hidden > 0 && (
        <p className='border-t border-(--li-line) px-4 py-3 text-[14px] leading-5 text-(--li-soft)'>
          And {plural(hidden, 'more member')} in private mode.
        </p>
      )}
      {!premium && total > 1 && (
        <div className='m-4 rounded-lg bg-(--li-box) p-4 text-center'>
          <InMark size={28} color='#c37d16' />
          <p className='mt-2 text-[14px] leading-5'>
            {plural(total - 1, 'more member')} viewed your profile. See who they are with Premium.
          </p>
          <Button look='gold' className='mt-3' onClick={() => navigate('/premium')}>
            Try Premium
          </Button>
        </div>
      )}
      {!list.length && (
        <Empty
          art='people'
          title='Nobody yet'
          text='Post something, comment on others or complete your profile, and people will look.'
        />
      )}
    </Page>
  );
}
function Viewer({ id, when }: { id: Id; when: string }): React.JSX.Element {
  const who = useWho(id);
  return (
    <li className='flex items-center gap-3 border-t border-(--li-line) px-4 py-3'>
      <Go to={who.path} label={who.name}>
        <Face id={id} size={56} />
      </Go>
      <div className='min-w-0 flex-1 text-[14px] leading-5'>
        <Go to={who.path} className='font-semibold hover:underline'>
          {who.name}
        </Go>
        <p className='line-clamp-2 text-(--li-soft)'>{who.headline}</p>
        <Small>Viewed {when}</Small>
      </div>
      <ConnectButton id={id} />
    </li>
  );
}
