import { lazy } from 'react';
import { provide } from '@/kernel/services';
import { household } from './amazon/engine/household';
import { startAmazon } from './amazon/engine/start';
import { startGoFundMe } from './gofundme/engine/start';
import type { ModuleDef } from '@/contracts/module';

const Amazon = lazy(() => import('./amazon/ui/app'));
const GoFundMe = lazy(() => import('./gofundme/ui/app'));

/** Amazon and GoFundMe. */
const definition: ModuleDef = {
  id: 'shopping',
  apps: [
    {
      id: 'amazon',
      name: 'Amazon Shopping',
      brand: 'amazon',
      component: Amazon,
      home: '/',
      chrome: 'auto',
      store: {
        developer: 'Amazon Mobile LLC',
        category: 'Shopping',
        rating: 4.4,
        reviews: '4.5M',
        downloads: '500M+',
        sizeMb: 96,
        summary: 'Shop, track packages, and ask Alexa for Shopping',
        description:
          'Browse, search and buy millions of products. Follow your packages from the warehouse to your door, return what does not fit, keep lists, and ask Alexa what to choose.'
      }
    },
    {
      id: 'gofundme',
      name: 'GoFundMe',
      brand: 'gofundme',
      component: GoFundMe,
      home: '/',
      chrome: 'auto',
      store: {
        developer: 'GoFundMe',
        category: 'Social',
        rating: 4.8,
        reviews: '94K',
        downloads: '1M+',
        sizeMb: 48,
        summary: 'Start a fundraiser, or help somebody',
        description:
          'Start a fundraiser in a few minutes, share it, thank the people who give, and transfer the money to your bank. Or find somebody whose story you want to help with.'
      }
    }
  ],
  sites: [
    {
      hosts: ['www.amazon.com', 'amazon.com', 'smile.amazon.com'],
      title: 'Amazon.com',
      brand: 'amazon',
      component: Amazon,
      appId: 'amazon'
    },
    {
      hosts: ['www.gofundme.com', 'gofundme.com'],
      title: 'GoFundMe',
      brand: 'gofundme',
      component: GoFundMe,
      appId: 'gofundme'
    }
  ],
  start: () => {
    provide('household', household);
    return [...startAmazon(), ...startGoFundMe()];
  }
};

export default definition;
