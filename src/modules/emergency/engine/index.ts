import { provide } from '@/kernel/services';
import { openSheet } from '@/os/api';
import { emergencyNumbersIn } from '@/world/emergency-numbers';
import { reportsOnFile, startAfter } from './after';
import { answer, hungUp, line, onSerious, pickUp, refusal, roomActor, startCalls } from './call';
import { emergency } from './state';
import { startTexts } from './texts';
import { onTheRoad, startUnits } from './units';
import { country } from './where';
import type { ReactNode } from 'react';
import type { Unsubscribe } from '@/contracts/common';

interface Screens {
  dialler: (close: () => void) => ReactNode;
  help: (close: () => void) => ReactNode;
}

/** The engine needs no React: what it opens is drawn by whoever starts it. */
export function startEmergency({ dialler, help }: Screens): Unsubscribe[] {
  onSerious(() => void openSheet<void>((close) => help(() => close())));
  provide('emergency', {
    numbers: () => emergencyNumbersIn(country()),
    line,
    refusal,
    pickUp,
    room: roomActor,
    answer,
    hungUp,
    units: onTheRoad,
    reports: () => reportsOnFile(emergency.get().cases),
    openDialler: () => void openSheet<void>((close) => dialler(() => close()))
  });
  return [...startCalls(), ...startUnits(), ...startAfter(), ...startTexts()];
}
