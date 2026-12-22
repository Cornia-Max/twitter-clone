import { expect, it } from 'vitest';
import { provide } from '@/kernel/services';
import { listen } from './network';
import type { Host } from './host';
import type { NetService } from '@/contracts/web';

const served = new Map<string, unknown>();
provide('net', {
  handle: (host: string, handler: unknown) => {
    served.set(host, handler);
    return () => void served.delete(host);
  }
} as unknown as NetService);

const host = {
  key: 'm1',
  machine: {
    ports: [
      { port: 8000, protocol: 'http', url: 'https://m1-8000.proxy.runpod.net' },
      { port: 9000, protocol: 'tcp', url: '198.51.100.50:24599' }
    ]
  }
} as unknown as Host;
const server = (): Promise<{ status: number; headers: Record<string, string>; body: string }> =>
  Promise.resolve({ status: 200, headers: {}, body: '' });

it('leads an open port of the machine to the program on it for as long as it runs', () => {
  const stop = [8000, 9000, 7000].map((port) => listen(host, port, server));
  expect([...served.keys()]).toEqual(['m1-8000.proxy.runpod.net', '198.51.100.50:24599']);
  expect(listen(host, 8000, server)).toBeNull();
  stop.forEach((off) => off?.());
  expect(served.size).toBe(0);
});
