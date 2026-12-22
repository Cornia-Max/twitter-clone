import { lazy } from 'react';
import { HardDrive, Mail } from 'lucide-react';
import { openMail, services } from '../../../engine/hosted/mailboxes';
import { openHosting } from '../../../engine/hosted/open';
import type { ComponentType, LazyExoticComponent } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { Id } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { MailPlan } from '../../../engine/hosted/mailboxes';
import type { CentreId, Plan, Term } from '../../../engine/hosted/plans';
import type { Go } from '../shop/frame';
import type { ProductItem } from './cart';

/** The one place where the shop, the account panel and the checkout learn what else is sold besides domains. */

export interface ProductPageProps {
  /** Path below the section, in lower case. */
  segments: string[];
  query: URLSearchParams;
  go: Go;
}
type Page = LazyExoticComponent<ComponentType<ProductPageProps>>;

export interface ShopPage {
  /** Start of the path on www.namecheap.com; the first page that fits is shown. */
  at: string;
  title: string;
  page: Page;
}
export interface PanelSection {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Path on ap.www.namecheap.com. */
  to: string;
  page: Page;
}
export interface Purchase {
  item: ProductItem;
  source: PaySource;
  orderId: Id;
  /** Names registered in the same order. */
  registered: string[];
}

export const MENU: readonly (readonly [label: string, to: string])[] = [
  ['Hosting', '/hosting/shared/'],
  ['Email', '/hosting/email/'],
  ['Logo Maker', '/logo-maker/']
];

export const SHOP_PAGES: ShopPage[] = [
  { at: 'logo-maker', title: 'Logo Maker', page: lazy(() => import('./logo')) },
  { at: 'hosting/email', title: 'Private Email', page: lazy(() => import('./email-shop')) },
  { at: 'hosting', title: 'Shared Hosting', page: lazy(() => import('./hosting-shop')) }
];

export const PANEL_SECTIONS: PanelSection[] = [
  {
    id: 'hosting',
    label: 'Hosting List',
    icon: HardDrive,
    to: '/ProductList/HostingSubscriptions',
    page: lazy(() => import('./hosting-panel'))
  },
  {
    id: 'email',
    label: 'Private Email',
    icon: Mail,
    to: '/ProductList/PrivateEmail',
    page: lazy(() => import('./email-panel'))
  }
];

export const sectionAt = (path: string): PanelSection | undefined =>
  PANEL_SECTIONS.find(({ to }) => path.toLowerCase().startsWith(to.toLowerCase()));

/** Delivers what was paid for. Throws with a reason when it cannot, and the shop pays that line back. */
export const DELIVER: Record<string, (purchase: Purchase) => Promise<void>> = {
  async hosting({ item, source, orderId, registered }) {
    await openHosting({
      plan: item.options.plan as Plan['id'],
      term: item.options.term as Term,
      centre: item.options.centre as CentreId,
      domain: item.domain!,
      autoRenew: item.autoRenew,
      source,
      orderId,
      paidCents: item.cents,
      fresh: registered.includes(item.domain!)
    });
  },
  email({ item, source, orderId }) {
    if (services().some(({ domain }) => domain === item.domain))
      return Promise.reject(new Error(`${item.domain} already has Private Email.`));
    openMail({
      domain: item.domain!,
      plan: item.options.plan as MailPlan['id'],
      trial: item.options.trial === 'yes',
      autoRenew: item.autoRenew,
      source,
      orderId,
      paidCents: item.cents
    });
    return Promise.resolve();
  }
};
