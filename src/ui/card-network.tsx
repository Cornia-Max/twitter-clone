import { ICON_PATHS } from './brand-icons';
import type { PaymentCard } from '@/contracts/money';

export type CardNetwork = PaymentCard['network'];

/** Recognised from the first digits, so the mark appears while typing. */
export function networkOf(digits: string): CardNetwork | null {
  if (/^4/.test(digits)) return 'visa';
  if (/^(5[1-5]|2(2[2-9]|[3-6]|7[01]|720))/.test(digits)) return 'mastercard';
  if (/^3[47]/.test(digits)) return 'amex';
  return null;
}

export const NETWORK_NAME: Record<CardNetwork, string> = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  amex: 'American Express'
};

/** The little card with the network's mark that checkouts put in the number field. */
export function CardNetworkIcon({
  network,
  width = 32,
  className
}: {
  network: CardNetwork | null;
  width?: number;
  className?: string;
}): React.JSX.Element {
  return (
    <svg
      viewBox='0 0 38 24'
      width={width}
      height={(width * 24) / 38}
      role='img'
      aria-label={network ? NETWORK_NAME[network] : 'Card'}
      className={className}
      style={{ flexShrink: 0 }}
    >
      <rect
        x={0.5}
        y={0.5}
        width={37}
        height={23}
        rx={3}
        fill={network === 'amex' ? '#1f72cd' : network ? '#ffffff' : 'none'}
        stroke={network === 'amex' ? '#1f72cd' : network ? '#d9dee3' : 'currentColor'}
        opacity={network ? 1 : 0.45}
      />
      {network === 'visa' && (
        <path d={ICON_PATHS.visa} fill='#1a1f71' transform='translate(5.5 -1.5) scale(1.125)' />
      )}
      {network === 'mastercard' && (
        <>
          <circle cx={15.2} cy={12} r={6.6} fill='#eb001b' />
          <circle cx={22.8} cy={12} r={6.6} fill='#f79e1b' />
          <path d='M19 6.6a6.6 6.6 0 0 1 0 10.8 6.6 6.6 0 0 1 0-10.8z' fill='#ff5f00' />
        </>
      )}
      {network === 'amex' && (
        <text
          x={19}
          y={15.6}
          textAnchor='middle'
          textLength={29}
          lengthAdjust='spacingAndGlyphs'
          fontFamily='Arial, Helvetica, sans-serif'
          fontWeight={800}
          fontSize={9.5}
          fill='#ffffff'
        >
          AMEX
        </text>
      )}
      {!network && <path d='M1 7h36M5 17h8' stroke='currentColor' strokeWidth={2.4} opacity={0.45} />}
    </svg>
  );
}
