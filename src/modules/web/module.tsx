import { MINUTE, SECOND } from '@/kernel/clock';
import { refreshDomains, startWeb } from './engine/start';
import { settleTraffic } from './engine/visitors';
import type { ModuleDef } from '@/contracts/module';

/** Domains, DNS, hosting, the simulated network, and Vercel/Namecheap/Cloudflare/OpenRouter. */
const definition: ModuleDef = {
  id: 'web',
  start: startWeb,
  ticks: [
    { everyMs: 10 * SECOND, run: refreshDomains },
    { everyMs: MINUTE, run: settleTraffic }
  ],
  catchUp(_from, to) {
    refreshDomains();
    settleTraffic(to);
  }
};

export default definition;
