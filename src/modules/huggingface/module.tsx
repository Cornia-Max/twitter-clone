import { lazy } from 'react';
import { start, ticks } from './engine';
import type { ModuleDef } from '@/contracts/module';

const Hub = lazy(() => import('./ui/hub'));

const huggingface: ModuleDef = {
  id: 'huggingface',
  apps: [
    {
      id: 'huggingface',
      name: 'Hugging Face',
      brand: 'huggingface',
      component: Hub,
      home: '/',
      store: {
        developer: 'Hugging Face, Inc.',
        category: 'Developer tools',
        rating: 4.6,
        reviews: '3.1K',
        downloads: '100K+',
        sizeMb: 18,
        summary: 'The AI community building the future',
        description:
          'Browse the models, datasets, Spaces and papers of the Hub, read model cards and discussions, and publish your own work: repositories with full history, a community tab, access tokens for the command line and organizations for your team.'
      }
    }
  ],
  sites: [
    {
      hosts: ['huggingface.co', 'www.huggingface.co', 'hf.co'],
      title: 'Hugging Face',
      brand: 'huggingface',
      component: Hub,
      appId: 'huggingface'
    },
    {
      hosts: ['endpoints.huggingface.co'],
      title: 'Inference Endpoints',
      brand: 'huggingface',
      component: Hub,
      appId: 'huggingface'
    }
  ],
  start,
  ticks
};

export default huggingface;
