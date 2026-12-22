import basics from '@/modules/basics/module';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { Bench } from '@/os/bench';
import { rememberActor } from '@/world/actors';
import { sms } from '@/world/comms';
import { persona } from '@/world/personas';
import { numberOf } from '@/modules/basics/engine/directory';
import { addEvent } from '@/modules/basics/engine/calendar/calendar';
import { calls } from '@/modules/basics/engine/calls/state';
import { clocks } from '@/modules/basics/engine/clock/clocks';
import { addDays, dayAt, deviceZone, momentOf, startOfWeek, utcOf } from '@/modules/basics/engine/time';
import { createNote, newItem, notes, toChecklist } from '@/modules/basics/engine/notes/notes';
import { getPlayer } from '@/world/player';
import type { EventInput } from '@/modules/basics/engine/calendar/calendar';
import type { LogEntry } from '@/modules/basics/engine/calls/state';
import type { Actor } from '@/contracts/actors';
import type { SmsMessage } from '@/contracts/comms';

/** Somebody the player has had to do with, under a name that stays the same. */
function friend(name: string, familiarity: number, more: Partial<Actor> = {}): Actor {
  const drawn = persona(`basics-bench:${name}`);
  return rememberActor({
    ...drawn,
    name,
    ...more,
    handles: {
      ...drawn.handles,
      email: `${name.toLowerCase().replace(/\W+/g, '.')}@gmail.com`,
      ...more.handles
    },
    relation: { ...drawn.relation, familiarity, sentiment: 35, lastContactAt: clock.now() - DAY }
  });
}

type Line = [from: 'in' | 'out', body: string, ago: number, read?: boolean];
function thread(address: string, name: string, lines: Line[], actorId?: string): SmsMessage[] {
  return lines.map(([direction, body, ago, read = true]) => ({
    id: newId('sms'),
    thread: address,
    threadName: name,
    direction,
    body,
    at: clock.now() - ago,
    read: direction === 'out' || read,
    ...(actorId && direction === 'in' && { actorId })
  }));
}

/** An ordinary week on a phone. */
function seed(): void {
  if (sms.get().messages.some(({ threadName }) => threadName === 'Chase')) return;
  const maya = friend('Maya Lindqvist', 62, { location: 'Oakland, California' });
  const jordan = friend('Jordan Okafor', 48);
  const priya = friend('Priya Raman', 35, { location: 'Austin, Texas' });
  const theo = friend('Theo Castellano', 28);
  friend('Grace Whitfield', 22);
  friend('Hana Kobayashi', 18);
  friend('Samuel Adeyemi', 40);
  friend('Lucia Ferrante', 16);
  const messages = [
    ...thread(
      numberOf(maya),
      maya.name,
      [
        ['in', 'are you still in the office?', 26 * HOUR],
        ['out', 'Leaving in ten. Want me to pick anything up?', 26 * HOUR - 3 * MINUTE],
        ['in', 'oat milk and something green please 🥬', 26 * HOUR - 4 * MINUTE],
        ['out', 'On it', 26 * HOUR - 5 * MINUTE],
        ['in', 'did the investor call happen in the end?', 52 * MINUTE],
        ['out', 'It did. They want to see the churn numbers before they say anything', 49 * MINUTE],
        ['in', 'classic', 48 * MINUTE],
        ['in', 'send them the cohort chart, not the average', 47.5 * MINUTE],
        ['out', 'Yes, I can get that done tonight', 44 * MINUTE],
        ['in', 'dinner at 7:30 then? I booked the place on Valencia', 6 * MINUTE]
      ],
      maya.id
    ),
    ...thread('242-73', 'Chase', [
      ['in', 'Chase: You signed in from a new device. Not you? Call 1-800-935-9935.', 3 * DAY],
      [
        'in',
        'Chase: 482913 is your one-time code. It expires in 10 minutes. We will never call you to ask for it.',
        2 * MINUTE,
        false
      ]
    ]),
    ...thread(
      numberOf(jordan),
      jordan.name,
      [
        ['out', 'Did you get the deck?', 5 * HOUR],
        ['in', 'yep, slide 9 is doing too much', 4.8 * HOUR],
        ['in', 'also typo on the cover lol', 4.79 * HOUR, false]
      ],
      jordan.id
    ),
    ...thread(
      numberOf(priya),
      priya.name,
      [
        ['in', 'Landed in Austin. It is 38 degrees, send help', 2 * DAY],
        ['out', 'Celsius? You really have been away too long', 2 * DAY - 9 * MINUTE]
      ],
      priya.id
    ),
    ...thread('729-725', 'PayPal', [
      ['in', 'PayPal: Your code is 771 204. Don’t share it with anyone.', 4 * DAY]
    ]),
    ...thread(numberOf(theo), theo.name, [['in', 'Can we move Thursday to 4pm?', 5 * DAY]], theo.id),
    ...thread('+1 (310) 555-0111', '+1 (310) 555-0111', [
      [
        'in',
        'USPS: your parcel is held at our warehouse. Confirm your address within 12 hours: usps-redelivery.top/k4',
        7 * HOUR,
        false
      ]
    ])
  ].sort((a, b) => a.at - b.at);
  sms.set((s) => void (s.messages = messages));
  notebook();
  diary(maya, jordan, priya);
  phonebook(maya, jordan, theo);
  clocks.set((s) => {
    s.alarms[0].enabled = true;
    s.cities = ['Europe/London', 'Asia/Tokyo'];
  });
}

function phonebook(maya: Actor, jordan: Actor, theo: Actor): void {
  const entry = (actor: Actor | null, ago: number, more: Partial<LogEntry>): LogEntry => ({
    id: newId('call'),
    at: clock.now() - ago,
    direction: 'in',
    outcome: 'answered',
    durationMs: 0,
    number: actor ? numberOf(actor) : '+1 (415) 555-0142',
    ...(actor && { actorId: actor.id }),
    seen: true,
    ...more
  });
  calls.set((s) => {
    s.log = [
      entry(jordan, 40 * MINUTE, { outcome: 'missed', seen: false }),
      entry(maya, 3 * HOUR, { direction: 'out', durationMs: 7 * MINUTE + 12_000 }),
      entry(null, 6 * HOUR, { outcome: 'missed' }),
      entry(maya, 26 * HOUR, { durationMs: 94_000 }),
      entry(theo, 2 * DAY, { direction: 'out', outcome: 'cancelled' })
    ];
    s.voicemails = [
      {
        id: newId('voicemail'),
        at: clock.now() - 38 * MINUTE,
        number: numberOf(jordan),
        actorId: jordan.id,
        text: 'Hey, it’s Jordan. Nothing urgent, I just moved two slides around and I want to talk you through why before you see it and panic. Call me back when you’re out.',
        durationMs: 14_000,
        heard: false
      }
    ];
  });
}

function diary(maya: Actor, jordan: Actor, priya: Actor): void {
  const zone = deviceZone();
  const today = dayAt(clock.now(), zone);
  const monday = startOfWeek(today, 1);
  const guest = (actor: Actor, response: 'yes' | 'maybe' | 'pending') => ({
    email: actor.handles.email ?? '',
    name: actor.name,
    actorId: actor.id,
    response
  });
  const put = (title: string, day: string, from: number, to: number, more: Partial<EventInput> = {}): void =>
    void addEvent({
      kind: 'event',
      title,
      startsAt: more.allDay ? utcOf(day) : momentOf(day, from * 60, zone),
      endsAt: more.allDay ? utcOf(day) + to * DAY : momentOf(day, to * 60, zone),
      zone,
      reminders: more.allDay || more.kind === 'task' ? [] : [30],
      source: 'player',
      ...more
    });
  put('Standup', addDays(monday, -14), 9.5, 9.75, {
    rule: { freq: 'week', every: 1, days: [1, 2, 3, 4, 5] }
  });
  put('Investor update', today, 10, 11, { color: '#8E24AA', link: 'https://meet.google.com/fae-fgha-ged' });
  put('Finish cohort chart', today, 11.5, 12, { kind: 'task' });
  put('Pricing review', today, 14, 15.5, {
    source: 'invite',
    response: 'pending',
    location: 'Meeting room 4a',
    guests: [guest(jordan, 'yes'), guest(priya, 'maybe')],
    notes: 'Please read the three options beforehand: https://docs.google.com/document/d/pricing'
  });
  put('Dinner with Maya', today, 19.5, 21, {
    color: '#33B679',
    location: 'Valencia Street',
    guests: [guest(maya, 'yes')]
  });
  put('Flight to Austin', addDays(today, 2), 7, 10.5, { color: '#33B679', location: 'San Francisco SFO' });
  put('Austin', addDays(today, 2), 0, 3, { allDay: true, color: '#E67C73' });
  put('Design crit', addDays(monday, 2), 13, 14, {
    rule: { freq: 'week', every: 1, days: [3] },
    color: '#F4511E'
  });
  put('1:1 Jordan', addDays(monday, 2), 13.5, 14.25, {
    rule: { freq: 'week', every: 2, days: [3] },
    guests: [guest(jordan, 'yes')]
  });
  put('Climbing', addDays(monday, 1), 18, 19.5, {
    rule: { freq: 'week', every: 1, days: [2, 4] },
    color: '#E4C441'
  });
  put('Dentist', addDays(monday, 9), 8.5, 9.25, { location: getPlayer()?.home.city });
}

function notebook(): void {
  if (Object.keys(notes.get().notes).length) return;
  notes.set((s) => void (s.labels = ['Fundraise', 'Home', 'Reading']));
  createNote({
    title: 'Books to read',
    items: toChecklist('Middlemarch\nThe Making of the Atomic Bomb\nPiranesi\n[x] Exhalation'),
    labels: ['Reading']
  });
  createNote({ text: 'Call the landlord about the radiator before it gets cold', color: 'Coral' });
  createNote({
    title: 'Investor call',
    text: 'They want churn by cohort, not the average.\n\nAsk what they would need to see to move this quarter. Do not talk about the roadmap unless they bring it up.',
    color: 'Storm',
    labels: ['Fundraise']
  });
  createNote({
    title: 'Weekend in Tahoe',
    items: ['Snow chains', 'Coffee, the good one', 'Headlamps', 'Speaker'].map(newItem),
    background: 'Travel'
  });
  createNote({
    title: 'Ragù',
    text: 'Brown the meat longer than you think.\nMilk before wine.\nThree hours, lid half on.',
    color: 'Clay'
  });
  createNote({
    title: 'Grocery list',
    items: toChecklist('Oat milk\nTomatoes\nLeeks\nParmesan\n[x] Lemons'),
    background: 'Groceries',
    pinned: true,
    labels: ['Home']
  });
}

/** /bench/basics?app=messages|phone|contacts|calendar|clock|calculator|notes, or ?url=https://calendar.google.com/ */
export default function BasicsBench(): React.JSX.Element {
  return <Bench modules={[basics]} seed={seed} />;
}
