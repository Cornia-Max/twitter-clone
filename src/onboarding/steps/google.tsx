import { useState } from 'react';
import { Mail, KeyRound, FolderOpen } from 'lucide-react';
import { continueWithGoogle } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import { Frame, Point } from '../frame';
import type { StepProps } from '../frame';

export function Google({ next, back }: StepProps): React.JSX.Element {
  const account = useAccount('google');
  const [busy, setBusy] = useState(false);
  const signIn = async (): Promise<void> => {
    setBusy(true);
    try {
      if (await continueWithGoogle({ service: 'android', appName: 'your phone' })) next();
    } finally {
      setBusy(false);
    }
  };

  if (account)
    return (
      <Frame
        icon={<BrandLogo brand='google' size={36} />}
        title={`Hi, ${account.displayName.split(' ')[0]}`}
        lead='Your Google Account is on this phone.'
        onBack={back}
        primary={{ label: 'Next' }}
        onSubmit={next}
      >
        <div className='flex items-center gap-4 rounded-[24px] bg-(--m-card) p-4'>
          <Avatar src={account.avatarUrl} name={account.displayName} size={48} />
          <div className='min-w-0'>
            <p className='truncate text-[16px]'>{account.displayName}</p>
            <p className='truncate text-[14px] text-(--m-sub)'>{account.email}</p>
          </div>
        </div>
      </Frame>
    );
  return (
    <Frame
      icon={<BrandLogo brand='google' size={36} />}
      title='Create your Google Account'
      lead='It exists only on this phone. Make one up; never use a real address or password.'
      onBack={back}
      secondary={{ label: 'Skip', onClick: next, disabled: busy }}
      primary={{ label: 'Continue', busy }}
      onSubmit={() => void signIn()}
    >
      <ul className='flex flex-col gap-6'>
        <Point icon={<Mail size={24} />} title='An address people can write to'>
          Without it, invoices, applications and replies have nowhere to go.
        </Point>
        <Point icon={<KeyRound size={24} />} title='One tap to sign in'>
          Most apps and sites on this phone accept “Continue with Google”.
        </Point>
        <Point icon={<FolderOpen size={24} />} title='Drive and Colab'>
          Notebooks and files are kept in your Google Drive.
        </Point>
      </ul>
    </Frame>
  );
}
