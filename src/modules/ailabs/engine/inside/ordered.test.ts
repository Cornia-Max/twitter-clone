import { beforeEach, describe, expect, it } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { headlines } from '@/world/headlines';
import { holdings } from '@/world/holdings';
import { products, rulesOf } from '../chat/rules';
import { modelById, race } from '../race/state';
import { orgOfLab } from '../race/releases';
import { incidentsOf, isOpen, startStatus, statusBook } from '../status';
import { plannedOpening } from './open';
import { orderedPowers } from './ordered';
import type { LabModel } from '@/contracts/race';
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

const haiku = (): void =>
  race.set((s) => {
    s.real = [
      {
        id: 'anthropic/claude-haiku-5.5',
        labId: 'anthropic',
        name: 'Claude Haiku 5.5',
        releasedAt: clock.now() - 30 * DAY,
        capability: { reasoning: 60, coding: 60, writing: 60, instruction: 60, tools: 60, safety: 60 },
        contextLength: 200_000,
        inputPerMUsd: 1,
        outputPerMUsd: 5,
        openWeights: false,
        blurb: 'Small and fast.',
        provenance: 'mirrored'
      }
    ] as unknown as LabModel[];
  });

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

  it('plans the day the weights go out, moves it and calls it off', () => {
    sit(true);
    haiku();
    const id = 'anthropic/claude-haiku-5.5';
    use('open_weights', { text: 'Claude Haiku 5.5: MIT', amount: 3 });
    expect(modelById(id)?.openWeights).toBe(false);
    const first = plannedOpening(id);
    expect(first?.change.license).toBe('mit');
    expect(first!.at).toBeGreaterThan(clock.now() + DAY);
    use('open_weights', { text: 'Claude Haiku 5.5: Apache 2.0', amount: 9 });
    expect(plannedOpening(id)?.change.license).toBe('apache-2.0');
    expect(plannedOpening(id)!.at).toBeGreaterThan(first!.at);
    use('call_off_open_weights', { text: 'Claude Haiku 5.5' });
    expect(plannedOpening(id)).toBeUndefined();
    expect(powers().some((one) => one.id === 'call_off_open_weights')).toBe(false);
  });

  it('gives the weights of a model away once, with a licence, and never takes them back', () => {
    sit(true);
    haiku();
    const seen: unknown[] = [];
    const off = bus.on('race.opened', (event) => void seen.push(event));
    const power = powers().find(({ id }) => id === 'open_weights');
    expect(power?.allow?.({ text: 'Claude Haiku 5.5' })).toMatch(/licence/);
    expect(power?.allow?.({ text: 'GPT-6: MIT' })).toMatch(/begin with/);
    use('open_weights', { text: 'Claude Haiku 5.5: Apache 2.0' });
    expect(modelById('anthropic/claude-haiku-5.5')).toMatchObject({
      openWeights: true,
      license: 'apache-2.0',
      params: 70e9
    });
    expect(seen).toHaveLength(1);
    expect(headlines.get().items[0]).toMatchObject({ kind: 'model_release' });
    expect(powers().some(({ id }) => id === 'open_weights')).toBe(false);
    // Nobody ever said how large it is, so the size is marked as made up.
    expect(modelById('anthropic/claude-haiku-5.5')?.sizeInvented).toBe(true);
    off();
  });
});
