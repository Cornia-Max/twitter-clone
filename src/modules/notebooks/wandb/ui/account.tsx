import { useState } from 'react';
import { ArrowLeft, Copy, KeyRound, Plus, Trash2 } from 'lucide-react';
import { continueWithGoogle, openUrl } from '@/os/api';
import { currentAccount } from '@/world/accounts';
import { BrandLogo } from '@/ui/brand-logo';
import { copyText } from '@/ui/code-block';
import { shortDate } from '@/ui/format';
import { createKey, deleteKey, enter, entityOf, rename, SERVICE, wandb, wandbKeys } from '../engine/state';
import { Button, Input, Mark, Modal } from './kit';
import { PersonalNav } from './shell';
import type { SimAccount } from '@/contracts/identity';
import type { ApiKey } from '../engine/state';
import type { Go } from './shell';

/** One page for "Sign up" and "Log in": the providers know who has an account. */
export function Entry({
  mode,
  go,
  next
}: {
  mode: 'signup' | 'login';
  go: Go;
  next: string;
}): React.JSX.Element {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const arrive = async (person: Parameters<typeof enter>[0]): Promise<void> => {
    await enter(person);
    go(next, { replace: true });
  };
  const google = async (): Promise<void> => {
    setBusy(true);
    setError('');
    const person = await continueWithGoogle({ service: SERVICE, appName: 'Weights & Biases' });
    setBusy(false);
    if (person) await arrive({ ...person, via: 'google' });
  };
  const github = (): void => {
    const account = currentAccount('github');
    if (account?.email)
      void arrive({
        name: account.displayName,
        email: account.email,
        avatarUrl: account.avatarUrl,
        via: 'system'
      });
    else setError('You are not signed in to GitHub in this browser.');
  };
  const signup = mode === 'signup';
  return (
    <div className='h-full overflow-y-auto bg-(--w-page)'>
      <div className='mx-auto flex min-h-full max-w-[420px] flex-col justify-center px-5 py-10'>
        <button type='button' className='mb-8 flex items-center gap-2 self-center' onClick={() => go('/')}>
          <Mark className='h-6' />
          <span className='text-2xl font-bold text-(--w-strong)'>Forge</span>
        </button>
        <div className='rounded-lg border border-(--w-line) bg-(--w-card) p-6'>
          <h1 className='text-center text-2xl font-semibold text-(--w-strong)'>
            {signup ? 'Create your account' : 'Log in to Weights & Biases'}
          </h1>
          <p className='mt-1 text-center text-base text-(--w-quiet)'>
            {signup ? 'Free for personal use.' : 'Welcome back.'}
          </p>
          <div className='mt-6 grid gap-3'>
            <Button
              className='h-11 border border-(--w-line) bg-(--w-card)!'
              disabled={busy}
              onClick={() => void google()}
            >
              <BrandLogo brand='google' size={20} /> Continue with Google
            </Button>
            <Button className='h-11 border border-(--w-line) bg-(--w-card)!' disabled={busy} onClick={github}>
              <BrandLogo brand='github' size={20} /> Continue with GitHub
            </Button>
          </div>
          {error && (
            <p role='alert' className='mt-4 rounded bg-(--w-bad-bg) px-3 py-2 text-(--w-bad)'>
              {error}{' '}
              <button type='button' className='underline' onClick={() => openUrl('https://github.com/login')}>
                Open github.com
              </button>
            </p>
          )}
          <p className='mt-6 text-center text-sm text-(--w-quiet)'>
            {signup ? 'Already have an account?' : 'New here?'}{' '}
            <button
              type='button'
              className='text-(--w-link) underline'
              onClick={() => go(signup ? '/login' : '/signup', { replace: true })}
            >
              {signup ? 'Log in' : 'Sign up'}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}

function KeyMade({ made, onClose }: { made: ApiKey; onClose: () => void }): React.JSX.Element {
  const [copied, setCopied] = useState(false);
  return (
    <Modal
      title='Your new API key'
      onClose={onClose}
      buttons={
        <Button tone='primary' onClick={onClose}>
          Done
        </Button>
      }
    >
      <p className='text-(--w-quiet)'>
        This key is shown once. Copy it now and paste it where{' '}
        <code className='font-mono text-sm'>wandb login</code> asks for it.
      </p>
      <div className='mt-4 flex gap-2'>
        <Input
          readOnly
          aria-label='API key'
          value={made.key}
          className='font-mono text-sm'
          onFocus={(event) => event.target.select()}
        />
        <Button icon={Copy} autoFocus onClick={() => void copyText(made.key).then((ok) => setCopied(ok))}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </Modal>
  );
}

function Keys(): React.JSX.Element {
  const keys = wandbKeys.use((s) => s.items);
  const [name, setName] = useState('');
  const [made, setMade] = useState<ApiKey | null>(null);
  const [leaving, setLeaving] = useState<ApiKey | null>(null);
  return (
    <>
      <form
        className='flex flex-wrap gap-2'
        onSubmit={(event) => {
          event.preventDefault();
          setMade(createKey(name));
          setName('');
        }}
      >
        <Input
          aria-label='Name of the new key'
          placeholder='What is it for? e.g. training machine'
          value={name}
          maxLength={60}
          onChange={(event) => setName(event.target.value)}
          className='max-w-80 flex-1'
        />
        <Button tone='primary' type='submit' icon={Plus}>
          New key
        </Button>
      </form>
      {!keys.length && <p className='mt-4 text-(--w-quiet)'>You have no API keys yet.</p>}
      <ul className='mt-4'>
        {keys.map((item) => (
          <li key={item.id} className='flex items-center gap-3 border-t border-(--w-line) py-2.5'>
            <KeyRound size={18} strokeWidth={1.6} className='shrink-0 text-(--w-faint)' />
            <span className='min-w-0 flex-1'>
              <span className='block truncate font-semibold text-(--w-strong)'>{item.name}</span>
              <span className='block truncate font-mono text-xs text-(--w-faint)'>
                {item.key.slice(0, 14)}… · created {shortDate(item.createdAt)}
              </span>
            </span>
            <Button
              tone='plain'
              icon={Trash2}
              aria-label={`Delete ${item.name}`}
              onClick={() => setLeaving(item)}
            />
          </li>
        ))}
      </ul>
      {made && <KeyMade made={made} onClose={() => setMade(null)} />}
      {leaving && (
        <Modal
          title={`Delete “${leaving.name}”?`}
          onClose={() => setLeaving(null)}
          buttons={
            <>
              <Button onClick={() => setLeaving(null)}>Cancel</Button>
              <Button
                tone='danger'
                onClick={() => {
                  deleteKey(leaving.id);
                  setLeaving(null);
                }}
              >
                Delete key
              </Button>
            </>
          }
        >
          <p>Machines that log in with this key will have to log in again.</p>
        </Modal>
      )}
    </>
  );
}

/** wandb.ai/authorize, where `wandb login` sends people. */
export function Authorize({ go }: { go: Go }): React.JSX.Element {
  return (
    <div className='min-h-0 flex-1 overflow-y-auto'>
      <div className='mx-auto max-w-2xl px-5 py-10'>
        <button
          type='button'
          className='mb-5 flex items-center gap-1.5 text-(--w-link)'
          onClick={() => go('/')}
        >
          <ArrowLeft size={16} /> Home
        </button>
        <h1 className='text-2xl font-semibold text-(--w-strong)'>Authorize a machine</h1>
        <p className='mt-2 text-base leading-6 text-(--w-quiet)'>
          Create an API key and paste it into the terminal that is waiting for it. Give each machine its own
          key, so that you can take one back without logging out the others.
        </p>
        <pre className='mt-5 overflow-x-auto rounded-md border border-(--w-line) bg-(--w-card) p-4 font-mono text-sm leading-6'>
          {'pip install wandb\nwandb login'}
        </pre>
        <section className='mt-6 rounded-md border border-(--w-line) bg-(--w-card) p-5'>
          <h2 className='mb-3 text-lg font-semibold text-(--w-strong)'>API keys</h2>
          <Keys />
        </section>
      </div>
    </div>
  );
}

export function SettingsPage({ me, go }: { me: SimAccount; go: Go }): React.JSX.Element {
  const theme = wandb.use((s) => s.theme);
  const [name, setName] = useState(me.displayName);
  const card = 'rounded-md border border-(--w-line) bg-(--w-card) p-5';
  return (
    <div className='flex min-h-0 flex-1 flex-col @3xl:flex-row'>
      <PersonalNav at='settings' go={go} entity={entityOf(me)} />
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto flex max-w-3xl flex-col gap-5 px-5 py-8'>
          <h1 className='text-2xl font-semibold text-(--w-strong)'>User settings</h1>
          <section className={card}>
            <h2 className='text-lg font-semibold text-(--w-strong)'>Profile</h2>
            <form
              className='mt-3 grid gap-3'
              onSubmit={(event) => {
                event.preventDefault();
                if (name.trim()) rename(me, name.trim());
              }}
            >
              <label className='grid gap-1 text-sm font-semibold'>
                Full name
                <Input
                  value={name}
                  maxLength={60}
                  onChange={(event) => setName(event.target.value)}
                  className='font-normal'
                />
              </label>
              <p className='text-sm text-(--w-quiet)'>
                Username <b>{entityOf(me)}</b> · {me.email}
              </p>
              <Button
                tone='primary'
                type='submit'
                className='justify-self-start'
                disabled={!name.trim() || name.trim() === me.displayName}
              >
                Save
              </Button>
            </form>
          </section>
          <section className={card}>
            <h2 className='text-lg font-semibold text-(--w-strong)'>Appearance</h2>
            <div role='radiogroup' aria-label='Appearance' className='mt-3 flex flex-wrap gap-4'>
              {(['light', 'dark', 'system'] as const).map((id) => (
                <label key={id} className='flex items-center gap-2'>
                  <input
                    type='radio'
                    name='wandb-theme'
                    checked={theme === id}
                    onChange={() => wandb.set((s) => void (s.theme = id))}
                    className='size-4 accent-(--w-primary)'
                  />
                  {{ light: 'Light mode', dark: 'Dark mode', system: 'Follow the phone' }[id]}
                </label>
              ))}
            </div>
          </section>
          <section className={card}>
            <h2 className='mb-3 text-lg font-semibold text-(--w-strong)'>API keys</h2>
            <Keys />
          </section>
        </div>
      </div>
    </div>
  );
}

/** Where to go after logging in: only places on this site. */
export function nextOf(path: string): string {
  const wanted = new URLSearchParams(path.split('?')[1] ?? '').get('redirect') ?? '/';
  return /^\/(?!\/)/.test(wanted) ? wanted : '/';
}
