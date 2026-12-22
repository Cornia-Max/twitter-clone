import { beforeEach, describe, expect, it } from 'vitest';
import { provide } from '@/kernel/services';
import { PERSONAL } from '@/contracts/runtime';
import { testShell } from '../harness';
import { reference } from './docker';
import type { NetService, SimResponse } from '@/contracts/web';

const HUB = 'https://hub.docker.com/v2/repositories';
const digest = (n: number): string => `sha256:${String(n).repeat(64)}`;
const image = (layers: object[]): object[] => [
  { architecture: 'arm64', os: 'linux', digest: digest(9), layers: [] },
  { architecture: 'amd64', os: 'linux', digest: digest(1), last_pushed: '2020-01-01T00:00:00Z', layers }
];
const PAGES: Record<string, unknown> = {
  [`${HUB}/library/hello-world/tags/latest`]: { digest: digest(2) },
  [`${HUB}/library/hello-world/tags/latest/images`]: image([
    { digest: digest(3), size: 2415, instruction: 'COPY hello / # buildkit' },
    { size: 0, instruction: 'CMD ["/hello"]' }
  ]),
  [`${HUB}/library/python/`]: { name: 'python' },
  [`${HUB}/library/python/tags/slim`]: { digest: digest(4) },
  [`${HUB}/library/python/tags/slim/images`]: image([
    { digest: digest(5), size: 3_000_000, instruction: 'ADD rootfs' }
  ])
};

beforeEach(() => {
  provide('net', {
    handle: () => () => undefined,
    isUp: () => true,
    fetch: ({ url }) =>
      Promise.resolve<SimResponse>({
        status: PAGES[url] ? 200 : 404,
        headers: {},
        body: PAGES[url] ? JSON.stringify(PAGES[url]) : ''
      })
  } satisfies NetService);
});

let people = 0;
const own = (): ReturnType<typeof testShell> =>
  testShell({ volume: `${PERSONAL}docker${++people}`, user: 'maya' });

describe('docker', () => {
  it('reads names the way Docker does', () => {
    expect(reference('python:3.12-slim')).toMatchObject({
      name: 'python',
      tag: '3.12-slim',
      path: 'library/python'
    });
    expect(reference('docker.io/library/python')).toMatchObject({
      name: 'python',
      tag: 'latest',
      registry: ''
    });
    expect(reference('ghcr.io/a/b:1')).toMatchObject({ name: 'ghcr.io/a/b', registry: 'ghcr.io', tag: '1' });
    expect(() => reference('Python')).toThrow('must be lowercase');
  });

  it('pulls, lists and runs hello-world', async () => {
    const { $ } = own();
    const run = await $('docker run hello-world');
    expect(run.err).toContain("Unable to find image 'hello-world:latest' locally");
    expect(run.out).toContain('333333333333: Pull complete');
    expect(run.out).toContain('Hello from Docker!');
    expect((await $('docker images')).out).toMatch(/hello-world +latest +222222222222 +\d+ years ago/);
    expect((await $('docker ps -a')).out).toContain('Exited (0)');
    expect((await $('docker pull hello-world')).out).toContain('Image is up to date');
    expect((await $('docker rmi hello-world')).err).toContain('must force');
    expect((await $('docker rmi -f hello-world')).out).toContain(`Deleted: ${digest(2)}`);
  }, 20_000);

  it('fills the disk and says honestly what cannot run', async () => {
    const { $ } = own();
    expect((await $('docker pull -q python:slim')).out).toBe('docker.io/library/python:slim\n');
    expect((await $('du -sb /var/lib/docker/overlay2')).out).toMatch(/^8\d{6}/);
    expect(await $('docker run -it --rm python:slim python -V')).toMatchObject({ status: 125 });
  }, 20_000);

  it('fails like the real one', async () => {
    const { $ } = own();
    expect((await $('docker pull nopenope')).err).toContain('pull access denied for nopenope');
    expect((await $('docker pull python:9')).err).toContain('manifest for python:9 not found');
    expect((await testShell().$('docker images')).err).toContain('docker: command not found');
  });
});
