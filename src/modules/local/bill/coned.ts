import {
  axis,
  arrears,
  barcode,
  dates,
  daysOf,
  dollars,
  esc,
  monthOf,
  printedTotal,
  scanLine,
  sections
} from './paper';
import type { Sheet } from './paper';
import type { Line } from '../engine/tariffs';

const ARCS =
  '<path d="M50 1H21a20.5 20.5 0 0 0 0 41h29v-4.6H21a15.9 15.9 0 0 1 0-31.8H50zM50 9.3H22a12.2 12.2 0 0 0 0 24.4h28v-4.6H22a7.6 7.6 0 0 1 0-15.2h28zM50 17.4H23.5a4.1 4.1 0 0 0 0 8.2H50z"/>';

export const conedMark = (width: number, colour = '#0099d8'): string =>
  `<svg width="${width}" height="${width * 0.2}" viewBox="0 0 215 43" fill="${colour}">${ARCS}<text x="57" y="32" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="31" letter-spacing="-1.2" textLength="157" lengthAdjust="spacingAndGlyphs">conEdison</text></svg>`;

const BULB =
  '<svg width="16" height="20" viewBox="0 0 16 20" fill="none" stroke="#fff" stroke-width="1.5" style="display:block"><path d="M5 14c0-3-3-4-3-8a6 6 0 0 1 12 0c0 4-3 5-3 8zM5.5 17h5"/></svg>';

/** The glossary at the foot of the second page. */
const TERMS: [string, string][] = [
  [
    'Basic Service Charge',
    'A charge for basic system infrastructure and customer-related services, including customer accounting and metering services. Billing and payment processing is also included.'
  ],
  ['Delivery', 'Charge for maintaining the system through which Con Edison delivers electricity to you.'],
  ['Electricity Supply', 'Charge for the electricity supplied to you.'],
  [
    'GRT &amp; other tax surcharges',
    'Taxes on Con Edison gross receipts from sales of utility services and other tax surcharges.'
  ],
  [
    'Merchant Function Charge',
    'A charge that recovers costs associated with procuring electricity, conducting credit and collections activities, and managing uncollectible accounts.'
  ],
  ['Municipal Property Taxes', 'For more information, visit coned.com/BillExplainer.'],
  ['Prior Read', 'Your prior meter reading was calculated when your last bill was issued.'],
  [
    'Reading Difference',
    'The result of subtracting your prior meter reading from your new meter reading. The values shown on your bill have been rounded.'
  ],
  ['Sales tax', 'Tax collected on behalf of New York State and/or your locality.'],
  [
    'System Benefits Charge',
    'A charge that recovers costs associated with energy-efficiency and renewable-energy programs implemented by the Company and the New York State Energy Research and Development Authority (NYSERDA).'
  ],
  [
    '*Tax Charges',
    'These taxes are authorized by New York State for separate itemization on customer bills. Additional taxes are also included within other billed rates and charges.'
  ],
  [
    'Total Usage (kWh)',
    'The sum of the 15-minute interval data recorded by your smart meter during the billing period.'
  ]
];

const HORN = `<svg width="22" height="17" viewBox="0 0 26 20" fill="none" stroke="#1a9cd6" stroke-width="2.4" style="display:inline-block;vertical-align:-1px"><path d="M2 6h5l10-4v14L7 12H2zM5 12l2 6h4l-2-6M21 4l2-2M22 9h3M21 14l2 2"/></svg>`;

function chart({ bill, temperatures }: Sheet): string {
  const perDay = bill.history.map(({ to, quantity }, i) => {
    const days = i ? Math.round((to - bill.history[i - 1].to) / 86_400_000) : 30;
    return quantity / days;
  });
  const { ticks, top } = axis(Math.max(...perDay), 4);
  const [x0, y0, width, height] = [42, 128, 294, 104];
  const step = width / perDay.length;
  const y = (value: number, most: number): number => y0 - (value / most) * height;
  const line = temperatures.map((f, i) => `${x0 + step * (i + 0.5)} ${y(f, 100).toFixed(1)}`).join('L');
  return `<svg width="296" height="118" viewBox="0 0 386 152" preserveAspectRatio="none" style="display:block" font-size="12" fill="#222"><text x="2" y="16">kWh</text><circle cx="344" cy="12" r="2.5" fill="#e08a2e"/><text x="349" y="16">temp*</text>
${ticks.map((tick, i) => `<path d="M${x0} ${y(tick, top)}H${x0 + width}" stroke="#777" stroke-width=".8"/><text x="31" y="${y(tick, top) + 4}" text-anchor="end">${tick}</text><text x="350" y="${y(tick, top) + 4}">${i * 25}</text>`).join('')}
${perDay.map((kwh, i) => `<rect x="${x0 + step * i + step * 0.3}" y="${y(kwh, top)}" width="${step * 0.4}" height="${y0 - y(kwh, top)}" fill="#01818a"/><text x="${x0 + step * (i + 0.5)}" y="${y0 + 17}" text-anchor="middle" font-size="10">${monthOf(bill.history[i].to).month}</text>`).join('')}
${line ? `<path d="M${line}" fill="none" stroke="#e08a2e" stroke-width="2.5" stroke-linejoin="round"/>` : ''}</svg>`;
}

/** Con Edison's bill: summary and stub on the first page, meter and every charge on the second. */
export function conedBill(sheet: Sheet): string {
  const { bill, account, customer, address, city, nextBillAt } = sheet;
  const money = (amount: number): string => dollars(amount, 'USD');
  const total = printedTotal(bill);
  const days = daysOf(bill);
  const auto = !!account.autopay;
  const groups = sections(bill.lines, 'USD');
  const group = (name: string): { lines: Line[]; total: number } =>
    groups.find((one) => one.name === name) ?? { lines: [], total: 0 };
  const rest = groups.filter(({ name }) => !/^(Supply|Delivery|Tax) charges$/.test(name));
  const row = (label: string, amount: string, tone = ''): string =>
    `<p class="r ${tone}"><span>${label}</span><span>${amount}</span></p>`;
  const lines = (all: Line[]): string =>
    all
      .map(({ label, detail, amount }) =>
        row(`${esc(label)}${detail ? ` ${esc(detail)}` : ''}`, money(amount))
      )
      .join('');
  const due = dates.tiny(bill.dueAt);
  const word = auto ? 'Auto Pay' : 'Payment due';
  const used = bill.usage;
  return `<div class="ce"><style>
.ce{width:850px;background:#fff;color:#111;font:12px/17px 'Open Sans',Arial,sans-serif}.ce *{box-sizing:border-box}.ce p{margin:0}
.ce .page{height:1100px;padding:14px 28px;position:relative;overflow:hidden}.ce .page+.page{border-top:14px solid #e6e6e6}
.ce .top{display:flex;justify-content:space-between;height:112px}.ce .due{display:flex;height:84px;color:#fff;text-align:center;font-weight:700}
.ce .due div:first-child{background:#1884c2;width:265px;font-size:15px;padding-top:9px;margin-right:2px}.ce .due b{display:block;font-size:37px;line-height:46px}.ce .due div:last-child{background:#015f9d;width:130px;font-size:16.5px;line-height:24px;padding-top:19px}
.ce .two{display:grid;grid-template-columns:408px minmax(0,1fr);column-gap:16px}.ce .bar{height:28px;line-height:28px;color:#fff;font-weight:700;font-size:15.5px;padding:0 6px;display:flex;justify-content:space-between}
.ce h3{font-weight:700;font-size:15.5px;line-height:22px;margin:7px 5px 3px}.ce .r{display:flex;justify-content:space-between;gap:10px;padding:0 5px;font-size:11.5px;line-height:15px}.ce .r span:last-child{white-space:nowrap}
.ce .r.b{background:#e7f4fd;font-weight:700;padding:5px;margin:3px 0}.ce .r.g{background:#e8f2ea;font-weight:700;padding:5px}.ce .r.t{background:#e7f4fd;font-size:15.5px;font-weight:700;padding:3px 5px 8px;line-height:20px;margin-top:-3px}
.ce .note{background:#e7f4fd;font-size:11px;padding:2px 5px 6px;line-height:14px}.ce .msg{display:grid;grid-template-columns:1fr 1fr;column-gap:24px;font-size:12.5px;line-height:15.5px;margin-top:4px}
.ce .q{position:absolute;left:0;right:0;top:752px;text-align:center;font-size:12.5px;border-bottom:1px dashed #888;padding-bottom:6px}.ce .stub{position:absolute;top:788px;left:28px;right:28px}
.ce table{width:100%;border-collapse:collapse;font-size:10px;margin:4px 0 5px}.ce th{background:#e8f2ea;text-align:left;vertical-align:bottom;padding:1px 0;line-height:12px}.ce td{padding:0;line-height:12px;border:solid #999;border-width:1px 0}
.ce .sub{font-weight:700;font-size:16.5px;line-height:22px;margin:6px 0 4px}.ce .how{font-size:8.9px;line-height:11.4px}.ce .p2 .r{padding:0 1px}.ce .p2 .r.g{padding:1px;border-top:1px solid #777}.ce .ways p{display:flex;gap:16px}</style>
<div class="page"><div class="top"><div style="padding-top:19px">${conedMark(176)}</div><div class="due"><div>Current balance due<b>${money(total)}</b></div><div>${word}<br/>${due}</div></div></div>
<div class="two" style="font-weight:700;font-size:13px;line-height:20px;margin-bottom:4px"><div style="padding-left:5px">${esc(customer)}<br/>Account: ${esc(account.number)}</div><div>Service delivered to: ${esc(address)}<br/>Next Billing Date: ${dates.full(nextBillAt)}</div></div>
<div class="two"><div><div class="bar" style="background:#1884c2"><span>Your bill breakdown</span><span>$</span></div><h3>Last billing period</h3>
<p style="font-weight:700;font-size:11px;margin:0 5px 2px">Your billing summary as of ${dates.short(bill.issuedAt)}</p><p style="font-size:11px;padding:0 5px">Your previous charges and payments</p>
${row('Total charges from your last bill', money(bill.before?.total ?? 0))}${row(`Payments through ${dates.short(bill.issuedAt - 86_400_000).slice(0, 6)}, thank you`, money(-(bill.before?.paid ?? 0)))}${row('Balance from previous bill', arrears(bill) ? money(arrears(bill)) : 'None', 'b')}
<h3>Your new charges</h3><p style="font-size:11px;padding:0 5px 3px">Billing period: ${dates.short(bill.from)} to ${dates.short(bill.to)}</p>${row(`Electricity charges - for ${days} days`, money(bill.local?.amount ?? 0))}
${row('Total from this billing period', money(bill.local?.amount ?? 0), 'b')}${row('Total amount due', money(total), 't')}<p class="note">Payment is due upon receipt of this bill. To avoid a late payment charge of 1.5%, please pay the total amount due by <b>${dates.short(bill.dueAt)}</b>.</p></div>
<div><div class="bar" style="background:#01818a"><span>Your average daily electric usage</span><span style="padding-top:4px">${BULB}</span></div>
<div style="display:flex;margin-top:3px"><div style="background:#e8f2ea;width:76px;height:112px;text-align:center;padding-top:50px;font-weight:700;font-size:14px">${((used?.quantity ?? 0) / days).toFixed(2)}<br/><span style="font-size:11px">kWh</span></div><div style="flex:1">${bill.history.length ? chart(sheet) : ''}</div></div></div></div>
<div style="position:absolute;top:508px;left:33px;right:28px"><p style="color:#1884c2;font-weight:700;font-size:15px">Messages For You</p><div class="msg"><div><p>${HORN} Did you know there\u2019s a way to qualify for a bill discount? If your household income is below a certain threshold you may qualify through our Energy Affordability Program. Check your eligibility and apply at conEd.com/EAP.</p>${(used?.servers ?? 0) > 60 ? `<p style="margin-top:14px">${HORN} About ${Math.round(((used?.servers ?? 0) / (used?.quantity || 1)) * 100)}% of this period\u2019s usage runs around the clock. A home energy analysis at conEd.com can show you what it is.</p>` : `<p style="margin-top:14px">${HORN} Do you depend on electric powered Life Support Equipment? Please let us know so we can contact you in case of an emergency or power outage.</p>`}</div><div><p>${HORN} To save on energy and heating costs with energy efficiency solutions, visit conEd.com/Savings.</p>${arrears(bill) ? `<p style="margin-top:14px">${HORN} <b>YOUR ACCOUNT IS PAST DUE</b> Can\u2019t pay all of it now? A payment agreement spreads what you owe over several months. Sign in at conEd.com.</p>` : ''}</div></div></div>
<p class="q">Questions? &#160;Contact Us: &#160;<b>conEd.com/ContactUs</b> &#160; <b>${esc(sheet.provider.phone)}</b></p>
<div class="stub"><div style="display:flex;justify-content:space-between"><div style="padding-left:12px"><div style="display:flex;gap:12px;font-size:11.5px;line-height:14px">${conedMark(154)}<span>PO BOX 1702<br/>NEW YORK, NY 10116-1702</span></div><p style="color:#1884c2;font-weight:700;font-size:26px;line-height:34px;margin-top:18px">Your Energy Bill</p></div>
<div style="width:318px;font-weight:700"><p style="font-size:13px">Account number: ${esc(account.number)}</p><div style="border:3px solid #1884c2;height:54px;display:flex;align-items:center;justify-content:space-between;padding:0 48px 0 5px;font-size:12.5px;margin:3px 0 10px"><span>${word}<br/>${due}</span><b style="font-size:27px">${money(total)}</b></div><p style="font-size:12px;line-height:15.5px">${auto ? `The amount of ${money(total)} will be automatically deducted from your bank on ${dates.long(bill.dueAt)}.` : `Please pay ${money(total)} by ${dates.long(bill.dueAt)}. Make checks payable to Con Edison.`}</p></div></div>
<div style="display:flex;justify-content:space-between;margin-top:46px"><p style="padding-left:38px;font-size:13px;line-height:18px">${esc(customer)}<br/>${esc(address)}<br/>${esc(city)}</p><p style="width:318px;font-weight:700;font-size:14px;line-height:19px">${auto ? 'Auto Pay<br/>Do not mail a payment' : 'Con Edison<br/>PO BOX 1702<br/>New York, NY 10116-1702'}</p></div>
<div style="text-align:center;margin-top:24px;font-size:12px;letter-spacing:1px">${scanLine(bill)}<br/>${barcode(bill.id, 330, 32)}</div></div></div>
<div class="page p2"><div style="border:1.5px solid #111"><div style="background:#01818a;color:#fff;height:38px;display:flex;align-items:center;gap:3px;padding:0 6px 0 5px"><b style="font-size:20px">Your electricity breakdown</b><i style="font-size:12.5px;flex:1;padding-top:4px">Rate: EL1 Residential or Religious</i>${BULB}</div><p style="font-weight:700;font-size:13.5px;line-height:20px;padding:0 5px">Electric Meter Detail - &#160;<span style="font-size:12.5px">billing period from ${dates.long(bill.from)} to ${dates.long(bill.to)} &#160;(${days} days)</span></p></div>
<table><tbody><tr><th>Meter #</th><th>New Read</th><th>Read Type</th><th>Date</th><th>Prior Read</th><th>Read Type</th><th>Date</th><th>Read Diff</th><th style="text-align:right">Total Usage<br/>kWh</th></tr><tr><td>${esc(account.meter ?? '')}</td><td>${Math.round(used?.current ?? 0)}</td><td>Actual</td><td>${dates.short(bill.to).slice(0, 6)}</td><td>${Math.round(used?.previous ?? 0)}</td><td>Actual</td><td>${dates.short(bill.from).slice(0, 6)}</td><td>${Math.round(used?.quantity ?? 0)}</td><td style="text-align:right">${(used?.quantity ?? 0).toFixed(0)}</td></tr></tbody></table>
<div style="display:grid;grid-template-columns:384px 384px;justify-content:space-between"><div><p class="sub">Supply Charges</p>${lines(group('Supply charges').lines)}${row('Total electricity supply charges', money(group('Supply charges').total), 'g')}<p style="border:1px dashed #888;padding:3px 5px;margin-top:2px;font-style:italic;font-size:10.5px;line-height:14px">Your total electricity supply cost for this bill is $${(group('Supply charges').total / Math.max(1, used?.quantity ?? 1)).toFixed(6)} per kWh. You can compare this price with those offered by energy services companies (ESCOs).</p></div>
<div><p class="sub">Delivery Charges</p>${lines(group('Delivery charges').lines)}${row('Total electricity delivery charges', money(group('Delivery charges').total), 'g')}</div></div>
<div style="width:537px;margin-left:127px"><p class="sub">*Tax Charges</p>${lines(group('Tax charges').lines)}${row('Total Tax charges', money(group('Tax charges').total), 'g')}${rest.map(({ name, lines: own, total: sum }) => `<p class="sub">${esc(name)}</p>${lines(own)}${row(`Total ${esc(name.toLowerCase())}`, money(sum), 'g')}`).join('')}</div>
<div style="margin-top:17px;border-top:1px solid #777;border-bottom:3px solid #111;background:#e8f2ea;display:flex;justify-content:space-between;font-weight:700;font-size:15px;line-height:28px;padding-right:2px"><span>Electricity total (Supply <i style="font-size:12px">[if applicable]</i> + Delivery + Taxes)</span><span>${money(bill.local?.amount ?? 0)}</span></div>
<p class="sub">Understanding your bill</p><div class="how">${TERMS.map(([term, text]) => `<p><b>${term}:</b> ${text}</p>`).join('')}</div>
<div style="border-top:2.5px solid #111;margin-top:22px;padding:9px 0 0 18px;display:flex;gap:26px;white-space:nowrap;font-size:9.7px"><b style="font-size:10.7px">How to get in touch with us</b><span><b>Email or chat:</b> conEd.com/ContactUs</span><span><b>Phone:</b> ${esc(sheet.provider.phone)}</span><span><b>Mail:</b> Con Edison, PO Box 138, New York, NY 10276-0138</span></div>
<p class="sub" style="margin-top:20px">Ways to pay your bill</p><div style="display:grid;grid-template-columns:386px 1fr;column-gap:34px;font-size:10.6px;line-height:14px"><div class="ways"><p><b>1.</b><span><b>Auto Pay:</b> Pay your bill automatically from your checking or savings account at no charge. Enroll at conEd.com/MyAccount.</span></p><p><b>2.</b><span><b>Online:</b> Pay at conEd.com/MyAccount using your bank account, credit card or debit card at no cost.</span></p><p><b>3.</b><span><b>Bank:</b> Use Bill Pay of your own bank with your account number.</span></p><p><b>4.</b><span><b>Phone:</b> Call ${esc(sheet.provider.phone)} with questions about a payment.</span></p></div>
<div class="ways"><p><b>5.</b><span><b>Mail:</b> Send a check or money order, payable to Con Edison, using the stub of page 1. Do not send cash.</span></p><div style="display:flex;gap:10px;align-items:center;margin-top:10px;font-weight:700;font-size:12px;line-height:16px"><span style="background:#0099d8;border-radius:6px;width:40px;height:40px;display:grid;place-items:center;overflow:hidden"><svg width="29" height="25" viewBox="0 0 50 43" fill="#fff">${ARCS}</svg></span><span>Save a stamp. Pay your bill online at<br/><span style="color:#1884c2">ConEd.com/MyAccount</span></span></div></div></div></div></div>`;
}
