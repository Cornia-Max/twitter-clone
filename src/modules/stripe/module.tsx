import { lazy } from 'react';
import { catchUpStripe, startStripe, stripeTicks } from './engine';
import type { ModuleDef } from '@/contracts/module';

const App = lazy(() => import('./ui/app'));
const Dashboard = lazy(() => import('./ui/dashboard'));
const Checkout = lazy(() => import('./ui/checkout'));
const HostedInvoice = lazy(() => import('./ui/checkout/hosted-invoice'));
const Website = lazy(() => import('./ui/site'));
const Delaware = lazy(() => import('./ui/delaware'));
const Irs = lazy(() => import('./ui/irs'));

/** Stripe and everything that makes a company official: Atlas, the State of Delaware and the IRS. */
const definition: ModuleDef = {
  id: 'stripe',
  apps: [
    {
      id: 'stripe',
      name: 'Stripe',
      brand: 'stripe',
      component: App,
      home: '/',
      chrome: { background: '#ffffff', foreground: 'dark' },
      store: {
        developer: 'Stripe, Inc.',
        category: 'Finance',
        rating: 4.1,
        reviews: '34K',
        downloads: '1M+',
        sizeMb: 62,
        summary: 'Accept payments and track business metrics.',
        description:
          'Run your business from your phone. Accept payments in person or by card, see today’s sales, balances and payouts, look up customers, refund payments, send invoices, and get notified the moment money arrives.'
      }
    }
  ],
  sites: [
    {
      hosts: ['dashboard.stripe.com'],
      title: 'Stripe Dashboard',
      brand: 'stripe',
      component: Dashboard,
      appId: 'stripe'
    },
    {
      hosts: ['checkout.stripe.com', 'buy.stripe.com'],
      title: 'Stripe Checkout',
      brand: 'stripe',
      component: Checkout
    },
    { hosts: ['invoice.stripe.com'], title: 'Invoice', brand: 'stripe', component: HostedInvoice },
    { hosts: ['stripe.com', 'www.stripe.com'], title: 'Stripe', brand: 'stripe', component: Website },
    {
      hosts: ['corp.delaware.gov', 'icis.corp.delaware.gov'],
      title: 'Division of Corporations - State of Delaware',
      brand: 'delaware',
      component: Delaware
    },
    {
      hosts: ['www.irs.gov', 'irs.gov', 'sa.www4.irs.gov'],
      title: 'Internal Revenue Service',
      brand: 'irs',
      component: Irs
    }
  ],
  start: startStripe,
  ticks: stripeTicks,
  catchUp: catchUpStripe
};

export default definition;
