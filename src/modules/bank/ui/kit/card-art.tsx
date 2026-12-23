import cn from 'clsx';
import { hash } from '@/kernel/rng';
import { bankName } from '@/world/pay/total';
import { useMoney } from './hooks';
import { productOf } from '../../engine/accounts';
import type { PaymentCard } from '@/contracts/money';

const groups = (pan: string): string => pan.replace(/(\d{4})(?=\d)/g, '$1 ');

/** Every bank has a card of its own colour; the blue one is Chase's. */
const OTHER_BANKS: [string, string][] = [
  ['#0c4a3e', '#1f8a70'],
  ['#4a1d5c', '#8b45a8'],
  ['#6d1f1f', '#b5423a'],
  ['#70400f', '#c07a26'],
  ['#1e2430', '#4b566b']
];
const coloursOf = (institution = 'chase'): [string, string] | undefined =>
  institution === 'chase' || institution === 'mercury'
    ? undefined
    : OTHER_BANKS[hash(institution) % OTHER_BANKS.length];

function look(card: PaymentCard, colours?: [string, string]): string {
  if (colours) return `linear-gradient(125deg, ${colours[0]}, ${colours[1]})`;
  if (card.kind === 'virtual') return 'linear-gradient(125deg, #1f2937, #475569)';
  if (/business/i.test(card.label)) return 'linear-gradient(125deg, #15202b, #33475b)';
  return 'linear-gradient(115deg, #0a4b8f 0%, #0b63b8 45%, #1f86d6 100%)';
}

function Network({ network }: { network: PaymentCard['network'] }): React.JSX.Element {
  if (network === 'mastercard')
    return (
      <svg viewBox='0 0 40 24' className='h-[11cqw]' aria-label='Mastercard' role='img'>
        <circle cx='14' cy='12' r='11' fill='#eb001b' />
        <circle cx='26' cy='12' r='11' fill='#f79e1b' />
        <path d='M20 2.8a11 11 0 0 1 0 18.4 11 11 0 0 1 0-18.4Z' fill='#ff5f00' />
      </svg>
    );
  return (
    <span className='text-[7.4cqw] leading-none font-extrabold tracking-[-0.03em] italic'>
      {network === 'amex' ? 'AMEX' : 'VISA'}
    </span>
  );
}

/** A payment card as it lies in the hand. `reveal` prints the whole number, ready to be typed into a checkout. */
export function CardArt({
  card,
  reveal,
  className
}: {
  card: PaymentCard;
  reveal?: boolean;
  className?: string;
}): React.JSX.Element {
  const account = useMoney((s) => s.accounts[card.accountId]);
  const product = card.kind === 'credit' && account ? productOf(account) : undefined;
  const issuer =
    account?.institution === 'mercury'
      ? 'mercury'
      : account?.institution === 'chase'
        ? 'CHASE'
        : account && bankName(account.institution);
  return (
    <span
      className={cn(
        '@container block aspect-[1.586] w-full overflow-hidden rounded-[4.6%/7.2%] text-white shadow-md',
        className
      )}
    >
      <span
        className={cn(
          'relative flex size-full flex-col justify-between p-[6cqw]',
          card.frozen && 'grayscale-[0.7]'
        )}
        style={{ background: look(card, product?.colours ?? coloursOf(account?.institution)) }}
      >
        <span className='flex items-start justify-between'>
          <span className='text-[6.4cqw] leading-none font-bold tracking-wide'>{issuer}</span>
          <span className='max-w-[55cqw] text-right text-[4.1cqw] leading-tight opacity-90'>
            {product?.name ??
              (card.kind === 'virtual' ? card.label : card.kind === 'debit' ? 'Debit' : card.label)}
          </span>
        </span>
        <svg viewBox='0 0 44 34' className='w-[13cqw]' aria-hidden>
          <rect x='.5' y='.5' width='43' height='33' rx='6' fill='#e6cf95' stroke='#a98d4a' />
          <path
            d='M0 12h14v10H0M44 12H30v10h14M14 5v24h16V5zM14 17h16'
            fill='none'
            stroke='#a98d4a'
            strokeWidth='1.4'
          />
        </svg>
        <span>
          {reveal && (
            <span className='mb-[2.4cqw] block text-[6.9cqw] leading-none tracking-[0.06em] tabular-nums'>
              {groups(card.pan)}
            </span>
          )}
          <span className='flex items-end justify-between'>
            <span className='text-left text-[4.1cqw] leading-snug'>
              {reveal ? (
                <span className='tabular-nums'>
                  EXP {String(card.expMonth).padStart(2, '0')}/{String(card.expYear).slice(-2)}
                  <span className='ml-[4cqw]'>CVC {card.cvc}</span>
                </span>
              ) : (
                <span className='text-[5.4cqw] tracking-wider tabular-nums'>•••• {card.last4}</span>
              )}
              <span className='block uppercase opacity-90'>{card.holder}</span>
            </span>
            <Network network={card.network} />
          </span>
        </span>
      </span>
    </span>
  );
}
