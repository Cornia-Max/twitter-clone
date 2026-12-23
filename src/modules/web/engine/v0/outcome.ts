import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { connectorOf, wiringOf } from '@/world/connect';
import { domainConfig, productionOf } from '../resolve';
import { web } from '../state';
import { hostOf } from './facts';
import { domainWords, mainDomains, openPage, waitForHost } from './look';
import { projectOf, siteOfChat } from './project';
import { databaseAt, run } from './turso';
import type { Id } from '@/contracts/common';
import type { HostingProject, SimResponse } from '@/contracts/web';
import type { Checked, Outcome } from './state';

/* What is really there at the end. Nothing in here is ticked because it should work: every line is a request that was made. */

const parse = (answer: SimResponse | undefined): Record<string, unknown> => {
  try {
    return JSON.parse(answer?.body ?? '{}') as Record<string, unknown>;
  } catch {
    return {};
  }
};

async function send(url: string, body: object, cookie = ''): Promise<SimResponse | undefined> {
  return tryService('net')
    ?.fetch({
      url,
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(cookie && { cookie }) },
      body: JSON.stringify(body),
      origin: 'app'
    })
    .catch(() => undefined);
}

/** A stranger opens an account, goes to the checkout, and is forgotten again. */
async function tryAccounts(
  project: HostingProject,
  host: string,
  pays: string | undefined
): Promise<Checked[]> {
  const email = `check-${newId('v0').replace(/\W|_/g, '').toLowerCase()}@example.com`;
  const joined = await send(`https://${host}/api/auth/sign-up`, {
    name: 'Site check',
    email,
    password: newId('pw') + newId('pw')
  });
  const cookie = Object.entries(joined?.headers ?? {})
    .find(([name]) => name.toLowerCase() === 'set-cookie')?.[1]
    ?.split(';')[0];
  const why = (answer: SimResponse | undefined): string =>
    typeof parse(answer).error === 'string'
      ? String(parse(answer).error)
      : `answered ${answer?.status ?? 'nothing'}`;
  const items: Checked[] = [
    {
      what: 'sign-up',
      name: 'Sign-up',
      ok: joined?.status === 200,
      text: joined?.status === 200 ? 'A test visitor could open an account' : why(joined)
    }
  ];
  if (pays) {
    const paid =
      joined?.status === 200 && cookie
        ? await send(`https://${host}/api/billing/checkout`, { price: pays }, cookie)
        : undefined;
    const ok = typeof parse(paid).url === 'string';
    items.push({
      what: 'payments',
      name: 'Payments',
      ok,
      text: ok ? 'The Stripe checkout opens' : paid ? why(paid) : 'Needs the sign-up to work first'
    });
  }
  const db = databaseAt(web.get().deployedEnv[project.productionId ?? '']?.TURSO_DATABASE_URL);
  if (db && joined?.status === 200)
    for (const sql of [
      'DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email = ?)',
      'DELETE FROM users WHERE email = ?'
    ])
      await run(db.id, sql, [email]).catch(() => undefined);
  return items;
}

/** A buyer needs no account in a shop. */
async function tryShop(host: string, price: string): Promise<Checked> {
  const answer = await send(`https://${host}/api/shop/checkout`, { price });
  const { url, error } = parse(answer);
  const ok = typeof url === 'string';
  return {
    what: 'payments',
    name: 'Orders',
    ok,
    text: ok
      ? 'The Stripe checkout opens'
      : typeof error === 'string'
        ? error
        : `answered ${answer?.status ?? 'nothing'}`
  };
}

function firstPrice(plans: string | undefined, ships: boolean): string | undefined {
  try {
    const read = JSON.parse(plans ?? '') as {
      plans?: { ships?: boolean; prices?: { key: string; interval?: string }[] }[];
    };
    return read.plans
      ?.flatMap((plan) => (plan.prices ?? []).map((price) => ({ ...price, goods: !!plan.ships })))
      .find(({ goods, interval }) => (ships ? goods || interval === 'once' : !goods))?.key;
  } catch {
    return undefined;
  }
}

export async function testSite(
  chatId: Id,
  tell: (label: string) => void,
  signal: AbortSignal
): Promise<Outcome | undefined> {
  const project = projectOf(chatId);
  const deployment = project && productionOf(project);
  if (!project || !deployment) return undefined;
  const items: Checked[] = [];
  // Records and certificates that are on their way take seconds. What is asked before that says nothing.
  for (const name of mainDomains(project)) {
    const { status, liveAt } = domainConfig(project, name);
    if (status !== 'valid' && liveAt) await waitForHost(project.id, name, tell, signal);
  }
  tell('Testing the site');
  const host = hostOf(project);
  // A domain that is still on its way does not hide whether the site itself works.
  const works = host === project.defaultHost || domainConfig(project, host).status === 'valid';
  const at = works ? host : project.defaultHost;
  const seen = await openPage(project, `https://${at}/`);
  items.push({
    what: 'site',
    name: 'Site',
    ok: seen.ok,
    text: seen.ok ? `Opens${seen.title ? `: ${seen.title}` : ''}` : seen.text.slice(0, 300)
  });
  for (const name of mainDomains(project)) {
    const config = domainConfig(project, name);
    items.push({
      what: 'domain',
      name,
      ok: config.status !== 'invalid',
      text: config.status === 'invalid' ? domainWords(config) : 'Leads to this site'
    });
    if (config.status !== 'invalid')
      items.push({
        what: 'certificate',
        name: 'Certificate',
        ok: config.status === 'valid',
        text: config.status === 'valid' ? 'https works' : 'Being issued'
      });
  }
  const site = await siteOfChat(chatId);
  const functions = deployment.output?.functions ?? [];
  const plans = site?.file('/lib/plans.json');
  const goods = functions.includes('/api/shop/[action]') ? firstPrice(plans, true) : undefined;
  if (goods) items.push(await tryShop(at, goods));
  if (site && functions.includes('/api/auth/[action]'))
    items.push(
      ...(await tryAccounts(
        project,
        at,
        functions.includes('/api/billing/[action]') ? firstPrice(plans, false) : undefined
      ))
    );
  const { attached } = wiringOf(project.id);
  if (site)
    for (const [service, what] of [
      ['database', 'database'],
      ['mail', 'mail']
    ] as const) {
      const connector = connectorOf(service);
      if (!connector || !attached[service]) continue;
      const [ok, text] = await connector.check(site).then(
        (said): [boolean, string] => [true, said],
        (error: unknown): [boolean, string] => [false, error instanceof Error ? error.message : 'No answer']
      );
      items.push({
        what,
        name: service === 'mail' ? 'Mail' : 'Database',
        ok,
        text: text[0].toUpperCase() + text.slice(1)
      });
    }
  const pay = items.find(({ what }) => what === 'payments');
  // The key the site was built with decides whose money it is.
  if (pay?.ok)
    pay.text += /^[a-z]+_live_/.test(
      web.get().deployedEnv[project.productionId ?? '']?.STRIPE_SECRET_KEY ?? ''
    )
      ? '. Stripe has approved the account, buyers pay with real money'
      : '. Test payments until Stripe has approved the account';
  return { host: at, items };
}

export const outcomeWords = ({ host, items }: Outcome, when = 'Tested just now'): string =>
  `${when} with real requests, at https://${host}:\n${items
    .map(({ name, ok, text }) => `- ${name}: ${ok ? 'works' : 'DOES NOT WORK'}. ${text}`)
    .join('\n')}`;
