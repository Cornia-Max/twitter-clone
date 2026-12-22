import { cash } from '../engine/money';
import { inkOn, subjectOf } from './words';
import {
  axis,
  arrears,
  barcode,
  dates,
  daysOf,
  esc,
  monthOf,
  printedTotal,
  scanLine,
  sections
} from './paper';
import type { Sheet } from './paper';

function chart({ bill, provider }: Sheet): string {
  const { ticks, top } = axis(Math.max(...bill.history.map(({ quantity }) => quantity)), 3);
  const step = 330 / bill.history.length;
  const last = bill.history.length - 1;
  return `<svg width="386" height="150" viewBox="0 0 386 150" font-size="10" fill="#444">${ticks
    .map(
      (tick) =>
        `<text x="34" y="${119 - (tick / top) * 100}" text-anchor="end">${tick}</text><path d="M42 ${115 - (tick / top) * 100}H380" stroke="#ddd"/>`
    )
    .join('')}${bill.history
    .map(({ to, quantity }, i) => {
      const height = (quantity / top) * 100;
      return `<rect x="${46 + i * step}" y="${115 - height}" width="${step * 0.64}" height="${height}" fill="${provider.colour}" fill-opacity="${i === last ? 1 : 0.38}"/><text x="${46 + i * step + step * 0.32}" y="131" text-anchor="middle" font-size="9">${monthOf(to).month}</text>`;
    })
    .join('')}</svg>`;
}

/** A clear statement in the colours of the company, for everybody whose own form is not drawn. */
export function plainBill(sheet: Sheet): string {
  const { bill, account, provider, customer, address, city, nextBillAt } = sheet;
  const { currency, usage } = bill;
  const money = (amount: number): string => cash(amount, currency);
  const total = printedTotal(bill);
  const ink = inkOn(provider.colour);
  const row = (label: string, amount: string, tone = ''): string =>
    `<p class="r ${tone}"><span>${label}</span><span>${amount}</span></p>`;
  return `<div class="pl"><style>
.pl{width:850px;min-height:1100px;background:#fff;color:#1c1c1c;font:13px/19px 'Open Sans',Arial,sans-serif;position:relative;padding-bottom:210px}.pl *{box-sizing:border-box}.pl p{margin:0}
.pl .head{display:flex;align-items:center;justify-content:space-between;padding:26px 44px;background:${provider.colour};color:${ink}}.pl .in{padding:24px 44px}
.pl .r{display:flex;justify-content:space-between;gap:16px;padding:4px 0}.pl .r span:last-child{white-space:nowrap}.pl .r small{color:#666;display:block;font-size:11.5px;line-height:15px}
.pl .s{font-weight:700;border-top:1px solid #ccc;padding-top:6px;margin-bottom:10px}.pl h2{font-weight:700;font-size:17px;line-height:24px;margin:22px 0 6px}.pl .cols{display:grid;grid-template-columns:1fr 386px;column-gap:36px}
.pl .due{border:2px solid ${provider.accent};border-radius:6px;padding:14px 18px}.pl table{width:100%;border-collapse:collapse;margin:4px 0}.pl th{text-align:left;font-size:11.5px;color:#666;font-weight:600;padding:4px 6px 4px 0}.pl td{padding:5px 6px 5px 0;border-top:1px solid #ddd}
.pl .stub{position:absolute;left:44px;right:44px;bottom:30px;border-top:1px dashed #888;padding-top:16px;display:flex;justify-content:space-between}</style>
<div class="head"><b style="font-size:30px;line-height:36px">${esc(provider.short)}</b><div style="text-align:right;font-size:13px">${esc(provider.name)}<br/>${esc(provider.domain)}</div></div>
<div class="in"><div class="cols"><div><p style="font-size:14px;line-height:21px">${esc(customer)}<br/>${esc(address)}<br/>${esc(city)}</p></div><div class="due"><p>${bill.kind === 'fine' ? 'Penalty' : 'Amount due'}</p><p style="font-size:32px;line-height:42px;font-weight:700">${money(total)}</p><p>${account.autopay ? 'Will be taken from your account on' : 'Please pay by'} <b>${dates.plain(bill.dueAt)}</b></p></div></div>
<table style="margin-top:22px"><tbody><tr><th>Account number</th><th>Bill date</th><th>Period</th>${account.meter ? '<th>Meter</th>' : ''}${bill.kind === 'fine' || bill.kind === 'tax' ? '' : '<th>Next bill</th>'}</tr><tr><td><b>${esc(account.number)}</b></td><td>${dates.plain(bill.issuedAt)}</td><td>${dates.plain(bill.from)} to ${dates.plain(bill.to)}</td>${account.meter ? `<td>${esc(account.meter)}</td>` : ''}${bill.kind === 'fine' || bill.kind === 'tax' ? '' : `<td>${dates.plain(nextBillAt)}</td>`}</tr></tbody></table>
<div class="cols"><div><h2>${subjectOf(bill.kind)} charges</h2>${row('Balance of the last bill', money(bill.before?.total ?? 0))}${row('Payments received', money(-(bill.before?.paid ?? 0)))}${row('Brought forward', money(arrears(bill)), 's')}${sections(
    bill.lines,
    currency
  )
    .map(
      ({ name, lines, total: own }) =>
        lines
          .map(({ label, detail, amount }) =>
            row(`${esc(label)}${detail ? `<small>${esc(detail)}</small>` : ''}`, money(amount))
          )
          .join('') + (lines.length > 1 ? row(esc(name), money(own), 's') : '')
    )
    .join(
      ''
    )}${row('Charges of this bill', money(bill.local?.amount ?? 0), 's')}${row('<b style="font-size:16px">Total due</b>', `<b style="font-size:16px">${money(total)}</b>`)}</div>
<div>${
    usage && bill.history.length
      ? `<h2>What you used</h2><table><tbody><tr><th>Previous reading</th><th>This reading</th><th>Used in ${daysOf(bill)} days</th></tr><tr><td>${usage.previous.toFixed(1)}</td><td>${usage.current.toFixed(1)}</td><td><b>${usage.quantity.toFixed(1)} ${usage.unit}</b></td></tr></tbody></table><p style="margin:12px 0 4px">${usage.unit} per period</p>${chart(sheet)}`
      : ''
  }<h2>How to pay</h2><p>Online at <b>${esc(provider.portal)}</b>, from your bank with the account number as reference, or by phone on <b>${esc(provider.phone)}</b>. If you cannot pay on time, talk to us before the due date: we can spread the amount.</p>${
    bill.currency === 'USD'
      ? ''
      : `<p style="margin-top:10px;color:#555">Paid with a card or account in US dollars, this bill is charged as $${(bill.amountCents / 100).toFixed(2)} (${bill.currency} ${bill.perUsd.toFixed(2)} per dollar).</p>`
  }</div></div></div>
<div class="stub"><div><b>${esc(provider.name)}</b><br/>Account ${esc(account.number)}<br/><br/>${scanLine(bill)}<br/>${barcode(bill.id, 260, 26)}</div><div style="text-align:right">Please pay by ${dates.plain(bill.dueAt)}<br/><b style="font-size:24px;line-height:34px">${money(total)}</b></div></div></div>`;
}
