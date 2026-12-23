import { expect, it } from 'vitest';
import { shareTargets } from './share-sheet';

const x = (media: string, picture?: string): string | undefined =>
  shareTargets({ media, picture }).find(({ appId }) => appId === 'x')?.path;

it('X takes pictures and films, and a log only as its picture', () => {
  expect(x('vfs:phone:/a/cat.png')).toContain('cat.png');
  expect(x('https://img.example/photo')).toContain('photo');
  expect(x('vfs:phone:/a/audit.log')).toBeUndefined();
  expect(x('vfs:phone:/a/memo.pdf', 'vfs:phone:/a/memo.png')).toContain('memo.png');
  expect(shareTargets({ media: 'vfs:phone:/a/audit.log' }).map(({ appId }) => appId)).toContain('gmail');
  expect(shareTargets({ text: 'hello' }).map(({ appId }) => appId)).toContain('x');
});

it('a picture comes along to Messages and Discord', () => {
  const pathTo = (app: string, media: string): string | undefined =>
    shareTargets({ media }).find(({ appId }) => appId === app)?.path;
  expect(pathTo('messages', 'vfs:phone:/a/cat.png')).toContain('cat.png');
  expect(pathTo('messages', 'vfs:phone:/a/memo.pdf')).toBeUndefined();
  expect(pathTo('discord', 'vfs:phone:/a/memo.pdf')).toContain('memo.pdf');
});
