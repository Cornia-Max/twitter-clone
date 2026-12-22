import { useEffect } from 'react';

/** No phone brings a face for signatures along. Without a network the next best one stands in. */
export const SIGNATURE = "'Company Signature', 'Snell Roundhand', 'Segoe Script', 'Dancing Script', cursive";
let asked = false;
export function useSignatureFace(): void {
  useEffect(() => {
    if (asked) return;
    asked = true;
    const face = new FontFace(
      'Company Signature',
      'url(https://cdn.jsdelivr.net/npm/@fontsource/la-belle-aurore@5.1.1/files/la-belle-aurore-latin-400-normal.woff2)'
    );
    void face.load().then(
      (loaded) => document.fonts.add(loaded),
      () => (asked = false)
    );
  }, []);
}

/** A signature as it was drawn, or the name in handwriting. */
export function Signature({ strokes, name }: { strokes?: string; name?: string }): React.JSX.Element {
  useSignatureFace();
  return strokes ? (
    <svg
      viewBox='0 0 300 60'
      className='h-[60px] w-[300px] max-w-full'
      role='img'
      aria-label='Your signature'
    >
      <path
        d={strokes}
        fill='none'
        stroke='currentColor'
        strokeWidth={2.2}
        strokeLinecap='round'
        strokeLinejoin='round'
      />
    </svg>
  ) : (
    <span className='text-[31px]' style={{ fontFamily: SIGNATURE }}>
      {name}
    </span>
  );
}
