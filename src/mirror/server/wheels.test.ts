import zlib from 'node:zlib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Upstream } from './http';

const files = new Map<string, Buffer>();
let atOnce = 0;
let most = 0;
vi.mock('./http', () => ({
  request: async (url: string, { headers }: { headers?: Record<string, string> } = {}) => {
    most = Math.max(most, ++atOnce);
    await new Promise((done) => setTimeout(done, 1));
    atOnce--;
    const file = files.get(url);
    const [, from, to] = /bytes=(\d*)-(\d*)/.exec(headers?.range ?? '') ?? [];
    const start = file && (from ? Number(from) : Math.max(0, file.length - Number(to || file.length)));
    const body = file?.subarray(start, from && to ? Number(to) + 1 : undefined) ?? Buffer.alloc(0);
    return {
      status: !file ? 404 : headers?.range ? 206 : 200,
      url,
      headers: file ? { 'content-range': `bytes 0-1/${file.length}` } : {},
      contentType: '',
      body,
      truncated: false,
      text: () => body.toString('utf8'),
      json: () => JSON.parse(body.toString('utf8'))
    } as Upstream;
  }
}));
const { pypiProject, pypiRelease } = await import('./wheels');

/** An archive as pip builds them. */
function zip(entries: Record<string, string>): Buffer {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(entries)) {
    const packed = zlib.deflateRawSync(text);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(name.length, 26);
    const row = Buffer.alloc(46);
    row.writeUInt32LE(0x02014b50, 0);
    row.writeUInt16LE(8, 10);
    row.writeUInt32LE(packed.length, 20);
    row.writeUInt16LE(name.length, 28);
    row.writeUInt32LE(at, 42);
    parts.push(head, Buffer.from(name), packed);
    list.push(row, Buffer.from(name));
    at += 30 + name.length + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt32LE(Buffer.concat(list).length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...list, end]);
}
const PYPI = 'https://files.pythonhosted.org/packages';
const put = (folder: string, project: string, filename: string, metadata: string): void => {
  const url = `${PYPI}/${folder}/${project[0]}/${project}/${filename}`;
  files.set(
    url,
    zip({
      'demo/__init__.py': 'x = 1\n',
      'demo-1.0.dist-info/METADATA': metadata,
      'demo-1.0.dist-info/entry_points.txt': '[console_scripts]\ndemo = demo.cli:main\n\n[other]\nno = x:y\n'
    })
  );
  files.set(`${url}.metadata`, Buffer.from(metadata));
};

beforeEach(() => {
  files.clear();
  most = 0;
});

describe('what pip learns from the file host', () => {
  it('reads metadata, modules and commands of a wheel', async () => {
    put(
      'py3',
      'demo-tool',
      'demo_tool-1.0-py3-none-any.whl',
      "Metadata-Version: 2.4\nName: demo-tool\nSummary: A demo\nRequires-Python: >=3.9\nRequires-Dist: numpy>=2\nRequires-Dist: rich; extra == 'cli'\n\nLong text\nRequires-Dist: not-this\n"
    );
    expect(await pypiRelease('demo-tool', '1.0')).toMatchObject({
      filename: 'demo_tool-1.0-py3-none-any.whl',
      requires: ['numpy>=2', "rich; extra == 'cli'"],
      requiresPython: '>=3.9',
      summary: 'A demo',
      modules: ['demo'],
      scripts: { demo: 'demo.cli:main' }
    });
  });

  it.each([
    ['nvidia-demo', 'py3', 'nvidia_demo-1.0-py3-none-manylinux_2_18_x86_64.whl'],
    ['fast', 'cp314', 'fast-1.0-cp314-cp314-manylinux2014_x86_64.whl'],
    ['cv', 'cp37', 'cv-1.0-cp37-abi3-manylinux2014_x86_64.manylinux_2_17_x86_64.whl']
  ])('finds the file of %s, without asking everything at once', async (name, folder, filename) => {
    put(folder, name, filename, `Metadata-Version: 2.4\nName: ${name}\n`);
    expect((await pypiRelease(name, '1.0'))?.filename).toBe(filename);
    expect(most).toBeLessThanOrEqual(41);
  });

  it('takes a wheel of another Python only when its Python files are wanted', async () => {
    put('cp312', 'eyes', 'eyes-1.0-cp312-cp312-manylinux_2_28_x86_64.whl', 'Name: eyes\n');
    expect(await pypiRelease('eyes', '1.0')).toBeNull();
    expect((await pypiRelease('eyes', '1.0', true))?.filename).toContain('cp312');
  });

  it('lists the versions of a project from its feed, oldest first', async () => {
    files.set(
      'https://pypi.org/rss/project/demo/releases.xml',
      Buffer.from(
        '<rss><title>PyPI recent updates for Demo</title><item><title>2.0</title><description>A &amp; B</description></item><item><title>1.0</title></item></rss>'
      )
    );
    expect(await pypiProject('demo')).toMatchObject({ summary: 'A & B', versions: ['1.0', '2.0'] });
    expect(await pypiProject('nobody')).toBeNull();
  });
});
