import { CardNetworkIcon } from '@/ui/card-network';
import type { CardFacts } from '../../engine/types';

export function NetworkMark({
  brand,
  width = 24
}: {
  brand: CardFacts['brand'];
  width?: number;
}): React.JSX.Element {
  if (brand !== 'discover') return <CardNetworkIcon network={brand} width={width} />;
  return (
    <svg
      viewBox='0 0 38 24'
      width={width}
      height={(width * 24) / 38}
      role='img'
      aria-label='Discover'
      className='shrink-0'
    >
      <rect x={0.5} y={0.5} width={37} height={23} rx={3} fill='#fff' stroke='#d9dee3' />
      <path d='M37 13v7.5a2.5 2.5 0 0 1-2.5 2.5H13c10-1.5 18-5 24-10z' fill='#f47216' />
      <text x={3.5} y={12.5} fontSize={6.2} fontWeight={700} fill='#231f20' fontFamily='Arial, sans-serif'>
        DISC
      </text>
      <circle cx={20.3} cy={10.3} r={2.6} fill='#f47216' />
      <text x={23.2} y={12.5} fontSize={6.2} fontWeight={700} fill='#231f20' fontFamily='Arial, sans-serif'>
        VER
      </text>
    </svg>
  );
}

const WORDMARK =
  'M59.64 14.28h-8.06c.19 1.93 1.6 2.55 3.2 2.55 1.64 0 2.96-.37 4.05-.95v3.32a8.33 8.33 0 0 1-4.56 1.1c-4.01 0-6.83-2.5-6.83-7.48 0-4.19 2.39-7.52 6.3-7.52 3.92 0 5.96 3.28 5.96 7.5 0 .4-.04 1.26-.06 1.48zm-5.92-5.62c-1.03 0-2.17.73-2.17 2.58h4.25c0-1.85-1.07-2.58-2.08-2.58zM40.95 20.3c-1.44 0-2.32-.6-2.9-1.04l-.02 4.63-4.12.87V5.57h3.76l.08 1.02a4.7 4.7 0 0 1 3.23-1.29c2.9 0 5.62 2.6 5.62 7.4 0 5.23-2.7 7.6-5.65 7.6zM40 8.95c-.95 0-1.54.34-1.97.81l.02 6.12c.4.44.98.78 1.95.78 1.52 0 2.54-1.65 2.54-3.87 0-2.15-1.04-3.84-2.54-3.84zM28.24 5.57h4.13v14.44h-4.13V5.57zm0-4.7L32.37 0v3.36l-4.13.88V.88zm-4.32 9.35v9.79H19.8V5.57h3.7l.12 1.22c1-1.77 3.07-1.41 3.62-1.22v3.79c-.52-.17-2.29-.43-3.32.86zm-8.55 4.72c0 2.43 2.6 1.68 3.12 1.46v3.36c-.55.3-1.54.54-2.89.54a4.15 4.15 0 0 1-4.27-4.24l.01-13.17 4.02-.86v3.54h3.14V9.1h-3.13v5.85zm-4.91.7c0 2.97-2.31 4.66-5.73 4.66a11.2 11.2 0 0 1-4.46-.93v-3.93c1.38.75 3.1 1.31 4.46 1.31.92 0 1.53-.24 1.53-1C6.26 13.77 0 14.51 0 9.95 0 7.04 2.28 5.3 5.62 5.3c1.36 0 2.72.2 4.09.75v3.88a9.23 9.23 0 0 0-4.1-1.06c-.86 0-1.44.25-1.44.9 0 1.85 6.29.97 6.29 5.88z';

export const StripeWordmark = ({
  width = 60,
  color = '#533afd'
}: {
  width?: number;
  color?: string;
}): React.JSX.Element => (
  <svg
    viewBox='0 0 60 25'
    width={width}
    height={(width * 25) / 60}
    role='img'
    aria-label='Stripe'
    className='shrink-0'
  >
    <path d={WORDMARK} fill={color} />
  </svg>
);

/** The green pill of Link, Stripe's own wallet. */
export const LinkMark = ({ height = 20 }: { height?: number }): React.JSX.Element => (
  <svg
    viewBox='0 0 54 20'
    height={height}
    width={height * 2.7}
    role='img'
    aria-label='Link'
    className='shrink-0'
  >
    <circle cx={10} cy={10} r={10} fill='#011e0f' />
    <path
      d='M9.3 4.500h-3a8 8 0 0 0 3.3 5.5 8 8 0 0 0-3.3 5.500h3c.4-2 2-3.9 5.3-5.5-3.3-1.6-4.9-3.5-5.3-5.500z'
      fill='#00d66f'
    />
    <text
      x={23.5}
      y={15.2}
      fontSize={15.5}
      fontWeight={600}
      letterSpacing={-0.4}
      fill='#011e0f'
      fontFamily='Inter Variable, sans-serif'
    >
      Link
    </text>
  </svg>
);
