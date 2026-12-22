import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { actors } from '@/world/actors';
import { team } from './account';
import { invite, watchInvites } from './invites';
import type * as Actors from '@/world/actors';
import type { Actor } from '@/contracts/actors';

const decision = vi.hoisted(() => ({ accepts: true }));
vi.mock('@/world/actors', async (original) => ({
  ...(await original<typeof Actors>()),
  converse: async () => ({
    delayMs: 5 * 60_000,
    actions: decision.accepts ? [{ abilityId: 'accept_invitation' }] : []
  })
}));

const stops = watchInvites();
afterAll(() => stops.forEach((stop) => stop()));
beforeEach(() => {
  team.set((s) => Object.assign(s, { name: 'Rivera Labs', members: [], invitations: [] }));
  actors.set((s) => {
    s.byId.dana = { id: 'dana', name: 'Dana Wu', handles: { email: 'dana@example.com' } } as unknown as Actor;
  });
});

/** Lets the mail be read and the answer take effect. */
async function wait(): Promise<void> {
  for (const later of [3 * MINUTE, HOUR]) {
    runDueTasks(clock.now() + later);
    await new Promise((done) => setTimeout(done, 20));
  }
}

describe('team invitations', () => {
  it('make somebody a member once they accept, not before', async () => {
    expect(invite(' Dana@Example.com ', 'admin')).toEqual({ ok: true });
    expect(team.get().members).toHaveLength(0);
    decision.accepts = true;
    await wait();
    expect(team.get().members).toMatchObject([{ name: 'Dana Wu', role: 'admin', actorId: 'dana' }]);
    expect(team.get().invitations).toHaveLength(0);
    expect(invite('dana@example.com', 'member').message).toMatch(/already on the team/);
  });

  it('stay open when the person does nothing or the address belongs to nobody', async () => {
    decision.accepts = false;
    invite('dana@example.com', 'member');
    invite('nobody@example.com', 'member');
    await wait();
    expect(team.get().members).toHaveLength(0);
    expect(team.get().invitations).toHaveLength(2);
    expect(invite('dana@example.com', 'member').message).toMatch(/open invitation/);
  });
});
