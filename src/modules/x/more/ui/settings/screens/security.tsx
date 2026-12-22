import { useState } from 'react';
import { checkCode, sendCode, updateAccount, useAccount } from '@/world/accounts';
import { usePlayer } from '@/world/player';
import { Field, useActions, XButton } from '../../../../ui';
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
