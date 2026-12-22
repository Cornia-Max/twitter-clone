import { useState } from 'react';
import cn from 'clsx';
import { Copy, Mail, Users } from 'lucide-react';
import { openApp, openUrl, share as openShareSheet, toast } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { Dialog } from '@/ui/dialog';
import { shareWithFriends } from '../engine/campaigns';
import { campaignUrl } from '../engine/messages';
import css from './gofundme.module.css';
import { Icon } from './icons';
import type { ReactNode } from 'react';
import type { CampaignPage } from '../engine/types';

type Shared = Pick<CampaignPage, 'id' | 'slug' | 'title' | 'mine' | 'cover' | 'organizer'>;

function Way({
  icon,
  label,
  onClick
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      type='button'
      onClick={onClick}
      className='flex items-center gap-3 rounded-2xl bg-[#f5f5f5] px-4 py-4 text-left font-bold hover:bg-[#ececec]'
    >
      <span className='grid size-7 shrink-0 place-items-center'>{icon}</span>
      {label}
    </button>
  );
}

export function ShareDialog({
  page,
  open,
  onClose
}: {
  page: Shared;
  open: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const url = campaignUrl(page.slug);
  const [copied, setCopied] = useState(false);
  const [told, setTold] = useState<string | null>(null);
  const text = page.mine ? page.title : `Please help: ${page.title}`;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label='Share'
      fullScreenOnNarrow
      className={cn(css.root, 'w-[560px] overflow-y-auto rounded-3xl p-6 @2xl:p-8')}
    >
      <div className='flex items-start justify-between gap-4'>
        <h2 className={cn(css.display, 'text-[28px] leading-8')}>
          {page.mine ? 'Share your fundraiser' : 'Help by sharing'}
        </h2>
        <button
          type='button'
          aria-label='Close'
          onClick={onClose}
          className='-mt-1 -mr-2 grid size-10 place-items-center'
        >
          <Icon name='close' size={18} />
        </button>
      </div>
      <p className='mt-2 text-[#6f6f6f]'>
        Most donations come from people who saw a post or got a message from somebody they know.
      </p>
      <div className='mt-5 flex items-center gap-2 rounded-full border border-[#b7b7b6] py-1 pr-1 pl-4'>
        <span className='min-w-0 flex-1 truncate text-[15px]'>{url.replace('https://www.', '')}</span>
        <button
          type='button'
          className='h-10 rounded-full bg-[#274a34] px-5 text-[14px] font-bold text-[#ccf88e]'
          onClick={() =>
            void navigator.clipboard
              .writeText(url)
              .then(() => setCopied(true))
              .catch(() => toast('Copy is not allowed in this browser'))
          }
        >
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
      <div className='mt-4 grid grid-cols-1 gap-2 @md:grid-cols-2'>
        <Way
          icon={<BrandLogo brand='x' size={22} />}
          label='Post on X'
          onClick={() =>
            openUrl(
              `https://x.com/compose/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`
            )
          }
        />
        <Way
          icon={<Mail size={22} />}
          label='Email'
          onClick={() =>
            openApp(
              'gmail',
              `/compose?subject=${encodeURIComponent(page.title)}&body=${encodeURIComponent(`${text}\n\n${url}`)}`
            )
          }
        />
        {page.mine && (
          <Way
            icon={<Users size={22} />}
            label='Message friends'
            onClick={() =>
              setTold(
                shareWithFriends(page.id)
                  ? 'The link went to the people in your contacts. Some of them will have a look.'
                  : 'They got the link in the last three days. Post an update before you ask them again.'
              )
            }
          />
        )}
        <Way
          icon={<Copy size={22} />}
          label='More options'
          onClick={() => void openShareSheet({ title: page.title, text, url })}
        />
      </div>
      {told && (
        <p role='status' className='mt-4 rounded-2xl bg-[#eefbdd] px-4 py-3 text-[15px] leading-[22px]'>
          {told}
        </p>
      )}
    </Dialog>
  );
}
