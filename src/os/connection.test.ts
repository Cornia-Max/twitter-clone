import { afterEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { provide } from '@/kernel/services';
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
