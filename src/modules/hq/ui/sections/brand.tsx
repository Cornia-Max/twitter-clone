import { useState } from 'react';
import cn from 'clsx';
import { ExternalLink } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { openUrl } from '@/os/api';
import { getActor, rememberActor } from '@/world/actors';
import { record } from '@/world/journal';
import { playerName } from '@/world/player';
import { siteOf, undoSiteChange, useSite, versionsOf } from '@/world/sites';
import { shortDate } from '@/ui/format';
import { LivePage } from '@/ui/live-page';
import { giveOrder } from '../../engine/talk';
import { edit, logged, runs } from '../../engine/state';
import { FirmLogo } from '../logo';
import {
  Area,
  Badge,
  Block,
  Button,
  Empty,
  Field,
  LINE,
  Page,
  problemText,
  QUIET,
  Row,
  useConsole
} from '../kit';

const HEX = /^#[0-9a-f]{6}$/i;

/** Asks the web team for a change and puts it live, or for a page of its own. */
function AskWebTeam({ host }: { host: string }): React.JSX.Element {
  const { firm } = useConsole();
  const [text, setText] = useState('');
  const [path, setPath] = useState('/');
  const [busy, setBusy] = useState<'change' | 'page' | null>(null);
  const [note, setNote] = useState('');
  async function run(kind: 'change' | 'page'): Promise<void> {
    const sites = tryService('sites');
    const brief = text.trim();
    if (!sites || !brief || !runs(firm.id)) return;
    setBusy(kind);
    setNote('');
    try {
      const at = path.trim().startsWith('/') ? path.trim() : `/${path.trim()}`;
      const done =
        kind === 'change'
          ? await sites.change({ host, path: at, byId: firm.id, brief })
          : await sites.announce({ host, byId: firm.id, brief, kind: 'page' });
      setNote(
        done
          ? 'summary' in done
            ? `Live: ${done.summary}`
            : `Published: ${done.title}`
          : 'The web team could not make that work on this page. Say it differently, or name another page.'
      );
      if (done) {
        setText('');
        logged(
          firm.id,
          playerName(),
          kind === 'change' ? `Website: ${brief.slice(0, 90)}` : `New page: ${brief.slice(0, 90)}`
        );
      }
    } catch (error) {
      setNote(problemText(error));
    }
    setBusy(null);
  }
  return (
    <div className='space-y-2.5'>
      <Area
        label='What should be different'
        value={text}
        rows={3}
        onChange={(e) => setText(e.target.value)}
        placeholder='The headline, a price, a notice at the top, a logo in the row of customers'
      />
      <div className='flex flex-wrap items-end gap-2'>
        <Field
          label='Page'
          value={path}
          onChange={(e) => setPath(e.target.value)}
          className='w-36'
          autoCapitalize='none'
        />
        <Button
          look='main'
          busy={busy === 'change'}
          disabled={!text.trim() || !!busy}
          onClick={() => void run('change')}
        >
          Change the page
        </Button>
        <Button busy={busy === 'page'} disabled={!text.trim() || !!busy} onClick={() => void run('page')}>
          Publish as a new page
        </Button>
      </div>
      {note && (
        <p role='status' className={QUIET}>
          {note}
        </p>
      )}
    </div>
  );
}

function Identity(): React.JSX.Element {
  const { firm, go } = useConsole();
  const [accent, setAccent] = useState(firm.accent);
  const [tool, setTool] = useState(firm.tool);
  const [name, setName] = useState(firm.name);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const own = firm.kind === 'own';
  const renamed = name.trim() && name.trim() !== firm.name;
  const drawable = !firm.real && !own;
  async function drawLogo(): Promise<void> {
    setBusy(true);
    setNote('');
    // Without the old one a new one is drawn.
    const actor = getActor(firm.id);
    const before = actor?.avatarUrl;
    if (actor) rememberActor({ ...actor, avatarUrl: undefined });
    const url = await tryService('sites')
      ?.drawLogo(firm.id)
      .catch(() => null);
    if (url) {
      edit(firm.id, (f) => void (f.logoUrl = url));
      logged(firm.id, playerName(), 'New logo');
    } else {
      const now = getActor(firm.id);
      if (now && before) rememberActor({ ...now, avatarUrl: before });
      setNote('No logo came back. Try again later.');
    }
    setBusy(false);
  }
  return (
    <Block title='Name, logo and colour'>
      <div className='space-y-3'>
        <div className='flex items-center gap-3'>
          <FirmLogo firm={firm} size={44} />
          <div className='min-w-0'>
            <div className='truncate font-semibold'>{firm.name}</div>
            {drawable ? (
              <Button look='ghost' className='px-0' busy={busy} onClick={() => void drawLogo()}>
                Have a new logo drawn
              </Button>
            ) : (
              <p className={cn('text-[12px]', QUIET)}>
                {own ? 'Set where you registered the company.' : 'A new logo is a project. Ask for it.'}
              </p>
            )}
          </div>
        </div>
        {!own && (
          <div className='flex items-end gap-2'>
            <Field
              label='Company name'
              value={name}
              onChange={(e) => setName(e.target.value)}
              className='flex-1'
            />
            <Button
              disabled={!renamed}
              onClick={() => {
                const t = giveOrder(
                  firm.id,
                  `Rename the company from ${firm.name} to ${name.trim()}: legal name, logo, website, accounts, everything customers see.`,
                  { title: `Rename to ${name.trim()}` }
                );
                if (t) go(`/requests/${t.id}`);
              }}
            >
              Ask for it
            </Button>
          </div>
        )}
        <form
          className='space-y-3'
          onSubmit={(event) => {
            event.preventDefault();
            if (!HEX.test(accent)) return;
            const changed = accent !== firm.accent;
            edit(firm.id, (f) => {
              f.accent = accent;
              f.tool = tool.trim() || f.tool;
            });
            if (changed) {
              logged(firm.id, playerName(), `New brand colour ${accent}`);
              record({
                text: `${playerName()} changed the brand colour of ${firm.name} to ${accent}.`,
                who: [firm.id],
                weight: 0.12,
                mine: true
              });
              edit(
                firm.id,
                (f) =>
                  void f.roadmap.unshift({
                    id: newId('item'),
                    title: `New brand colour ${accent}`,
                    detail:
                      'Set in the console. Website and product still have the old one until somebody changes them.',
                    from: playerName(),
                    at: clock.now(),
                    stage: 'requested'
                  })
              );
            }
          }}
        >
          <div className='grid grid-cols-2 gap-2'>
            <div>
              <label htmlFor='hq-accent' className='mb-1 block text-[12px] font-medium'>
                Brand colour
              </label>
              <div className={cn('flex h-8 items-center gap-2 rounded-[5px] border px-2', LINE)}>
                <input
                  id='hq-accent'
                  type='color'
                  value={HEX.test(accent) ? accent : '#3b5bdb'}
                  onChange={(e) => setAccent(e.target.value)}
                  className='size-5 cursor-pointer border-0 bg-transparent p-0'
                />
                <span className='font-mono text-[12px]'>{accent}</span>
              </div>
            </div>
            <Field
              label='Name of this console'
              value={tool}
              maxLength={24}
              onChange={(e) => setTool(e.target.value)}
            />
          </div>
          <Button type='submit' disabled={accent === firm.accent && tool.trim() === firm.tool}>
            Save
          </Button>
        </form>
        {note && <p className={QUIET}>{note}</p>}
      </div>
    </Block>
  );
}

export function Brand(): React.JSX.Element {
  const { firm } = useConsole();
  const host = siteOf(firm.id) ?? firm.domain;
  const url = host ? `https://${host}/` : '';
  useSite(url || 'https://none.invalid/');
  const versions = host ? versionsOf(host) : [];
  const [busy, setBusy] = useState(false);
  return (
    <Page
      wide
      title='Website and brand'
      sub={host ?? 'No website yet'}
      actions={
        host && (
          <Button icon={<ExternalLink size={14} />} onClick={() => openUrl(url)}>
            Open the site
          </Button>
        )
      }
    >
      <div className='grid items-start gap-4 @5xl/console:grid-cols-[minmax(0,1fr)_360px]'>
        <div className='min-w-0 space-y-4'>
          {host ? (
            <Block title='How it looks right now' flush>
              <LivePage url={url} className='h-[min(560px,60cqh)] min-h-[320px]' />
            </Block>
          ) : (
            <Block>
              <Empty
                action={
                  firm.kind === 'held' && (
                    <Button
                      busy={busy}
                      onClick={async () => {
                        setBusy(true);
                        const opened = await tryService('sites')
                          ?.openSite(firm.id)
                          .catch(() => null);
                        if (opened) edit(firm.id, (f) => void (f.domain ??= opened));
                        setBusy(false);
                      }}
                    >
                      Open a website
                    </Button>
                  )
                }
              >
                {firm.kind === 'own'
                  ? 'Your company has no domain. Buy one and put a site on it, then it shows here.'
                  : `${firm.name} has no website.`}
              </Empty>
            </Block>
          )}
        </div>
        <div className='min-w-0 space-y-4'>
          {host && firm.kind === 'held' && (
            <Block title='Ask the web team'>
              <AskWebTeam host={host} />
            </Block>
          )}
          <Identity />
          {versions.length > 0 && (
            <Block title='Changes to the site' flush>
              {versions.slice(0, 20).map(({ change, live }) => (
                <Row key={change.id} className='items-start'>
                  <span className='min-w-0 flex-1'>
                    {change.summary}
                    <span className={cn('block text-[12px]', QUIET)}>
                      {change.path} · {shortDate(change.at)}
                    </span>
                  </span>
                  {live ? (
                    <Button look='ghost' onClick={() => undoSiteChange(change.id)}>
                      Take down
                    </Button>
                  ) : (
                    <Badge>Taken down</Badge>
                  )}
                </Row>
              ))}
            </Block>
          )}
        </div>
      </div>
    </Page>
  );
}
