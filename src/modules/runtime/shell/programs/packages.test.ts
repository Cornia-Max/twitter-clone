import { beforeEach, describe, expect, it } from 'vitest';
import { provide } from '@/kernel/services';
import { testShell } from '../harness';
import { compareVersions, markerApplies, parseRequirement, satisfies } from './packages';
import type { NetService, SimResponse } from '@/contracts/web';

const PAGES: Record<string, unknown> = {
  'https://pypi.org/pypi/tool/json': {
    info: { name: 'tool', version: '2.0', requires_dist: ['helper>=1.0', "extra-thing; extra == 'all'"] },
    releases: { '1.0': [1], '1.5': [1], '2.0': [1] },
    urls: [{ filename: 'tool-2.0-py3-none-any.whl', size: 12_000, packagetype: 'bdist_wheel' }]
  },
  'https://pypi.org/pypi/tool/1.5/json': {
    info: { name: 'tool', version: '1.5', requires_dist: null },
    urls: [{ filename: 'tool-1.5-py3-none-any.whl', size: 11_000, packagetype: 'bdist_wheel' }]
  },
  'https://pypi.org/pypi/helper/json': {
    info: { name: 'helper', version: '1.1', requires_dist: null },
    urls: [{ filename: 'helper-1.1-py3-none-any.whl', size: 9000, packagetype: 'bdist_wheel' }]
  }
};
const FEEDS: Record<string, string> = {
  'https://pypi.org/rss/project/closed/releases.xml':
    '<rss><item><title>3.0rc1</title></item><item><title>2.9</title><description>Closed</description></item></rss>',
  'https://api.anaconda.org/release/conda-forge/closed/2.9': JSON.stringify({
    distributions: [
      {
        version: '2.9',
        size: 5000,
        upload_time: '2026',
        attrs: { subdir: 'noarch', build: 'py_0', depends: ['python >=3.9', 'helper >=1.0'] }
      }
    ]
  })
};

beforeEach(() => {
  provide('net', {
    handle: () => () => undefined,
    isUp: () => true,
    fetch: ({ url }) => {
      const body = PAGES[url] ? JSON.stringify(PAGES[url]) : FEEDS[url];
      const status = body ? 200 : url.includes('/closed/json') ? 403 : 404;
      return Promise.resolve<SimResponse>({ status, headers: {}, body: body ?? '' });
    }
  } satisfies NetService);
});

describe('pip', () => {
  it('orders versions and reads specifiers', () => {
    expect(['1.10', '1.9', '2.0rc1', '2.0', '1.9.post1', '2.0.dev1'].sort(compareVersions)).toEqual([
      '1.9',
      '1.9.post1',
      '1.10',
      '2.0.dev1',
      '2.0rc1',
      '2.0'
    ]);
    expect(satisfies('1.4.2', '>=1.4,<2,!=1.4.1')).toBe(true);
    expect(satisfies('1.5.0', '~=1.4.2')).toBe(false);
    expect(satisfies('2.1.3', '==2.1.*')).toBe(true);
  });
  it('reads requirements and markers', () => {
    expect(parseRequirement("torch[opt] >=2.0,<3 ; python_version < '3.13'")).toEqual({
      name: 'torch',
      extras: ['opt'],
      spec: '>=2.0,<3',
      marker: "python_version < '3.13'"
    });
    expect(markerApplies("python_version < '3.9' or sys_platform == 'linux'", [])).toBe(true);
    expect(markerApplies("extra == 'dev' and sys_platform == 'linux'", [])).toBe(false);
    expect(markerApplies("extra == 'dev'", ['dev'])).toBe(true);
  });
  it('installs a package with what it needs', async () => {
    const { $ } = testShell();
    expect((await $('pip install tool')).out).toContain('Successfully installed helper-1.1 tool-2.0\n');
    expect((await $('pip install tool')).out).toMatch(/^Requirement already satisfied: tool in /);
    expect((await $("pip install 'tool<2'")).out).toContain('Successfully uninstalled tool-2.0');
    expect((await $('pip freeze | grep tool')).out).toBe('tool==1.5\n');
    expect((await $('pip install tool==9')).err).toContain('No matching distribution found for tool==9');
    await $('pip uninstall -y tool');
    expect((await $('pip show tool')).status).toBe(1);
  });
  it('reads the release feed where the JSON is closed', async () => {
    const { out } = await testShell().$('pip install closed');
    expect(out).toContain('Collecting helper>=1.0 (from closed)');
    expect(out).toContain('Successfully installed closed-2.9 helper-1.1');
  });
});
