import { useState } from 'react';
import { tryService } from '@/kernel/services';
import { accountsOf, createAccount, signIn } from '@/world/accounts';
import { playerEmail } from '@/world/comms';
import { currentCompany } from '@/world/company';
import { getPlayer, playerName } from '@/world/player';
import { PayWith } from '@/ui/pay-with';
import { launch } from '../engine/bounty';
import { hostOf } from '../engine/look';
import { PAY_LOOK, Button, Input, Labelled, Mark, Problem, TextArea } from './kit';
import { BountyFields, toTable } from './program';
import type { PaySource } from '@/contracts/money';
import type { Amounts } from './program';
import type { ReactNode } from 'react';

const Frame = ({ title, children }: { title: string; children: ReactNode }): React.JSX.Element => (
  <div className='min-h-full overflow-y-auto bg-[#f6f7f9]'>
    <header className='flex h-[62px] items-center gap-2 bg-(--ink) px-5 text-white'>
      <Mark size={26} /> <b className='text-[17px] font-semibold'>HackerOne</b>
    </header>
    <div className='mx-auto max-w-[460px] px-4 py-8'>
      <h1 className='mb-5 text-[25px] font-semibold'>{title}</h1>
      <div className='space-y-4 rounded-[4px] border border-[#e1e3ea] bg-white p-6'>{children}</div>
    </div>
  </div>
);

export function Auth(): React.JSX.Element {
  const [mode, setMode] = useState<'in' | 'up'>(accountsOf('hackerone').length ? 'in' : 'up');
  const [name, setName] = useState(() => (getPlayer() ? playerName() : ''));
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState(() => playerEmail()?.email ?? '');
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (): Promise<void> => {
    setProblem('');
    if (mode === 'in') {
      const result = await signIn('hackerone', email, password);
      if (!result.ok) setProblem('Invalid email or password.');
      return;
    }
    if (!name.trim()) return setProblem('Enter your name.');
    if (!/^[a-z0-9_-]{3,24}$/i.test(username))
      return setProblem('A username has 3 to 24 letters, digits, dashes or underscores.');
    if (!/^\S+@\S+\.\S+$/.test(email)) return setProblem('Enter a valid email address.');
    if (password.length < 12) return setProblem('A password needs at least 12 characters.');
    await createAccount({ service: 'hackerone', displayName: name.trim(), username, email, password });
  };
  return (
    <Frame title={mode === 'in' ? 'Sign in to HackerOne' : 'Create your account'}>
      <form
        className='space-y-4'
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          void submit().finally(() => setBusy(false));
        }}
      >
        {mode === 'up' && (
          <>
            <Labelled label='Name'>
              <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete='off' />
            </Labelled>
            <Labelled label='Username'>
              <Input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete='off'
                autoCapitalize='none'
              />
            </Labelled>
          </>
        )}
        <Labelled label='Email address'>
          <Input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete='off'
            inputMode='email'
            autoCapitalize='none'
          />
        </Labelled>
        <Labelled label='Password' hint="Simulated sign-in. Don't use a real password.">
          <Input
            type='password'
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete='off'
          />
        </Labelled>
        <Problem>{problem}</Problem>
        <Button type='submit' disabled={busy} className='w-full'>
          {mode === 'in' ? 'Sign in' : 'Create account'}
        </Button>
      </form>
      <button
        type='button'
        onClick={() => {
          setMode(mode === 'in' ? 'up' : 'in');
          setProblem('');
        }}
        className='min-h-10 text-[15px] text-(--blue)'
      >
        {mode === 'in' ? 'Create an account' : 'I already have an account'}
      </button>
    </Frame>
  );
}

/** Domains and repositories of the player are what a program is usually about. */
const ownAssets = (): string[] => [
  ...new Set([
    ...(tryService('web')?.projects() ?? []).filter((p) => p.productionId).map(hostOf),
    ...(tryService('hub')?.repos({ mine: true }) ?? [])
      .filter((r) => !r.private)
      .map((r) => `huggingface.co/${r.id}`)
  ])
];

export function Launch(): React.JSX.Element {
  const [name, setName] = useState(() => currentCompany()?.name ?? '');
  const [assets, setAssets] = useState(() => ownAssets().join('\n'));
  const [amounts, setAmounts] = useState<Amounts>({ critical: '', high: '', medium: '', low: '' });
  const [method, setMethod] = useState<PaySource | null>(null);
  const [problem, setProblem] = useState('');
  const start = (): void => {
    const table = toTable(amounts);
    const list = assets
      .split('\n')
      .map((a) => a.trim())
      .filter(Boolean);
    if (!name.trim()) return setProblem('Enter the name of your organization.');
    if (!list.length) return setProblem('Add at least one asset.');
    if (Object.values(table).some(Boolean) && !method) return setProblem('Choose how bounties are paid.');
    launch({ name, assets: list, table, method });
  };
  return (
    <Frame title='Launch your bug bounty program'>
      <Labelled label='Organization'>
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </Labelled>
      <Labelled label='Assets in scope' hint='One per line.'>
        <TextArea
          rows={3}
          value={assets}
          onChange={(e) => setAssets(e.target.value)}
          placeholder='www.example.com'
        />
      </Labelled>
      <div>
        <p className='mb-1 text-[15px] font-semibold'>Bounty table</p>
        <p className='mb-2 text-[13px] text-(--soft)'>
          The most you pay per severity. Leave it empty to offer thanks only.
        </p>
        <BountyFields value={amounts} onChange={setAmounts} />
      </div>
      <div>
        <p className='mb-2 text-[15px] font-semibold'>Payment method</p>
        <PayWith appearance={PAY_LOOK} value={method} onChange={setMethod} variant='select' />
      </div>
      <Problem>{problem}</Problem>
      <Button onClick={start} className='w-full'>
        Launch program
      </Button>
    </Frame>
  );
}
