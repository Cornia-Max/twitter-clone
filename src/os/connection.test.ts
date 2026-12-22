import { afterEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { provide } from '@/kernel/services';
import { notifications, notify, receiveSms, sms } from '@/world/comms';
import { os } from './api';
import { followSupply, hasMobile, isOnline, wifiState } from './connection';
import type { Bill, LocalService } from '@/contracts/bills';

const lines = (quick: { wifi: boolean; airplane?: boolean }, cut: Bill['kind'][] = []) => ({
  quick: { airplane: false, ...quick },
  cut
});

describe('the connection of the phone', () => {
  it('works on Wi-Fi in airplane mode, and on mobile data without Wi-Fi', () => {
    expect(isOnline(lines({ wifi: true, airplane: true }))).toBe(true);
    expect(isOnline(lines({ wifi: false }))).toBe(true);
    expect(isOnline(lines({ wifi: false, airplane: true }))).toBe(false);
  });

  it('falls back to mobile data when the internet at home is cut, as long as that is paid', () => {
    expect(wifiState(lines({ wifi: true }, ['internet']))).toBe('dead');
    expect(isOnline(lines({ wifi: true }, ['internet']))).toBe(true);
    expect(isOnline(lines({ wifi: true, airplane: true }, ['internet']))).toBe(false);
    expect(hasMobile(lines({ wifi: true }, ['internet', 'mobile']))).toBe(false);
    expect(isOnline(lines({ wifi: true }, ['internet', 'mobile']))).toBe(false);
  });

  it('finds no router in a dark house', () => {
    expect(wifiState(lines({ wifi: true }, ['electricity', 'internet']))).toBe('gone');
  });
});

describe('followSupply', () => {
  afterEach(() => os.reset());

  it('takes over what is cut off at home, now and whenever it changes', () => {
    const cutOff = vi.fn((): Bill['kind'][] => ['internet']);
    provide('local', { cutOff } as unknown as LocalService);
    const stop = followSupply();
    expect(os.get().cut).toEqual(['internet']);
    cutOff.mockReturnValue([]);
    bus.emit('local.supply', { at: 1 });
    expect(os.get().cut).toEqual([]);
    stop();
  });
});

describe('what is sent to a phone without a connection', () => {
  const quick = (change: Record<string, boolean>): void => os.set((s) => void Object.assign(s.quick, change));
  afterEach(() => {
    os.reset();
    sms.reset();
    notifications.reset();
  });

  it('waits and arrives when the phone is back', () => {
    const stop = followSupply();
    quick({ airplane: true });
    receiveSms({ thread: '22395', threadName: 'Google', body: 'G-123456 is your code' });
    notify({ appId: 'x', title: 'Ana', body: 'liked your post' });
    expect(notifications.get().items.map(({ appId }) => appId)).toEqual(['x']);
    expect(sms.get().messages).toEqual([]);
    quick({ wifi: false });
    notify({ appId: 'gmail', title: 'Ana', body: 'Hello' });
    notify({ appId: 'clock', title: 'Alarm', body: '7:00' });
    expect(notifications.get().items.map(({ appId }) => appId)).toEqual(['clock', 'x']);
    const heard = vi.fn();
    const quiet = bus.on('notification', heard);
    quick({ airplane: false });
    expect(sms.get().messages.map(({ body }) => body)).toEqual(['G-123456 is your code']);
    expect(notifications.get().items.map(({ appId }) => appId)).toEqual(['gmail', 'messages', 'clock', 'x']);
    expect(notifications.get().held).toEqual([]);
    expect(heard).toHaveBeenCalledTimes(2);
    quiet();
    stop();
  });
});
