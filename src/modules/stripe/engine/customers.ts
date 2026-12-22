import { clock } from '@/kernel/clock';
import { apiCustomer, apiMethod } from './api-objects';
import { emitEvent } from './events';
import { stripeId } from './ids';
import { addToDay } from './ledger';
import { flows } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { Customer, Method } from './types';

export type CustomerInput = Partial<Omit<Customer, 'id' | 'live'>>;

export function newCustomer(live: boolean, input: CustomerInput, at: Ms): Customer {
  return {
    name: '',
    email: '',
    country: 'US',
    metadata: {},
    ...input,
    id: stripeId('cus_'),
    live,
    createdAt: at
  };
}

export function createCustomer(live: boolean, input: CustomerInput, at: Ms = clock.now()): Customer {
  const customer = newCustomer(live, input, at);
  flows.set((s) => {
    s.customers[customer.id] = customer;
    addToDay(s, at, live, { customers: 1 });
  });
  emitEvent(live, 'customer.created', apiCustomer(customer), at);
  return customer;
}

export function updateCustomer(id: Id, patch: CustomerInput): void {
  if (!flows.get().customers[id]) return;
  flows.set((s) => void Object.assign(s.customers[id], patch));
  const customer = flows.get().customers[id];
  emitEvent(customer.live, 'customer.updated', apiCustomer(customer));
}

export function deleteCustomer(id: Id): boolean {
  const customer = flows.get().customers[id];
  if (!customer) return false;
  flows.set((s) => {
    delete s.customers[id];
    for (const sub of Object.values(s.subscriptions))
      if (sub.customerId === id && sub.status !== 'canceled') {
        sub.status = 'canceled';
        sub.canceledAt = clock.now();
      }
  });
  emitEvent(customer.live, 'customer.deleted', apiCustomer(customer));
  return true;
}

export const customerByEmail = (email: string, live: boolean): Customer | undefined => {
  const wanted = email.trim().toLowerCase();
  return Object.values(flows.get().customers).find(
    (c) => c.live === live && c.email.toLowerCase() === wanted
  );
};

export function saveMethod(live: boolean, input: Omit<Method, 'id' | 'live' | 'createdAt'>): Method {
  const method: Method = { ...input, id: stripeId('pm_1'), live, createdAt: clock.now() };
  flows.set((s) => void (s.methods[method.id] = method));
  return method;
}

export function attachMethod(methodId: Id, customerId: Id): Method | undefined {
  if (!flows.get().methods[methodId]) return undefined;
  flows.set((s) => {
    s.methods[methodId].customerId = customerId;
    if (s.customers[customerId]) s.customers[customerId].methodId ??= methodId;
  });
  const method = flows.get().methods[methodId];
  emitEvent(method.live, 'payment_method.attached', apiMethod(method));
  return method;
}
