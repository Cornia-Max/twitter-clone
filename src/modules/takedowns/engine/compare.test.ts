import { describe, expect, it } from 'vitest';
import {
  credits,
  ownWords,
  pictureDistance,
  pictureHash,
  SAME_PICTURE,
  sameFiles,
  sameText
} from './compare';
import { brokenBy, licenceOf } from './licences';

const TRAIN = `def train(model, loader, optimizer, scaler, epochs):
    for epoch in range(epochs):
        for step, (inputs, labels) in enumerate(loader):
            inputs, labels = inputs.to(device), labels.to(device)
            with torch.autocast(device_type="cuda", dtype=torch.bfloat16):
                logits = model(inputs)
                loss = F.cross_entropy(logits.view(-1, logits.size(-1)), labels.view(-1))
            scaler.scale(loss).backward()
            scaler.unscale_(optimizer)
            torch.nn.utils.clip_grad_norm_(model.parameters(), max_norm=1.0)
            scaler.step(optimizer)
            scaler.update()
            optimizer.zero_grad(set_to_none=True)
            if step % 50 == 0:
                print(f"epoch {epoch} step {step} loss {loss.item():.4f}")
        save_checkpoint(model, epoch)`;
const OTHER = `export function parseRoute(path: string): Route {
  const [pathname, query] = path.split('?');
  const parts = pathname.split('/').filter(Boolean);
  const params = new URLSearchParams(query);
  if (parts.length === 0) return { page: 'home', params };
  if (parts[0] === 'settings') return { page: 'settings', section: parts[1], params };
  if (parts.length === 1) return { page: 'profile', name: parts[0], params };
  const [owner, name, view = 'files', ...rest] = parts;
  return { page: 'repository', owner, name, view, rest, params };
}
export const linkTo = (route: Route): string => buildPath(route.page, route.params);
export const isActive = (route: Route, page: string): boolean => route.page === page;`;

describe('files', () => {
  it('finds a copy that was renamed, indented differently and shortened', () => {
    const copy = TRAIN.replace(/ {4}/g, '\t').split('\n').slice(0, 14).join('\n');
    const [match] = sameFiles(
      [{ path: 'my_trainer.py', text: copy }],
      [{ path: 'src/train.py', text: TRAIN }]
    );
    expect(match).toMatchObject({ path: 'my_trainer.py', from: 'src/train.py' });
    expect(match.share).toBeGreaterThan(0.8);
  });

  it('sees nothing in two unrelated files', () => {
    expect(sameFiles([{ path: 'a.ts', text: OTHER }], [{ path: 'b.py', text: TRAIN }])).toEqual([]);
  });

  it('does not count what every project has', () => {
    const lock = Array.from({ length: 60 }, (_, i) => `"package-${i}": { "version": "1.0.${i}" }`).join('\n');
    const same = [
      { path: 'package-lock.json', text: lock },
      { path: 'LICENSE', text: lock },
      { path: 'node_modules/x/index.js', text: lock },
      { path: 'tiny.py', text: 'import torch\nprint(torch.cuda.is_available())' }
    ];
    expect(sameFiles(same, same)).toEqual([]);
  });
});

const POST =
  'We measured the same prompt on nine providers for a week. The cheapest was also the slowest, and the one with the best marketing dropped one request in forty.';

describe('text', () => {
  it('finds the same words whatever stands around them', () => {
    const { share, words } = sameText(`${POST} #ai`, POST);
    expect(share).toBeGreaterThan(0.95);
    expect(words).toBeGreaterThan(20);
  });

  it('leaves quotations alone', () => {
    expect(sameText(`This is spot on: "${POST}" Read the whole thing.`, POST).words).toBe(0);
    expect(ownWords(`> ${POST}\nI disagree.`)).not.toContain('providers');
  });

  it('sees no copy in another text about the same thing', () => {
    const own =
      'I tested nine providers for a week too, and the cheapest one was fine for me. No dropped requests.';
    expect(sameText(own, POST).share).toBeLessThan(0.2);
  });

  it('recognises credit, and that a mention is none', () => {
    expect(credits(`${POST} (via @benchlab)`, 'benchlab')).toBe(true);
    expect(credits(`${POST} by Mara Lind`, 'Mara Lind')).toBe(true);
    expect(credits(POST, 'benchlab', undefined)).toBe(false);
  });
});

describe('licences', () => {
  const mit = licenceOf('MIT License\n\nPermission is hereby granted, free of charge, to any person');
  it('reads texts and identifiers', () => {
    expect(mit?.id).toBe('mit');
    expect(licenceOf('cc-by-nc-sa-4.0')?.id).toBe('cc-by-nc-sa');
    expect(licenceOf('apache-2.0')?.id).toBe('apache');
    expect(licenceOf('                GNU AFFERO GENERAL PUBLIC LICENSE')?.id).toBe('agpl');
    expect(licenceOf('other')).toBeUndefined();
  });
  it('allows what it allows', () => {
    expect(brokenBy({ original: mit, credited: true, commercial: true })).toEqual([]);
    expect(brokenBy({ original: licenceOf('cc0-1.0'), credited: false, commercial: true })).toEqual([]);
  });
  it('names what was broken', () => {
    expect(brokenBy({ original: mit, credited: false, commercial: false })[0]).toMatch(/copyright notice/);
    expect(
      brokenBy({ original: licenceOf('gpl-3.0'), own: mit, credited: true, commercial: false })[0]
    ).toMatch(/same licence/);
    expect(brokenBy({ original: licenceOf('cc-by-nc-4.0'), credited: true, commercial: true })[0]).toMatch(
      /forbids making money/
    );
    expect(brokenBy({ original: undefined, credited: true, commercial: false })).toHaveLength(1);
  });
});

describe('pictures', () => {
  const paint = (f: (x: number, y: number) => number): number[] =>
    Array.from({ length: 72 }, (_, i) => f(i % 9, Math.floor(i / 9)));
  const harbour = paint((x, y) => 128 + 90 * Math.sin(x * 1.7 + y * y * 0.9));
  it('recognises the same picture after another compression', () => {
    const again = harbour.map((v, i) => v * 0.96 + 4 + (i % 3));
    expect(pictureDistance(pictureHash(harbour)!, pictureHash(again)!)).toBeLessThanOrEqual(SAME_PICTURE);
  });
  it('tells different pictures apart and ignores blank ones', () => {
    const other = paint((x, y) => 128 + 90 * Math.cos(x * 2.9 - y * 1.3));
    expect(pictureDistance(pictureHash(harbour)!, pictureHash(other)!)).toBeGreaterThan(SAME_PICTURE);
    expect(pictureHash(paint(() => 250))).toBeNull();
    expect(pictureHash(paint((x) => x * 20))).toBeNull();
  });
});
