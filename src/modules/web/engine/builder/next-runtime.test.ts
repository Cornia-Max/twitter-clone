import { expect, it } from 'vitest';
import { nextModules } from './next-runtime';

interface Jar {
  get(name: string): { value: string } | undefined;
  set(name: string, value: string, options?: object): void;
}

it('sets a cookie in a route that has read its body already', async () => {
  const modules = nextModules([]);
  const joined = modules['next/server'] + modules['next/headers'].replace(/import .*?;/, '');
  const { cookies } = (await import(
    /* @vite-ignore */ `data:text/javascript,${encodeURIComponent(joined)}`
  )) as { cookies: () => Promise<Jar> };
  const left: string[] = [];
  const request = new Request('https://a.vercel.app/api/session', {
    method: 'POST',
    headers: { cookie: 'old=1' },
    body: '{"name":"Marlow"}'
  });
  Object.assign(globalThis, { __mwRequest: Object.assign(request, { __mwSet: left }) });
  await request.json();
  const jar = await cookies();
  expect(jar.get('old')?.value).toBe('1');
  jar.set('door', 'Marlow', { httpOnly: true, maxAge: 60 });
  expect(jar.get('door')?.value).toBe('Marlow');
  expect(left).toEqual(['door=Marlow; Path=/; Max-Age=60; HttpOnly']);
});
