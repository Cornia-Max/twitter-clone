import { visitOf } from './visits';
import type { ComponentType } from 'react';
import type { Unsubscribe } from '@/contracts/common';
import type { Direction, SceneSoFar, Visit } from '@/contracts/outside';
import type { Appointment, Scene } from './types';

/* A hearing or an interview at a station has an order of its own. Whoever knows it says before every moment where it stands. */

type Director = (visit: Visit, so: SceneSoFar) => Direction | undefined;
const directors = new Map<string, Director>();
const panels = new Map<string, ComponentType<{ visit: Visit }>>();

export function direct(kind: string, direction: Director): Unsubscribe {
  directors.set(kind, direction);
  return () => void directors.delete(kind);
}
export function panel(kind: string, component: ComponentType<{ visit: Visit }>): Unsubscribe {
  panels.set(kind, component);
  return () => void panels.delete(kind);
}

const visitsIn = (scene: Scene): Appointment[] =>
  [scene.visitId, ...(scene.joined ?? [])].flatMap((id) => visitOf(id) ?? []);

export function directionOf(scene: Scene): Direction | undefined {
  const so: SceneSoFar = {
    ...(scene.door && { door: scene.door }),
    turns: scene.turns,
    said: scene.lines.filter(({ by }) => by === 'player').length,
    words: scene.lines.flatMap(({ name, say }) => (say ? `${name}: ${say}` : []))
  };
  const all = visitsIn(scene).flatMap((visit) => directors.get(visit.kind)?.(visit, so) ?? []);
  if (!all.length) return undefined;
  const stay = all.find((one) => one.stay)?.stay;
  const now = all.flatMap((one) => one.now ?? []).join('\n');
  return {
    text: all.map(({ text }) => text).join('\n'),
    ...(now && { now }),
    ...(stay && { stay })
  };
}

export function panelOf(scene: Scene): { visit: Visit; Panel: ComponentType<{ visit: Visit }> } | undefined {
  for (const visit of visitsIn(scene)) {
    const Panel = panels.get(visit.kind);
    if (Panel) return { visit, Panel };
  }
  return undefined;
}

/** Where people talk to the player face to face and wait for an answer: at the door, at a station, in a courtroom. */
export const spokenAloud = (scene: Scene): boolean =>
  visitsIn(scene).some((visit) => !!visit.arrival || directors.has(visit.kind));
