import { lazy } from 'react';
import { HOUR, MINUTE } from '@/kernel/clock';
import { followUp, startTakedowns } from './engine';
import { noticeNew } from './engine/people';
import { isOurs } from './engine/record';
import { front } from './ui/front';
import type { ModuleDef } from '@/contracts/module';

const XForms = lazy(() => import('./ui/x'));
const GitHubPages = lazy(() => import('./ui/github'));
const PrivateReport = lazy(() => import('./ui/huggingface'));
const VercelAbuse = lazy(() => import('./ui/vercel'));
const CloudflareAbuse = lazy(() => import('./ui/cloudflare'));
const Lumen = lazy(() => import('./ui/lumen'));

const GITHUB = /^\/contact\/dmca(?:-counter-notice)?\/?$/;
const DMCA = /^\/github\/dmca(?:\/(?:tree|blob)\/(?:master|HEAD)(?:\/.*)?)?\/?$/;
/** With the short addresses the mails of X link to. */
const X_FORMS = /^(?:\/en)?\/forms\/(?:ipi(?:\/|$)|(?:dmca|trademark)\/?$)/;
// Real notices are behind a bot check, so every notice address is answered here.
const LUMEN = /^\/(?:notices\/(?:search|\d+)\/?|)$/;

/**
 * Copyright notices and what follows from them. There is no app: everything happens on the forms of the platforms, in
 * their public records and by mail. The rest of those sites belongs to the modules that build them.
 */
const definition: ModuleDef = {
  id: 'takedowns',
  sites: [
    {
      hosts: ['github.com', 'www.github.com'],
      title: 'GitHub',
      brand: 'github',
      appId: 'github',
      notInApp: /^\/(?:contact|github\/dmca|site-policy)(?:\/|$)/,
      component: front(
        'github.com',
        (path) => GITHUB.test(path) || (DMCA.test(path) && isOurs(path.replace(/\/$/, ''))),
        GitHubPages
      )
    },
    {
      hosts: ['huggingface.co', 'www.huggingface.co', 'hf.co'],
      title: 'Hugging Face',
      brand: 'huggingface',
      appId: 'huggingface',
      notInApp: /^\/(?:private-report|dmca-policy)\/?$/,
      component: front('huggingface.co', (path) => /^\/private-report\/?$/.test(path), PrivateReport)
    },
    {
      hosts: ['vercel.com'],
      title: 'Vercel',
      brand: 'vercel',
      appId: 'vercel',
      notInApp: /^\/(?:abuse|legal)(?:\/|$)/,
      component: front('vercel.com', (path) => /^\/abuse\/?$/.test(path), VercelAbuse)
    },
    {
      hosts: ['help.x.com', 'help.twitter.com'],
      title: 'X Help Center',
      brand: 'x',
      component: front('help.x.com', (path) => X_FORMS.test(path), XForms)
    },
    {
      hosts: ['abuse.cloudflare.com'],
      title: 'Report abuse | Cloudflare',
      brand: 'cloudflare',
      component: CloudflareAbuse
    },
    {
      hosts: ['lumendatabase.org', 'www.lumendatabase.org'],
      title: 'Lumen',
      component: front('lumendatabase.org', (path) => LUMEN.test(path), Lumen)
    }
  ],
  start: startTakedowns,
  ticks: [
    { everyMs: 10 * MINUTE, run: followUp },
    { everyMs: 0.5 * HOUR, run: () => void noticeNew() }
  ]
};

export default definition;
