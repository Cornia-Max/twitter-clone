import cn from 'clsx';

/**
 * It takes the colour of whatever it stands in: `--ap` is the accent and `--ap-on` what is written on it. The company's
 * own pages set them, everywhere else it is the blue of the phone.
 */
export const PHONE = '[--ap:#1a73e8] [--ap-on:#fff] dark:[--ap:#8ab4f8] dark:[--ap-on:#062e6f]';
export const INK = 'text-[#15181d] dark:text-[#eceef2]';
export const QUIET = 'text-[#5a616d] dark:text-[#a2a9b5]';
export const CARD = 'rounded-[28px] bg-white dark:bg-[#1a1d23]';
export const FILL = 'bg-[#eef0f4] dark:bg-[#252931]';
export const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-(--ap)';
export const RED = 'bg-[#c5221f] text-white dark:bg-[#ff8a80] dark:text-[#410002]';
export const BAD = 'text-[#b3261e] dark:text-[#ffb4ab]';
export const FIELD = cn(
  'w-full rounded-[16px] px-4 py-3 text-[16px] leading-[22px] outline-none placeholder:text-[#6b7280] focus-visible:ring-2 focus-visible:ring-(--ap) dark:placeholder:text-[#9aa1ad]',
  FILL
);
