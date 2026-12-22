import { beforeEach, describe, expect, it } from 'vitest';
import { provide } from '@/kernel/services';
import {
  attach,
  attachByHand,
  connectMissing,
  detach,
  due,
  needsOf,
  offerConnection,
  setAuto,
  siteOf,
  wiring,
  wiringOf
} from './index';
import { readPlans } from './plans';
import type { Connector } from '@/contracts/connect';
import type { HostingProject, WebService } from '@/contracts/web';

const project = {
  id: 'p',
  env: {},
  domains: [],
  defaultHost: 'larkfield.vercel.app'
} as unknown as HostingProject;
const files = new Map([['/lib/pay.ts', 'process.env.PAY_KEY; process.env.DATA_URL; process.env.MOTTO']]);
const site = () => siteOf('p', 'Larkfield', files);

/** `made` counts what was created at the service. */
function fake(id: string, name: string, order: number, extra: Partial<Connector> = {}) {
  const state = { made: 0, works: true };
  const connector: Connector = {
    id,
    name: id,
    brand: id,
    what: id,
    order,
    reads: (key) => key === name,
    wanted: ({ names }) => names.includes(name),
    keys: () => [{ name, label: name, example: '', secret: true }],
    problem: () => null,
    account: () => ({ name: 'Larkfield LLC', why: 'your company' }),
    open: { text: `No ${id}`, label: 'Open', run: () => undefined },
    attach: (_site, earlier) => {
      if (!earlier) state.made++;
      return Promise.resolve({ env: { [name]: `${id}-secret` }, detail: 'made', refs: {} });
    },
    check: ({ env }) =>
      state.works && env[name] !== 'bad'
        ? Promise.resolve('tested')
        : Promise.reject(new Error('No such key')),
    detach: () => undefined,
    ...extra
  };
  offerConnection(connector);
  return state;
}

beforeEach(() => {
  project.env = {};
  wiring.set((s) => void (s.byProject = {}));
  provide('web', {
    project: () => project,
    updateProject: (_id: string, patch: Partial<HostingProject>) => Object.assign(project, patch)
  } as unknown as WebService);
});

describe('connecting a project', () => {
  it('fills in what services hand out and leaves the rest to the player', async () => {
    const pay = fake('pay', 'PAY_KEY', 20);
    fake('data', 'DATA_URL', 10);
    expect(needsOf(site()).map(({ service, own }) => [service, !!own])).toEqual([
      ['data', false],
      ['pay', false],
      ['own', true]
    ]);
    expect(await connectMissing(site())).toBe(true);
    expect(project.env).toEqual({ DATA_URL: 'data-secret', PAY_KEY: 'pay-secret' });
    expect(wiringOf('p').attached.pay).toMatchObject({ account: 'Larkfield LLC', detail: 'made, tested' });
    expect(JSON.stringify(wiring.get())).not.toContain('secret');
    expect(await connectMissing(site())).toBe(false);
    expect(pay.made).toBe(1);
  });

  it('stops where it is when the switch is turned off', async () => {
    fake('data', 'DATA_URL', 10, {
      check: () => {
        setAuto('p', false);
        return Promise.resolve('');
      }
    });
    const pay = fake('pay', 'PAY_KEY', 20);
    await connectMissing(site());
    expect(Object.keys(project.env)).toEqual(['DATA_URL']);
    expect(pay.made).toBe(0);
  });

  it('leaves off what the player took off, until the switch is turned on again', async () => {
    fake('data', 'DATA_URL', 10);
    fake('pay', 'PAY_KEY', 20);
    await connectMissing(site());
    await detach(site(), 'pay');
    expect(project.env).toEqual({ DATA_URL: 'data-secret' });
    expect(await connectMissing(site())).toBe(false);
    setAuto('p', true);
    expect(await connectMissing(site())).toBe(true);
    expect(project.env.PAY_KEY).toBe('pay-secret');
  });

  it('does not keep a typed key that opens nothing', async () => {
    fake('pay', 'PAY_KEY', 20);
    await attachByHand(site(), 'pay', { PAY_KEY: 'good' });
    await expect(attachByHand(site(), 'pay', { PAY_KEY: 'bad' })).rejects.toThrow('No such key');
    expect(project.env).toEqual({ PAY_KEY: 'good' });
    expect(await connectMissing(site())).toBe(true);
    expect(project.env.PAY_KEY).toBe('good');
  });

  it('says when the test did not go through, and tries again', async () => {
    const pay = fake('pay', 'PAY_KEY', 20);
    fake('data', 'DATA_URL', 10);
    pay.works = false;
    await expect(attach(site(), 'pay')).rejects.toThrow('No such key');
    expect(wiringOf('p').attached.pay.trouble).toBe('No such key');
    pay.works = true;
    await connectMissing(site());
    expect(wiringOf('p').attached.pay.trouble).toBeUndefined();
    expect(pay.made).toBe(1);
  });
});

describe('what is due', () => {
  it('is asked for once when the account cannot give it, and again when what was set up no longer fits', async () => {
    let live = false;
    fake('pay', 'PAY_KEY', 20, {
      keys: () => ['PAY_KEY', 'PAY_PRICE'].map((name) => ({ name, label: name, example: '', secret: true })),
      stale: (_site, { detail }) => live !== detail.startsWith('live'),
      attach: () =>
        Promise.resolve({
          env: { PAY_KEY: 'k', ...(live && { PAY_PRICE: 'p' }) },
          detail: live ? 'live' : 'test',
          refs: {}
        })
    });
    const need = () => needsOf(site()).find(({ service }) => service === 'pay')!;
    expect(due(site(), need())).toBe(true);
    await connectMissing(site());
    expect([need().met, due(site(), need())]).toEqual([false, false]);
    expect(await connectMissing(site())).toBe(false);
    live = true;
    expect(due(site(), need())).toBe(true);
    await connectMissing(site());
    expect([project.env.PAY_PRICE, need().met, due(site(), need())]).toEqual(['p', true, false]);
    delete project.env.PAY_KEY;
    expect(due(site(), need())).toBe(true);
  });
});

describe('plans in the code', () => {
  it('are read when they make sense and ignored when they do not', () => {
    expect(readPlans('not json')).toEqual([]);
    expect(
      readPlans(
        '{"plans":[{"key":"pro","name":"Pro","prices":[{"key":"pro_monthly","amount":1900,"interval":"month"}]}]}'
      )
    ).toMatchObject([{ name: 'Pro', prices: [{ amountCents: 1900 }] }]);
  });
});
