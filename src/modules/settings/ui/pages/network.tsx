import { Bluetooth, Laptop, Phone, Plane, Signal, Smartphone, Wifi, WifiOff } from 'lucide-react';
import { tryService } from '@/kernel/services';
import { hasMobile, isOnline, os, wifiState } from '@/os/api';
import { usePlayer } from '@/world/player';
import { Empty, Group, Line, MainSwitch, Page, Row, SwitchRow } from '../kit';
import type {} from '@/contracts/crime';

const setQuick = (patch: Record<string, boolean>): void => os.set((s) => void Object.assign(s.quick, patch));

export function NetworkPage(): React.JSX.Element {
  const lines = os.use((s) => ({ quick: s.quick, cut: s.cut }));
  const { quick, cut } = lines;
  const me = usePlayer();
  const online = isOnline(lines);
  const mobile = hasMobile(lines);
  return (
    <Page title='Network & internet'>
      <Group
        note={
          online
            ? undefined
            : 'This phone is offline: pages, calls and messages do not load. Your companies, servers and bills keep running without you.'
        }
      >
        <SwitchRow
          icon={<Line>{quick.wifi ? <Wifi /> : <WifiOff />}</Line>}
          title='Wi-Fi'
          detail={
            {
              on: 'Connected to Home',
              dead: `Home: connected, no internet${mobile ? '. Using mobile data' : ''}`,
              gone: `Home is out of range: no power at home${mobile ? '. Using mobile data' : ''}`,
              off: mobile ? 'Off, using mobile data' : 'Off'
            }[wifiState(lines)]
          }
          on={quick.wifi}
          onChange={(wifi) => setQuick({ wifi })}
        />
        <SwitchRow
          icon={<Line>{<Plane />}</Line>}
          title='Airplane mode'
          detail={quick.airplane ? 'On' : 'Turns off mobile data, Wi-Fi and Bluetooth'}
          on={quick.airplane}
          onChange={(airplane) => setQuick({ airplane, wifi: !airplane, bluetooth: !airplane })}
        />
      </Group>
      <Group title='SIM'>
        <Row
          icon={<Line>{<Signal />}</Line>}
          title={me?.carrier ?? 'No SIM'}
          detail={
            quick.airplane
              ? 'Off in airplane mode'
              : cut.includes('mobile')
                ? tryService('crime')?.crowded()
                  ? 'Network busy: everybody around is using it. Emergency calls only'
                  : 'No service: suspended for an unpaid bill. Emergency calls only'
                : 'eSIM, active for calls, texts and data'
          }
        />
        {me && <Row icon={<Line>{<Phone />}</Line>} title='Phone number' detail={me.phone} />}
      </Group>
    </Page>
  );
}

export function ConnectedPage(): React.JSX.Element {
  const { on, name } = os.use((s) => ({ on: s.quick.bluetooth, name: s.mode }));
  const me = usePlayer();
  return (
    <Page title='Connected devices'>
      <MainSwitch label='Use Bluetooth' on={on} onChange={(bluetooth) => setQuick({ bluetooth })} />
      {on ? (
        <Group note='Sound plays through whatever your real device is connected to. Nothing pairs with the simulated phone.'>
          <Row
            icon={<Line>{name === 'phone' ? <Smartphone /> : <Laptop />}</Line>}
            title='Device name'
            detail={`${me?.firstName ?? 'My'}${me ? '’s' : ''} phone`}
          />
        </Group>
      ) : (
        <Empty icon={<Bluetooth />} title='Bluetooth is off' />
      )}
    </Page>
  );
}
