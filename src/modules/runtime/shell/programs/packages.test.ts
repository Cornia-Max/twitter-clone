import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provide } from '@/kernel/services';
import { testShell } from '../harness';
import { compareVersions, markerApplies, parseRequirement, satisfies } from './pip/versions';
import type { PypiRelease } from '@/contracts/mirror';
import type { NetService, SimResponse } from '@/contracts/web';

const PROJECTS: Record<string, Record<string, string[]>> = {
  tool: { '1.0': [], '1.5': [], '2.0': ['helper>=1.0', "extra-thing; extra == 'all'"] },
  helper: { '1.0': [], '1.1': [], '2.0': [] },
  old: { '1.0': ['helper<2'] },
  late: { '1.0': ['old'] },
  strict: { '1.0': ['helper==1.0'] },
  picky: { '1.0': ['helper'], '2.0': ['helper>=3'] },
  'extra-thing': { '0.1': [] },
  // Listed, but the names of its files cannot be guessed.
  hidden: { '1.0': [] },
  user: { '1.0': ['hidden'] },
  uv: { '0.14.0': [] }
};
vi.mock('@/mirror', () => ({
  mirror: {
    pypiOlder: () => Promise.resolve([]),
    pypiRelease: (name: string, version: string): Promise<PypiRelease | null> => {
      const requires = name === 'hidden' ? undefined : PROJECTS[name]?.[version];
      const file = `${name.replace(/-/g, '_')}-${version}-py3-none-any.whl`;
      return Promise.resolve(
        requires
          ? {
              name,
              version,
              filename: file,
              url: file,
              size: 9000,
              requires,
              scripts: { [name]: `${name}.cli:main` }
            }
          : null
      );
    }
  }
}));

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
      const project = PROJECTS[/rss\/project\/([^/]+)/.exec(url)?.[1] ?? ''];
      const body = project
        ? Object.keys(project)
            .map((v) => `<item><title>${v}</title></item>`)
            .join('')
        : FEEDS[url];
      return Promise.resolve<SimResponse>({ status: body ? 200 : 404, headers: {}, body: body ?? '' });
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
    expect((await $('pip install tool')).out).toContain('Successfully installed helper-2.0 tool-2.0\n');
    expect((await $('pip install tool')).out).toMatch(/^Requirement already satisfied: tool in /);
    expect((await $("pip install 'tool<2'")).out).toContain('Successfully uninstalled tool-2.0');
    expect((await $('pip freeze | grep tool')).out).toBe('tool==1.5\n');
    expect((await $('pip install tool==9')).err).toContain('No matching distribution found for tool==9');
    await $('pip uninstall -y tool');
    expect((await $('pip show tool')).status).toBe(1);
  });
  it('installs a dependency PyPI lists without showing its file, but nothing like that by itself', async () => {
    const { $ } = testShell();
    expect((await $('pip install hidden')).err).toContain('No matching distribution found for hidden');
    expect((await $('pip install user')).out).toContain('Successfully installed hidden-1.0 user-1.0\n');
  });
  it('downloads what it would install into a folder, installed or not, and installs from there', async () => {
    const { $ } = testShell();
    await $('pip install helper');
    const { out } = await $('cd /tmp && pip download tool -d wheels && ls wheels');
    expect(out).toContain('Saved /tmp/wheels/');
    expect(out).toContain('Successfully downloaded tool helper\n');
    expect((await $('pip show tool')).status).toBe(1);
    expect((await $('pip download')).err).toContain('You must give at least one requirement to download');
    expect((await $('pip install /tmp/wheels/tool-9.9-py3-none-any.whl')).err).toContain('does not exist');
  });
  it('only tells what it would do in a dry run', async () => {
    const { $ } = testShell();
    const { out } = await $('pip install --dry-run tool');
    expect(out).toContain('Would install helper-2.0 tool-2.0\n');
    expect(out).not.toContain('Successfully installed');
  });

  it('makes every wish about a package come true, whoever has it', async () => {
    const { $ } = testShell();
    // The newest helper is too new for the second one, which is only known after the first has been taken.
    const { out } = await $('pip install tool late');
    expect(out).toContain('looking at multiple versions of helper');
    expect(out).toContain('Successfully installed helper-1.1 late-1.0 old-1.0 tool-2.0\n');
    // What is here already gives way when somebody new needs another version, and pip says who does not like that.
    const next = await $('pip install strict');
    expect(next.out).toContain('Successfully installed helper-1.0 strict-1.0');
    expect((await $('pip check')).out).toBe('No broken requirements found.\n');
    const last = await $('pip install helper==2.0');
    expect(last.err).toContain('strict 1.0 has requirement helper==1.0, but you have helper 2.0.');
    expect((await $('pip show helper')).out).toContain('Required-by: old, strict, tool');
  });
  it('goes back to an older release when the newest cannot be had, and says so when nothing fits', async () => {
    expect((await testShell().$('pip install picky')).out).toContain('picky-1.0');
    const { err, status } = await testShell().$('pip install old==1.0 helper==2.0');
    expect(status).toBe(1);
    expect(err).toContain('old 1.0 depends on helper<2');
    expect(err).toContain('ResolutionImpossible');
  });
  it('installs the commands of a package and takes them away again', async () => {
    const { $ } = testShell();
    await $("pip install 'tool[all]'");
    expect((await $('head -1 $(which tool); pip list | grep -c thing')).out).toBe('#!/usr/bin/python3\n1\n');
    await $('pip uninstall -y tool');
    expect((await $('which tool')).status).toBe(1);
  });
  it('asks conda-forge about files that PyPI does not show', async () => {
    const { out } = await testShell().$('pip install closed');
    expect(out).toContain('Collecting helper (from closed)');
    expect(out).toContain('Successfully installed closed-2.9 helper-2.0');
  });
});

describe('virtual environments', () => {
  it('start empty and keep what is installed to themselves', async () => {
    const { $ } = testShell();
    const { out, err } = await $(
      'cd /root; python3 -m venv v; . v/bin/activate; pip list | tail -n +3; pip install -q tool; pip freeze; which tool; deactivate; pip show tool; v/bin/pip freeze; rm -rf v; python3 -m venv v; v/bin/pip freeze; echo end'
    );
    expect(`${out}--\n${err}`.replace(/pip +[\d.]+/, 'pip')).toMatchInlineSnapshot(`
      "pip
      helper==2.0
      tool==2.0
      /root/v/bin/tool
      helper==2.0
      tool==2.0
      end
      --
      WARNING: Package(s) not found: tool
      "
    `);
  });
  it('come from uv without pip, and one belongs to each project', async () => {
    const { $ } = testShell();
    const { out, err } = await $(
      'cd /root; pip install -q uv 2>/dev/null; uv init demo; cd demo; uv add tool 2>/dev/null; grep -A2 dependencies pyproject.toml; ls -a; uv pip freeze; cd ..; pip show tool'
    );
    expect(`${out}--\n${err}`).toMatchInlineSnapshot(`
      "dependencies = [
          "tool>=2.0",
      ]
      .  ..  main.py  pyproject.toml  .python-version  README.md  .venv
      helper==2.0
      tool==2.0
      --
      Initialized project \`[36mdemo[39m\` at \`[36m/root/demo[39m\`
      WARNING: Package(s) not found: tool
      "
    `);
  });
});
