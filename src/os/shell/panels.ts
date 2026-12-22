import { useEffect, useState } from 'react';
import { animate, motionValue } from 'framer-motion';
import { osUi } from '../api';
import { calm } from './stage';
import type { AnimationPlaybackControls } from 'framer-motion';

/** A full-screen panel that can be pulled by hand: the notification shade from above, the app drawer from below. */
class Panel {
  /** 0 closed … 1 open */
  readonly progress = motionValue(0);
  private motion?: AnimationPlaybackControls;
  constructor(
    private readonly key: 'shade' | 'drawer',
    /** Finger travel, in px, from closed to open. */
    private readonly travel: number
  ) {}

  settle(open: boolean): void {
    this.motion?.stop();
    if (calm()) return this.progress.set(open ? 1 : 0);
    this.motion = animate(this.progress, open ? 1 : 0, {
      duration: open ? 0.32 : 0.22,
      ease: [0.2, 0, 0, 1]
    });
  }
  /** `amount` px towards open. */
  pull(from: 0 | 1, amount: number): void {
    this.motion?.stop();
    this.progress.set(Math.max(0, Math.min(1, from + amount / this.travel)));
  }
  /** `velocity` in px per ms towards open. */
  release(velocity: number): void {
    const open = Math.abs(velocity) > 0.35 ? velocity > 0 : this.progress.get() > 0.35;
    if (osUi.get()[this.key] === open) return this.settle(open);
    osUi.set((s) => void (s[this.key] = open));
  }
}

export const shadePanel = new Panel('shade', 320);
export const drawerPanel = new Panel('drawer', 420);

/** Follows the panel's open state and tells whether any of it is showing. */
export function usePanel(panel: Panel, open: boolean): boolean {
  const [showing, setShowing] = useState(open);
  useEffect(() => panel.settle(open), [panel, open]);
  useEffect(() => {
    const update = (): void => setShowing(panel.progress.get() > 0.001);
    update();
    return panel.progress.on('change', update);
  }, [panel]);
  return showing;
}
