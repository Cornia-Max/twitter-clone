import { useActor } from '@/world/actors';
import { useSite } from '@/world/sites';
import { tryService } from '@/kernel/services';
import { openUrl } from '@/os/api';
import { shortDate, timeAgo } from '@/ui/format';
import { hostOf, internalPage } from '../../engine/address';
import { currentEntry, library } from '../../engine/browser';
import { inventedOwner } from '@/world/sites';
import { Icon } from '../icon';
import { Favicon } from './favicon';
import { usePage } from './page-state';
import type { SiteChange } from '@/contracts/sites';
import type { IconName } from '../icon';
import type { PageKind } from './page-state';
import type { Tab } from '../../engine/browser';

export interface Connection {
  icon: IconName;
  title: string;
  text: string;
}

/** What an address really is. Never a padlock for something that is not a real connection. */
export function connectionOf(kind: PageKind | undefined, url: string): Connection {
  const host = hostOf(url);
  switch (internalPage(url) ? 'internal' : kind) {
    case 'site':
    case 'customer':
      return {
        icon: 'tune',
        title: 'Simulated site',
        text: `${host} is rebuilt inside this world and works completely. Nothing you do here reaches the real ${host}, and what you type stays on this device.`
      };
    case 'deployment': {
      const web = tryService('web');
      const own = web
        ?.projects()
        .some((p) => p.defaultHost === host || p.domains.some(({ name }) => name === host));
      return own
        ? {
            icon: 'verified_user',
            title: 'Your site',
            text: `Served from your latest deployment. Everybody in this world can open ${host}.`
          }
        : { icon: 'tune', title: 'Simulated host', text: `${host} answers inside this world only.` };
    }
    case 'press':
      return {
        icon: 'info',
        title: 'Simulated article',
        text: `Written by AI for this game. ${host} did not publish it, and this address does not exist on the real site.`
      };
    case 'external':
      return inventedOwner(host)
        ? {
            icon: 'info',
            title: 'Only in this world',
            text: `${host} belongs to somebody invented. There is no such real site.`
          }
        : {
            icon: 'info',
            title: 'Mirrored copy of the real page, read only',
            text: 'Fetched from the real site without its scripts. Links and pictures work, forms and logins do not, and nothing you do is sent there.'
          };
    case 'internal':
      return { icon: 'info', title: 'Chrome page', text: 'You are viewing a secure Chrome page.' };
    default:
      return { icon: 'warning', title: 'Not connected', text: `Nothing answers at ${host}.` };
  }
}

function Change({ change }: { change: SiteChange }): React.JSX.Element {
  const actor = useActor(change.byId);
  return (
    <li className='py-1.5'>
      <span className='block text-[14px]'>{change.summary}</span>
      <span className='block text-[12.5px] text-[#5f6368] dark:text-[#9aa0a6]'>
        {actor?.name ?? change.host} · {shortDate(change.at)}
      </span>
    </li>
  );
}

export function PageInfo({
  tab,
  onClose,
  onForget
}: {
  tab: Tab;
  onClose: () => void;
  onForget: () => void;
}): React.JSX.Element {
  const { url } = currentEntry(tab);
  const { kind } = usePage(tab.id);
  const host = hostOf(url) || 'Chrome';
  const { changes, page } = useSite(url);
  const { last } = library.use((s) => ({
    last: s.history.find((v) => hostOf(v.url) === host && v.url !== url)?.at
  }));
  const connection = connectionOf(kind, url);
  return (
    <div className='p-2 font-google text-[#1f1f1f] dark:text-[#e3e3e3]'>
      <div className='flex items-center gap-3 px-3 py-2'>
        <Favicon url={url} icon={currentEntry(tab).icon} size={24} />
        <h2 className='min-w-0 flex-1 truncate text-base font-medium'>{host}</h2>
        <button
          aria-label='Close'
          onClick={onClose}
          className='grid size-9 place-items-center rounded-full hover:bg-black/6 dark:hover:bg-white/10'
        >
          <Icon name='close' size={20} />
        </button>
      </div>
      <div className='flex gap-4 rounded-2xl bg-[#f3f6fc] p-4 dark:bg-white/6'>
        <Icon name={connection.icon} size={22} className='mt-0.5' />
        <div>
          <p className='text-[15px] font-medium'>{connection.title}</p>
          <p className='mt-1 text-[13.5px] leading-5 text-[#444746] dark:text-[#c4c7c5]'>{connection.text}</p>
        </div>
      </div>
      {(changes.length > 0 || page) && (
        <div className='flex gap-4 px-4 pt-4'>
          <Icon name='history_edu' size={22} className='mt-0.5' />
          <div className='min-w-0 flex-1'>
            <p className='text-[15px] font-medium'>
              {page ? 'This page exists only in this world' : 'Changed in this world'}
            </p>
            <ul>
              {changes.map((change) => (
                <Change key={change.id} change={change} />
              ))}
            </ul>
            <p className='mt-1 text-[13px] text-[#5f6368] dark:text-[#9aa0a6]'>
              The mark in the corner of the page{' '}
              {page ? 'says who put it there.' : 'switches to the real page.'}
            </p>
          </div>
        </div>
      )}
      <ul className='py-2'>
        <li>
          <button
            className='flex w-full items-center gap-4 rounded-xl px-4 py-2.5 text-left hover:bg-black/4 dark:hover:bg-white/6'
            onClick={onForget}
          >
            <Icon name='history' size={22} />
            <span>
              <span className='block text-[15px]'>Page history</span>
              <span className='block text-[13px] text-[#5f6368] dark:text-[#9aa0a6]'>
                {last ? `Last visited ${timeAgo(last, { style: 'long' })}` : 'First visit'}
              </span>
            </span>
          </button>
        </li>
        {kind === 'external' && !inventedOwner(host) && (
          <li>
            <button
              className='flex w-full items-center gap-4 rounded-xl px-4 py-2.5 text-left hover:bg-black/4 dark:hover:bg-white/6'
              onClick={() => {
                onClose();
                openUrl(`https://web.archive.org/web/${url}`);
              }}
            >
              <Icon name='archive' size={22} />
              <span>
                <span className='block text-[15px]'>Earlier versions</span>
                <span className='block text-[13px] text-[#5f6368] dark:text-[#9aa0a6]'>
                  In the Internet Archive
                </span>
              </span>
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}
