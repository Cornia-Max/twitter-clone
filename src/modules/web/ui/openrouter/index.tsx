import { useEffect, useState } from 'react';
import cn from 'clsx';
import { ArrowRight } from 'lucide-react';
import { restrictionOf, useAccount } from '@/world/accounts';
import { playerEmail } from '@/world/comms';
import { BrandLogo } from '@/ui/brand-logo';
import { RealPage } from '../shared/real-page';
import { readRoute, safeNext } from '../shared/route';
import { hasAccount, isEmail, useSignIn } from '../shared/sign-in';
import { ActivityPage, CreditsPage, KeysPage, SupportPage } from './account';
import { ChatPage } from './chat';
import { fullName, useModels } from './engine/models';
import { SERVICE } from './engine/state';
import {
  Button,
  Card,
  day,
  ErrorNote,
  Field,
  focus,
  Input,
  MakerLogo,
  Mark,
  price,
  size,
  useTheme
} from './kit';
import { ModelPage } from './model';
import { ComparePage, ModelsPage } from './models';
import { RankingsPage } from './rankings';
import { Shell } from './shell';
import type { SurfaceProps } from '@/contracts/module';
import type { Go } from './kit';

function Leave({ to, go }: { to: string; go: Go }): null {
  useEffect(() => go(to, { replace: true }));
  return null;
}

function Home({ go }: { go: Go }): React.JSX.Element {
  const { data = [] } = useModels();
  const account = useAccount(SERVICE);
  const newest = data
    .filter((m) => /^(anthropic|openai|google|x-ai|deepseek|qwen|mistralai|meta)\//.test(m.id))
    .toSorted((a, b) => b.createdAt - a.createdAt)
    .slice(0, 6);
  return (
    <div className='mx-auto max-w-6xl px-5 pb-20'>
      <section className='mx-auto max-w-3xl pt-16 text-center @3xl:pt-24'>
        <h1 className='font-(family-name:--head) text-[44px] leading-[1.05] font-bold tracking-[-0.035em] text-balance @3xl:text-[76px]'>
          The future is multi-model
        </h1>
        <p className='mx-auto mt-5 max-w-xl text-base leading-7 text-(--soft) @3xl:text-lg'>
          Run all your AI workloads on one neutral platform, with the best model at the best intelligence per
          dollar.
        </p>
        <div className='mt-7 flex justify-center gap-2'>
          <Button
            look='primary'
            className='h-10 px-5'
            onClick={() => go(account ? '/settings/keys' : '/sign-up?next=%2Fsettings%2Fkeys')}
          >
            Get API key
          </Button>
          <Button className='h-10 px-5' onClick={() => go('/models')}>
            Explore models
          </Button>
        </div>
      </section>
      {newest.length > 0 && (
        <section className='mt-16'>
          <div className='mb-4 flex items-center justify-between'>
            <h2 className='font-(family-name:--head) text-2xl font-bold tracking-[-0.02em]'>New models</h2>
            <Button look='ghost' onClick={() => go('/models')}>
              All {data.length} <ArrowRight size={14} />
            </Button>
          </div>
          <div className='grid gap-3 @2xl:grid-cols-2 @4xl:grid-cols-3'>
            {newest.map((m) => (
              <button
                key={m.id}
                type='button'
                onClick={() => go(`/${m.id}`)}
                className={cn(
                  focus,
                  'rounded-lg border border-(--line) bg-(--card) p-4 text-left hover:border-(--edge)'
                )}
              >
                <span className='flex items-center gap-2.5 text-[15px] font-semibold'>
                  <MakerLogo author={m.id.split('/')[0]} name={m.vendor} size={24} />{' '}
                  <span className='truncate'>{fullName(m)}</span>
                </span>
                <span className='mt-2 line-clamp-2 text-(--soft)'>{m.description}</span>
                <span className='mt-3 flex flex-wrap gap-x-4 text-xs text-(--muted)'>
                  <span>{day(m.createdAt)}</span>
                  <span>{size(m.contextLength)} context</span>
                  <span>
                    {price(m.inputPerMUsd)} / {price(m.outputPerMUsd)} per 1M
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
      <section className='mt-16 grid gap-3 @3xl:grid-cols-3'>
        {[
          ['1', 'Sign up', 'Create an account to get started. One account for all models.'],
          ['2', 'Buy credits', 'Credits can be used with any model or provider.'],
          ['3', 'Get your API key', 'Create a key and start making requests. It works like the OpenAI API.']
        ].map(([n, title, text]) => (
          <Card key={n} className='p-5'>
            <span className='grid size-7 place-items-center rounded-full bg-(--chosen) font-semibold text-(--violet)'>
              {n}
            </span>
            <h3 className='mt-3 text-base font-semibold'>{title}</h3>
            <p className='mt-1 text-(--soft)'>{text}</p>
          </Card>
        ))}
      </section>
    </div>
  );
}

function SignIn({
  mode,
  next,
  go
}: {
  mode: 'sign-in' | 'sign-up';
  next: string;
  go: Go;
}): React.JSX.Element {
  const [email, setEmail] = useState(() => playerEmail()?.email ?? '');
  const [code, setCode] = useState<string | null>(null);
  const target = safeNext(next, '/');
  const auth = useSignIn({
    service: SERVICE,
    label: 'OpenRouter',
    onDone: () => go(target, { replace: true })
  });
  const fresh = mode === 'sign-up';
  const send = (): void => {
    if (!isEmail(email)) return auth.setError('Enter a valid email address.');
    if (!fresh && !hasAccount(SERVICE, email)) return auth.setError("Couldn't find your account.");
    if (auth.sendTo(email)) setCode('');
  };
  return (
    <div className='mx-auto max-w-[400px] px-4 py-12'>
      <Card className='p-7'>
        <Mark size={36} />
        <h1 className='mt-4 text-lg font-semibold'>
          {code !== null ? 'Check your email' : fresh ? 'Create your account' : 'Sign in to OpenRouter'}
        </h1>
        <p className='text-(--soft)'>
          {code !== null
            ? `Enter the code we sent to ${email}`
            : fresh
              ? 'Welcome! Fill in your email to get started.'
              : 'Welcome back! Sign in to continue.'}
        </p>
        {code === null && (
          <>
            <div className='mt-6 grid grid-cols-2 gap-2'>
              <Button className='h-9' onClick={() => void auth.github()}>
                <BrandLogo brand='github' size={16} mono /> GitHub
              </Button>
              <Button className='h-9' busy={auth.busy === 'google'} onClick={() => void auth.google()}>
                <BrandLogo brand='google' size={16} /> Google
              </Button>
            </div>
            <p className='my-5 flex items-center gap-3 text-(--muted)'>
              <span className='h-px flex-1 bg-(--line)' /> or <span className='h-px flex-1 bg-(--line)' />
            </p>
          </>
        )}
        <form
          className={cn('grid gap-4', code !== null && 'mt-6')}
          onSubmit={(event) => {
            event.preventDefault();
            if (code === null) return send();
            void auth.confirm(code, {
              name: playerEmail()?.name ?? email.split('@')[0],
              email: email.trim()
            });
          }}
        >
          {code === null ? (
            <Field label='Email address'>
              {(id) => (
                <Input
                  id={id}
                  type='email'
                  autoComplete='email'
                  placeholder='Enter your email address'
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              )}
            </Field>
          ) : (
            <Field label='Code'>
              {(id) => (
                <Input
                  id={id}
                  autoFocus
                  inputMode='numeric'
                  autoComplete='one-time-code'
                  maxLength={6}
                  className='text-center tracking-[0.5em]'
                  value={code}
                  onChange={(e) => {
                    auth.setError(null);
                    setCode(e.target.value.replace(/\D/g, ''));
                  }}
                />
              )}
            </Field>
          )}
          {auth.error && <ErrorNote>{auth.error}</ErrorNote>}
          <Button
            type='submit'
            look='primary'
            className='h-9'
            busy={auth.busy === 'email'}
            disabled={code === null ? !email : code.length < 6}
          >
            Continue
          </Button>
          {code !== null && (
            <Button look='ghost' disabled={auth.waitSeconds > 0} onClick={() => auth.sendTo(email)}>
              {auth.waitSeconds > 0 ? `Resend code (${auth.waitSeconds})` : 'Resend code'}
            </Button>
          )}
        </form>
      </Card>
      <p className='mt-5 text-center text-(--soft)'>
        {fresh ? 'Already have an account?' : 'Don’t have an account?'}{' '}
        <button
          type='button'
          className={cn(focus, 'font-medium text-(--violet) hover:underline')}
          onClick={() =>
            go(`${fresh ? '/sign-in' : '/sign-up'}${next ? `?next=${encodeURIComponent(next)}` : ''}`)
          }
        >
          {fresh ? 'Sign in' : 'Sign up'}
        </button>
      </p>
    </div>
  );
}

/** Pages of the real site that hold nothing of the player: rankings with live numbers, the documentation, prices. */
const REAL =
  /^(rankings|docs|pricing|about|privacy|terms|blog|announcements|apps|enterprise|careers|providers|collections)$/;

export default function OpenRouter({ path, navigate }: SurfaceProps): React.JSX.Element {
  const account = useAccount(SERVICE);
  const theme = useTheme();
  const { segments, query } = readRoute(path);
  const [first = '', second = '', third = ''] = segments;
  const go: Go = (to, options) => navigate(to, options);
  const page = (title: string, content: React.JSX.Element, fixed = false): React.JSX.Element => (
    <Shell title={title} path={path} go={go} fixed={fixed}>
      {content}
    </Shell>
  );

  if (first === 'rankings' && query.get('view') !== 'usage')
    return page('Rankings', <RankingsPage go={go} />);
  // The real pages have their own header, and its links lead back here.
  if (REAL.test(first))
    return (
      <div
        className={cn(theme, 'h-full')}
        data-page-title={`${first[0].toUpperCase()}${first.slice(1)} | OpenRouter`}
      >
        <RealPage
          url={`https://openrouter.ai${first === 'rankings' ? '/rankings' : path}`}
          navigate={navigate}
          inside={(target) =>
            /^(www\.)?openrouter\.ai$/.test(target.host)
              ? `${target.pathname}${target.search}${target.hash}`
              : null
          }
          otherwise={
            <Shell title='OpenRouter' path={path} go={go}>
              <div className='px-6 py-24 text-center'>
                <p className='font-medium'>This page cannot be reached right now.</p>
                <Button className='mt-4 h-9' onClick={() => go('/models')}>
                  Browse models
                </Button>
              </div>
            </Shell>
          }
        />
      </div>
    );
  if (first === 'sign-in' || first === 'sign-up') {
    const next = query.get('next') ?? '';
    return account ? (
      <Leave to={safeNext(next, '/')} go={go} />
    ) : (
      page(
        first === 'sign-up' ? 'Sign up' : 'Sign in',
        <SignIn key={first} mode={first} next={next} go={go} />
      )
    );
  }
  const personal =
    first === 'keys' || (first === 'settings' && second === 'keys')
      ? 'keys'
      : first === 'credits' || (first === 'settings' && second === 'credits')
        ? 'credits'
        : ['activity', 'chat', 'support', 'settings'].includes(first)
          ? first
          : '';
  if (personal) {
    if (!account) return <Leave to={`/sign-in?next=${encodeURIComponent(path)}`} go={go} />;
    const restriction = restrictionOf(SERVICE);
    if (restriction && restriction.kind !== 'limited' && personal !== 'support')
      return page(
        'Account',
        <div className='mx-auto grid max-w-lg gap-4 px-5 py-20'>
          <ErrorNote>
            Your account is {restriction.kind === 'banned' ? 'closed' : 'suspended'}. {restriction.reason}
          </ErrorNote>
          <Button className='h-9 justify-self-start' onClick={() => go('/support')}>
            Contact support
          </Button>
        </div>
      );
    if (personal === 'keys') return page('API Keys', <KeysPage path='/settings/keys' go={go} />);
    if (personal === 'credits') return page('Credits', <CreditsPage path='/settings/credits' go={go} />);
    if (personal === 'activity') return page('Activity', <ActivityPage path='/activity' go={go} />);
    if (personal === 'support') return page('Support', <SupportPage path='/support' go={go} />);
    if (personal === 'settings') return <Leave to='/settings/keys' go={go} />;
    const wanted = (query.get('models') ?? '').split(',').filter(Boolean);
    const room = query.get('room') ?? undefined;
    return page('Chat', <ChatPage key={wanted.join()} roomId={room} wanted={wanted} go={go} />, true);
  }
  if (!first) return page('The future is multi-model', <Home go={go} />);
  if (first === 'models')
    return page(
      'Models',
      <ModelsPage key={query.get('q') ?? ''} start={query.get('q') ?? undefined} go={go} />,
      true
    );
  if (first === 'compare') {
    const rest = segments.slice(1);
    const ids = Array.from(
      { length: Math.min(3, Math.floor(rest.length / 2)) },
      (_, i) => `${rest[i * 2]}/${rest[i * 2 + 1]}`
    );
    return ids.length ? page('Compare', <ComparePage ids={ids} go={go} />) : <Leave to='/models' go={go} />;
  }
  if (second)
    return page(
      `${first}/${second}`,
      <ModelPage key={`${first}/${second}`} id={`${first}/${second}`} section={third} go={go} />
    );
  return page(first, <ModelsPage key={first} author={first.toLowerCase()} go={go} />, true);
}
