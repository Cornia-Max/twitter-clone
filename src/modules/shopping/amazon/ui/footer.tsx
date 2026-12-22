import { AmazonLogo } from './logos';
import { useShop } from './shop';

const COLUMNS: [string, [string, string][]][] = [
  [
    'Shop',
    [
      ['Today’s Deals', '/deals'],
      ['Best Sellers', '/best-sellers'],
      ['Gift Cards', '/gift-cards'],
      ['Same-Day', '/same-day']
    ]
  ],
  [
    'Make the most of it',
    [
      ['Prime', '/prime'],
      ['Amazon Business', '/business'],
      ['Alexa for Shopping', '/alexa'],
      ['Your Lists', '/lists']
    ]
  ],
  [
    'Payment',
    [
      ['Your Payments', '/payments'],
      ['Reload Your Balance', '/gift-cards'],
      ['Invoices', '/orders']
    ]
  ],
  [
    'Let Us Help You',
    [
      ['Your Account', '/account'],
      ['Your Orders', '/orders'],
      ['Returns & Replacements', '/orders'],
      ['Customer Service', '/chat']
    ]
  ]
];

export function Footer({ onTop }: { onTop: () => void }): React.JSX.Element {
  const { go } = useShop();
  return (
    <footer className='text-white'>
      <button
        type='button'
        onClick={onTop}
        className='h-[50px] w-full bg-[#37475a] text-[13px] hover:bg-[#485769]'
      >
        Back to top
      </button>
      <div className='bg-[#232f3e] px-5 py-9'>
        <div className='mx-auto grid max-w-[1000px] grid-cols-2 gap-7 @3xl:grid-cols-4'>
          {COLUMNS.map(([title, links]) => (
            <div key={title}>
              <b className='mb-2 block text-[15px]'>{title}</b>
              <ul className='space-y-2'>
                {links.map(([label, to]) => (
                  <li key={label}>
                    <button
                      type='button'
                      onClick={() => go(to)}
                      className='text-left text-[#ddd] hover:underline'
                    >
                      {label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
      <div className='bg-[#131a22] py-7 text-center text-[12px] text-[#ddd]'>
        <AmazonLogo className='mx-auto mb-3 h-[24px] text-white' />A simulated shop. Orders, payments and
        deliveries happen only in this world.
      </div>
    </footer>
  );
}
