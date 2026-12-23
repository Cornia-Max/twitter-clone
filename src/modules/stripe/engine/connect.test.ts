import { afterAll, beforeAll, expect, it } from 'vitest';
import { provide } from '@/kernel/services';
import { connectMissing, siteOf } from '@/world/connect';
import { startConnect } from './connect';
import { saveActivation, signUp, submitApplication } from './account';
import { changeMerchant, dev, getMerchant } from './state';
import type { HostingProject, NetService, WebService } from '@/contracts/web';

const project = {
  id: 'p',
  env: {},
  domains: [],
  defaultHost: 'minutely.vercel.app'
} as unknown as HostingProject;
let stops: (() => void)[] = [];

beforeAll(async () => {
  provide('web', {
    project: () => project,
    updateProject: (_id: string, patch: Partial<HostingProject>) => Object.assign(project, patch)
  } as unknown as WebService);
  provide('net', {
    fetch: () => Promise.resolve({ status: 200, headers: {}, body: '{}' })
  } as unknown as NetService);
  stops = startConnect();
  await signUp({ email: 'ann@example.com', name: 'Ann' });
});
afterAll(() => stops.forEach((stop) => stop()));

it('tells Stripe where to send events only when the site listens', async () => {
  const checkout: [string, string] = ['/api/checkout.js', 'stripe(process.env.STRIPE_SECRET_KEY)'];
  await connectMissing(siteOf('p', 'minutely', new Map([checkout])));
  expect(Object.keys(project.env)).toEqual(['STRIPE_SECRET_KEY']);
  expect(dev.get().endpoints).toEqual({});

  const listens: [string, string] = ['/api/webhook.js', 'verify(process.env.STRIPE_WEBHOOK_SECRET)'];
  await connectMissing(siteOf('p', 'minutely', new Map([checkout, listens])));
  expect(Object.values(dev.get().endpoints)).toMatchObject([
    { url: 'https://minutely.vercel.app/api/webhook', secret: project.env.STRIPE_WEBHOOK_SECRET }
  ]);

  await connectMissing(siteOf('p', 'minutely', new Map([checkout])));
  expect(dev.get().endpoints).toEqual({});
});

it('keeps the name of the shop when its owner sells as themselves', () => {
  changeMerchant((m) => void (m.name = 'Tidemark Prints'));
  const address = {
    line1: '1 Pier Road',
    line2: '',
    city: 'Galveston',
    state: 'TX',
    zip: '77550',
    country: 'US'
  };
  saveActivation({
    businessType: 'individual',
    legalName: 'Ann Lee',
    phone: '4095550100',
    industry: 'Art',
    website: 'https://tidemark.test',
    productDescription: 'Prints',
    firstName: 'Ann',
    lastName: 'Lee',
    email: 'ann@example.com',
    birthday: '1990-01-01',
    ssnLast4: '0000',
    address,
    homeAddress: address,
    statementDescriptor: 'TIDEMARK',
    supportPhone: '4095550100',
    bankAccountId: 'b'
  });
  submitApplication();
  expect(getMerchant()).toMatchObject({ status: 'review', name: 'Tidemark Prints' });
});
