/** Arena's sign, a colonnade, with its name. */
export const ArenaLogo = (): React.JSX.Element => (
  <span className='inline-flex items-center gap-2'>
    <svg viewBox='0 0 24 24' width={22} height={22} fill='currentColor' aria-hidden>
      <path d='M12 2 2 7v2h20V7L12 2Zm-8 9v8h2.6v-5.4a1.7 1.7 0 0 1 3.4 0V19h4v-5.4a1.7 1.7 0 0 1 3.4 0V19H20v-8H4Zm-2 9.4V22h20v-1.6H2Z' />
    </svg>
    <span className='text-[18px] leading-6 font-semibold tracking-[-0.02em]'>Arena</span>
  </span>
);
