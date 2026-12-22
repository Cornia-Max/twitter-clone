import { axis, arrears, barcode, dates, daysOf, dollars, esc, printedTotal, scanLine } from './paper';
import { sum } from '../engine/tariffs';
import type { Sheet } from './paper';
import type { Line } from '../engine/tariffs';

export const pgeMark = (width: number, plain = false): string =>
  `<svg width="${width}" height="${width * 1.15}" viewBox="0 0 60 69"><rect width="60" height="69" fill="#fff"/><rect x="2" y="2" width="56" height="65" fill="${plain ? '#222' : '#00a2de'}"/><path d="M44.7 3.5L29 57.500L32 67H44.7z" fill="#fff"/><g font-family="Arial Narrow, Arial, sans-serif" font-weight="700" font-size="34" fill="#fff"><text x="3" y="67" textLength="26.5" lengthAdjust="spacingAndGlyphs">PG</text><text x="45.5" y="67" textLength="12.5" lengthAdjust="spacingAndGlyphs">E</text></g><text x="30" y="67" font-family="Arial Narrow, Arial, sans-serif" font-weight="700" font-size="28.5" textLength="14.5" lengthAdjust="spacingAndGlyphs" fill="${plain ? '#222' : '#fbb612'}">&amp;</text></svg>`;

const isGas = ({ section }: Line): boolean => section.startsWith('Gas');

/** Past periods in dollars at the average price of this one: the statement shows money, not energy. */
function history({ bill }: Sheet, electric: number, gas: number): string {
  const price = electric / Math.max(1, bill.usage?.quantity ?? 1);
  const gasPrice = gas / Math.max(1, bill.gas?.quantity ?? 1);
  const bars = bill.history.map(({ quantity }, i) => ({
    electric: quantity * price,
    gas: (bill.gas?.history[i]?.quantity ?? 0) * gasPrice
  }));
  const { ticks, top } = axis(Math.max(1, ...bars.map((one) => one.electric + one.gas)), 4);
  const [x0, y0, height, width] = [70, 104, 92, 320];
  const y = (value: number): number => (value / top) * height;
  const step = width / bars.length;
  return `<svg width="396" height="146" viewBox="0 0 396 146" font-size="11"><path d="M${x0} 12H${x0 + width}V${y0}H${x0}Z" fill="none" stroke="#888"/>
${ticks.map((tick) => `<text x="${x0 - 10}" y="${y0 - y(tick) + 4}" text-anchor="end">$${tick}</text><path d="M${x0 - 6} ${y0 - y(tick)}h6" stroke="#888"/>`).join('')}
${bars.map((bar, i) => `<rect x="${x0 + step * (i + 0.3)}" y="${y0 - y(bar.electric + bar.gas)}" width="${step * 0.42}" height="${y(bar.electric)}" fill="#231f20"/><rect x="${x0 + step * (i + 0.3)}" y="${y0 - y(bar.gas)}" width="${step * 0.42}" height="${y(bar.gas)}" fill="#d1d3d4" stroke="#888" stroke-width=".6"/>`).join('')}
<rect x="170" y="125" width="11" height="11" fill="#231f20"/><text x="198" y="135">Electric</text><rect x="264" y="125" width="11" height="11" fill="#d1d3d4" stroke="#888"/><text x="287" y="135">Gas</text></svg>`;
}

function comparison(values: number[], label: string, dark: boolean): string {
  const most = Math.max(...values, 0.01);
  return `<svg width="124" height="62" viewBox="0 0 124 62" font-size="8.5" text-anchor="middle">${values
    .map((value, i) => {
      const height = (value / most) * 26;
      return `<rect x="${23 + i * 31}" y="${42 - height}" width="15" height="${height}" fill="${dark ? '#231f20' : '#d1d3d4'}" stroke="${dark ? 'none' : '#888'}"/><text x="${30 + i * 31}" y="${39 - height}">${value.toFixed(2)}</text>`;
    })
    .join('')}<path d="M0 42H124" stroke="#888"/><text x="60" y="57" font-size="10">${label}</text></svg>`;
}

const band = ({ bill, account }: Sheet): string =>
  `<div class="band">${pgeMark(58)}<div style="flex:1;padding-left:12px"><b style="font-size:26px;line-height:30px">ENERGY STATEMENT</b><br/><span style="font-size:15px;color:#555">www.pge.com/MyEnergy</span></div><div style="text-align:right;font-size:15.5px;line-height:22px">Account No: ${esc(account.number)}<br/>Statement Date: ${dates.slashed(bill.issuedAt)}<br/><b>Due Date: ${dates.slashed(bill.dueAt)}</b></div></div>`;

/** Every day of the period, shaped by the evenings and weekends of the meter, in the framed box of the statement. */
function daily(
  { bill }: Sheet,
  name: string,
  quantity: number,
  unit: string,
  peak?: Line,
  offPeak?: Line
): string {
  const days = daysOf(bill);
  const weight = Array.from({ length: days }, (_, i) => {
    const weekend = [0, 6].includes(new Date(bill.from + i * 86_400_000).getUTCDay());
    return 1 + (weekend ? 0.16 : 0) + 0.13 * Math.sin(i * 2.7 + (bill.from % 7)) + 0.08 * Math.cos(i * 1.1);
  });
  const all = weight.reduce((a, b) => a + b, 0);
  const use = weight.map((w) => (w / all) * quantity);
  const { ticks, top } = axis(Math.max(...use), 5);
  const step = 384 / days;
  const y = (value: number): number => 122 - (value / top) * 100;
  const kwhOf = (line?: Line): number => Number.parseFloat(line?.detail ?? '') || 0;
  const both = kwhOf(peak) + kwhOf(offPeak);
  const share = both ? kwhOf(peak) / both : 1;
  const average = quantity / days;
  const chart = `<svg width="440" height="146" viewBox="0 0 440 146" font-size="10.5"><text x="42" y="10" text-anchor="middle">${unit}</text><rect x="128" y="1" width="302" height="17" fill="none" stroke="#888"/><path d="M236 10h28" stroke="#666" stroke-dasharray="4 2"/><text x="268" y="14">= Average Daily Usage ${average.toFixed(2)}</text>${ticks
    .map((tick) => `<text x="38" y="${y(tick) + 4}" text-anchor="end">${tick}</text>`)
    .join('')}<path d="M44 22V122H434" fill="none" stroke="#888"/>${use
    .map((amount, i) => {
      const x = 47 + i * step;
      const dark = i % 2 ? share * 0.9 : Math.min(1, share * 1.1);
      const label =
        i % 3 === 0
          ? `<text x="${x + step * 0.3}" y="137" text-anchor="middle" font-size="9.5">${dates.slashed(bill.from + i * 86_400_000).slice(0, 5)}</text>`
          : '';
      return `<rect x="${x}" y="${y(amount)}" width="${step * 0.6}" height="${122 - y(amount)}" fill="#fff" stroke="#999" stroke-width=".6"/><rect x="${x}" y="${y(amount)}" width="${step * 0.6}" height="${(122 - y(amount)) * (both ? dark : 1)}" fill="#231f20"/>${label}`;
    })
    .join('')}<path d="M44 ${y(average)}H434" stroke="#666" stroke-dasharray="4 2"/></svg>`;
  const legend = (line: Line | undefined, mark: string, part: number, fill: string): string =>
    `<p style="display:grid;grid-template-columns:18px 1fr 60px 104px"><span style="width:10px;height:12px;border:1px solid #777;background:${fill}"></span><b>${esc(line?.label ?? '')}<sup>${mark}</sup></b><span style="text-align:right">${(part * 100).toFixed(2)}%</span><span style="text-align:right">${dollars(line?.amount ?? 0, 'USD')}</span></p>`;
  return `<div class="use"><div class="grey" style="margin:0">${name} Usage This Period: ${quantity.toFixed(6)} ${unit === 'Therms' ? 'Therms' : unit}, ${days} billing days</div><div style="display:flex;gap:14px;padding:4px 10px 8px 4px;min-height:170px">${chart}${
    peak && offPeak
      ? `<div style="flex:1;font-size:12px;line-height:18px"><p style="display:grid;grid-template-columns:18px 1fr 60px 104px;font-weight:700"><span></span><span></span><span style="text-align:right">Usage</span><span style="text-align:right;white-space:nowrap">Energy Charges</span></p>${legend(peak, '1', share, '#231f20')}${legend(offPeak, '2', 1 - share, '#fff')}<p style="border-top:1.5px solid #222;margin-top:4px;padding-top:4px;font-size:11px;line-height:14px"><sup>1</sup><b>Peak:</b> 4:00pm-9:00pm, Every Day;<br/><sup>2</sup><b>Off Peak:</b> All Other Hours</p></div>`
      : ''
  }</div></div><p style="position:absolute;left:100px;bottom:20px;font-size:12px"><i>Visit</i> <b>www.pge.com/MyEnergy</b> <i>for a detailed bill comparison.</i></p>`;
}

/** The Energy Statement of Pacific Gas and Electric. */
export function pgeBill(sheet: Sheet): string {
  const { bill, account, customer, address, city, provider } = sheet;
  const money = (amount: number): string => dollars(amount, 'USD');
  const gasLines = bill.lines.filter(isGas);
  const electricLines = bill.lines.filter((line) => !isGas(line));
  const [electric, gas] = [sum(electricLines, 'USD'), sum(gasLines, 'USD')];
  const total = printedTotal(bill);
  const pages = 2 + (gasLines.length ? 1 : 0);
  const days = daysOf(bill);
  const row = (label: string, amount: string): string =>
    `<p class="r"><span>${label}</span><span>${amount}</span></p>`;
  const perDay = (list: typeof bill.history, at: number): number => (list.at(at)?.quantity ?? 0) / 30.4;
  const trio = (list: typeof bill.history, now: number): number[] => [
    perDay(list, 0),
    perDay(list, -2),
    now / days
  ];
  const detail = (
    title: string,
    lines: Line[],
    charges: number,
    info: [string, string][],
    rate: string,
    usage: string
  ): string =>
    `<div class="two" style="margin-top:22px"><div><div class="grey head">Details of ${title} Charges</div><p style="font-size:17px;line-height:22px">${dates.slashed(bill.from)}\u2013${dates.slashed(bill.to)} <span style="font-size:12.5px">(${days} billing days)</span></p><p style="line-height:17px;font-size:12.5px">Service For: ${esc(address)}<br/>Service Agreement ID: ${account.number.replace(/\D/g, '').slice(0, 10)}<br/>Rate Schedule: ${esc(rate)}</p><div class="grey" style="margin:6px 0 8px;height:28px;line-height:28px;font-size:13px">${dates.slashed(bill.from)}\u2013${dates.slashed(bill.to)}</div>${lines
      .map(
        (line) =>
          `<p class="d"><span>${esc(line.label)}</span><span>${esc(line.detail ?? '')}</span><span>${line.amount < 0 ? `-${money(-line.amount)}` : money(line.amount)}</span></p>`
      )
      .join(
        ''
      )}<p class="r" style="border-top:1.5px solid #222;margin-top:5px;padding:3px 2px;font-weight:700;font-size:17px;line-height:22px"><span>Total ${title} Charges</span><span>${money(charges)}</span></p></div>
<div class="info"><b>Service Information</b>${info.map(([label, value]) => row(label, esc(value))).join('')}</div></div>${usage}`;
  return `<div class="pg"><style>
.pg{width:850px;background:#fff;color:#1a1a1a;font:13px/16px Arial,Helvetica,sans-serif}.pg *{box-sizing:border-box}.pg p,.pg h2,.pg h3{margin:0}.pg .page{height:1100px;position:relative;overflow:hidden;border-bottom:14px solid #e6e6e6}.pg .page:last-child{border:0}
.pg .band{height:100px;background:linear-gradient(90deg,#bfe9fb,#dff3fc 45%,#eaf7fd);display:flex;align-items:center;padding:0 36px}.pg .in{padding:0 28px 0 28px}
.pg .cols{display:grid;grid-template-columns:276px 1fr;column-gap:16px;margin-top:12px}.pg h2{font-weight:700;font-size:17.5px;line-height:23px;margin:0 6px 4px}.pg h3{font-size:13px;margin:12px 0 5px}
.pg .grey{background:#d0d0d0;font-weight:700;font-size:14.5px;height:23px;line-height:23px;padding:0 6px;margin:20px 0 6px}.pg .grey+p{padding:0 6px}
.pg .r{display:flex;justify-content:space-between;gap:12px;padding:0 6px;line-height:19px}.pg .d{display:grid;grid-template-columns:172px 1fr 84px;line-height:18px;padding:0 2px;font-size:12.5px}.pg .d span:last-child{text-align:right}
.pg .two{display:grid;grid-template-columns:495px 1fr;height:660px}.pg .two .grey+p{padding:0 2px}.pg .info{border-left:1px solid #bbb;padding:2px 2px 0 16px;margin-left:8px;font-size:12.5px}.pg .info .r{padding:0;line-height:17px}.pg .head{margin:0 0 4px;height:26px;line-height:26px;font-size:16.5px}.pg .use{position:absolute;left:28px;right:28px;bottom:52px;border:1px solid #888}.pg .box{border:1px solid #222;height:38px;display:flex;align-items:center;justify-content:space-between;padding:0 5px;font-weight:700;font-size:17px;margin-top:8px}
.pg .foot{position:absolute;right:30px;bottom:14px;font-size:12px}</style>
<div class="page">${band(sheet)}<div class="in"><div class="cols"><div><h2>Service For:</h2><p style="font-size:15.5px;line-height:19.5px;padding:0 6px">${esc(customer)}<br/>${esc(address)}<br/>${esc(city)}</p>
<div class="grey">Questions about your bill?</div><p>Monday-Friday 7 a.m.-9 p.m.<br/>Saturday 8 a.m.-6 p.m.<br/>Phone: ${esc(provider.phone)}<br/>www.pge.com/MyEnergy</p><div class="grey">Ways To Pay</div><p>www.pge.com/waystopay</p><div class="grey">Your Enrolled Programs</div><p>${account.autopay ? 'Recurring payments, Paperless Billing' : 'Paperless Billing'}</p></div>
<div><h2 style="margin-left:4px">Your Account Summary</h2>${row('Amount Due on Previous Statement', money(bill.before?.total ?? 0))}${row('Payment(s) Received Since Last Statement', money(-(bill.before?.paid ?? 0)))}<p style="border-top:1px solid #222;margin:3px 0"></p>${row('Previous Unpaid Balance', money(arrears(bill)))}${row('Current Electric Charges', money(electric))}${gasLines.length ? row('Current Gas Charges', money(gas)) : ''}
<div class="box"><span>Total Amount Due <span style="font-size:14px">by ${dates.slashed(bill.dueAt)}</span></span><span style="font-size:20px">${money(total)}</span></div>
<div style="border:1px solid #888;margin-top:92px"><div class="grey" style="margin:0;display:flex;justify-content:space-between"><span>Monthly Billing History</span><span style="font-weight:400;font-size:11px">Daily Usage Comparison</span></div><div style="display:flex">${bill.history.length ? history(sheet, electric, gas) : ''}<div style="font-size:10px;line-height:11px;width:120px;flex:none;overflow:hidden;padding-top:5px"><div style="display:grid;grid-template-columns:repeat(3,1fr);text-align:center"><span>1 Year Ago</span><span>Last Period</span><span>Current Period</span></div>${comparison(trio(bill.history, bill.usage?.quantity ?? 0), 'Electric kWh / Day', true)}${bill.gas ? comparison(trio(bill.gas.history, bill.gas.quantity), 'Gas Therms / Day', false) : ''}</div></div><p style="text-align:center;font-size:10.5px;padding-bottom:5px"><i>Visit</i> <b>www.pge.com/MyEnergy</b> <i>for a detailed bill comparison</i></p></div></div></div>
<h2 style="margin:20px 6px 4px;font-size:15px">Important Messages</h2><p style="padding:0 6px">${arrears(bill) ? `Your account is past due by ${money(arrears(bill))}. If you cannot pay it now, a payment arrangement gives you more time and keeps your service on. Sign in at www.pge.com/MyEnergy.` : 'Your electric rate changes with the time of day. Energy costs more from 4 to 9 p.m. every day. Shifting what you can to other hours lowers your bill.'}${(bill.usage?.servers ?? 0) > 60 ? ` About ${Math.round(bill.usage?.servers ?? 0)} kWh of this period were used around the clock. If you run equipment day and night, compare rate plans at www.pge.com/rates.` : ''}</p></div>
<div style="position:absolute;top:812px;left:28px;right:28px;border-top:1px dashed #666;padding-top:5px"><p style="text-align:center;font-size:10.5px">Please return this portion with your payment. No staples or paper clips. Do not fold. Thank you.</p><p style="text-align:center;letter-spacing:1px;margin-top:4px">${scanLine(bill)}</p>
<div style="display:flex;gap:26px;margin-top:10px">${pgeMark(46, true)}<div style="flex:1;border:1px solid #222;display:grid;grid-template-columns:1fr 1fr 1fr 1.5fr;text-align:center;padding:8px 4px;line-height:21px"><span>Account Number:<br/><b>${esc(account.number)}</b></span><span>Due Date:<br/><b>${dates.slashed(bill.dueAt)}</b></span><span>Total Amount Due:<br/><b>${money(total)}</b></span><span>Amount Enclosed:<br/>$ <svg width="150" height="18" viewBox="0 0 150 18" fill="none" stroke="#222">${[0, 1, 2, 3, 4, 5.6, 6.6].map((n) => `<rect x="${n * 19 + 1}" y="1" width="16" height="16"/>`).join('')}<circle cx="100" cy="15" r="1.2" fill="#222"/></svg></span></div></div>
<div style="display:flex;justify-content:space-between;margin-top:26px;padding:0 40px 0 72px;line-height:18px"><p>${esc(customer)}<br/>${esc(address)}<br/>${esc(city)}</p><p>PG&amp;E<br/>BOX 997300<br/>SACRAMENTO, CA 95899-7300</p></div><div style="margin:14px 0 0 72px">${barcode(bill.id, 260, 18)}</div></div><p class="foot">Page 1 of ${pages}</p></div>
<div class="page">${band(sheet)}<div class="in">${detail(
    'Electric',
    electricLines,
    electric,
    [
      ['Meter #', account.meter ?? ''],
      ['Total Usage', `${(bill.usage?.quantity ?? 0).toFixed(6)} kWh`],
      ['Current reading', String(Math.round(bill.usage?.current ?? 0))],
      ['Prior reading', String(Math.round(bill.usage?.previous ?? 0))],
      ['Baseline Territory', 'T'],
      ['Heat Source', 'B - Not Electric'],
      ['Rotating Outage Block', '50']
    ],
    'Time-of-Use (Peak Pricing 4 - 9 p.m. Every Day)',
    daily(
      sheet,
      'Electric',
      bill.usage?.quantity ?? 0,
      'kWh',
      electricLines.find(({ label }) => label === 'Peak'),
      electricLines.find(({ label }) => label === 'Off Peak')
    )
  )}</div><p class="foot">Page 2 of ${pages}</p></div>
${
  bill.gas
    ? `<div class="page">${band(sheet)}<div class="in">${detail(
        'Gas',
        gasLines,
        gas,
        [
          ['Meter #', `5${(account.meter ?? '').slice(1)}`],
          ['Total Usage', `${bill.gas.quantity.toFixed(6)} Therms`],
          ['Baseline Territory', 'T'],
          ['Serial', 'J']
        ],
        'G1 T Residential Service',
        daily(sheet, 'Gas', bill.gas.quantity, 'Therms')
      )}</div><p class="foot">Page 3 of ${pages}</p></div>`
    : ''
}</div>`;
}
