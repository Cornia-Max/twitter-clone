import { openApp, toast } from '@/os/api';
import { useAutopilotLine } from '@/ui/autopilot';
import { autopilot, pathOf, running, setAccept, stopAll, turn } from '@/world/autopilot';
import { companies } from '@/world/company';
import { useSeats } from '@/world/seats';
import { Button } from '../../shared/controls';
import { Cell, Group, Page, Row, SwitchRow } from '../kit';

function One({ id, name }: { id: string; name: string }): React.JSX.Element {
  const detail = useAutopilotLine(id);
  const { on, accept } = autopilot.use((s) => ({ on: !!s.pilots[id]?.on, accept: !!s.pilots[id]?.accept }));
  const open = (): void => openApp('company', pathOf(id));
  return (
    <>
      <SwitchRow title={name} detail={detail} on={on} onChange={(next) => toast(turn(id, name, next))} />
      <SwitchRow
        title='Accept by itself'
        detail='Autopilot also answers what it would normally ask you. Big things too: loans, shares, letting people go.'
        on={accept}
        onChange={(next) => setAccept(id, name, next)}
      />
      {on && <Row title='Log and limits' detail='What it did, what waits, what it may do' onClick={open} />}
    </>
  );
}

/** Who decides at the player's companies: they themselves, or the deputy. */
export function AutopilotSettingsPage(): React.JSX.Element {
  const { items } = companies.use((s) => ({ items: s.items }));
  const seats = useSeats().filter(({ status }) => status === 'active');
  autopilot.use((s) => s.pilots);
  const all = [
    ...Object.values(items)
      .filter(({ status }) => status !== 'dissolved')
      .map(({ id, name }) => ({ id, name })),
    ...seats.map(({ companyId, name }) => ({ id: companyId, name }))
  ];
  return (
    <Page title='Autopilot'>
      <Group note='It makes the daily decisions of a company while you rest, within the limits you set. Everything is in its log, and it asks before it sells, borrows, dismisses somebody or deals with a court, unless you let it accept by itself.'>
        {all.map((one) => (
          <One key={one.id} {...one} />
        ))}
        {!all.length && (
          <Row
            title='You have no company yet'
            detail='Found one, or run one that exists'
            onClick={() => openApp('company')}
          />
        )}
      </Group>
      {running().length > 1 && (
        <Group>
          <Cell>
            <Button onClick={stopAll}>Stop all of them</Button>
          </Cell>
        </Group>
      )}
    </Page>
  );
}
