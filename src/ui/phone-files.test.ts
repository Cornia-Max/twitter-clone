import { strToU8, zipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { vfs } from '@/kernel/vfs';
import { frameDocument } from './frame-document';
import { accepts } from './mime';
import {
  commonRoot,
  filesBelow,
  freePath,
  importToPhone,
  PHONE,
  safeRelative,
  unzipInPlace
} from './phone-files';
import { parseVfsUrl } from './media-url';

beforeEach(() => vfs.eraseAll());

/** jsdom's File has no arrayBuffer() in every version. */
const file = (name: string, text: string): File =>
  Object.assign(new File([text], name), { arrayBuffer: async () => new TextEncoder().encode(text).buffer });

describe('importToPhone', () => {
  it('keeps folders together and drops the junk', async () => {
    const { files } = await importToPhone([
      { file: file('index.html', '<h1>'), relativePath: 'site/index.html' },
      { file: file('a.css', 'x'), relativePath: 'site/css/a.css' },
      { file: file('x.js', 'x'), relativePath: 'site/node_modules/x/x.js' }
    ]);
    expect(files.map((f) => [f.path, f.relativePath, f.mime])).toEqual([
      ['/Download/site/index.html', 'index.html', 'text/html'],
      ['/Download/site/css/a.css', 'css/a.css', 'text/css']
    ]);
  });
  it('does not overwrite and reports what it refused', async () => {
    await vfs.write(PHONE, '/Download/a.png', 'old');
    const { files, skipped } = await importToPhone(
      [
        { file: file('a.png', 'new'), relativePath: 'a.png' },
        { file: file('b.exe', 'x'), relativePath: 'b.exe' }
      ],
      { accept: 'image/*' }
    );
    expect(files[0].path).toBe('/Download/a (1).png');
    expect(await vfs.readText(PHONE, '/Download/a.png')).toBe('old');
    expect(skipped).toEqual([{ name: 'b.exe', reason: 'file type not supported here' }]);
  });
});

describe('archives', () => {
  it('unpacks into its own folder without the wrapper, and never outside', async () => {
    const zip = zipSync({
      'my-site/index.html': strToU8('hi'),
      'my-site/js/app.js': strToU8('1'),
      'my-site/../../../etc/passwd': strToU8('evil'),
      '__MACOSX/my-site/._index.html': strToU8('junk')
    });
    await vfs.write(PHONE, '/Download/my-site.zip', zip);
    const files = await unzipInPlace(PHONE, '/Download/my-site.zip');
    expect(files.every((f) => f.path.startsWith('/Download/my-site/'))).toBe(true);
    expect(await vfs.exists(PHONE, '/etc/passwd')).toBe(false);
  });
  it('strips a single top folder', async () => {
    await vfs.write(
      PHONE,
      '/Download/s.zip',
      zipSync({ 'w/index.html': strToU8('hi'), 'w/a/b.txt': strToU8('1') })
    );
    const files = await unzipInPlace(PHONE, '/Download/s.zip');
    expect(files.map((f) => f.relativePath).sort()).toEqual(['a/b.txt', 'index.html']);
    expect((await filesBelow(PHONE, '/Download/s')).map((f) => f.relativePath)).toEqual([
      'a/b.txt',
      'index.html'
    ]);
  });
  it('rejects empty and broken ones', async () => {
    await vfs.write(PHONE, '/Download/e.zip', zipSync({}));
    await vfs.write(PHONE, '/Download/b.zip', 'not a zip');
    await expect(unzipInPlace(PHONE, '/Download/e.zip')).rejects.toThrow('empty');
    await expect(unzipInPlace(PHONE, '/Download/b.zip')).rejects.toThrow();
  });
});

it('handles names and paths', async () => {
  await vfs.write(PHONE, '/Download/.env', 'x');
  expect(await freePath(PHONE, '/Download/.env')).toBe('/Download/.env (1)');
  expect(safeRelative('..\\..\\a/./b')).toBe('a/b');
  expect(commonRoot(['a/1', 'a/2'])).toBe('a');
  expect(commonRoot(['a/1', 'b'])).toBe('');
  expect(parseVfsUrl('vfs:site_1:/a:b/c.png')).toEqual({ volume: 'site_1', path: '/a:b/c.png' });
  expect(parseVfsUrl('https://a.b')).toBeNull();
});

it('filters like <input accept>', () => {
  expect(accepts('image/*,.zip', 'A.PNG')).toBe(true);
  expect(accepts('image/*,.zip', 'site.ZIP')).toBe(true);
  expect(accepts('image/*', 'a.mp4')).toBe(false);
  expect(accepts('', 'whatever')).toBe(true);
});

describe('frameDocument', () => {
  it('puts its policy before the document, which stays in standards mode', () => {
    const { srcDoc, token } = frameDocument({
      html: '<!doctype html><html><head><title>x</title></head><body>hi'
    });
    expect(srcDoc).toMatch(/^<!DOCTYPE html><meta charset/i);
    expect(srcDoc.indexOf('Content-Security-Policy')).toBeLessThan(srcDoc.indexOf('<title>'));
    expect(srcDoc).toContain(`script-src 'nonce-${token}'`);
    expect(srcDoc.match(/<!doctype/gi)).toHaveLength(1);
  });
  it('cannot be sent elsewhere', () =>
    expect(
      frameDocument({ html: '<META HTTP-EQUIV="refresh" content="0;url=https://a.b">x' }).srcDoc
    ).not.toMatch(/refresh/i));
});
