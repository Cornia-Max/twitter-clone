/** A browser stops the voices and the microphone with the screen, so during a talk the screen stays on. */
let wanted = false;
let lock: WakeLockSentinel | null = null;

async function hold(): Promise<void> {
  if (!wanted || lock || document.hidden) return;
  try {
    const fresh = await navigator.wakeLock.request('screen');
    if (!wanted) return void fresh.release();
    lock = fresh;
    fresh.addEventListener('release', () => {
      if (lock === fresh) lock = null;
    });
  } catch {
    // Not every browser has it, and a phone that is nearly empty refuses.
  }
}

export function stayAwake(on: boolean): void {
  if (on === wanted || typeof document === 'undefined') return;
  wanted = on;
  if (on) {
    // It is lost whenever another app comes to the front.
    document.addEventListener('visibilitychange', hold);
    void hold();
  } else {
    document.removeEventListener('visibilitychange', hold);
    void lock?.release().catch(() => undefined);
    lock = null;
  }
}
