import { lazy } from 'react';
import { HOUR, MINUTE } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { startAccounts } from './account/engine';
import { startSignIn } from './account/sign-in-with-google';
import { startPageTalk } from './engine/about-pages';
import { emptyOldMail, startActions } from './engine/actions';
import { startHelping } from './engine/helper';
import { startAutopilotMail } from './engine/autopilot';
import { startFilling } from './engine/autofill';
import { startMailings } from './engine/alerts';
import { startCompanyMail } from './engine/company-mail';
import { startSending } from './engine/compose';
import { startCorrespondence } from './engine/correspondence';
import { startMailHands } from './engine/hands';
import { startDesk } from './engine/desk';
import { startReceiving } from './engine/receive';
import { spamTick } from './engine/spam';
import { allowance } from './engine/storage';
import { startWorkspaces } from './engine/workspace';
import { useCurrentStorage } from './ui/storage';
import type { ModuleDef } from '@/contracts/module';

const Gmail = lazy(() => import('./ui/gmail'));
const Account = lazy(() => import('./account/pages'));
const Workspace = lazy(() => import('./account/workspace-site'));

/** Google account and Gmail. */
const definition: ModuleDef = {
  id: 'google',
  apps: [
    {
      id: 'gmail',
      name: 'Gmail',
      brand: 'gmail',
      component: Gmail,
      preinstalled: true,
      dock: true,
      store: {
        developer: 'Google LLC',
        category: 'Communication',
        rating: 4.2,
        reviews: '15M reviews',
        downloads: '10B+',
        sizeMb: 78,
        summary: 'Secure, fast & organized email',
        description:
          'The official Gmail app brings the best of Gmail to your Android phone with robust security, real-time notifications, multiple account support, and search that works across all your mail.\n\n\u2022 Automatically block more than 99.9% of spam, phishing, malware, and dangerous links from ever reaching your inbox\n\u2022 Undo Send, to prevent embarrassing mistakes\n\u2022 Get notified of new mail quickly, with notification dots\n\u2022 Search your mail quickly with powerful suggestions\n\u2022 Organize your mail by labeling, starring, deleting, and reporting spam\n\u2022 Schedule emails and snooze them for later',
        contentRating: 'Everyone'
      }
    },
    { id: 'google', name: 'Google', brand: 'google', component: Account, preinstalled: true, hidden: true }
  ],
  sites: [
    { hosts: ['mail.google.com'], title: 'Gmail', brand: 'gmail', component: Gmail, appId: 'gmail' },
    {
      hosts: ['accounts.google.com'],
      title: 'Sign in - Google Accounts',
      brand: 'google',
      component: Account,
      appId: 'google'
    },
    {
      hosts: ['myaccount.google.com'],
      title: 'Google Account',
      brand: 'google',
      component: Account,
      appId: 'google'
    },
    {
      hosts: ['one.google.com'],
      title: 'Google One',
      brand: 'google',
      component: Account,
      appId: 'google'
    },
    {
      hosts: ['workspace.google.com', 'admin.google.com'],
      title: 'Google Workspace',
      brand: 'google',
      component: Workspace
    }
  ],
  start: () => {
    provide('googleStorage', { now: () => allowance(), use: useCurrentStorage });
    return [
      ...startAccounts(),
      startReceiving(),
      ...startActions(),
      ...startSending(),
      ...startCorrespondence(),
      ...startMailHands(),
      ...startFilling(),
      startHelping(),
      startAutopilotMail(),
      ...startMailings(),
      ...startCompanyMail(),
      startPageTalk(),
      startWorkspaces(),
      ...startDesk(),
      startSignIn()
    ];
  },
  ticks: [
    { everyMs: HOUR, run: emptyOldMail },
    { everyMs: 30 * MINUTE, run: (now) => void spamTick(now) }
  ]
};

export default definition;
