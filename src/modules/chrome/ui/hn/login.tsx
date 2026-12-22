import { useState } from 'react';
import { accountsOf, createAccount, signIn } from '@/world/accounts';

/** Hacker News asks for a name and a password, and nothing else. */
export function Login({ goTo }: { goTo: () => void }): React.JSX.Element {
  const [error, setError] = useState('');
  const send = (create: boolean) => async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name')).trim();
    const password = String(form.get('password'));
    if (create) {
      if (!/^[\w-]{2,15}$/.test(name))
        return setError(
          'Usernames can only contain letters, digits, dashes and underscores, and should be between 2 and 15 characters long.'
        );
      if (password.length < 8) return setError('Passwords should be at least 8 characters long.');
      if (accountsOf('hackernews').some(({ username }) => username?.toLowerCase() === name.toLowerCase()))
        return setError('That username is taken. Please choose another.');
      await createAccount({ service: 'hackernews', displayName: name, username: name, password });
    } else if (!(await signIn('hackernews', name, password)).ok) return setError('Bad login.');
    goTo();
  };
  const fields = (create: boolean): React.JSX.Element => (
    <form onSubmit={(event) => void send(create)(event)} className='mt-3 mb-7 space-y-1.5'>
      <label className='flex items-center gap-2'>
        <span className='w-20'>username:</span>
        <input
          name='name'
          autoCapitalize='off'
          autoComplete='off'
          className='h-8 w-48 border border-[#767676] bg-white px-1.5'
        />
      </label>
      <label className='flex items-center gap-2'>
        <span className='w-20'>password:</span>
        <input
          name='password'
          type='password'
          autoComplete='off'
          className='h-8 w-48 border border-[#767676] bg-white px-1.5'
        />
      </label>
      <button className='mt-2 rounded-[3px] border border-[#767676] bg-[#efefef] px-2 py-1'>
        {create ? 'create account' : 'login'}
      </button>
    </form>
  );
  return (
    <div className='p-3 text-[13px] text-black'>
      {error && <p className='mb-4'>{error}</p>}
      <b>Login</b>
      {fields(false)}
      <b>Create Account</b>
      {fields(true)}
    </div>
  );
}
