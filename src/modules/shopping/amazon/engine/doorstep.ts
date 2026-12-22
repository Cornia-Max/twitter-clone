import { clamp, rng } from '@/kernel/rng';
import { localDate } from '../../shared/zone';
import { productById } from './products';
import type { Order, Parcel } from './types';

const SMILE =
  '<path d="M-26 0c14 11 38 11 50-1" fill="none" stroke="#23303d" stroke-width="4.5" stroke-linecap="round"/><path d="M17-7l9 4-5 9" fill="none" stroke="#23303d" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>';

/** One cardboard box seen from above the front, with tape and the printed smile. */
function box(x: number, y: number, w: number, h: number, tilt: number): string {
  const depth = h * 0.42;
  return `<g transform="translate(${x} ${y}) rotate(${tilt})">
<ellipse cx="${w * 0.54}" cy="${h + 4}" rx="${w * 0.66}" ry="${13 + h * 0.04}" fill="#000" opacity=".34" filter="url(#soft)"/>
<path d="M0 0L${w * 0.16} ${-depth}H${w * 1.12}L${w} 0Z" fill="#d6a873"/>
<path d="M${w} 0L${w * 1.12} ${-depth}V${h - depth * 0.9}L${w} ${h}Z" fill="#8e6539"/>
<path d="M0 0H${w}V${h}H0Z" fill="url(#card)"/>
<path d="M${w * 0.44} 0L${w * 0.56} ${-depth}H${w * 0.66}L${w * 0.56} 0V${h * 0.26}H${w * 0.44}Z" fill="#3a566b" opacity=".82"/>
<g transform="translate(${w * 0.25} ${h * 0.68}) scale(${clamp(w / 190, 0.5, 1.5)})">${SMILE}</g>
<path d="M${w * 0.66} ${h * 0.44}h${w * 0.26}v${h * 0.36}h${-w * 0.26}z" fill="#f4f1ea"/><path d="M${w * 0.69} ${h * 0.51}h${w * 0.2}M${w * 0.69} ${h * 0.58}h${w * 0.14}M${w * 0.69} ${h * 0.7}h${w * 0.2}" stroke="#444" stroke-width="2.4"/>
</g>`;
}

/** The picture the driver takes: the parcel where it was left. Drawn, but as untidy as the real ones. */
export function deliveryPhoto(order: Order, parcel: Parcel): string {
  const r = rng(`photo:${parcel.id}`);
  const night = parcel.deliveredAt ? Math.abs(localDate(parcel.deliveredAt).hour - 12.5) > 6 : false;
  const kg = parcel.lines.reduce(
    (sum, i) => sum + (productById(order.lines[i].productId)?.kg ?? 1) * order.lines[i].quantity,
    0
  );
  const pallet = parcel.speed === 'freight';
  const door = r.pick(['#7a2a26', '#27465c', '#2f4f3a', '#e8e4da', '#3b3632', '#5a3d28']);
  const wall = r.pick(['#b7a893', '#9a5a48', '#c9c5bb', '#8c98a0']);
  const width = pallet ? 330 : clamp(95 + Math.cbrt(kg) * 58, 100, 300);
  const height = width * (pallet ? 0.86 : r.float(0.42, 0.7));
  const tilt = pallet ? 0 : r.float(-5, 5);
  const x = pallet ? 130 : r.float(150, 420 - width * 0.6);
  const ground = 408;
  const siding = Array.from(
    { length: 12 },
    (_, i) => `<path d="M0 ${i * 30}H600" stroke="#000" opacity=".13" stroke-width="2"/>`
  ).join('');
  const boards = Array.from(
    { length: 7 },
    (_, i) =>
      `<path d="M${-260 + i * 160} 450L${60 + i * 80} 330" stroke="#000" opacity=".2" stroke-width="3"/>`
  ).join('');
  const load = pallet
    ? `<path d="M${x - 14} ${ground - 14}h${width + 40}v10h${-(width + 40)}zM${x - 4} ${ground - 4}h26v12h-26zM${x + width / 2} ${ground - 4}h26v12h-26zM${x + width - 6} ${ground - 4}h26v12h-26z" fill="#a98757"/>${box(x, ground - height - 14, width, height, 0)}<path d="M${x} ${ground - height - 14}h${width}v${height}h${-width}z" fill="#fff" opacity=".16"/>`
    : `${parcel.lines.length > 1 ? box(x + width * 0.7, ground - height * 0.62 - 26, width * 0.62, height * 0.62, -tilt) : ''}${box(x, ground - height, width, height, tilt)}`;
  const scene = pallet
    ? `<path d="M0 0H600V330H0Z" fill="${wall}"/>${siding}<path d="M60 40H540V330H60Z" fill="#dcdad4"/>${[95, 150, 205, 260].map((y) => `<path d="M60 ${y}H540" stroke="#a9a69e" stroke-width="4"/>`).join('')}`
    : `<path d="M0 0H600V330H0Z" fill="${wall}"/>${siding}<path d="M196 0H452V330H196Z" fill="#efece4"/><path d="M212 0H436V322H212Z" fill="${door}"/><path d="M238 20h70v96h-70zM340 20h70v96h-70zM238 146h70v136h-70zM340 146h70v136h-70z" fill="#000" opacity=".16"/><circle cx="420" cy="136" r="9" fill="#c8a24a"/><path d="M212 322H436V334H212Z" fill="#8d8577"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 450"><defs>
<linearGradient id="card" x2="1" y2="1"><stop stop-color="#c79a63"/><stop offset="1" stop-color="#ad7f49"/></linearGradient>
<linearGradient id="floor" x2="0" y2="1"><stop stop-color="#6d655c"/><stop offset="1" stop-color="#a0978b"/></linearGradient>
<radialGradient id="light" cx=".5" cy=".72" r=".75"><stop stop-color="#fff2d0" stop-opacity="${night ? 0.42 : 0.1}"/><stop offset=".55" stop-color="#0b1020" stop-opacity="${night ? 0.42 : 0}"/><stop offset="1" stop-color="#050812" stop-opacity="${night ? 0.86 : 0.34}"/></radialGradient>
<filter id="soft"><feGaussianBlur stdDeviation="7"/></filter>
<filter id="grain" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="${r.int(1, 90)}"/><feColorMatrix values="0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 .32 0"/></filter></defs>
<g transform="rotate(${r.float(-2.4, 2.4).toFixed(2)} 300 225) scale(1.06) translate(-17 -12)">${scene}<path d="M-20 330H620V470H-20Z" fill="url(#floor)"/>${boards}
${pallet ? '' : `<path d="M205 352H446L478 404H172Z" fill="#4b4339"/><path d="M214 357H438L462 398H190Z" fill="none" stroke="#8d7f6a" stroke-width="3"/>`}${load}</g>
<rect width="600" height="450" fill="url(#light)"/><rect width="600" height="450" filter="url(#grain)" opacity=".5"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
