import { lazy } from 'react';
import { followBilling } from './vscode/engine/billing';
import { githubTicks, startGitHub } from './github/engine';
import type { ModuleDef } from '@/contracts/module';

const GitHub = lazy(() => import('./github/ui'));
const VSCode = lazy(() => import('./vscode/ui'));

const code: ModuleDef = {
  id: 'code',
  apps: [
    {
      id: 'github',
      name: 'GitHub',
      brand: 'github',
      component: GitHub,
      home: '/',
      store: {
        developer: 'GitHub',
        category: 'Productivity',
        rating: 4.8,
        reviews: '92.4K',
        downloads: '10M+',
        sizeMb: 97,
        summary: 'Triage notifications, review, comment, and merge, right from your phone.',
        description:
          'There’s a lot you can do on GitHub that doesn’t require a complex development environment: sharing feedback on a design discussion, or reviewing a few lines of code. Browse real repositories, keep your own, answer issues and merge pull requests.'
      }
    },
    {
      id: 'vscode',
      name: 'VS Code',
      brand: 'vscode',
      component: VSCode,
      // Not on the Play Store, there as here: it is the web app, kept on the home screen.
      preinstalled: true,
      home: '/'
    }
  ],
  sites: [
    {
      hosts: ['vscode.dev', 'www.vscode.dev'],
      title: 'Visual Studio Code',
      brand: 'vscode',
      component: VSCode,
      appId: 'vscode'
    },
    {
      hosts: ['github.com', 'www.github.com'],
      title: 'GitHub',
      brand: 'github',
      component: GitHub,
      appId: 'github'
    }
  ],
  start: () => [...startGitHub(), followBilling()],
  ticks: githubTicks
};

export default code;
