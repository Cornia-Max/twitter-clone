import { axis, arrears, dates, daysOf, dollars, esc, monthOf, printedTotal, sections } from './paper';
import type { Sheet } from './paper';

const COLOURS = { JPS: '#f3c313', IPP: '#3fa9f5', FUEL: '#000', 'Taxes \u2013 GCT': '#979797' };

export const jpsMark = (width: number): string =>
  `<svg width="${width}" height="${width * 0.4}" viewBox="0 0 145 58"><g font-family="Arial Black, Arial, sans-serif" font-weight="900" font-style="italic" font-size="60" letter-spacing="-2" stroke-linejoin="round"><text x="3" y="51" textLength="138" lengthAdjust="spacingAndGlyphs" fill="#0a4da2" stroke="#0a4da2" stroke-width="7">JPS</text><text x="3" y="51" textLength="138" lengthAdjust="spacingAndGlyphs" fill="#fee300">JPS</text></g></svg>`;

const SEAL = `<svg width="42" height="42" viewBox="0 0 42 42" fill="none" stroke="#333"><circle cx="21" cy="21" r="20"/><circle cx="21" cy="21" r="14" stroke-width=".6"/><path d="M17 30c-1-5 0-9 4-10 4 1 5 5 4 10z" fill="#222"/><path d="M21 20c-1-4-4-6-7-6m7 6c0-5 0-7-1-9m1 9c1-4 4-6 7-6" stroke-width="1.6"/><text font-size="4.6" font-family="Arial" fill="#333" stroke="none"><textPath href="#r">STAMP DUTY PAID JAMAICA</textPath></text><path id="r" d="M5 22a16 16 0 0 1 32 0" stroke="none"/></svg>`;

function chart({ bill }: Sheet): string {
  const { ticks, top } = axis(Math.max(...bill.history.map(({ quantity }) => quantity)) * 1.02, 2);
  const [x0, y0, height, step] = [74, 178, 158, 27.5];
  const y = (kwh: number): number => y0 - (kwh / top) * height;
  const last = bill.history.length - 1;
  return `<svg width="450" height="250" viewBox="0 0 450 250" font-size="13">
<rect x="2" y="62" width="32" height="62" fill="#000"/><text transform="translate(23 93) rotate(-90)" text-anchor="middle" fill="#fff" font-size="16">kWh</text>
<path d="M${x0 - 4} 14V${y0}H440" fill="none" stroke="#c9c9c9" stroke-width="1.5"/>
${ticks.map((kwh) => `<text x="${x0 - 9}" y="${y(kwh) + 5}" text-anchor="end">${kwh}</text>${kwh ? `<path d="M${x0 - 4} ${y(kwh)}H440" stroke="#ddd"/>` : ''}`).join('')}
${bill.history
  .map(({ to, quantity }, i) => {
    const x = x0 + i * step;
    const { month, year } = monthOf(to);
    return `<rect x="${x}" y="${y(quantity)}" width="17" height="${y0 - y(quantity)}" fill="${i === last ? '#f3c313' : '#000'}"/><text transform="translate(${x + 13} ${y0 + 8}) rotate(-90)" text-anchor="end">${i === last ? 'CURRENT' : `${month.toUpperCase()}-${year}`}</text>`;
  })
  .join('')}</svg>`;
}

function pie({ bill }: Sheet): string {
  const amount = (test: RegExp): number =>
    bill.lines.filter(({ label }) => test.test(label)).reduce((total, line) => total + line.amount, 0);
  const parts = {
    JPS: amount(/^(Energy|Customer|FX|Late|Reconnection)/),
    IPP: amount(/^IPP/),
    FUEL: amount(/^Fuel/),
    'Taxes \u2013 GCT': amount(/^GCT/)
  };
  const total = Object.values(parts).reduce((a, b) => a + b, 0) || 1;
  let angle = -Math.PI * 0.27;
  const slices = Object.entries(parts).map(([name, value]) => {
    const from = angle;
    angle += (value / total) * 2 * Math.PI;
    const point = (at: number): string => `${100 + 90 * Math.cos(at)} ${100 + 90 * Math.sin(at)}`;
    return `<path d="M100 100L${point(from)}A90 90 0 ${angle - from > Math.PI ? 1 : 0} 1 ${point(angle)}Z" fill="${COLOURS[name as keyof typeof COLOURS]}" stroke="#fff" stroke-width="5"/>`;
  });
  return `<svg width="450" height="206" viewBox="0 0 450 206" font-size="17"><rect x="4" y="10" width="34" height="186" fill="#000"/><text transform="translate(27 103) rotate(-90)" text-anchor="middle" fill="#fff">Current Charges</text><g transform="translate(72 3)">${slices.join('')}</g>
${Object.entries(parts)
  .map(
    ([name, value], i) =>
      `<rect x="278" y="${26 + i * 45}" width="21" height="17" fill="${COLOURS[name as keyof typeof COLOURS]}"/><text x="307" y="${41 + i * 45}">${name} - ${Math.round((value / total) * 100)}%</text>`
  )
  .join('')}</svg>`;
}

const cap = (label: string, value: string, tone = ''): string =>
  `<div class="c"><b class="${tone}">${label}</b><span>${value}</span></div>`;

/** The light bill of Jamaica Public Service. */
export function jpsBill(sheet: Sheet): string {
  const { bill, account, customer, address } = sheet;
  const money = (amount: number): string => dollars(amount, 'JMD');
  const total = printedTotal(bill);
  const used = bill.usage;
  const groups = sections(bill.lines, 'JMD');
  const row = (label: string, amount: string, sum = '', tone = ''): string =>
    `<tr class="${tone}"><td>${label}</td><td>${amount}</td><td>${sum}</td></tr>`;
  let taxable = 0;
  const body = groups
    .map(({ name, lines, total: own }) => {
      if (name === 'TAXES')
        return (
          row('TOTAL TAXABLE CHARGES', '', money(taxable), 'l h') +
          lines.map(({ label, amount }) => row(esc(label), '', money(amount), 'l')).join('')
        );
      taxable += own;
      return (
        row(esc(name), '', '', 'h') +
        lines
          .map(({ label, detail, amount }) =>
            row(`${esc(label)}${detail ? ` (${esc(detail)})` : ''}`, money(amount))
          )
          .join('') +
        row(`Subtotal - ${esc(name)}`, '', money(own), 'g')
      );
    })
    .join('');
  return `<div class="jps"><style>
.jps{width:1290px;box-sizing:border-box;padding:46px 40px 60px;background:#fff;color:#111;font:18px/27px 'Nunito Sans',Avenir,'Avenir Next',Nunito,'Segoe UI',Arial,sans-serif;position:relative}
.jps *{box-sizing:border-box}.jps .top{display:grid;grid-template-columns:540px 300px 1fr;column-gap:10px}
.jps .pay{display:grid;grid-template-columns:146px 1fr;white-space:nowrap;background:#fee428;border-radius:12px;margin-top:18px;height:92px;align-items:center;font-size:20px;font-weight:600}
.jps .pay div:first-child{text-align:center;border-right:3px solid #111;height:78px;line-height:78px}.jps .pay div:last-child{padding-left:12px;line-height:34px}
.jps h3{font-size:19px;font-weight:600;margin:14px 0 8px;display:flex;align-items:center;gap:26px}.jps h3:after{content:'';height:3px;background:#d2d2d2;flex:1}
.jps .caps{display:flex}.jps .c{padding:0 5px;border-right:2px solid #d9d9d9;text-align:center;flex:auto}.jps .c:last-child{border:0}
.jps .c b{display:block;font-weight:600;background:#aedff4;border-radius:8px;height:50px;line-height:50px;padding:0 16px;font-size:18px;white-space:nowrap}
.jps .c span{display:block;height:46px;line-height:52px;font-size:19px;white-space:nowrap}.jps .c .y{background:#fee428}.jps .c .k{background:#000;color:#fff}
.jps .main{display:grid;grid-template-columns:470px 1fr;column-gap:24px;margin-top:8px}.jps h4{font-size:20px;font-weight:600;text-align:center;margin:22px 0 4px}
.jps table{border-collapse:collapse;width:100%;font-size:16.5px;border:2px solid #aaa}.jps td{height:29px;padding:0 6px;vertical-align:middle}
.jps td:nth-child(2),.jps td:nth-child(3){text-align:right;font-weight:600;border-left:2px dashed #b5b5b5;width:186px;white-space:nowrap}.jps td:nth-child(3){width:164px}
.jps .head td{background:#fee428;font-size:18.5px;font-weight:600;height:36px;border-left-style:none}.jps .g td{background:#d2d2d2;border-top:2px solid #aaa;border-bottom:2px solid #aaa;font-weight:600}
.jps .h td{font-weight:600}.jps .l td{border-bottom:2px solid #aaa}.jps .sum{float:right;margin-top:16px;background:#0478ab;color:#fff;border-radius:8px;font-size:24px;font-weight:600;padding:12px 34px}
.jps .fx{width:262px;white-space:nowrap}.jps .fx b{letter-spacing:-.03em}.jps .fx b{display:block;background:#000;color:#fff;border-radius:4px;text-align:center;font-weight:600;font-size:18px;line-height:27px}.jps .fx p{margin:3px 2px;display:flex;justify-content:space-between;gap:8px;font-size:16px}
.jps strong{font-weight:700}</style>
<div class="top"><div><div style="display:flex;gap:40px;align-items:center;margin-bottom:8px">${jpsMark(145)}<div style="font-size:20px;line-height:32px">Website: <strong>www.jpsco.com</strong><br/>GCT REG. NO: <strong>6947</strong></div></div>
ACCOUNT#: <strong>${esc(account.number)}</strong><br/>CUSTOMER NAME: <strong>${esc(customer)}</strong><br/>SERVICE ADDRESS: <strong>${esc(address)}</strong></div>
<div style="padding-top:72px">METER #: <strong>${esc(account.meter ?? '')}</strong><br/>MULTIPLIER: <strong>1</strong><br/>RATE: <strong>RT10</strong></div>
<div><div style="display:flex;gap:24px;font-weight:700;white-space:nowrap">${SEAL}<div style="flex:1">Invoice Date<br/>Invoice #</div><div style="text-align:right">${dates.dashed(bill.issuedAt)}<br/>${220_000_000 + (bill.issuedAt % 9_999_991)}</div></div>
<div class="pay"><div>PLEASE PAY</div><div>TOTAL: &#160;${money(total)}<br/>BY: &#160;${dates.dashed(bill.dueAt)}</div></div></div></div>
<h3>METER READING INFORMATION</h3>
<div class="caps">${cap(`BILLING PERIOD (${daysOf(bill)} Days)`, `${dates.dashed(bill.from)} - ${dates.dashed(bill.to)}`)}${cap('READING TYPE', 'Actual')}${cap('DATE READ', dates.dashed(bill.to))}${cap('PREVIOUS', (used?.previous ?? 0).toFixed(2))}${cap('CURRENT', (used?.current ?? 0).toFixed(2))}${cap('ENERGY USED (kWh)', (used?.quantity ?? 0).toFixed(2), 'y')}</div>
<div style="display:flex;gap:26px"><div style="flex:1"><h3>CHARGES</h3>
<div class="caps">${cap('LAST BILL', money(bill.before?.total ?? 0))}${cap('YOU PAID', money(bill.before?.paid ?? 0))}${cap('BALANCE B/F', money(arrears(bill)))}${cap('CURRENT CHARGES', money(bill.local?.amount ?? 0), 'y')}${cap('TOTAL CHARGES', money(total))}${cap('DEPOSIT', money(900), 'k')}</div></div>
<div class="fx" style="margin-top:20px"><b>EXCHANGE RATE DETAILS</b><p><strong>Base Exchange Rate</strong> 155.00</p><p><strong>Billing Exchange Rate</strong> ${bill.perUsd.toFixed(2)}</p></div></div>
<div class="main"><div>${bill.history.length ? `<h4>USAGE TREND CHART</h4>${chart(sheet)}` : ''}${pie(sheet)}</div>
<div><table><tbody><tr class="head"><td>HOW YOUR BILL IS CALCULATED</td><td></td><td>TOTAL</td></tr>${row('BALANCE BROUGHT FORWARD', '', money(arrears(bill)), 'l h')}${body}</tbody></table><div class="sum">Total: ${money(total)}</div></div></div></div>`;
}
