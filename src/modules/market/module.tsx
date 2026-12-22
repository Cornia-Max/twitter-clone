import { lazy } from 'react';
import { marketTicks, startMarket } from './engine';
import type { ModuleDef } from '@/contracts/module';

const Robinhood = lazy(() => import('./ui/robinhood'));
const Acquire = lazy(() => import('./ui/acquire'));
const DealRooms = lazy(() => import('./ui/dealroom'));

/** Shares at a broker, stakes in companies, takeovers, and the market for small companies. */
const definition: ModuleDef = {
  id: 'market',
  apps: [
    {
      id: 'robinhood',
      name: 'Robinhood',
      brand: 'robinhood',
      component: Robinhood,
      home: '/',
      chrome: { background: '#000000', foreground: 'light' },
      store: {
        developer: 'Robinhood',
        category: 'Finance',
        rating: 0,
        reviews: 'No reviews yet',
        downloads: '0+',
        sizeMb: 96,
        summary: 'Stocks and ETFs, commission-free',
        description:
          'Invest in this world.\n\n\u2022 Real quotes for US stocks and ETFs, moved by what happens here\n\u2022 Market, limit and stop orders, in dollars or shares\n\u2022 Orders wait for the exchange to open and can fill in parts\n\u2022 Transfers from your bank, dividends, statements and tax forms\n\nEverything is simulated. No real account is opened and no real money moves.'
      }
    }
  ],
  sites: [
    {
      hosts: ['robinhood.com', 'www.robinhood.com'],
      title: 'Robinhood',
      brand: 'robinhood',
      component: Robinhood,
      appId: 'robinhood'
    },
    {
      hosts: ['acquire.com', 'www.acquire.com', 'app.acquire.com'],
      title: 'Acquire.com',
      brand: 'acquire',
      component: Acquire
    },
    {
      hosts: ['fairbairnvale.com', 'www.fairbairnvale.com'],
      title: 'Fairbairn Vale',
      brand: 'fairbairnvale',
      component: DealRooms
    }
  ],
  start: startMarket,
  ticks: marketTicks
};
export default definition;
