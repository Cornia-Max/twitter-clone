/** Where a card is drawn. Every app has its own way to show a link or an attachment. */
export type Look = 'discord' | 'x' | 'gmail' | 'sms' | 'linkedin';

interface Style {
  card: string;
  /** Logo on the left in a square of its own, above, or small in the corner. */
  mark: 'side' | 'top' | 'corner';
  markBox: string;
  body: string;
  site: string;
  title: string;
  text: string;
  sum: string;
  row: string;
  main: string;
  second: string;
}

export const LOOKS: Record<Look, Style> = {
  // An embed with buttons of an app below it.
  discord: {
    card: 'w-full max-w-[400px] rounded-[4px] border border-l-4 border-(--d-line-muted) bg-(--d-high)',
    mark: 'corner',
    markBox: 'absolute top-4 right-4',
    body: 'pt-2 pr-4 pb-4 pl-3 text-(--d-text)',
    site: 'mt-2 pr-14 text-[12px] leading-4',
    title: 'mt-2 pr-14 text-[16px] leading-[1.375] font-semibold text-(--d-link) hover:underline',
    text: 'mt-1 text-[14px] leading-[1.125rem]',
    sum: 'mt-2 text-[20px] leading-6 font-semibold text-(--d-strong) tabular-nums',
    row: 'mt-3 flex flex-wrap gap-2',
    main: 'h-8 rounded-[8px] px-4 text-[14px] font-medium text-white bg-[#5865f2] hover:bg-[#4752c4]',
    second:
      'h-8 rounded-[8px] px-3 text-[14px] font-medium text-(--d-strong) bg-neutral-500/20 hover:bg-neutral-500/30'
  },
  // The small card of a link: a square, then domain, title, text.
  x: {
    card: 'w-full max-w-[520px] rounded-2xl border border-[#cfd9de] dark:border-[#2f3336]',
    mark: 'side',
    markBox:
      'w-[104px] shrink-0 grid place-items-center border-r border-[#cfd9de] bg-[#f7f9f9] dark:border-[#2f3336] dark:bg-[#16181c]',
    body: 'min-w-0 flex-1 px-3 py-2.5 text-[15px] leading-5',
    site: 'text-[#536471] dark:text-[#71767b]',
    title: 'text-[#0f1419] dark:text-[#e7e9ea]',
    text: 'text-[#536471] dark:text-[#71767b]',
    sum: 'text-[17px] leading-6 font-bold text-[#0f1419] tabular-nums dark:text-[#e7e9ea]',
    row: 'mt-2 flex flex-wrap gap-2',
    main: 'h-8 rounded-full bg-[#0f1419] px-4 text-[14px] font-bold text-white hover:bg-[#272c30] dark:bg-[#eff3f4] dark:text-[#0f1419]',
    second:
      'h-8 rounded-full border border-[#cfd9de] px-3 text-[14px] font-bold text-[#0f1419] dark:border-[#536471] dark:text-[#eff3f4]'
  },
  // What the payment companies send: a white page with one round button.
  gmail: {
    card: 'w-full max-w-[560px] rounded-lg border border-[#e3e8ee] bg-white text-[#1a1a1a]',
    mark: 'top',
    markBox: 'px-6 pt-6',
    body: 'px-6 pt-4 pb-6',
    site: 'text-[13px] text-[#6b7280]',
    title: 'text-[16px] leading-6 font-medium',
    text: 'text-[14px] leading-6 text-[#5c5f66]',
    sum: 'py-1 text-[32px] leading-10 font-semibold tracking-[-0.01em] tabular-nums',
    row: 'mt-4 flex flex-wrap gap-2.5',
    main: 'h-11 rounded-full bg-[#0070e0] px-6 text-[15px] font-semibold text-white hover:bg-[#005bb5]',
    second:
      'h-11 rounded-full border border-[#c9ced6] px-5 text-[15px] font-medium text-[#1a1a1a] hover:bg-[#f5f6f8]'
  },
  sms: {
    card: 'w-[270px] max-w-full rounded-[20px] bg-[#e9eef6] text-[#1f1f1f] dark:bg-[#2a2d33] dark:text-[#e3e3e3]',
    mark: 'top',
    markBox: 'grid h-[92px] place-items-center bg-black/5 dark:bg-white/6',
    body: 'px-4 pt-3 pb-4',
    site: 'text-[12px] opacity-65',
    title: 'text-[15px] leading-5 font-medium',
    text: 'text-[13px] leading-[18px] opacity-75',
    sum: 'text-[20px] leading-7 font-medium tabular-nums',
    row: 'mt-3 flex flex-wrap gap-2',
    main: 'h-9 rounded-full bg-[#0b57d0] px-4 text-[14px] font-medium text-white dark:bg-[#a8c7fa] dark:text-[#062e6f]',
    second: 'h-9 rounded-full px-3 text-[14px] font-medium text-[#0b57d0] dark:text-[#a8c7fa]'
  },
  linkedin: {
    card: 'w-full max-w-[380px] rounded-lg border border-black/15 bg-white text-black/90 dark:border-white/15 dark:bg-[#1b1f23] dark:text-white/90',
    mark: 'side',
    markBox: 'w-[88px] shrink-0 grid place-items-center bg-[#edf3f8] dark:bg-white/8',
    body: 'min-w-0 flex-1 px-3 py-2.5',
    site: 'text-[12px] leading-4 text-black/60 dark:text-white/60',
    title: 'text-[14px] leading-5 font-semibold',
    text: 'text-[12px] leading-4 text-black/60 dark:text-white/60',
    sum: 'text-[16px] leading-6 font-semibold tabular-nums',
    row: 'mt-2 flex flex-wrap gap-2',
    main: 'h-8 rounded-full bg-[#0a66c2] px-4 text-[14px] font-semibold text-white hover:bg-[#004182] dark:bg-[#71b7fb] dark:text-black',
    second: 'h-8 rounded-full border border-black/60 px-3 text-[14px] font-semibold dark:border-white/60'
  }
};
