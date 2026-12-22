import { useState } from 'react';
import { BellRing, FileText, LogOut, MapPin, Pencil, UserRound } from 'lucide-react';
import { Avatar } from '@/ui/avatar';
import { SharedWallets } from '@/ui/pay';
import { SimMark } from '@/ui/sim-mark';
import { currentAccount } from '@/world/accounts';
import { playerName, usePlayer } from '@/world/player';
import { nameOf } from '../../engine/accounts';
import { bank } from '../../engine/state';
import { lock } from '../kit/session';
import { askText } from './account';
import { useChase } from './home';
import { Card, Facts, Field, Heading, Row, Screen, Switch, title, useNav } from './kit';
import type { AlertKey } from '../../engine/types';

export function Profile(): React.JSX.Element {
  const { navigate } = useNav();
  const me = usePlayer();
  const accounts = useChase();
  const google = currentAccount('google');
  const rename = async (id: string, name: string): Promise<void> => {
    const next = await askText('Name this account', name, 'Only you see this name');
    if (next !== undefined)
      bank.set((s) => {
        if (next) s.nicknames[id] = next;
        else delete s.nicknames[id];
      });
  };
  return (
    <Screen title='Profile & settings' tone='band'>
      <div className='space-y-4 p-4'>
        <Card>
          <div className='flex items-center gap-4 p-4'>
            <Avatar src={me?.avatarUrl} name={playerName()} size={56} />
            <div>
              <p className='text-lg'>{playerName()}</p>
              {me && (
                <p className='text-[13px] text-[#5c5f61]'>
                  Customer since{' '}
                  {new Date(Math.min(...accounts.map((a) => a.openedAt), me.createdAt)).getFullYear()}
                </p>
              )}
            </div>
          </div>
          <Facts
            rows={[
              ['Phone', me?.phone],
              ['Email', google?.email ?? 'None on file'],
              ['Address', me ? [...new Set([me.home.city, me.home.region])].join(', ') : '']
            ]}
          />
        </Card>
        <Card>
          <Row icon={<BellRing strokeWidth={1.5} />} onClick={() => navigate('/profile/alerts')}>
            Alerts
          </Row>
          <Row icon={<FileText strokeWidth={1.5} />} onClick={() => navigate('/statements')}>
            Statements &amp; documents
          </Row>
          <Row icon={<MapPin strokeWidth={1.5} />} onClick={() => navigate('/support/branches')}>
            Branches &amp; ATMs
          </Row>
          <Row icon={<UserRound strokeWidth={1.5} />} onClick={() => navigate('/support')}>
            Help &amp; support
          </Row>
          <Row
            icon={<LogOut strokeWidth={1.5} />}
            onClick={() => (navigate('/', { replace: true }), lock('chase'))}
          >
            Sign out
          </Row>
        </Card>
        <Card>
          <Heading>Who can see your accounts</Heading>
          <SharedWallets />
        </Card>
        {accounts.length > 0 && (
          <Card>
            <Heading>Account names</Heading>
            {accounts.map((a) => (
              <Row
                key={a.id}
                icon={<Pencil className='size-4.5' strokeWidth={1.5} />}
                onClick={() => void rename(a.id, nameOf(a))}
              >
                {title(a)}
              </Row>
            ))}
          </Card>
        )}
        <div className='flex justify-center'>
          <SimMark provenance='simulated' verbose />
        </div>
      </div>
    </Screen>
  );
}

const ALERTS: Record<AlertKey, { name: string; detail: string; line?: string }> = {
  lowBalance: { name: 'Low balance', detail: 'When an account falls below an amount', line: 'Below' },
  largeCharge: { name: 'Large payments', detail: 'When more than an amount leaves an account', line: 'From' },
  deposit: { name: 'Deposits', detail: 'When money arrives', line: 'From' },
  declined: { name: 'Declined payments', detail: 'When a merchant could not charge your card' },
  paymentDue: { name: 'Card payment due', detail: 'A few days before the due date' }
};

export function Alerts(): React.JSX.Element {
  const alerts = bank.use((s) => s.alerts);
  return (
    <Screen title='Alerts'>
      <p className='px-4 pt-4 text-[14px] text-[#414042]'>
        Alerts come as a notification on your phone. Security alerts always arrive by text and cannot be
        switched off.
      </p>
      {(Object.keys(ALERTS) as AlertKey[]).map((key) => (
        <Alert key={key} id={key} setting={alerts[key]} />
      ))}
    </Screen>
  );
}
function Alert({
  id,
  setting
}: {
  id: AlertKey;
  setting: { on: boolean; thresholdCents?: number; email: boolean };
}): React.JSX.Element {
  const [text, setText] = useState(String((setting.thresholdCents ?? 0) / 100));
  const { name, detail, line } = ALERTS[id];
  return (
    <div className='border-b border-[#e3e6e8] py-4'>
      <div className='flex items-center gap-3 px-4'>
        <span className='flex-1'>
          <span className='block text-[15px]'>{name}</span>
          <span className='block text-[13px] text-[#5c5f61]'>{detail}</span>
        </span>
        <Switch
          label={name}
          on={setting.on}
          onChange={(on) => bank.set((s) => void (s.alerts[id].on = on))}
        />
      </div>
      {setting.on && (
        <>
          {line && (
            <Field
              label={`${line} (dollars)`}
              value={text}
              inputMode='decimal'
              onChange={(v) => {
                const clean = v.replace(/[^\d.]/g, '');
                setText(clean);
                bank.set((s) => void (s.alerts[id].thresholdCents = Math.round(Number(clean) * 100) || 0));
              }}
            />
          )}
          <label className='flex cursor-pointer items-center gap-3 px-4 pt-4 text-[14px]'>
            <input
              type='checkbox'
              checked={setting.email}
              onChange={(e) => bank.set((s) => void (s.alerts[id].email = e.target.checked))}
              className='size-5 accent-[#0060f0]'
            />
            Also send an email
          </label>
        </>
      )}
    </div>
  );
}
