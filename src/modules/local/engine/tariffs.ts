import { round } from './money';
import type { Utility } from './providers';

/** One printed line of a bill. `section` groups them; every subtotal on paper is the sum of its section. */
export interface Line {
  section: string;
  label: string;
  /** '205 kWh @ $0.1315/kWh' */
  detail?: string;
  amount: number;
}

export interface Measured {
  /** kWh, therms, cubic metres. Nothing for internet and mobile. */
  quantity: number;
  days: number;
  /** Share of the electricity used between 4 and 9 in the evening. */
  peakShare?: number;
  /** Local money per dollar on the day of the bill. */
  perUsd: number;
  /** Fees that came up since the last bill: late payment, reconnection. */
  fees?: { label: string; amount: number }[];
}

export interface Tariff {
  currency: string;
  /** Name of the rate as it is printed. */
  rate: string;
  unit: string;
  /** Days between the bill and the day it has to be paid. */
  dueDays: number;
  lateFee: (unpaid: number) => number;
  reconnection: number;
  lines: (measured: Measured) => Line[];
}

export const sum = (lines: Pick<Line, 'amount'>[], currency: string): number =>
  round(
    lines.reduce((total, { amount }) => total + amount, 0),
    currency
  );

const rateOf = (rate: number, digits = 6): string => String(Number(rate.toFixed(digits)));
const units = (quantity: number, digits = 2): string => quantity.toFixed(digits);

/* ------------------------------------------------- Jamaica: JPS, NWC ---------------------------------------------- */

/** Residential rate RT10: lifeline block, fuel and independent producers passed on, currency adjustment, tax, rebate. */
const jps: Tariff = {
  currency: 'JMD',
  rate: 'RT10',
  unit: 'kWh',
  dueDays: 15,
  lateFee: () => 250,
  reconnection: 2130,
  lines: ({ quantity, perUsd, fees = [] }) => {
    const m = (amount: number): number => round(amount, 'JMD');
    const first = Math.min(100, quantity);
    const next = Math.max(0, quantity - 100);
    const energy: Line[] = [
      {
        section: 'ENERGY',
        label: 'Energy 1st',
        detail: '$8.310 for up to 100 kWh',
        amount: m(first * 8.31)
      },
      {
        section: 'ENERGY',
        label: 'Energy Next',
        detail: '$23.860 for after 100 kWh',
        amount: m(next * 23.86)
      },
      { section: 'ENERGY', label: 'Customer Charge', amount: 603.54 }
    ];
    const base = sum(energy, 'JMD');
    const adjustment = ((perUsd - 155) / 155) * 0.8;
    const variable: Line[] = [
      {
        section: 'VARIABLE & MISC. CHARGES',
        label: 'Fuel Charge',
        detail: '$23.560 per kWh',
        amount: m(quantity * 23.56)
      },
      {
        section: 'VARIABLE & MISC. CHARGES',
        label: 'IPP Variable Charge',
        detail: '$11.270 per kWh',
        amount: m(quantity * 11.27)
      },
      {
        section: 'VARIABLE & MISC. CHARGES',
        label: `FX Adjustment @ ${(adjustment * 100).toFixed(3)}%`,
        amount: m(base * adjustment)
      },
      ...fees.map(({ label, amount }) => ({
        section: 'VARIABLE & MISC. CHARGES',
        label: `${label} (T)`,
        amount
      }))
    ];
    const taxable = base + sum(variable, 'JMD');
    return [
      ...energy,
      ...variable,
      { section: 'TAXES', label: 'GCT @7% on Taxable Charges', amount: m(taxable * 0.07) },
      { section: 'OTHER', label: 'GOJ Tax Rebate -7%', amount: m(-taxable * 0.0685) },
      { section: 'OTHER', label: 'GOJ Subsidy -3%', amount: m(-taxable * 0.0293) }
    ];
  }
};

const nwc: Tariff = {
  currency: 'JMD',
  rate: 'Domestic',
  unit: 'm\u00b3',
  dueDays: 16,
  lateFee: () => 250,
  reconnection: 3000,
  lines: ({ quantity, fees = [] }) => {
    const m = (amount: number): number => round(amount, 'JMD');
    const litres = quantity * 1000;
    // Blocks of 3,000 imperial gallons, rates per 1,000 litres.
    const blocks: [number, number][] = [
      [13_638, 159.6],
      [27_276, 281.5],
      [40_914, 304.1],
      [Infinity, 516.3]
    ];
    let below = 0;
    const water = blocks.flatMap(([upTo, rate]) => {
      const part = Math.max(0, Math.min(litres, upTo) - below) / 1000;
      below = upTo;
      return part
        ? [
            {
              section: 'Water',
              label: 'Water charge',
              detail: `${units(part)} m\u00b3 @ $${rate.toFixed(2)}`,
              amount: m(part * rate)
            }
          ]
        : [];
    });
    const used = sum(water, 'JMD');
    const base = [
      ...water,
      { section: 'Water', label: 'Service charge', amount: 1216.4 },
      { section: 'Sewerage', label: 'Sewerage charge', detail: '100% of water charge', amount: used }
    ];
    const subtotal = sum(base, 'JMD');
    return [
      ...base,
      {
        section: 'Adjustments',
        label: 'Price Adjustment Mechanism',
        detail: '18.2%',
        amount: m(subtotal * 0.182)
      },
      { section: 'Adjustments', label: 'K-Factor', detail: '20%', amount: m(subtotal * 0.2) },
      ...fees.map((fee) => ({ section: 'Adjustments', ...fee }))
    ];
  }
};

/* ------------------------------------------------- New York: Con Edison ------------------------------------------- */

const conedTaxes = (delivery: number, supply: number): Line[] => {
  const m = (amount: number): number => round(amount, 'USD');
  const property = m(delivery * 0.34);
  const receipts = m((delivery + property) * 0.0485);
  const supplyReceipts = m(supply * 0.024);
  return [
    {
      section: 'Tax charges',
      label: 'Municipal Property Taxes (NYC/Westchester/Other jurisdictions) (Delivery)',
      amount: property
    },
    { section: 'Tax charges', label: 'GRT & other tax surcharges (Delivery)', amount: receipts },
    {
      section: 'Tax charges',
      label: 'Sales Tax @ 4.5% (Delivery)',
      amount: m((delivery + property + receipts) * 0.045)
    },
    { section: 'Tax charges', label: 'GRT (Supply)', amount: supplyReceipts },
    {
      section: 'Tax charges',
      label: 'Sales Tax @ 4.5% (Supply)',
      amount: m((supply + supplyReceipts) * 0.045)
    }
  ];
};

const coned: Tariff = {
  currency: 'USD',
  rate: 'EL1 Residential or Religious',
  unit: 'kWh',
  dueDays: 22,
  lateFee: (unpaid) => round(unpaid * 0.015, 'USD'),
  reconnection: 26,
  lines: ({ quantity, fees = [] }) => {
    const m = (amount: number): number => round(amount, 'USD');
    const supply: Line[] = [
      {
        section: 'Supply charges',
        label: 'Supply',
        detail: `${units(quantity)} kWh @ $0.111536/kWh`,
        amount: m(quantity * 0.111536)
      },
      { section: 'Supply charges', label: 'Merchant Function Charge', amount: m(quantity * 0.00618) }
    ];
    const delivery: Line[] = [
      { section: 'Delivery charges', label: 'Basic Service Charge', amount: 16.39 },
      {
        section: 'Delivery charges',
        label: 'Delivery',
        detail: `${units(quantity)} kWh @ $0.131714/kWh`,
        amount: m(quantity * 0.131714)
      },
      {
        section: 'Delivery charges',
        label: 'System Benefit Charge',
        detail: '@ $0.008/kWh',
        amount: m(quantity * 0.008)
      }
    ];
    return [
      ...supply,
      ...delivery,
      ...conedTaxes(sum(delivery, 'USD'), sum(supply, 'USD')),
      ...fees.map((fee) => ({ section: 'Other charges', ...fee }))
    ];
  }
};

/* ------------------------------------------------ Northern California: PG&E --------------------------------------- */

const pge: Tariff = {
  currency: 'USD',
  rate: 'Time-of-Use (Peak Pricing 4 - 9 p.m. Every Day)',
  unit: 'kWh',
  dueDays: 21,
  lateFee: () => 0,
  reconnection: 0,
  lines: ({ quantity, days, peakShare = 0.32, fees = [] }) => {
    const m = (amount: number): number => round(amount, 'USD');
    const peak = quantity * peakShare;
    const allowance = days * 9.8;
    const energy: Line[] = [
      {
        section: 'Electric Charges',
        label: 'Base Services Charge',
        detail: `${days} days @ $0.79343`,
        amount: m(days * 0.79343)
      },
      {
        section: 'Electric Charges',
        label: 'Peak',
        detail: `${units(peak, 6)} kWh @ $0.44816`,
        amount: m(peak * 0.44816)
      },
      {
        section: 'Electric Charges',
        label: 'Off Peak',
        detail: `${units(quantity - peak, 6)} kWh @ $0.41816`,
        amount: m((quantity - peak) * 0.41816)
      },
      {
        section: 'Electric Charges',
        label: 'Baseline Credit',
        detail: `${units(Math.min(allowance, quantity), 6)} kWh @ -$0.09214`,
        amount: m(Math.min(allowance, quantity) * -0.09214)
      }
    ];
    const taxed = sum(energy, 'USD');
    return [
      ...energy,
      { section: 'Electric Charges', label: 'Energy Commission Tax', amount: m(quantity * 0.0003) },
      {
        section: 'Electric Charges',
        label: "Utility Users' Tax",
        detail: '7.500%',
        amount: m(taxed * 0.075)
      },
      ...fees.map((fee) => ({ section: 'Electric Charges', ...fee }))
    ];
  }
};

const pgeGas: Tariff = {
  ...pge,
  rate: 'G1 T Residential Service',
  unit: 'therms',
  lines: ({ quantity, days, fees = [] }) => {
    const m = (amount: number): number => round(amount, 'USD');
    const first = Math.min(quantity, days * 0.92);
    const taxedLines: Line[] = [
      {
        section: 'Gas Charges',
        label: 'Tier 1',
        detail: `${units(first, 6)} therms @ $2.33416`,
        amount: m(first * 2.33416)
      },
      ...(quantity > first
        ? [
            {
              section: 'Gas Charges',
              label: 'Tier 2',
              detail: `${units(quantity - first, 6)} therms @ $2.85041`,
              amount: m((quantity - first) * 2.85041)
            }
          ]
        : [])
    ];
    return [
      ...taxedLines,
      {
        section: 'Gas Charges',
        label: 'Gas PPP Surcharge',
        detail: '$0.10523/Therm',
        amount: m(quantity * 0.10523)
      },
      {
        section: 'Gas Charges',
        label: "Utility Users' Tax",
        detail: '7.500%',
        amount: m(sum(taxedLines, 'USD') * 0.075)
      },
      ...fees.map((fee) => ({ section: 'Gas Charges', ...fee }))
    ];
  }
};

/* ------------------------------------------------------ everywhere else ------------------------------------------- */

/** Standing charge, price per unit, tax: how most of the world bills. */
interface Plain {
  /** Per day. */
  standing: number;
  standingLabel?: string;
  /** Price per unit; with several, the units up to which each one holds within 30 days. */
  rates: [upTo: number, price: number][];
  usage: string;
  levies?: [label: string, perUnit: number][];
  tax: [label: string, share: number];
  rate: string;
  unit: string;
  dueDays?: number;
  late?: number;
  reconnection?: number;
}

function plain(currency: string, terms: Plain): Tariff {
  const m = (amount: number): number => round(amount, currency);
  return {
    currency,
    rate: terms.rate,
    unit: terms.unit,
    dueDays: terms.dueDays ?? 21,
    lateFee: () => terms.late ?? 0,
    reconnection: terms.reconnection ?? 0,
    lines: ({ quantity, days, fees = [] }) => {
      let below = 0;
      const use = terms.rates.flatMap(([upTo, price]): Line[] => {
        const top = (upTo * days) / 30;
        const part = Math.max(0, Math.min(quantity, top) - below);
        below = top;
        return part
          ? [
              {
                section: 'Usage',
                label: terms.usage,
                detail: `${units(part)} ${terms.unit} @ ${rateOf(price)}`,
                amount: m(part * price)
              }
            ]
          : [];
      });
      const base: Line[] = [
        ...(terms.standing
          ? [
              {
                section: 'Fixed charges',
                label: terms.standingLabel ?? 'Standing charge',
                detail: `${days} days @ ${rateOf(terms.standing, 4)}`,
                amount: m(terms.standing * days)
              }
            ]
          : []),
        ...use,
        ...(terms.levies ?? []).map(([label, price]) => ({
          section: 'Usage',
          label,
          detail: `${units(quantity)} ${terms.unit} @ ${rateOf(price)}`,
          amount: m(quantity * price)
        }))
      ];
      const [label, share] = terms.tax;
      return [
        ...base,
        ...(share ? [{ section: 'Taxes', label, amount: m(sum(base, currency) * share) }] : []),
        ...fees.map((fee) => ({ section: 'Other charges', ...fee }))
      ];
    }
  };
}

/** A flat monthly price, tax on top where that is usual. */
const monthly = (currency: string, plan: string, price: number, tax: [string, number], late = 0): Tariff => ({
  currency,
  rate: plan,
  unit: '',
  dueDays: 18,
  lateFee: () => late,
  reconnection: late * 2,
  lines: ({ fees = [] }) => [
    { section: 'Monthly charges', label: plan, amount: price },
    ...(tax[1] ? [{ section: 'Taxes', label: tax[0], amount: round(price * tax[1], currency) }] : []),
    ...fees.map((fee) => ({ section: 'Other charges', ...fee }))
  ]
});

const INF = Infinity;

/** By company, as `<id>.<utility>`. */
const OWN: Record<string, Tariff> = {
  'jps.electricity': jps,
  'nwc.water': nwc,
  'coned.electricity': coned,
  'pge.electricity': pge,
  'pge.gas': pgeGas,
  'flow.internet': monthly('JMD', 'Flow Fibre 250 Mbps', 7990, ['GCT 25%', 0.25], 500),
  'digicel.mobile': monthly('JMD', 'Digicel Prime 30-Day Plan', 3400, ['GCT 25%', 0.25]),
  'sfpuc.water': plain('USD', {
    rate: 'Single-family residential',
    unit: 'CCF',
    standing: 0.61,
    standingLabel: 'Water and wastewater service charge',
    usage: 'Water and wastewater',
    rates: [
      [4, 24.46],
      [INF, 28.02]
    ],
    tax: ['', 0]
  }),
  'nyc-water.water': plain('USD', {
    rate: 'Metered, residential',
    unit: 'CCF',
    standing: 0.49,
    standingLabel: 'Minimum service charge',
    usage: 'Water and sewer',
    rates: [[INF, 12.24]],
    tax: ['', 0],
    dueDays: 30
  }),
  'ladwp.electricity': plain('USD', {
    rate: 'R-1(A) Standard Residential',
    unit: 'kWh',
    standing: 0.39,
    usage: 'Energy, power cost and delivery',
    rates: [
      [350, 0.2207],
      [1050, 0.2811],
      [INF, 0.3764]
    ],
    tax: ['City of Los Angeles Utility Tax (10%)', 0.1],
    late: 0
  }),
  'reliant.electricity': plain('USD', {
    rate: 'Fixed 12, including TDU delivery',
    unit: 'kWh',
    standing: 0.33,
    standingLabel: 'Base charge',
    usage: 'Energy charge',
    rates: [[INF, 0.1589]],
    tax: ['Gross receipts and PUC assessment', 0.0215],
    dueDays: 16,
    late: 10,
    reconnection: 45
  }),
  'hydroquebec.electricity': plain('CAD', {
    rate: 'Rate D',
    unit: 'kWh',
    standing: 0.46154,
    standingLabel: 'System access charge',
    usage: 'Energy',
    rates: [
      [1200, 0.06905],
      [INF, 0.10652]
    ],
    tax: ['GST 5% and QST 9.975%', 0.14975],
    reconnection: 50
  }),
  'bchydro.electricity': plain('CAD', {
    rate: 'Residential Service 1101',
    unit: 'kWh',
    standing: 0.2341,
    standingLabel: 'Basic charge',
    usage: 'Energy charge',
    rates: [
      [675, 0.1172],
      [INF, 0.1408]
    ],
    tax: ['GST 5%', 0.05],
    reconnection: 30
  })
};

type Row = [
  currency: string,
  tax: [string, number],
  power: number[],
  gas: number[],
  water: number[],
  net: number,
  phone: number
];
/** Per country: [standing per day, price per unit]; internet and mobile per month. Close to what homes there pay. */
const PLACES: Record<string, Row> = {
  US: ['USD', ['State and local taxes', 0.045], [0.45, 0.168], [0.42, 1.42], [0.55, 9.2], 70, 65],
  GB: ['GBP', ['VAT at 5%', 0.05], [0.5475, 0.2621], [0.3409, 0.0629], [0.29, 3.98], 34.99, 22],
  IE: ['EUR', ['VAT at 9%', 0.09], [0.76, 0.3412], [0.36, 0.1191], [0, 0], 49.99, 25],
  CA: ['CAD', ['HST 13%', 0.13], [1.42, 0.121], [0.78, 0.38], [0, 4.52], 85, 60],
  AU: ['AUD', ['GST 10%', 0.1], [1.09, 0.3372], [0.79, 0.0421], [0.27, 2.67], 89, 58],
  DE: ['EUR', ['MwSt. 19%', 0.19], [0.39, 0.3095], [0.42, 0.0983], [0.2, 4.13], 44.95, 39.95],
  FR: ['EUR', ['TVA 20%', 0.2], [0.51, 0.1954], [0.72, 0.1051], [0.12, 4.3], 41.99, 19.99],
  ES: ['EUR', ['IVA 21%', 0.21], [0.41, 0.1652], [0.33, 0.0792], [0.22, 1.71], 39.9, 17],
  NL: ['EUR', ['BTW 21%', 0.21], [0.62, 0.2491], [0.6, 1.22], [0.3, 1.3], 47.5, 22],
  TT: ['TTD', ['VAT 12.5%', 0.125], [0.21, 0.37], [0, 0], [1.4, 1.75], 499, 275],
  BB: ['BBD', ['VAT 17.5%', 0.175], [0.35, 0.561], [0, 0], [1.0, 2.33], 189, 90],
  NG: ['NGN', ['VAT 7.5%', 0.075], [0, 209.5], [0, 0], [0, 320], 25_000, 6500],
  KE: ['KES', ['VAT 16%', 0.16], [0, 27.4], [0, 0], [3.3, 76], 4100, 1000],
  GH: ['GHS', ['Levies 5%', 0.05], [0.36, 1.92], [0, 0], [0.5, 9.4], 480, 130],
  ZA: ['ZAR', ['VAT 15%', 0.15], [7.6, 2.71], [0, 0], [1.9, 33.2], 799, 349],
  IN: ['INR', ['Electricity tax and surcharge', 0.05], [4, 6.4], [0, 0], [4.9, 31], 899, 349],
  SG: ['SGD', ['GST 9%', 0.09], [0, 0.2747], [0, 0.2272], [0, 3.24], 39.9, 28],
  JP: ['JPY', ['Consumption tax 10%', 0.1], [31.2, 36.4], [35, 168], [51, 196], 5390, 5500],
  BR: ['BRL', ['ICMS, PIS and COFINS', 0.27], [0, 0.74], [0, 0], [1.2, 7.9], 119.9, 65],
  MX: ['MXN', ['IVA 16%', 0.16], [0, 2.12], [0, 0], [3.4, 21], 435, 299]
};

const SPEED: Record<string, string> = { internet: 'Home internet', mobile: 'Mobile plan' };

/** What a company charges for something. `price` is known from a lookup for places nobody has written down. */
export function tariffOf(providerId: string, kind: Utility, countryCode: string): Tariff {
  const own = OWN[`${providerId}.${kind}`];
  if (own) return own;
  const [currency, tax, power, gas, water, net, phone] = PLACES[countryCode.toUpperCase()] ?? PLACES.US;
  const metric = !/^US$/i.test(countryCode) && countryCode.toUpperCase() in PLACES;
  switch (kind) {
    case 'electricity':
      return plain(currency, {
        rate: 'Residential',
        unit: 'kWh',
        standing: power[0],
        usage: 'Electricity',
        rates: [[INF, power[1]]],
        tax,
        reconnection: round(power[1] * 180, currency),
        late: round(power[1] * 25, currency)
      });
    case 'gas':
      return plain(currency, {
        rate: 'Residential',
        unit: metric
          ? countryCode === 'CA' || countryCode === 'NL' || countryCode === 'JP'
            ? 'm\u00b3'
            : 'kWh'
          : 'therms',
        standing: gas[0],
        usage: 'Gas',
        rates: [[INF, gas[1]]],
        tax
      });
    case 'water':
      return plain(currency, {
        rate: 'Domestic, metered',
        unit: metric ? 'm\u00b3' : 'CCF',
        standing: water[0],
        usage: 'Water and sewerage',
        rates: [[INF, water[1]]],
        tax: ['', 0]
      });
    default:
      return monthly(
        currency,
        SPEED[kind],
        kind === 'internet' ? net : phone,
        metric ? [tax[0], 0] : ['Taxes and fees', 0.08],
        round((kind === 'internet' ? net : phone) * 0.12, currency)
      );
  }
}
