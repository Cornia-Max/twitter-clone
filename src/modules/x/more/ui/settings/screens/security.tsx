import { useState } from 'react';
import { checkCode, sendCode, updateAccount, useAccount } from '@/world/accounts';
import { usePlayer } from '@/world/player';
import { actors } from '@/world/actors';
import { RelativeTime } from '@/ui/format';
import { useMe } from '../../../../engine';
import { accountOfActor } from '../../../../engine/accounts';
import { delegates, inviteDelegate, removeDelegate } from '../../../../engine/delegates';
import { Field, useActions, useNav, XButton } from '../../../../ui';
import { CheckRow, LinkRow, Section } from '../../parts';

export const AccessHome = (): React.JSX.Element => (
  <>
    <LinkRow
      icon='lock'
      title='Two-factor authentication'
      text='Ask for a code from your phone whenever somebody signs in.'
      path='/settings/security_and_account_access/two_factor'
    />
    <LinkRow
      icon='people'
      title='Accounts and sessions'
      text='See the accounts on this phone, switch between them or log out.'
      path='/settings/security_and_account_access/sessions'
    />
    <LinkRow
      icon='people'
      title='Delegate'
      text='Let others post in the name of this account, without your password.'
      path='/settings/security_and_account_access/delegate'
    />
    <LinkRow
      icon='flag'
      title='Account status'
      text='Decisions of X about your account, and how to appeal them.'
      path='/account/access'
    />
  </>
);

export function TwoFactor(): React.JSX.Element | null {
  const { toast } = useActions();
  const login = useAccount('x');
  const player = usePlayer();
  const [asking, setAsking] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  if (!login) return null;
  const send = (): void => sendCode('x', { label: 'X' });
  return (
    <Section text='Protect your account from someone who knows your password.'>
      <CheckRow
        title='Text message'
        text={`Use your mobile phone (${player?.phone ?? 'no number yet'}) to receive a code when you sign in.`}
        checked={login.twoFactor}
        disabled={!player}
        onChange={(on) => {
          if (!on) {
            updateAccount(login.id, { twoFactor: false });
            return toast('Two-factor authentication is off.');
          }
          send();
          setAsking(true);
        }}
      />
      {asking && !login.twoFactor && (
        <form
          className='flex flex-col gap-3 p-4'
          onSubmit={(event) => {
            event.preventDefault();
            const result = checkCode('x', code);
            if (result !== 'ok')
              return setError(result === 'wrong' ? 'That code is incorrect.' : 'This code has expired.');
            updateAccount(login.id, { twoFactor: true, phone: login.phone ?? player?.phone });
            setAsking(false);
            setCode('');
            toast('You’re all set. We’ll ask for a code at the next sign-in.');
          }}
        >
          <Field
            label='Confirmation code'
            value={code}
            onText={(text) => setCode(text.replace(/\D/g, '').slice(0, 6))}
            inputMode='numeric'
            error={error}
            hint='We texted it to you. It arrives in Messages.'
          />
          <span className='flex justify-end gap-2'>
            <XButton look='outline' onClick={send}>
              Send again
            </XButton>
            <XButton type='submit' disabled={code.length < 6}>
              Verify
            </XButton>
          </span>
        </form>
      )}
    </Section>
  );
}

/** Who may post in the name of the account that is signed in. */
export function Delegates(): React.JSX.Element | null {
  const me = useMe();
  const { all } = delegates.use((s) => ({ all: s.byAccount }));
  const { byId } = actors.use((s) => ({ byId: s.byId }));
  const { navigate } = useNav();
  const [who, setWho] = useState('');
  const [error, setError] = useState<string>();
  if (!me) return null;
  return (
    <>
      <form
        className='flex flex-col gap-3 p-4'
        onSubmit={(event) => {
          event.preventDefault();
          const problem = inviteDelegate(me.id, who.trim());
          setError(problem ?? undefined);
          if (!problem) setWho('');
        }}
      >
        <Field
          label='Username, name or email'
          value={who}
          onText={(text) => {
            setWho(text);
            setError(undefined);
          }}
          error={error}
          hint={`They decide whether they accept. After that they post and reply as @${me.handle}.`}
        />
        <span className='flex justify-end'>
          <XButton type='submit' disabled={!who.trim()}>
            Invite
          </XButton>
        </span>
      </form>
      <Section title='Delegates'>
        {(all[me.id] ?? []).map(({ actorId, since, posts }) => {
          const actor = byId[actorId];
          if (!actor) return null;
          const [latest] = posts;
          return (
            <div key={actorId} className='flex items-center gap-3 px-4 py-3'>
              <span className='min-w-0 flex-1'>
                <span className='block truncate font-bold'>{actor.name}</span>
                <span className='block truncate text-[13px] leading-4 text-(--x-dim)'>
                  @{accountOfActor(actor).handle} ·{' '}
                  {!since ? 'Invited' : `${posts.length} ${posts.length === 1 ? 'post' : 'posts'} by them`}
                </span>
                {latest && (
                  <button
                    type='button'
                    className='text-[13px] text-(--x-accent) hover:underline'
                    onClick={() => navigate(`/${me.handle}/status/${latest.id}`)}
                  >
                    Latest <RelativeTime at={latest.at} style='long' />
                  </button>
                )}
              </span>
              <XButton size='sm' look='outline' onClick={() => removeDelegate(me.id, actorId)}>
                {since ? 'Remove' : 'Withdraw'}
              </XButton>
            </div>
          );
        })}
        {!all[me.id]?.length && <p className='px-4 py-3 text-(--x-dim)'>Only you post with this account.</p>}
      </Section>
    </>
  );
}
