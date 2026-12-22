import { openApp, toast } from '@/os/api';
import { useAutopilotLine } from '@/ui/autopilot';
import { autopilot, pathOf, running, stopAll, stopPilot } from '@/world/autopilot';
import { companies } from '@/world/company';
import { useSeats } from '@/world/seats';
import { Button } from '../../shared/controls';
import { Cell, Group, Page, Row, SwitchRow } from '../kit';

function One({ id, name }: { id: string; name: string }): React.JSX.Element {
  const detail = useAutopilotLine(id);
  const { on } = autopilot.use((s) => ({ on: !!s.pilots[id]?.on }));
  const open = (): void => openApp('company', pathOf(id));
  return (
    <>
      <SwitchRow
        title={name}
        detail={detail}
        on={on}
        // Turning it on starts with what it may do. Turning it off happens here and now.
        onChange={(next) => (next ? open() : toast(stopPilot(id)))}
      />
      {on && <Row title='Open the log' detail='What it did, what it asks, its limits' onClick={open} />}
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
      <Group note='It makes the daily decisions of a company while you rest, within the limits you set. Everything is in its log, and it always asks before it sells, borrows, dismisses somebody or deals with a court.'>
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
