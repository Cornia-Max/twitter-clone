import {
  apiCharge,
  apiCustomer,
  apiIntent,
  apiInvoice,
  apiMethod,
  apiPrice,
  apiProduct,
  apiSession,
  apiSubscription
} from '../api-objects';
import { dispute, balanceTxn } from './lookup';
import { flows, paymentOf, stripe } from '../state';
import type { Json, JsonObject } from '../api-objects';

/** Replaces an id by the object it stands for. */
function resolve(id: string): JsonObject | undefined {
  const { customers, methods, subscriptions, invoices, sessions } = flows.get();
  const { products, prices } = stripe.get();
  if (id.startsWith('ch_')) {
    const payment = paymentOf(id);
    return payment && apiCharge(payment);
  }
  if (id.startsWith('pi_')) {
    const payment = paymentOf(id);
    return payment && apiIntent(payment);
  }
  if (id.startsWith('txn_')) return balanceTxn(id);
  if (id.startsWith('du_')) return dispute(id);
  return (
    (customers[id] && apiCustomer(customers[id])) ??
    (methods[id] && apiMethod(methods[id])) ??
    (subscriptions[id] && apiSubscription(subscriptions[id])) ??
    (invoices[id] && apiInvoice(invoices[id])) ??
    (sessions[id] && apiSession(sessions[id])) ??
    (products[id] && apiProduct(products[id])) ??
    (prices[id] && apiPrice(prices[id]))
  );
}

const isObject = (value: Json | undefined): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function expand(value: Json, path: string[]): void {
  if (Array.isArray(value)) return value.forEach((item) => expand(item, path));
  if (!isObject(value) || !path.length) return;
  const [key, ...rest] = path;
  const target = value[key];
  if (typeof target === 'string') value[key] = resolve(target) ?? target;
  else if (Array.isArray(target))
    value[key] = target.map((t) => (typeof t === 'string' ? (resolve(t) ?? t) : t));
  if (rest.length) expand(value[key], rest);
}
