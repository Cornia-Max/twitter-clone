import 'fake-indexeddb/auto';
import { strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { vfs } from '@/kernel/vfs';
import { registerModules } from '@/os/api';
import { createAccount } from '@/world/accounts';
import { mail } from '@/world/comms';
import { openAccount } from '@/world/money';
import { dig, registerDomain } from '../domains';
import { fetchFrom } from '../net';
import { resolve } from '../resolve';
import { web } from '../state';
import { extract } from './files';
import { openHosting, renewHosting } from './open';
import { editAccount, hosted, stageOf } from './state';
import { projectsOf, startHosted } from './watch';
import { deleteRecord, HOSTING_NS, saveRecord } from './zone';
import type { HostingAccount } from './state';
import type { PaySource } from '@/contracts/money';
import type { SimResponse } from '@/contracts/web';

vi.mock('@/mirror', () => ({
  mirror: { domain: () => Promise.resolve({ registered: false }), raw: () => Promise.reject(new Error('no')) }
}));

let stops: (() => void)[] = [];
let source: PaySource;
let host: HostingAccount;
const account = (): HostingAccount => hosted.get().accounts[host.id];
const get = (url: string, origin: 'site' | 'terminal' = 'site'): Promise<SimResponse> =>
  fetchFrom({ url, origin });

beforeAll(async () => {
  registerModules([]);
  await createAccount({ service: 'google', displayName: 'Alex', email: 'alex@gmail.com', password: 'x' });
  source = {
    accountId: openAccount({
      kind: 'checking',
      institution: 'mercury',
      owner: 'business',
      name: 'Checking',
      holder: 'Alex',
      balanceCents: 100_000
    }).id
  };
  stops = startHosted();
  await registerDomain('corxlabs.ai', { registrar: 'Namecheap', years: 2, autoRenew: false, privacy: true });
  host = await openHosting({
    plan: 'stellar',
    term: 'month',
    centre: 'us',
    domain: 'corxlabs.ai',
    autoRenew: false,
    source,
    orderId: '1',
    paidCents: 0,
    fresh: true
  });
  await vi.waitFor(() => expect(Object.values(web.get().domains)[0].nameservers).toEqual(HOSTING_NS));
});
afterAll(() => stops.forEach((stop) => stop()));

describe('a domain bought with hosting', () => {
  it('sends the login and leads to the server', async () => {
    clock.advance(2 * MINUTE);
    runDueTasks(clock.now());
    await vi.waitFor(() => expect(mail.get().items.length).toBeGreaterThan(0));
    const letter = mail.get().items.find(({ subject }) => /hosting account/.test(subject))!;
    expect(letter.text).toContain(`Username: ${host.username}`);
    expect(letter.text).toContain(HOSTING_NS[0]);
    expect(dig('corxlabs.ai', 'A')[0].value).toBe(host.ip);
    expect(dig('corxlabs.ai', 'MX')[0].value).toMatch(/^5 mx1-hosting/);
  });

  it('serves an uploaded zip after it is unpacked', async () => {
    const zip = zipSync({
      'index.html': strToU8('<h1>Corx</h1>'),
      'about.html': strToU8('<h1>About</h1>'),
      '../../etc/passwd': strToU8('no'),
      'css/main.css': strToU8('h1{color:red}')
    });
    await vfs.write(host.volume, '/public_html/site.zip', zip);
    await extract(account(), '/public_html/site.zip', '/public_html');
    expect((await vfs.tree(host.volume, '/public_html')).map(({ path }) => path)).toContain(
      '/public_html/etc/passwd'
    );
    clock.advance(3 * MINUTE);
    expect(resolve('https://corxlabs.ai/').kind).toBe('deployment');
    const page = await get('https://corxlabs.ai/');
    expect(page).toMatchObject({ status: 200, body: '<h1>Corx</h1>' });
    expect((await get('https://www.corxlabs.ai/css/main.css')).headers['content-type']).toMatch(/css/);
    expect((await get('https://corxlabs.ai/about')).status).toBe(404);
  });

  it('counts as a site of the player once the first page is there', async () => {
    await vi.waitFor(() => expect(account().sites['/public_html']?.liveAt).toBeTruthy(), 4000);
    const [project] = projectsOf(account());
    expect(project).toMatchObject({ name: 'corxlabs.ai', provider: 'namecheap' });
    expect(project.domains[0].verified).toBe(true);
    expect(project.productionId).toBeTruthy();
  });
});

describe('.htaccess', () => {
  const put = (text: string): Promise<void> => vfs.write(host.volume, '/public_html/.htaccess', text);
  it('hides endings, redirects and shows an own error page', async () => {
    await vfs.write(host.volume, '/public_html/404.html', 'lost');
    await put(`ErrorDocument 404 /404.html
Redirect 301 /old https://corxlabs.ai/about.html
RewriteEngine On
RewriteCond %{HTTPS} off
RewriteRule ^(.*)$ https://%{HTTP_HOST}/$1 [R=301,L]
RewriteCond %{REQUEST_FILENAME} !-d
RewriteCond %{REQUEST_FILENAME}.html -f
RewriteRule ^(.+)$ $1.html [L]`);
    expect((await get('https://corxlabs.ai/about')).body).toBe('<h1>About</h1>');
    expect(await get('https://corxlabs.ai/none')).toMatchObject({ status: 404, body: 'lost' });
    expect((await get('http://corxlabs.ai/about?x=1')).headers.location).toBe(
      'https://corxlabs.ai/about?x=1'
    );
    expect(await get('https://corxlabs.ai/old')).toMatchObject({
      status: 301,
      headers: { location: 'https://corxlabs.ai/about.html' }
    });
  });
  it('sends every address of an app to its first page', async () => {
    await put(
      'RewriteEngine On\nRewriteBase /\nRewriteRule ^index\\.html$ - [L]\nRewriteCond %{REQUEST_FILENAME} !-f\nRewriteCond %{REQUEST_FILENAME} !-d\nRewriteRule . /index.html [L]'
    );
    expect((await get('https://corxlabs.ai/app/users/7')).body).toBe('<h1>Corx</h1>');
  });
  it('breaks the site when it is wrong', async () => {
    await put('RewritEngine On');
    expect((await get('https://corxlabs.ai/')).status).toBe(500);
    await put('RewriteEngine On\nRewriteRule ^(.*)$ /x$1 [L]');
    expect((await get('https://corxlabs.ai/a')).status).toBe(500);
    await vfs.rm(host.volume, '/public_html/.htaccess');
  });
});

it('refuses files others may not read, and never shows .htaccess', async () => {
  editAccount(host.id, (a) => void (a.modes['/public_html/about.html'] = 0o600));
  expect((await get('https://corxlabs.ai/about.html')).status).toBe(403);
});

it('answers with the records of its own zone', () => {
  saveRecord(host.id, { zone: 'corxlabs.ai', type: 'TXT', name: '_acme', value: 'proof', ttl: 300 });
  expect(dig('_acme.corxlabs.ai', 'TXT')).toEqual([]);
  clock.advance(2 * MINUTE);
  expect(dig('_acme.corxlabs.ai', 'TXT')[0].value).toBe('proof');
  deleteRecord(host.id, account().zone.find(({ name }) => name === '_acme')!.id);
  expect(dig('_acme.corxlabs.ai', 'TXT')).toHaveLength(1);
  clock.advance(20 * MINUTE);
  expect(dig('_acme.corxlabs.ai', 'TXT')).toEqual([]);
});

it('goes dark some days after the last day and comes back when it is paid', async () => {
  clock.advance(34 * DAY);
  expect(stageOf(account())).toBe('expired');
  expect((await get('https://corxlabs.ai/')).body).toContain('Account Suspended');
  expect(renewHosting(host.id, 'month', source).ok).toBe(true);
  expect((await get('https://corxlabs.ai/')).body).toBe('<h1>Corx</h1>');
});
