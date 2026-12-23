import { lazy } from 'react';
import { colabCatchUp, colabTicks, startColab } from './colab/engine';
import { startCloud } from './wandb/engine/cloud';
import { startDesk } from './wandb/engine/desk';
import type { ModuleDef } from '@/contracts/module';

const Colab = lazy(() => import('./colab'));
const Wandb = lazy(() => import('./wandb'));

/** Google Colab and Weights & Biases. */
const definition: ModuleDef = {
  id: 'notebooks',
  apps: [
    {
      id: 'colab',
      name: 'Colab',
      brand: 'colab',
      component: Colab,
      home: '/',
      chrome: 'auto',
      store: {
        developer: 'Google LLC',
        category: 'Developer Tools',
        rating: 0,
        reviews: 'No reviews yet',
        downloads: '0+',
        sizeMb: 9,
        summary: 'Write and run Python in notebooks',
        description:
          'Google Colab on your phone.\n\n\u2022 Notebooks that live in your Google Drive\n\u2022 Python that really runs, with NumPy, pandas, Matplotlib and PyTorch\n\u2022 Free access to a T4 GPU, faster GPUs and TPUs with compute units\n\u2022 A terminal, files, secrets and a variable inspector\n\u2022 Open notebooks from Drive, GitHub or your device'
      }
    },
    {
      id: 'wandb',
      name: 'Weights & Biases',
      brand: 'wandb',
      component: Wandb,
      home: '/',
      chrome: 'auto',
      store: {
        developer: 'Weights and Biases, Inc.',
        category: 'Developer Tools',
        rating: 0,
        reviews: 'No reviews yet',
        downloads: '0+',
        sizeMb: 12,
        summary: 'Track and compare your experiments',
        description:
          'Weights & Biases on your phone.\n\n\u2022 Projects with a workspace of charts and a table of runs\n\u2022 Lay runs over each other, smooth, group, filter and sort them\n\u2022 Configuration, summary, logs, files and system metrics of every run\n\u2022 API keys for the machines that log in with wandb login'
      }
    }
  ],
  sites: [
    {
      hosts: ['colab.research.google.com', 'colab.google.com', 'colab.google', 'colab.new'],
      title: 'Google Colab',
      brand: 'colab',
      component: Colab,
      appId: 'colab'
    },
    {
      hosts: ['wandb.ai', 'www.wandb.ai', 'app.wandb.ai'],
      title: 'Weights & Biases',
      brand: 'wandb',
      component: Wandb,
      appId: 'wandb'
    }
  ],
  start: () => [...startColab(), ...startCloud(), startDesk()],
  ticks: colabTicks,
  catchUp: colabCatchUp
};
export default definition;
