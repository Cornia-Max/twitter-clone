export type Side = 'top' | 'bottom' | 'left' | 'right';
export type Align = 'start' | 'center' | 'end';

interface Box {
  width: number;
  height: number;
}
const EDGE = 8;
const clamp = (n: number, min: number, max: number): number => Math.max(min, Math.min(n, Math.max(min, max)));

/** Where a popover goes: on the wanted side when it fits, else on the roomier one, then shifted to stay in the frame. */
export function placePopover(input: {
  anchor: Box & { left: number; top: number };
  panel: Box;
  frame: Box;
  side: Side;
  align: Align;
  gap: number;
}): { left: number; top: number; maxHeight: number; side: Side } {
  const { anchor, panel, frame, align, gap } = input;
  const room: Record<Side, number> = {
    top: anchor.top - gap - EDGE,
    bottom: frame.height - anchor.top - anchor.height - gap - EDGE,
    left: anchor.left - gap - EDGE,
    right: frame.width - anchor.left - anchor.width - gap - EDGE
  };
  const opposite = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' } as const;
  let side = input.side;
  let vertical = side === 'top' || side === 'bottom';
  const need = vertical ? panel.height : panel.width;
  if (need > room[side] && room[opposite[side]] > room[side]) side = opposite[side];
  // A submenu that fits neither left nor right goes below or above instead.
  if (!vertical && need > room[side]) {
    side = room.bottom >= room.top ? 'bottom' : 'top';
    vertical = true;
  }

  const along = (start: number, size: number, own: number): number =>
    align === 'start' ? start : align === 'end' ? start + size - own : start + (size - own) / 2;
  const maxHeight = Math.max(80, vertical ? room[side] : frame.height - 2 * EDGE);
  const height = Math.min(panel.height, maxHeight);
  const left = vertical
    ? along(anchor.left, anchor.width, panel.width)
    : side === 'left'
      ? anchor.left - gap - panel.width
      : anchor.left + anchor.width + gap;
  const top = vertical
    ? side === 'top'
      ? anchor.top - gap - height
      : anchor.top + anchor.height + gap
    : along(anchor.top, anchor.height, height);
  return {
    left: Math.round(clamp(left, EDGE, frame.width - panel.width - EDGE)),
    top: Math.round(clamp(top, EDGE, frame.height - height - EDGE)),
    maxHeight,
    side
  };
}
