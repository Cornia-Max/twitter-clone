import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { os } from '@/os/api';
import { worldBrief } from '@/world/brief';
import { notify } from '@/world/comms';
import { recall } from '@/world/journal';
import { playerName } from '@/world/player';
import { hourAt, positionAt } from './travel';
import { currentPlace, currentSpot, outside } from './state';
import { skyFrom, skyWord, weatherAt } from './weather';
import { dateTime } from './localtime';
import type { Ms } from '@/contracts/common';
import type { Place } from '@/contracts/outside';

const PASSING_BY = `You decide whether anything at all happens to the player in public right now: in the street, on a bus, in a train. Nearly always nothing does, and then happens is false. People mind their own business.
Something happens when the hour, the place, the weather or what is known about the player gives somebody a reason: a stranger asks the way, somebody recognises them from the news, a cyclist swears, a petitioner, a lost child's father, a neighbour, a dog, a slippery kerb, somebody who wants their phone. Danger is rare and has a cause. Invent it for this place and minute; do not take it from these examples.
what is one or two sentences in the present tense, second person, ending at the moment the player has to react. It never decides what the player does. Everybody is an adult, nothing sexual, nothing gory.`;

const Passing = z.object({ happens: z.boolean(), what: z.string() });

/** Somewhere on the way: a stretch of street, or a seat in whatever takes the player along. */
export function placeOnTheWay(now: Ms): { place: Place; situation: string } | null {
  const { trip, indoors } = outside.get();
  const base = currentPlace();
  if (!trip) {
    if (indoors) return null;
    const spot = currentSpot();
    return {
      place:
        base.kind === 'street'
          ? base
          : {
              ...base,
              ...spot,
              id: 'street',
              name: `Outside ${base.name}`,
              kind: 'street',
              category: undefined
            },
      situation: `The player is out in the open, ${base.kind === 'street' ? 'in the street' : `in front of ${base.name}`}.`
    };
  }
  const { at, leg } = positionAt(trip, now);
  if (leg.kind === 'cab')
    return {
      place: {
        ...trip.from,
        ...at,
        id: `on:cab:${trip.id}`,
        name: 'In the cab',
        kind: 'other',
        category: 'Cab',
        address: undefined
      },
      situation: `The player sits in the back of a cab from ${trip.from.name} to ${trip.to.name}. Only the driver is there.`
    };
  const vehicle = { transit: 'On the bus', train: 'On the train', flight: 'On the plane' }[
    leg.kind as string
  ];
  if (vehicle)
    return {
      place: {
        ...trip.from,
        ...at,
        id: `on:${{ transit: 'bus', train: 'train', flight: 'plane' }[leg.kind as string]}:${trip.id}`,
        name: vehicle,
        kind: 'other',
        category: vehicle.slice(7),
        address: undefined
      },
      situation: `The player is travelling from ${trip.from.name} to ${trip.to.name} (${leg.label}). The people around are other passengers and staff of that vehicle.`
    };
  const waiting = leg.kind === 'wait';
  const customs = waiting && leg.label.startsWith('Passport control');
  return {
    place: {
      ...trip.from,
      ...at,
      id: `on:${customs ? 'border' : 'gate'}:${trip.id}`,
      name: waiting ? leg.label : 'On the way',
      kind: waiting && trip.mode === 'flight' && leg.label.includes('(') ? 'airport' : 'street',
      category: undefined,
      address: undefined
    },
    situation: `The player is on the way from ${trip.from.name} to ${trip.to.name}: ${leg.label}.${customs ? ' They have landed and stand in front of the border officer whose turn it is: passport, the reason for the trip, how long, where they stay. Others wait behind them.' : ''}`
  };
}

/** The world may turn to the player when they are out among people. Asked seldom; most of the time nothing happens. */
export async function maybeSomething(now: Ms): Promise<void> {
  const { scene, encounter, askedAt, outSince, trip } = outside.get();
  if (scene || !brainAvailable('ambient')) return;
  if (encounter) {
    // Nobody waits for an answer for ever.
    if (now - encounter.at > 4 * MINUTE) outside.set((s) => void (s.encounter = null));
    return;
  }
  const way = placeOnTheWay(now);
  if (!way || now - outSince < 6 * MINUTE || now - askedAt < 25 * MINUTE) return;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
  // Out for hours without moving: they are not really there.
  if (!trip && now - outSince > 3 * HOUR) return;
  outside.set((s) => void (s.askedAt = now));
  const { place, situation } = way;
  const sky = skyFrom(await weatherAt(place), now, place);
  const hour = hourAt(now, place.timezone);
  try {
    const { happens, what } = await brain.json({
      task: 'outside.passing',
      lane: 'ambient',
      system: PASSING_BY,
      schema: Passing,
      prompt: [
        worldBrief({ news: 3 }),
        `<where>\n${place.name}, ${place.city}. ${dateTime(now, place.timezone)}, ${hour < 6 || hour > 22 ? 'few people about' : 'people about'}, ${skyWord(sky.code)}${sky.tempC !== undefined ? `, ${Math.round(sky.tempC)} °C` : ''}. ${situation}\n</where>`,
        `<public>\nWhat anybody could have heard about ${playerName()}:\n${recall({ limit: 5 }).join('\n') || 'nothing'}\n</public>`,
        `Chance today, 1 to 100: ${rng(newId('chance')).int(1, 100)}. Below 75 nothing happens, unless there is a very good reason.`
      ].join('\n')
    });
    if (!happens || !what.trim() || outside.get().scene) return;
    const at = clock.now();
    outside.set((s) => void (s.encounter = { id: newId('enc'), at, place, what: what.trim().slice(0, 320) }));
    if (os.get().front !== 'outside')
      notify({
        appId: 'outside',
        title: place.name,
        body: what.trim(),
        path: '/',
        group: 'outside:encounter',
        at
      });
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
  }
}
