type IconProps = { className?: string };

const Shape = ({ className, d }: IconProps & { d: string }): React.JSX.Element => (
  <svg viewBox='0 0 88 70' aria-hidden className={className} fill='currentColor' fillRule='evenodd'>
    <path d={d} />
  </svg>
);

/** The four signs on the PACER front page, drawn to the size they have there. */
export const ScaleIcon = (props: IconProps): React.JSX.Element => (
  <Shape
    {...props}
    d='M44 0a11 11 0 0 1 10 6h18a3 3 0 0 1 3 3v2a3 3 0 0 1-3 3H54.5a11 11 0 0 1-5.5 6v41h22a4 4 0 0 1 4 4v5H13v-5a4 4 0 0 1 4-4h22V20a11 11 0 0 1-5.5-6H16a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3h18a11 11 0 0 1 10-6zM17.5 18c2 0 3.8 1 4.7 2.8L34 43.5c1 2 1 3.5.5 5C32.5 54 26 57.5 17.5 57.5S2.5 54 .5 48.5c-.5-1.5-.5-3 .5-5l11.8-22.7A5.3 5.3 0 0 1 17.5 18zm0 9.5L8.5 45h18zM70.5 18c2 0 3.8 1 4.7 2.8L87 43.5c1 2 1 3.5.5 5-2 5.5-8.5 9-17 9s-15-3.5-17-9c-.5-1.5-.5-3 .5-5l11.8-22.7a5.3 5.3 0 0 1 4.7-2.8zm0 9.5l-9 17.5h18z'
  />
);
export const FileIcon = (props: IconProps): React.JSX.Element => (
  <Shape
    {...props}
    d='M21 0h32v16a4 4 0 0 0 4 4h14v46.5a3.5 3.5 0 0 1-3.5 3.5h-46a3.5 3.5 0 0 1-3.5-3.5v-63A3.5 3.5 0 0 1 21 0zm36.5 0L71 13.5V15.5H57.5zM31 31v4.5h27V31zm0 8.8v4.4h27v-4.4zm0 8.7V53h27v-4.5z'
  />
);
export const CardIcon = (props: IconProps): React.JSX.Element => (
  <Shape
    {...props}
    d='M11.5 4.5h65a6.5 6.5 0 0 1 6.5 6.5v4H5v-4a6.5 6.5 0 0 1 6.5-6.5zM5 35h78v24a6.5 6.5 0 0 1-6.5 6.5h-65A6.5 6.5 0 0 1 5 59zm10 13a1.5 1.5 0 0 0-1.5 1.5V55a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5v-5.5A1.5 1.5 0 0 0 25 48zm17.5 0a1.5 1.5 0 0 0-1.5 1.5V55a1.5 1.5 0 0 0 1.5 1.5h19A1.5 1.5 0 0 0 53 55v-5.5a1.5 1.5 0 0 0-1.5-1.5z'
  />
);
export const InfoIcon = (props: IconProps): React.JSX.Element => (
  <Shape
    {...props}
    d='M44 1a34 34 0 1 1 0 68 34 34 0 0 1 0-68zm0 15a5.8 5.8 0 1 0 0 11.6A5.8 5.8 0 0 0 44 16zm-7 15v5.5h3v11h-3V53h14v-5.5h-3V31z'
  />
);
