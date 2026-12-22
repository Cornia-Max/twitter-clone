import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { currentCompany } from '@/world/company';
import { notify } from '@/world/comms';
import { normalise } from '../../shared/match';
import { mailAccount } from './messages';
import { amazon } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'shopping.business': Record<string, never>;
  }
}

/** A registered company is found in the state's register within the hour. Everybody else is looked at by a person. */
export function applyForBusiness(input: {
  name: string;
  ein?: string;
  industry: string;
  size: string;
}): void {
  const at = clock.now();
  const known = companyNamed(input.name);
  const decidedAt = at + (known ? chaos.float(4, 40) * MINUTE : chaos.float(5, 26) * HOUR);
  amazon.set((s) => {
    s.business = {
      ...input,
      name: input.name.trim().slice(0, 80),
      appliedAt: at,
      decidedAt,
      status: 'checking'
    };
  });
  mailAccount(
    'We’re reviewing your Amazon Business application',
    'Thanks for applying',
    'We’re verifying your business. This can take up to three business days. You can keep shopping in the meantime.',
    '/business',
    'Check your status'
  );
  schedule('shopping.business', {}, { at: decidedAt, key: 'shopping.business' });
}

const LEGAL = /\b(inc|incorporated|llc|ltd|corp|corporation|co|company|limited|gmbh)\b/g;
const bare = (name: string): string => normalise(name).replace(LEGAL, '').replace(/\s+/g, ' ').trim();

function companyNamed(name: string): boolean {
  const company = currentCompany();
  return !!company && company.status === 'active' && bare(company.name) === bare(name);
}

export const listenForBusiness = (): (() => void) =>
  onTask('shopping.business', (_, { at }) => {
    const application = amazon.get().business;
    if (application?.status !== 'checking') return;
    const approved = companyNamed(application.name);
    amazon.set((s) => {
      if (!s.business) return;
      s.business.status = approved ? 'approved' : 'rejected';
      s.business.decidedAt = at;
      if (!approved)
        s.business.reason = `We couldn’t find an active business registration for “${application.name}”.`;
    });
    notify({
      appId: 'amazon',
      title: 'Amazon Business',
      body: approved ? 'Your business account is verified.' : 'We couldn’t verify your business.',
      path: '/business',
      at
    });
    mailAccount(
      approved ? 'Welcome to Amazon Business' : 'We couldn’t verify your business',
      approved ? 'Your business account is verified' : 'We couldn’t verify your business',
      approved
        ? 'You now see business prices and quantity discounts, and can add a PO number at checkout.'
        : `We couldn’t find an active registration for “${application.name}”. Register the company first, or apply again with its exact legal name.`,
      '/business',
      'Open Amazon Business'
    );
  });
