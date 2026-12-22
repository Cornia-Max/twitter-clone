import { beforeEach, describe, expect, it } from 'vitest';
import { clock, DAY } from '@/kernel/clock';
import { holdings } from '@/world/holdings';
import { products, rulesOf } from '../chat/rules';
import { race } from '../race/state';
import { orgOfLab } from '../race/releases';
import { incidentsOf, isOpen, startStatus, statusBook } from '../status';
import { orderedPowers } from './ordered';
import type { Power } from '@/world/powers';

const HOST = 'status.claude.com';
const sit = (control: boolean): void =>
  holdings.set((s) => {
    s.items['org:anthropic.com'] = {
      companyId: 'org:anthropic.com',
      name: 'Anthropic',
      domain: 'anthropic.com',
      share: 0.0005,
      costCents: 0,
      since: clock.now() - DAY,
      control
    };
  });
const powers = (): Power[] => orderedPowers(orgOfLab('anthropic')!);
const use = (id: string, args: { text?: string; amount?: number }): unknown => {
  const power = powers().find((one) => one.id === id)!;
  expect(power.allow?.(args) ?? true).toBe(true);
  return power.run(args);
};

describe('what staff do to the products on an order', () => {
  beforeEach(() => {
    holdings.reset();
    products.reset();
    race.reset();
    statusBook.reset();
    startStatus();
  });

  it('is nobody else’s to do, and never on their own', () => {
    expect(powers()).toEqual([]);
    sit(true);
    expect(powers().length).toBeGreaterThan(3);
    expect(powers().every(({ when }) => when === 'ordered')).toBe(true);
  });

  it('puts the ordered words across the app and doubles a plan', () => {
    sit(true);
    use('set_app_banner', { text: '"New management, same Claude."' });
    expect(rulesOf('claude').banner).toBe('New management, same Claude.');
    use('set_app_banner', { text: 'off' });
    expect(rulesOf('claude').banner).toBe('');
    use('set_plan_usage', { text: 'Free: people asked for it', amount: 200 });
    expect(rulesOf('claude').plans.free?.usage).toBe(2);
  });

  it('opens an incident on the right part and closes it', () => {
    sit(true);
    use('open_incident', { text: 'Elevated errors on claude.ai: We are investigating.' });
    const open = incidentsOf(HOST).find(isOpen);
    expect(open?.components).toEqual(['claude.ai']);
    use('close_incident', { text: 'A bad deploy. It is fixed.' });
    expect(incidentsOf(HOST).some(isOpen)).toBe(false);
  });
});
