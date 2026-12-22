import {
  ArrowLeftRight,
  BarChart3,
  Box,
  Ellipsis,
  House,
  ListMinus,
  ReceiptText,
  UserRound,
  WalletMinimal,
  type LucideIcon
} from 'lucide-react';

export interface NavEntry {
  label: string;
  to: string;
  /** First path segments that belong to it. */
  match: string[];
}

export const MAIN: (NavEntry & { icon: LucideIcon })[] = [
  { label: 'Home', to: '/dashboard', match: ['', 'dashboard'], icon: House },
  { label: 'Balances', to: '/balances', match: ['balances', 'balance', 'payouts'], icon: ListMinus },
  { label: 'Transactions', to: '/payments', match: ['payments', 'activity'], icon: ArrowLeftRight },
  { label: 'Customers', to: '/customers', match: ['customers'], icon: UserRound },
  { label: 'Product catalog', to: '/products', match: ['products', 'coupons', 'prices'], icon: Box }
];

export const GROUPS: { label: string; icon: LucideIcon; items: NavEntry[] }[] = [
  {
    label: 'Payments',
    icon: WalletMinimal,
    items: [
      { label: 'Disputes', to: '/disputes', match: ['disputes'] },
      { label: 'Radar', to: '/radar', match: ['radar'] },
      { label: 'Payment Links', to: '/payment-links', match: ['payment-links'] }
    ]
  },
  {
    label: 'Billing',
    icon: ReceiptText,
    items: [
      { label: 'Subscriptions', to: '/subscriptions', match: ['subscriptions'] },
      { label: 'Invoices', to: '/invoices', match: ['invoices'] },
      { label: 'Usage-based', to: '/meters', match: ['meters'] }
    ]
  },
  {
    label: 'Reporting',
    icon: BarChart3,
    items: [{ label: 'Reports', to: '/reports', match: ['reports'] }]
  },
  {
    label: 'More',
    icon: Ellipsis,
    items: [{ label: 'Atlas', to: '/atlas', match: ['atlas'] }]
  }
];
