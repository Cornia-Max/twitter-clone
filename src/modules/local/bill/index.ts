import { getPlayer, playerName } from '@/world/player';
import { usualC } from '../engine/home';
import { accountById, cycleEnd, local, providerOf } from '../engine/state';
import { townLine } from '../engine/streets';
import { conedBill } from './coned';
import { jpsBill } from './jps';
import { pgeBill } from './pge';
import { plainBill } from './plain';
import type { LocalBill } from '../engine/state';
import type { Provider } from '../engine/providers';
import type { Sheet } from './paper';

const FONTS = `<style>@import url('https://fonts.googleapis.com/css2?family=Nunito+Sans:wght@400;600;700&family=Open+Sans:ital,wght@0,400;0,700;1,400&display=swap');body{margin:0;background:#fff}</style>`;

/** A landlord or lender has no form of its own: the statement carries their name. */
const nameless = (bill: LocalBill): Provider => ({
  id: 'private',
  name: bill.issuer,
  short: bill.issuer,
  domain: '',
  portal: '',
  entry: '/',
  phone: '',
  mail: '',
  colour: '#2f3b45',
  accent: '#2f3b45',
  style: 'plain'
});

const WIDTH: Record<Provider['style'], number> = { jps: 1290, coned: 850, pge: 850, plain: 850 };

/** The bill as it comes out of the printer: one self-contained, well-formed piece of markup. */
export function billMarkup(bill: LocalBill): { markup: string; width: number; height: number } | undefined {
  const account = accountById(bill.accountId);
  const { dwelling } = local.get();
  if (!account || !dwelling) return undefined;
  const provider = providerOf(account) ?? nameless(bill);
  const place = dwelling.place;
  const sheet: Sheet = {
    bill,
    account,
    provider,
    customer: getPlayer() ? playerName() : '',
    address: dwelling.address,
    city: townLine(place),
    temperatures: bill.history.map(({ to }) => (usualC(place, to - 15 * 86_400_000) * 9) / 5 + 32),
    nextBillAt: cycleEnd(account, bill.to + 3_600_000)
  };
  // Corrections and instalments do not fit the forms with a meter.
  const style = bill.usage && !bill.part ? provider.style : 'plain';
  const draw = { jps: jpsBill, coned: conedBill, pge: pgeBill, plain: plainBill }[style];
  const pages = { jps: 1190, coned: 2214, pge: bill.gas ? 3300 : 2200, plain: 1200 };
  return { markup: draw(sheet), width: WIDTH[style], height: pages[style] };
}

export const billDocument = (
  bill: LocalBill
): { html: string; width: number; height: number } | undefined => {
  const drawn = billMarkup(bill);
  return drawn && { html: FONTS + drawn.markup, width: drawn.width, height: drawn.height };
};
