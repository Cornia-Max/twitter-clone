import { clock, DAY } from '@/kernel/clock';
import { provide, tryService } from '@/kernel/services';
import { contributeBrief } from '@/world/brief';
import { playerName } from '@/world/player';
import { finalWarning, misuse, startCalls } from './calls';
import { lift, recognised, startChase, want } from './chase';
import { book, bring, CELL, counter, held, jail, shorten, startCustody, STATION } from './custody';
import { startDoor } from './door';
import { startCopies } from './copies';
import { fileOf, justice, note } from './state';
import type {} from '@/contracts/justice';
import type { ComponentType } from 'react';
import type { Unsubscribe } from '@/contracts/common';
import type { Visit } from '@/contracts/outside';

/** What everybody in town could know. The file itself is nobody's business. */
function inTheAir(): string[] {
  const { custody, wanted } = justice.get();
  return [
    ...(wanted ? [`${playerName()} is wanted by the police: ${wanted.why}.`] : []),
    ...(custody && clock.now() - custody.at < 60 * DAY
      ? [
          `${playerName()} is ${custody.where === 'prison' ? 'in prison' : 'under arrest'} at ${custody.place.name}: ${custody.reason}.`
        ]
      : [])
  ];
}

export function startJustice(panel: ComponentType<{ visit: Visit }>): Unsubscribe[] {
  provide('justice', {
    file: fileOf,
    note,
    misuse,
    book,
    held,
    phoneAway: () =>
      !!held() ||
      !!tryService('outside')
        ?.visits()
        .some(({ kind, status }) => status === 'here' && kind === 'law.hearing'),
    want,
    jail,
    bring,
    counter,
    lift,
    shorten,
    lastWarningGiven: finalWarning,
    car: () => justice.get().car,
    wanted: () => justice.get().wanted?.why ?? null,
    seen: recognised
  });
  contributeBrief('justice', inTheAir);
  return [
    ...startCalls(),
    ...startDoor(),
    ...startCustody(),
    ...startChase(),
    ...startCopies(),
    tryService('outside')?.panel?.(STATION, panel) ?? (() => undefined),
    tryService('outside')?.panel?.(CELL, panel) ?? (() => undefined)
  ];
}
