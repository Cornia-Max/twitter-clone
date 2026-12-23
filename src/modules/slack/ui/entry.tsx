import { useEffect } from 'react';
import cn from 'clsx';
import { Lock } from 'lucide-react';
import { tryService } from '@/kernel/services';
import { useNow } from '@/kernel/clock';
import { isInstalled, openApp, openUrl } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { SimMark } from '@/ui/sim-mark';
import { Spinner } from '@/ui/spinner';
import { begin, deskCount } from '../engine/setup';
import { staffOf } from '../engine/people';
import { editWs, slack, unreadOf } from '../engine/state';
import { aboutLine } from './home';
import { Button, styles, useSkin, WsIcon } from './kit';
import { useSilence, wordsFor } from './trouble';
import type { Workspace } from '../engine/types';
import type { Hold } from '@/world/levers';

const Logo = (): React.JSX.Element => (
  <p className='flex items-center justify-center gap-2.5 text-[30px] font-black tracking-tight'>
    <BrandLogo brand='slack' size={38} /> slack
  </p>
);

/** All workspaces, or how one gets there. */
export function Entry({
  go
}: {
  go: (path: string, options?: { replace?: boolean }) => void;
}): React.JSX.Element {
  const skin = useSkin();
  useNow(5000);
  const { byId } = slack.use();
  const firms = tryService('hq')?.firms() ?? [];
  return (
    <div className={cn(skin, 'h-full overflow-y-auto bg-[var(--s-bg)] px-5 py-10', styles.scroll)}>
      <div className='mx-auto max-w-md'>
        <Logo />
        {firms.length ? (
          <>
            <h1 className='mt-8 text-center text-[26px] leading-8 font-black'>Your workspaces</h1>
            <p className='mt-2 text-center text-[15px] text-[var(--s-dim)]'>One for every company you run.</p>
            <ul className='mt-6 overflow-hidden rounded-xl border border-[var(--s-line)]'>
              {firms.map(({ id, name, own }) => {
                const ws = byId[id];
                const n = ws ? unreadOf(ws) : 0;
                return (
                  <li
                    key={id}
                    className='flex items-center gap-3 border-b border-[var(--s-faint)] p-4 last:border-0'
                  >
                    {ws ? (
                      <WsIcon ws={ws} size={44} />
                    ) : (
                      <span className='grid size-11 shrink-0 place-items-center rounded-lg bg-[var(--s-soft)] text-[19px] font-black'>
                        {name[0]}
                      </span>
                    )}
                    <span className='min-w-0 flex-1'>
                      <b className='block truncate text-[17px]'>{name}</b>
                      <span className='block truncate text-[14px] text-[var(--s-dim)]'>
                        {ws
                          ? ws.stage === 'ready'
                            ? n
                              ? `${n} new for you`
                              : `${deskCount(ws)} at work now`
                            : 'Being set up'
                          : own
                            ? 'No workspace yet'
                            : 'Its people are there already'}
                      </span>
                    </span>
                    <Button
                      tone={ws ? 'green' : 'plain'}
                      aria-label={`${ws || !own ? 'Open' : 'Create'} ${name}`}
                      onClick={() => {
                        const next = ws ?? begin(id);
                        if (next) go(`/client/${next.key}`);
                      }}
                    >
                      {ws || !own ? 'Open' : 'Create'}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <>
            <h1 className='mt-8 text-center text-[26px] leading-8 font-black'>
              You do not run a company yet
            </h1>
            <p className='mt-2 text-center text-[16px] leading-6 text-[var(--s-dim)]'>
              Found one, buy one, or take a seat at the top of a big one. Its Slack opens here, with the
              people who work there.
            </p>
            <div className='mt-6 flex justify-center'>
              <Button
                tone='green'
                className='min-h-11'
                onClick={() =>
                  openApp(
                    isInstalled('company') ? 'company' : 'play',
                    isInstalled('company') ? undefined : '/details/company'
                  )
                }
              >
                Open the Company app
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Slack has closed the workspace of the company: nobody gets in, the boss included. */
export function Closed({ ws, hold, go }: { ws: Workspace; hold: Hold; go: () => void }): React.JSX.Element {
  const skin = useSkin();
  return (
    <div className={cn(skin, 'grid h-full place-items-center bg-[var(--s-bg)] px-8 text-center')}>
      <div className='max-w-sm'>
        <span className='mb-5 inline-block'>
          <WsIcon ws={ws} size={72} />
        </span>
        <h1 className='text-[24px] leading-8 font-black'>This workspace has been deactivated</h1>
        <p className='mt-3 text-[16px] leading-6 text-[var(--s-dim)]'>
          Nobody at {ws.name} can sign in. {hold.byName}: “{hold.said}” <SimMark provenance='simulated' />
        </p>
        <p className='mt-3 text-[16px] leading-6 text-[var(--s-dim)]'>
          You reach your people in the company console, and by phone and mail.
        </p>
        <div className='mt-6 flex flex-col items-center gap-3'>
          <Button
            tone='green'
            className='min-h-11'
            onClick={() =>
              openUrl(
                `${
                  tryService('hq')
                    ?.firms()
                    .find(({ id }) => id === ws.id)?.url ?? ''
                }levers`
              )
            }
          >
            Open the console
          </Button>
          <Button className='min-h-11' onClick={go}>
            Your other workspaces
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Until the people and channels of a new workspace are there. */
export function SettingUp({ ws, go }: { ws: Workspace; go: (path: string) => void }): React.JSX.Element {
  const skin = useSkin();
  useNow(2000);
  const silence = useSilence();
  const inside = tryService('hq')?.inside(ws.id);
  useEffect(() => void begin(ws.id), [ws.id, inside?.ready]);
  const problem = ws.trouble ?? silence;
  return (
    <div className={cn(skin, 'grid h-full place-items-center bg-[var(--s-bg)] px-8 text-center')}>
      <div className='max-w-sm'>
        <span className='mb-5 inline-block'>
          <WsIcon ws={ws} size={72} />
        </span>
        <h1 className='text-[22px] font-black'>{ws.name}</h1>
        {problem ? (
          <>
            <p className='mt-2 text-[16px] text-[var(--s-dim)]'>{wordsFor(problem).text}</p>
            {wordsFor(problem).settings && (
              <Button className='mt-4' onClick={() => openApp('settings', '/claude')}>
                Settings
              </Button>
            )}
          </>
        ) : (
          <p
            role='status'
            className='mt-2 flex items-center justify-center gap-2 text-[16px] text-[var(--s-dim)]'
          >
            <Spinner size={18} />{' '}
            {inside?.ready
              ? 'Its people and channels are being loaded. This takes about a minute.'
              : 'Your papers are being checked. Then its people come in.'}
          </p>
        )}
        <button
          type='button'
          onClick={() => go('/')}
          className='mt-6 text-[15px] font-bold text-[var(--s-link)]'
        >
          All workspaces
        </button>
      </div>
    </div>
  );
}

/** Once, when somebody comes in for the first time: what this place is, and what it is not. */
export function Welcome({ ws }: { ws: Workspace }): React.JSX.Element {
  const skin = useSkin();
  const inside = tryService('hq')?.inside(ws.id);
  const people = staffOf(ws).length;
  return (
    <div
      className={cn(
        skin,
        'grid h-full place-items-center overflow-y-auto bg-[var(--s-bg)] px-7 py-10 text-center'
      )}
    >
      <div className='max-w-sm'>
        <Logo />
        <span className='mt-9 mb-4 inline-block'>
          <WsIcon ws={ws} size={76} />
        </span>
        <h1 className='flex items-center justify-center gap-2 text-[25px] leading-8 font-black'>
          {ws.name} {inside?.real && <SimMark provenance='simulated' />}
        </h1>
        <p className='mt-2 text-[16px] leading-6'>
          {people
            ? `${people} people you can write to, ${deskCount(ws)} of them at work now, in ${Object.values(ws.channels).filter((c) => c.kind === 'channel').length} channels. You run the company: they know it, and they have opinions about it.`
            : 'Nobody works here yet. Hire somebody, and they come in here by themselves.'}
        </p>
        <p className='mt-5 flex gap-2 rounded-xl bg-[var(--s-soft)] p-3 text-left text-[14px] leading-5'>
          <Lock size={16} className='mt-0.5 shrink-0' />
          {aboutLine(ws)}
        </p>
        <Button
          tone='green'
          className='mt-6 min-h-12 w-full text-[17px]'
          onClick={() => void editWs(ws.id, (w) => void (w.entered = true))}
        >
          Open {ws.name}
        </Button>
      </div>
    </div>
  );
}
