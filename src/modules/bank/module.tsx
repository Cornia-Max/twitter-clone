import { lazy } from 'react';
import { bankTicks, catchUpBank, startBank } from './engine';
import { COURTS } from './engine/bankruptcy/cast';
import type { ModuleDef } from '@/contracts/module';

const Chase = lazy(() => import('./ui/chase'));
const Wallet = lazy(() => import('./ui/wallet'));
const DirectPay = lazy(() => import('./ui/gov/direct-pay'));
const Courts = lazy(() => import('./ui/gov/courts'));
const DocketSite = lazy(() => import('./ui/gov/docket'));
const PayPal = lazy(() => import('./ui/paypal'));

/** Chase, PayPal, Google Wallet, paying federal taxes, and the bankruptcy courts. */
const definition: ModuleDef = {
  id: 'bank',
  apps: [
    {
      id: 'bank',
      name: 'Chase',
      brand: 'chase',
      component: Chase,
      preinstalled: true,
      home: '/',
      chrome: { background: '#004b95', foreground: 'light' },
      store: {
        developer: 'JPMorgan Chase',
        category: 'Finance',
        rating: 4.7,
        reviews: '2.4M',
        downloads: '50M+',
        sizeMb: 142,
        summary: 'Bank, pay and invest from almost anywhere.',
        description:
          'Manage your accounts and cards, send money with Zelle, pay bills, wire money, lock and replace cards, follow your credit score and spending, and apply for accounts, cards and business loans.'
      }
    },
    {
      id: 'paypal',
      name: 'PayPal',
      brand: 'paypal',
      component: PayPal,
      home: '/',
      chrome: { background: '#ffffff', foreground: 'dark' },
      store: {
        developer: 'PayPal Mobile',
        category: 'Finance',
        rating: 4.3,
        reviews: '3.6M',
        downloads: '100M+',
        sizeMb: 187,
        summary: 'Pay online, send money, get paid.',
        description:
          'Send money to friends, ask for what they owe you, send invoices to customers, pay in shops without typing your card, and get your money back when something you bought never arrives.'
      }
    },
    {
      id: 'wallet',
      name: 'Wallet',
      brand: 'wallet',
      component: Wallet,
      preinstalled: true,
      home: '/',
      chrome: 'auto',
      store: {
        developer: 'Google LLC',
        category: 'Finance',
        rating: 4.4,
        reviews: '3.1M',
        downloads: '1B+',
        sizeMb: 38,
        summary: 'Your cards, passes and tickets in one place.',
        description:
          'Every payment card you own, ready for tap to pay and for typing into a checkout, next to loyalty cards, gift cards and tickets with their barcodes.'
      }
    }
  ],
  sites: [
    {
      hosts: ['chase.com', 'secure.chase.com'],
      title: 'Chase',
      brand: 'chase',
      component: Chase,
      appId: 'bank'
    },
    {
      hosts: ['paypal.com', 'paypal.me'],
      title: 'PayPal',
      brand: 'paypal',
      component: PayPal,
      appId: 'paypal'
    },
    {
      hosts: ['pay.google.com', 'wallet.google.com'],
      title: 'Google Wallet',
      brand: 'wallet',
      component: Wallet,
      appId: 'wallet'
    },
    { hosts: ['directpay.irs.gov'], title: 'IRS Direct Pay', brand: 'irs', component: DirectPay },
    { hosts: ['uscourts.gov'], title: 'United States Courts', component: Courts },
    { hosts: COURTS.map((c) => c.host), title: 'CM/ECF - U.S. Bankruptcy Court', component: DocketSite }
  ],
  start: startBank,
  ticks: bankTicks,
  catchUp: catchUpBank
};

export default definition;
