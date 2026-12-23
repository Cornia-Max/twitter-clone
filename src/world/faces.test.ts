import { beforeAll, expect, it } from 'vitest';
import { actors, rememberActor } from './actors';
import { faces } from './faces';
import { crowd, persona } from './personas';

beforeAll(async () => {
  await actors.ready;
});

const portrait = /^https:\/\/randomuser\.me\/api\/portraits\/(men|women)\/\d+\.jpg$/;

it('gives nobody the face of somebody else while there are others', () => {
  const met = rememberActor({ ...persona('faces:met'), id: 'met', avatarUrl: faces().any('met', 'man', 30) });
  crowd.set((s) => {
    s.lives.p_known = { ...s.lives.p_known, face: faces().any('p_known', 'woman', 30) };
  });
  const looks = faces();
  const men = Array.from({ length: 50 }, (_, i) => looks.any(`m${i}`, 'man', 30));
  const women = Array.from({ length: 50 }, (_, i) => looks.any(`w${i}`, 'woman', 30));
  const all = [met.avatarUrl, crowd.get().lives.p_known.face, ...men, ...women];
  expect(all.every((face) => portrait.test(face ?? ''))).toBe(true);
  expect(new Set(all).size).toBe(all.length);
});

it('fits the age: nobody of seventy looks like a student', () => {
  const looks = faces();
  const [old, young] = [70, 19].map(
    (age) => new Set(Array.from({ length: 40 }, (_, i) => looks.any(`${age}:${i}`, 'man', age)))
  );
  expect([...old].filter((face) => young.has(face))).toEqual([]);
  // Few portraits of that age: a team page shows one twice, a profile online rather a dog.
  expect(old.size).toBeLessThan(40);
  expect(looks.profile('grandpa', 'man', 70)).not.toMatch(portrait);
});

it('leaves out the face of who shows none', () => {
  expect(faces().profile('shy', 'none', 40)).toBe('');
  expect(faces().any('page', 'none')).toBe('');
});
