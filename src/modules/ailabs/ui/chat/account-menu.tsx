import { CircleHelp, Gem, LogOut, Settings } from 'lucide-react';
import { openUrl } from '@/os/api';
import { signOut } from '@/world/accounts';
import { useApp } from './app';
import { AppMenu } from './kit';
import type { ReactNode } from 'react';

const HELP = {
  claude: 'https://support.claude.com',
  chatgpt: 'https://help.openai.com',
  gemini: 'https://support.google.com/gemini',
  grok: 'https://docs.x.ai'
};

export function AccountMenu({
  trigger,
  side = 'top'
}: {
  trigger: ReactNode;
  side?: 'top' | 'bottom';
}): React.JSX.Element {
  const { product, account, open, go } = useApp();
  const size = { size: 17, strokeWidth: 1.6 };
  return (
    <AppMenu
      label='Account'
      side={side}
      align={side === 'top' ? 'start' : 'end'}
      className='w-64'
      trigger={trigger}
      items={[
        {
          label: <span className='text-(--soft)'>{account?.email}</span>,
          onSelect: () => open({ kind: 'settings', tab: 'account' })
        },
        'divider',
        {
          label: 'Settings',
          icon: <Settings {...size} />,
          onSelect: () => open({ kind: 'settings', tab: 'general' })
        },
        { label: 'Upgrade plan', icon: <Gem {...size} />, onSelect: () => go('upgrade') },
        { label: 'Get help', icon: <CircleHelp {...size} />, onSelect: () => openUrl(HELP[product.id]) },
        'divider',
        {
          label: 'Log out',
          icon: <LogOut {...size} />,
          onSelect: () => {
            signOut(product.id);
            go('home', '', { replace: true });
          }
        }
      ]}
    />
  );
}
