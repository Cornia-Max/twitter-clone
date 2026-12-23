import { useState } from 'react';
import cn from 'clsx';
import { useCompany } from '@/world/company';
import { LICENSES } from '../../data/facets';
import { createOrg, mayPost, nameProblem } from '../../engine/account';
import { namespaces, useMe } from '../../engine/me';
import { nounOf, repoNameProblem, tidyName } from '../../engine/names';
import { createRepo } from '../../engine/repos';
import { SPACE_TEMPLATES } from '../../engine/space-templates';
import { findRepo, pathOf, repos } from '../../engine/state';
import { SPACE_COLOURS, gradientOf } from '../cards';
import {
  A,
  btn,
  btnBlack,
  Busy,
  Field,
  Icon,
  input,
  line,
  link,
  Notice,
  TextInput,
  useNav,
  wrap
} from '../kit';
import { Confirm } from '../repo/thread';
import { AvatarPicker } from './auth';
import { EmojiPicker } from '@/ui/emoji-picker';
import type { ReactNode } from 'react';
import type { RepoType } from '@/contracts/hub';
import type { IconName } from '../../data/icons';

const Page = ({
  title,
  text,
  icon,
  children
}: {
  title: string;
  text: ReactNode;
  icon: IconName;
  children: ReactNode;
}): React.JSX.Element => (
  <main className={cn(wrap, 'max-w-2xl! flex-1 py-12')}>
    <header className='mb-8 text-center'>
      <Icon name={icon} className='mx-auto mb-3 text-4xl text-gray-400' />
      <h1 className='text-2xl font-semibold'>{title}</h1>
      <p className='mt-1 text-gray-500'>{text}</p>
    </header>
    {children}
  </main>
);

export function SignInFirst({ to }: { to: string }): React.JSX.Element {
  return (
    <main className={cn(wrap, 'max-w-xl! flex-1 py-16 text-center')}>
      <h1 className='text-2xl font-semibold'>Log in to continue</h1>
      <p className='mt-2 text-gray-500'>You need a Hugging Face account for this page.</p>
      <p className='mt-5 flex justify-center gap-2'>
        <A to={`/login?next=${to}`} className={btn}>
          Log In
        </A>
        <A to={`/join?next=${to}`} className={btn}>
          Sign Up
        </A>
      </p>
    </main>
  );
}

const TEXT: Record<RepoType, string> = {
  model: 'A repository contains all model files, including the revision history.',
  dataset: 'A repository contains all dataset files, including the revision history.',
  space: 'Spaces are Git repositories that host application code for Machine Learning demos.'
};
const SDKS = [
  { id: 'gradio', name: 'Gradio', hint: 'Python apps. Start when somebody opens their page.' },
  { id: 'docker', name: 'Docker', hint: 'Containers. Published here, started on your own machine.' },
  { id: 'static', name: 'Static', hint: 'HTML, CSS and JavaScript. Runs right on its page.' }
] as const;

export function NewRepo({ type }: { type: RepoType }): React.JSX.Element {
  const me = useMe();
  const { navigate, query } = useNav();
  const owners = me ? namespaces(me) : [];
  const wanted = query.get('owner');
  const [owner, setOwner] = useState(owners.find((name) => name === wanted) ?? owners[0] ?? '');
  const [name, setName] = useState(query.get('name') ?? '');
  const [licence, setLicence] = useState('');
  const [hidden, setHidden] = useState(false);
  const [short, setShort] = useState('');
  const [sdk, setSdk] = useState<(typeof SDKS)[number]['id']>('gradio');
  const [template, setTemplate] = useState(
    SPACE_TEMPLATES.find(({ id }) => id === query.get('template'))?.id ?? 'blank'
  );
  const [model, setModel] = useState(query.get('model') ?? '');
  const [look, setLook] = useState({ emoji: '🚀', from: 'indigo', to: 'pink' });
  const [error, setError] = useState<string | null>(null);
  const noun = nounOf(type);
  const models = Object.values(repos.get().byKey)
    .filter((repo) => repo.type === 'model' && !repo.deletedAt && owners.includes(repo.owner))
    .map(({ id }) => id);
  const slug = type === 'model' ? 'new' : `new-${type}`;
  if (!me) return <SignInFirst to={`/${slug}`} />;
  const space = type === 'space';
  return (
    <Page
      title={`Create a new ${space ? 'Space' : `${type} repository`}`}
      text={TEXT[type]}
      icon={`${type}s`}
    >
      {!mayPost(me) ? (
        <Confirm />
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const problem = repoNameProblem(name.trim());
            if (problem) return setError(problem);
            const app = space && sdk === 'gradio' && SPACE_TEMPLATES.find(({ id }) => id === template);
            if (app && app.id !== 'blank' && !/^[\w.-]+\/[\w.-]+$/.test(model.trim()))
              return setError('Name the model of the template as owner/name.');
            const done = createRepo({
              id: `${owner}/${name.trim()}`,
              type,
              private: hidden,
              license: licence || undefined,
              ...(space && {
                space: {
                  sdk,
                  emoji: look.emoji,
                  colorFrom: look.from,
                  colorTo: look.to,
                  short: short.trim() || undefined,
                  files: app
                    ? app.files(
                        model.trim(),
                        findRepo('model', model.trim())?.meta.tags.includes('custom_code')
                      )
                    : undefined
                }
              })
            });
            if (!done.ok) return setError(done.error);
            navigate(`${pathOf(type, done.repo.id)}${space ? '' : '/tree/main'}`, { replace: true });
          }}
        >
          <div className='grid grid-cols-[minmax(7rem,1fr)_auto_2fr] items-end gap-x-3'>
            <label>
              <span className='mb-1 block font-medium'>Owner</span>
              <select
                aria-label='Owner'
                className={input}
                value={owner}
                onChange={(event) => setOwner(event.target.value)}
              >
                {owners.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <span className='pb-2 text-gray-400'>/</span>
            <label>
              <span className='mb-1 block font-medium'>
                {noun === 'Space' ? 'Space' : `${noun[0].toUpperCase()}${noun.slice(1)}`} name
              </span>
              <TextInput
                autoFocus
                value={name}
                placeholder={`New ${noun} name`}
                autoComplete='off'
                onChange={(event) => (setName(event.target.value), setError(null))}
              />
            </label>
          </div>
          <p
            role={error ? 'alert' : undefined}
            className={cn(
              'mt-1 mb-5 min-h-5 text-sm',
              error ? 'text-red-600 dark:text-red-400' : 'text-gray-500'
            )}
          >
            {error ?? (name && tidyName(name) !== name ? `Suggestion: ${tidyName(name)}` : '')}
          </p>
          {space && (
            <Field label='Short description' hint={`${short.length} / 60`}>
              <TextInput
                value={short}
                maxLength={60}
                placeholder='Short Description'
                onChange={(event) => setShort(event.target.value)}
              />
            </Field>
          )}
          <Field label='License'>
            <select className={input} value={licence} onChange={(event) => setLicence(event.target.value)}>
              <option value=''>License</option>
              {LICENSES.filter(({ id }) => id !== 'other').map(({ id, name: label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          {space && (
            <>
              <fieldset className='mb-5'>
                <legend className='mb-2 font-medium'>Select the Space SDK</legend>
                <div className='grid gap-3 @lg:grid-cols-3'>
                  {SDKS.map(({ id, name: label, hint }) => (
                    <label
                      key={id}
                      className={cn(
                        'cursor-pointer rounded-lg border-2 p-3 text-sm',
                        sdk === id ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/30' : line
                      )}
                    >
                      <input
                        type='radio'
                        name='sdk'
                        className='sr-only'
                        checked={sdk === id}
                        onChange={() => setSdk(id)}
                      />
                      <span className='block text-base font-semibold'>{label}</span>
                      <span className='text-gray-500'>{hint}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              {sdk === 'gradio' && (
                <div className='mb-5 grid gap-3 @lg:grid-cols-2'>
                  <label className='font-medium'>
                    <span className='mb-1 block'>Gradio template</span>
                    <select
                      className={input}
                      value={template}
                      onChange={(event) => (
                        setTemplate(event.target.value as typeof template),
                        setError(null)
                      )}
                    >
                      {SPACE_TEMPLATES.map(({ id, name: label }) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {template !== 'blank' && (
                    <label className='font-medium'>
                      <span className='mb-1 block'>Model</span>
                      <TextInput
                        value={model}
                        list='space-models'
                        placeholder='owner/name'
                        autoCapitalize='off'
                        onChange={(event) => (setModel(event.target.value), setError(null))}
                      />
                      <datalist id='space-models'>
                        {models.map((id) => (
                          <option key={id} value={id} />
                        ))}
                      </datalist>
                    </label>
                  )}
                </div>
              )}
              <div className='mb-6 flex flex-wrap items-center gap-3'>
                <EmojiPicker
                  align='start'
                  side='bottom'
                  onPick={(emoji) => setLook({ ...look, emoji })}
                  trigger={
                    <button
                      type='button'
                      aria-label='Choose an emoji'
                      className='flex h-20 w-32 cursor-pointer items-center justify-center rounded-xl text-4xl'
                      style={{ background: gradientOf([look.from, look.to]) }}
                    >
                      {look.emoji}
                    </button>
                  }
                />
                {(['from', 'to'] as const).map((side) => (
                  <label key={side} className='text-sm text-gray-500'>
                    Color {side}
                    <select
                      className={cn(input, 'mt-1')}
                      value={look[side]}
                      onChange={(event) => setLook({ ...look, [side]: event.target.value })}
                    >
                      {SPACE_COLOURS.map((colour) => (
                        <option key={colour}>{colour}</option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </>
          )}
          <fieldset className={cn('mb-6 space-y-4 border-t pt-6', line)}>
            {[
              {
                value: false,
                label: 'Public',
                icon: 'models' as const,
                hint: `Anyone on the internet can see this ${noun}. Only you (personal) or members of your organization (organization) can commit.`
              },
              {
                value: true,
                label: 'Private',
                icon: 'lock' as const,
                hint: `Only you (personal) or members of your organization (organization) can see and commit to this ${noun}.`
              }
            ].map(({ value, label, icon, hint }) => (
              <label key={label} className='flex cursor-pointer items-start gap-3'>
                <input
                  type='radio'
                  name='visibility'
                  className='mt-1.5'
                  checked={hidden === value}
                  onChange={() => setHidden(value)}
                />
                <Icon name={icon} className='mt-1 text-xl text-gray-400' />
                <span>
                  <span className='font-medium'>{label}</span>
                  <span className='block text-sm text-gray-500'>{hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <p className='mb-4 text-sm text-gray-500'>{`Once your ${noun} is created, you can upload your files using the web interface or git.`}</p>
          <button type='submit' className={btnBlack} disabled={!name.trim()}>
            Create {noun}
          </button>
        </form>
      )}
    </Page>
  );
}

const KINDS = ['Company', 'University', 'Classroom', 'Non-profit', 'Community', 'Government'];

export function NewOrg(): React.JSX.Element {
  const me = useMe();
  const company = useCompany();
  const { navigate } = useNav();
  const [name, setName] = useState(company ? tidyName(company.name) : '');
  const [fullName, setFullName] = useState(company?.name ?? '');
  const [kind, setKind] = useState(company ? 'Company' : 'Community');
  const [website, setWebsite] = useState(company?.domain ? `https://${company.domain}` : '');
  const [interests, setInterests] = useState('');
  const [avatarUrl, setAvatar] = useState(company?.logoUrl);
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!me) return <SignInFirst to='/organizations/new' />;
  return (
    <Page
      title='Create a new organization'
      text='Share your models, datasets and Spaces with your team, under one name.'
      icon='orgs'
    >
      {!mayPost(me) ? (
        <Confirm />
      ) : (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            const done = await createOrg({
              name: name.trim(),
              fullName: fullName.trim(),
              kind,
              website: website.trim() || undefined,
              interests: interests.trim() || undefined,
              avatarUrl,
              companyId: company && tidyName(company.name) === tidyName(fullName) ? company.id : undefined
            });
            setBusy(false);
            if (!done.ok) return setError(done.error);
            navigate(`/${done.org.name}`, { replace: true });
          }}
        >
          <Field
            label='Organization Username'
            error={error}
            hint={name.trim() ? `huggingface.co/${name.trim()}` : undefined}
          >
            <TextInput
              autoFocus
              value={name}
              autoComplete='off'
              onChange={(event) => (setName(event.target.value), setError(null))}
              onBlur={() => name.trim() && void nameProblem(name.trim(), 'org').then(setError)}
            />
          </Field>
          <Field label='Organization Full name'>
            <TextInput value={fullName} onChange={(event) => setFullName(event.target.value)} />
          </Field>
          <Field label='Organization type'>
            <select className={input} value={kind} onChange={(event) => setKind(event.target.value)}>
              {KINDS.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </Field>
          <AvatarPicker org name={name || 'org'} value={avatarUrl} onChange={setAvatar} />
          <Field label='Homepage (optional)'>
            <TextInput
              value={website}
              placeholder='https://'
              onChange={(event) => setWebsite(event.target.value)}
            />
          </Field>
          <Field label='AI & ML interests (optional)'>
            <TextInput value={interests} onChange={(event) => setInterests(event.target.value)} />
          </Field>
          <label className='mb-5 flex items-start gap-2 text-sm'>
            <input
              type='checkbox'
              className='mt-1'
              checked={agreed}
              onChange={(event) => setAgreed(event.target.checked)}
            />
            <span>
              I have read and agree with the{' '}
              <A to='/terms-of-service' className={link}>
                Terms of Service
              </A>{' '}
              and I am allowed to create this organization
            </span>
          </label>
          {!company && (
            <Notice className='mb-5'>
              This can be a team, a project or a company you have not founded yet.
            </Notice>
          )}
          <button
            type='submit'
            className={btnBlack}
            disabled={busy || !agreed || !name.trim() || !fullName.trim()}
          >
            {busy ? <Busy /> : 'Create Organization'}
          </button>
        </form>
      )}
    </Page>
  );
}
