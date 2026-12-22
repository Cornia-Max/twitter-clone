import { fileOf, homeOf, customers } from './files';
import { getActor } from '../actors';
import type { CustomerFile } from '@/contracts/account-desk';
import type { Actor } from '@/contracts/actors';

/** Where somebody who is not in an app of this phone shows the customer their record. */
export function areaAddress(actor: Actor): { label: string; url: string } | undefined {
  const host = homeOf(actor);
  return host ? { label: 'the customer area of the website', url: `https://${host}/customer` } : undefined;
}

const AREA = /^\/(?:customer|my-?account|account|portal|client(?:-?area)?|login|log-in|sign-?in)(?:\/|$)/i;

/** The record behind an address of a company's website, once there is one. */
export function areaAt(url: string): { file: CustomerFile; actor: Actor } | undefined {
  let host: string;
  let path: string;
  try {
    ({ hostname: host, pathname: path } = new URL(url));
  } catch {
    return undefined;
  }
  if (!AREA.test(path)) return undefined;
  const wanted = host.toLowerCase().replace(/^www\./, '');
  for (const id of Object.keys(customers.get().files)) {
    const actor = getActor(id);
    if (actor && homeOf(actor) === wanted) return { file: fileOf(id) as CustomerFile, actor };
  }
  return undefined;
}
