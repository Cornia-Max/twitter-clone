import { useEffect } from 'react';
import { BadgeCheck, CircleArrowDown, CloudOff, Gift } from 'lucide-react';
import { getApp, goHome, isInstalled, openApp, openUrl } from '@/os/api';
import {
  builtAt,
  checkForUpdate,
  installUpdate,
  lossInWords,
  PROBLEMS,
  update,
  versions
} from '@/os/shell/updates';
import { newSince, WHATS_NEW } from '@/os/shell/whats-new';
import { fileIsDue } from '@/os/shell/save-file';
import { settings } from '@/world/settings';
import { BrandLogo } from '@/ui/brand-logo';
import { Button } from '../../shared/controls';
import { Cell, Group, Line, Page, Row } from '../kit';
import type { WhatsNew } from '@/os/shell/whats-new';

const moment = (at: Date): string =>
  `${at.toLocaleDateString('en-US', { dateStyle: 'long' })} at ${at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
/** The version is the moment it was made. Development has none. */
export const versionName = (): string => {
  const at = builtAt();
  return at && process.env.NODE_ENV === 'production' ? moment(at) : 'Development';
};

export function SystemUpdatePage(): React.JSX.Element {
  const { ready, unreachable, checking, checkedAt, problem, loss } = update.use((s) => ({
    ready: s.ready,
    unreachable: s.unreachable,
    checking: s.checking,
    checkedAt: s.checkedAt,
    problem: s.problem,
    loss: s.loss
  }));
  const filed = settings.use((s) => s.fileBeforeUpdate) && fileIsDue();
  useEffect(() => void checkForUpdate(), []);

  const news = problem ? PROBLEMS[problem] : null;
  const [title, text] = ready
    ? [
        'Update ready',
        news ??
          (lossInWords(loss) ||
            `Restart to get what is new. Everything is saved${filed ? ', and a file of your world goes to your downloads first' : ''}.`)
      ]
    : unreachable
      ? ['Could not check for an update', 'Check your internet connection and try again.']
      : ['Your phone is up to date', news ?? ''];
  return (
    <Page title='System update'>
      <Group>
        <Cell className='flex flex-col items-center py-8! text-center'>
          <span className='text-(--m-accent)'>
            {ready ? (
              <CircleArrowDown size={48} strokeWidth={1.5} />
            ) : unreachable ? (
              <CloudOff size={48} strokeWidth={1.5} />
            ) : (
              <BadgeCheck size={48} strokeWidth={1.5} />
            )}
          </span>
          <h2 role='status' className='mt-4 text-[22px] leading-7'>
            {title}
          </h2>
          {text && <p className='mt-2 max-w-[300px] text-[14px] leading-5 text-(--m-sub)'>{text}</p>}
          <div className='mt-6 flex flex-wrap justify-center gap-2'>
            {ready && <Button onClick={() => void installUpdate()}>Restart now</Button>}
            {!ready && (
              <Button busy={checking} onClick={() => void checkForUpdate()}>
                {checking ? 'Checking' : 'Check for update'}
              </Button>
            )}
          </div>
        </Cell>
        <Row
          to='/data'
          title='Backup'
          detail='Your world is copied by itself. Save it to a file, or go back to before an update.'
        />
        <Row title='Version' detail={versionName()} />
        <Row title='Last check' detail={checkedAt ? moment(new Date(checkedAt)) : 'Not yet'} />
      </Group>
      <Group note='New versions install by themselves when you come back to the phone or leave it on the home screen, as long as nothing would be lost.'>
        <Row
          to='/system/whats-new'
          icon={<Line>{<Gift />}</Line>}
          title='What is new'
          detail={WHATS_NEW.slice(0, 3)
            .map((entry) => entry.title)
            .join(', ')}
        />
      </Group>
    </Page>
  );
}

function follow({ open }: WhatsNew): void {
  if ('app' in open) openApp(open.app, open.path);
  else if ('url' in open) openUrl(open.url);
  else goHome();
}

function News({ entry }: { entry: WhatsNew }): React.JSX.Element {
  const { title, text, app, icon: Icon = Gift, open } = entry;
  const brand = app && getApp(app)?.brand;
  // Otherwise the button leads to the Play Store.
  const missing = 'app' in open && !isInstalled(open.app) && getApp(open.app)?.name;
  return (
    <Cell className='flex gap-4 py-5!'>
      {brand ? (
        <BrandLogo brand={brand} size={48} variant='tile' className='shrink-0 rounded-full!' />
      ) : (
        <span className='grid h-12 w-12 shrink-0 place-items-center rounded-full bg-(--m-tonal) text-(--m-on-tonal)'>
          <Icon size={24} strokeWidth={1.75} />
        </span>
      )}
      <div className='min-w-0 flex-1'>
        <h3 className='text-[17px] leading-6'>{title}</h3>
        <p className='mt-1 text-[14px] leading-5 text-(--m-sub)'>{text}</p>
        <Button look='tonal' size='s' className='mt-3' onClick={() => follow(entry)}>
          {missing ? `Get ${missing}` : open.label}
        </Button>
      </div>
    </Cell>
  );
}

const day = (at: string): string =>
  new Date(at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

export function WhatsNewPage(): React.JSX.Element {
  const since = versions.use((s) => s.since);
  useEffect(() => {
    if (versions.get().unread) versions.set((s) => void (s.unread = false));
  }, []);
  const fresh = newSince(since);
  const before = WHATS_NEW.slice(fresh.length);
  return (
    <Page title='What is new'>
      {fresh.length > 0 && (
        <Group title={`New on your phone · ${day(fresh[0].at)}`}>
          {fresh.map((entry) => (
            <News key={entry.id} entry={entry} />
          ))}
        </Group>
      )}
      {before.length > 0 && (
        <Group title={fresh.length ? 'Before that' : day(before[0].at)}>
          {before.map((entry) => (
            <News key={entry.id} entry={entry} />
          ))}
        </Group>
      )}
    </Page>
  );
}
